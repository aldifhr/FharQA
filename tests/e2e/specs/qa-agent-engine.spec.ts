import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { runQaAgent, type QaAgentSink, type QaResultPayload, type QaStepInput } from "../../../apps/runner/src/qa/agent";
import type { QaAgentJob, QaGoalInput, QaPageInput } from "../../../apps/runner/src/types";

const PASSWORD = "engine-secret-password";

function page(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
}

async function startFixture(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    res.setHeader("content-type", "text/html; charset=utf-8");
    if (url.pathname === "/") {
      res.end(
        page(
          "Acme Store",
          `<h1>Acme Store</h1>
           <a href="/courses">Courses</a>
           <a href="/cart">Cart</a>`,
        ),
      );
      return;
    }
    if (url.pathname === "/courses") {
      res.end(
        page("Courses", `<h1>Courses</h1><a href="/courses/1">Course One</a>`),
      );
      return;
    }
    if (url.pathname === "/courses/1") {
      res.end(
        page(
          "Course One",
          `<h1>Course One</h1>
           <p>Learn testing from scratch.</p>
           <button type="button" onclick="document.getElementById('note').textContent='Added to cart'">Add to cart</button>
           <p id="note"></p>`,
        ),
      );
      return;
    }
    if (url.pathname === "/cart") {
      res.end(page("Cart", `<h1>Cart</h1><p>Your cart is empty</p>`));
      return;
    }
    if (url.pathname === "/broken") {
      res.end(page("Broken", `<h1>Broken</h1><p>Nothing to see here</p>`));
      return;
    }
    if (url.pathname === "/danger") {
      res.end(
        page(
          "Danger",
          `<h1>Danger</h1>
           <p>Account settings</p>
           <button type="button" onclick="document.getElementById('out').textContent='Account deleted'">Delete account</button>
           <p id="out"></p>`,
        ),
      );
      return;
    }
    res.writeHead(404);
    res.end(page("Not found", `<h1>Not found</h1>`));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Fixture server failed to bind");
      }
      resolve({ server, base: `http://127.0.0.1:${address.port}` });
    });
  });
}

type Planner = (prompt: string, call: number) => Record<string, unknown>;

async function startModel(
  planner: Planner,
): Promise<{ server: Server; url: string; calls: () => number }> {
  let calls = 0;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      calls += 1;
      let prompt = body;
      try {
        const parsed = JSON.parse(body) as {
          messages?: Array<{ role: string; content: string }>;
        };
        const users = (parsed.messages ?? []).filter((item) => item.role === "user");
        prompt = users.at(-1)?.content ?? body;
      } catch {
        // Fall back to the raw body for diagnostics.
      }
      const plan = planner(prompt, calls);
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          choices: [{ message: { role: "assistant", content: JSON.stringify(plan) } }],
        }),
      );
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        throw new Error("Model server failed to bind");
      }
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}/v1`,
        calls: () => calls,
      });
    });
  });
}

function refFor(prompt: string, name: string): string {
  const match = prompt.match(new RegExp(`(e\\d+) · [a-z]+ · "${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  if (!match) throw new Error(`No ref for "${name}" in prompt`);
  return match[1];
}

interface SinkData {
  steps: QaStepInput[];
  results: QaResultPayload[];
  logs: string[];
}

function makeSink(options?: { cancelAfterCalls?: number }): {
  sink: QaAgentSink;
  data: SinkData;
} {
  const data: SinkData = { steps: [], results: [], logs: [] };
  let cancelCalls = 0;
  return {
    data,
    sink: {
      log: (line) => data.logs.push(line),
      markRunning: async () => undefined,
      recordStep: async (step) => {
        data.steps.push(step);
      },
      saveResult: async (result) => {
        data.results.push(result);
      },
      isCanceled: async () => {
        cancelCalls += 1;
        return options?.cancelAfterCalls !== undefined
          ? cancelCalls > options.cancelAfterCalls
          : false;
      },
    },
  };
}

function pageInput(base: string, pathname: string, title: string): QaPageInput {
  return {
    path: pathname,
    url: `${base}${pathname}`,
    title,
    pageType: pathname === "/" ? "home" : "detail",
    summary: title,
    headings: [title],
    elements: [],
  };
}

function jobFor(
  base: string,
  modelUrl: string,
  goals: QaGoalInput[],
  pages: QaPageInput[],
): QaAgentJob {
  return {
    kind: "runQaAgent",
    executionId: "exec-test",
    testId: "test-app",
    testName: "Engine fixture",
    baseUrl: base,
    environment: "local",
    authType: "none",
    credentials: { username: "engine-user", password: PASSWORD },
    scope: {
      mode: "full",
      maxPages: 20,
      maxDepth: 3,
      allowedDomain: new URL(base).hostname,
      exclusions: [],
      sessionTimeoutSec: 30,
      viewportWidth: 1280,
      viewportHeight: 900,
      urls: [],
    },
    testingTypes: ["functional"],
    artifactKey: "qa-engine-test",
    agentMode: "ai",
    llm: { apiKey: "test-key", baseUrl: modelUrl, model: "scripted" },
    goals,
    pages,
    journeys: [],
  };
}

function goal(
  id: string,
  verification: string[],
  relatedPages: string[],
): QaGoalInput {
  return {
    goalId: id,
    title: `Goal ${id}`,
    description: `Verify ${verification.join(", ")}`,
    expectedOutcome: verification.join("; "),
    verification,
    relatedPages,
    category: "functional",
    priority: "high",
  };
}

test.describe("goal-based QA agent engine (real browser, scripted planner)", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });

  let fixture: { server: Server; base: string };
  let artifactsDir: string;

  test.beforeAll(async () => {
    fixture = await startFixture();
    artifactsDir = await mkdtemp(path.join(os.tmpdir(), "qa-agent-"));
  });

  test.afterAll(() => {
    fixture.server.close();
  });

  test("passing assertions produce fully_verified, evidence, and a timeline", async () => {
    const model = await startModel((prompt, call) => {
      if (call === 1) {
        return {
          action: "click",
          ref: refFor(prompt, "Add to cart"),
          reasoning: "Add the course to the cart and verify the confirmation.",
          assertions: [
            {
              kind: "text_visible",
              expected: "Added to cart",
              requirement: "The page shows Added to cart",
            },
          ],
        };
      }
      return {
        action: "finish",
        done: true,
        summary: "Detail page loaded and cart confirmation observed.",
        assertions: [
          {
            kind: "text_visible",
            expected: "Course One",
            requirement: "The page shows Course One",
          },
        ],
      };
    });
    const { sink, data } = makeSink();
    try {
      const result = await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("pass", ["The page shows Course One", "The page shows Added to cart"], ["/courses/1"])],
          [pageInput(fixture.base, "/", "Acme Store"), pageInput(fixture.base, "/courses/1", "Course One")],
        ),
        { artifactsDir, sink },
      );
      expect(result.canceled).toBe(false);
      expect(data.results).toHaveLength(1);
      const payload = data.results[0];
      expect(payload.verdict).toBe("fully_verified");
      expect(payload.assertions.every((item) => item.met)).toBe(true);
      expect(payload.assertions).toHaveLength(2);
      expect(payload.verification.every((item) => item.met)).toBe(true);
      expect(payload.evidence.length).toBeGreaterThan(0);
      const shot = path.join(artifactsDir, payload.evidence[0].path);
      expect((await stat(shot)).size).toBeGreaterThan(0);
      const phases = new Set(data.steps.map((step) => step.phase));
      expect(phases.has("observe")).toBe(true);
      expect(phases.has("plan")).toBe(true);
      expect(phases.has("verify")).toBe(true);

      const serialized = JSON.stringify({
        steps: data.steps,
        logs: data.logs,
        results: data.results,
      });
      expect(serialized).not.toContain(PASSWORD);
      expect(serialized).not.toContain("engine-user");
      const screenshotBytes = await readFile(shot);
      expect(screenshotBytes.byteLength).toBeGreaterThan(0);
    } finally {
      model.server.close();
    }
  });

  test("a failed observable assertion produces bugs_found and a defect", async () => {
    const model = await startModel(() => ({
      action: "wait",
      value: "600",
      reasoning: "Wait for the checkout state to settle.",
      assertions: [
        {
          kind: "text_visible",
          expected: "Checkout",
          requirement: "The page shows Checkout",
        },
      ],
    }));
    const { sink, data } = makeSink();
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("bug", ["The page shows Checkout"], ["/broken"])],
          [pageInput(fixture.base, "/broken", "Broken")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).toBe("bugs_found");
      expect(payload.defect).toBeTruthy();
      expect(payload.defect?.stepsToReproduce.length).toBeGreaterThan(0);
      expect(payload.verification[0].met).toBe(false);
    } finally {
      model.server.close();
    }
  });

  test("a successful action without assertions yields cannot_verify", async () => {
    const model = await startModel((prompt, call) => {
      if (call === 1) {
        return {
          action: "click",
          ref: refFor(prompt, "Cart"),
          reasoning: "Navigate to the cart.",
        };
      }
      return { action: "finish", done: true, summary: "Cart page reached." };
    });
    const { sink, data } = makeSink();
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("inconclusive", ["The cart contains an item"], ["/"])],
          [pageInput(fixture.base, "/", "Acme Store")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).not.toBe("fully_verified");
      expect(["cannot_verify", "partially_verified"]).toContain(payload.verdict);
      expect(payload.assertions).toHaveLength(0);
    } finally {
      model.server.close();
    }
  });

  test("a destructive control is refused and the goal is blocked", async () => {
    const model = await startModel((prompt) => ({
      action: "click",
      ref: refFor(prompt, "Delete account"),
      reasoning: "Click the delete control.",
    }));
    const { sink, data } = makeSink();
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("guard", ["The danger page is visible"], ["/danger"])],
          [pageInput(fixture.base, "/danger", "Danger")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).toBe("blocked");
      expect(payload.reasoning).toContain("destructive");
    } finally {
      model.server.close();
    }
  });

  test("cancellation before the first action yields not_run and no verification", async () => {
    const model = await startModel(() => ({ action: "finish", done: true }));
    const { sink, data } = makeSink({ cancelAfterCalls: 0 });
    try {
      const result = await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("cancel", ["The page shows Course One"], ["/courses/1"])],
          [pageInput(fixture.base, "/courses/1", "Course One")],
        ),
        { artifactsDir, sink },
      );
      expect(result.canceled).toBe(true);
      expect(data.results[0].verdict).toBe("not_run");
      expect(data.results[0].assertions).toHaveLength(0);
    } finally {
      model.server.close();
    }
  });

  test("heuristic mode never fabricates a verdict when no model is configured", async () => {
    const { sink, data } = makeSink();
    const job = jobFor(
      fixture.base,
      "http://127.0.0.1:1/v1",
      [goal("heuristic", ["The page shows Course One"], ["/courses/1"])],
      [pageInput(fixture.base, "/courses/1", "Course One")],
    );
    job.agentMode = "heuristic";
    job.llm = null;
    await runQaAgent(job, { artifactsDir, sink });
    expect(["blocked", "cannot_verify"]).toContain(data.results[0].verdict);
    expect(data.results[0].assertions).toHaveLength(0);
  });

  test("the harness owns check polarity, not the planner", async () => {
    const model = await startModel(() => ({
      action: "finish",
      done: true,
      summary: "Planner claims the text is absent.",
      assertions: [
        {
          kind: "text_absent",
          expected: "Course One",
          requirement: "The page shows Course One",
        },
      ],
    }));
    const { sink, data } = makeSink();
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("polarity", ["The page shows Course One"], ["/courses/1"])],
          [pageInput(fixture.base, "/courses/1", "Course One")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).toBe("fully_verified");
      expect(payload.assertions).toHaveLength(1);
      expect(payload.assertions[0].kind).toBe("text_visible");
      expect(payload.assertions[0].met).toBe(true);
    } finally {
      model.server.close();
    }
  });

  test("a negated URL requirement is evaluated as url_not_equals, not a literal substring", async () => {
    const model = await startModel(() => ({
      action: "finish",
      done: true,
      summary: "Login left the entry page.",
    }));
    const { sink, data } = makeSink();
    const requirement = `The URL is not "${fixture.base}/" after submitting "Login".`;
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("url-negation", [requirement], ["/courses/1"])],
          [pageInput(fixture.base, "/courses/1", "Course One")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).toBe("fully_verified");
      const assertion = payload.assertions.find((item) => item.requirement === requirement);
      expect(assertion?.kind).toBe("url_not_equals");
      expect(assertion?.expected).toBe(`${fixture.base}/`);
      expect(assertion?.met).toBe(true);
    } finally {
      model.server.close();
    }
  });

  test("a negated URL requirement fails when the browser is still on that URL", async () => {
    const model = await startModel(() => ({ action: "finish", done: true }));
    const { sink, data } = makeSink();
    const requirement = `The URL is not "${fixture.base}/" after submitting "Login".`;
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("url-negation-fail", [requirement], ["/"])],
          [pageInput(fixture.base, "/", "Acme Store")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).toBe("bugs_found");
      const assertion = payload.assertions.find((item) => item.requirement === requirement);
      expect(assertion?.kind).toBe("url_not_equals");
      expect(assertion?.met).toBe(false);
    } finally {
      model.server.close();
    }
  });

  test("a URL does-not-contain requirement uses substring negation", async () => {
    const model = await startModel(() => ({ action: "finish", done: true }));
    const { sink, data } = makeSink();
    const requirement = 'The URL does not contain "/cart"';
    try {
      await runQaAgent(
        jobFor(
          fixture.base,
          model.url,
          [goal("url-not-contains", [requirement], ["/courses/1"])],
          [pageInput(fixture.base, "/courses/1", "Course One")],
        ),
        { artifactsDir, sink },
      );
      const payload = data.results[0];
      expect(payload.verdict).toBe("fully_verified");
      const assertion = payload.assertions.find((item) => item.requirement === requirement);
      expect(assertion?.kind).toBe("url_not_contains");
      expect(assertion?.met).toBe(true);
    } finally {
      model.server.close();
    }
  });
});
