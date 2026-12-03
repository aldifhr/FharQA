import { createServer, type Server } from "node:http";
import { mkdtemp, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { runExploration } from "../../../apps/runner/src/web/explore";
import {
  executeWebCases,
  type WebResultPayload,
} from "../../../apps/runner/src/web/execute";
import type {
  WebCaseInput,
  WebCredentials,
  WebPageObservation,
  WebScope,
} from "../../../apps/runner/src/types";

const PASSWORD = "fixture-secret";

function page(title: string, body: string, head = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;
}

function startFixture(): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const cookie = req.headers.cookie ?? "";

    if (req.method === "POST" && url.pathname === "/login") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const params = new URLSearchParams(body);
        if (
          params.get("email") === "qa@example.com" &&
          params.get("password") === PASSWORD
        ) {
          res.writeHead(302, {
            location: "/dashboard",
            "set-cookie": "session=ok; Path=/; HttpOnly",
          });
          res.end();
          return;
        }
        res.writeHead(200, { "content-type": "text/html" });
        res.end(
          page(
            "Sign in",
            `<h1>Sign in</h1><p>Invalid credentials</p>
             <form method="post" action="/login">
               <label>Email <input type="email" name="email" required></label>
               <label>Password <input type="password" name="password" required></label>
               <button type="submit">Sign in</button>
             </form>`,
          ),
        );
      });
      return;
    }

    res.setHeader("content-type", "text/html; charset=utf-8");
    if (url.pathname === "/") {
      res.end(
        page(
          "Fixture Shop",
          `<h1>Fixture Shop</h1>
           <a href="/products">Products</a>
           <a href="/login">Sign in</a>
           <a href="/dashboard">Dashboard</a>
           <a href="/admin">Admin</a>
           <a href="/missing">Missing</a>
           <a href="https://example.com/outside">External</a>
           <form method="post" action="/search">
             <label>Search <input type="text" name="q" required placeholder="Search products"></label>
             <button type="submit">Search</button>
           </form>`,
        ),
      );
      return;
    }
    if (url.pathname === "/products") {
      res.end(
        page(
          "Products",
          `<h1>Products</h1>
           <p>Product A</p>
           <button>Add to cart</button>
           <a href="/">Home</a>`,
        ),
      );
      return;
    }
    if (url.pathname === "/login") {
      res.end(
        page(
          "Sign in",
          `<h1>Sign in</h1>
           <form method="post" action="/login">
             <label>Email <input type="email" name="email" required></label>
             <label>Password <input type="password" name="password" required></label>
             <button type="submit">Sign in</button>
           </form>`,
        ),
      );
      return;
    }
    if (url.pathname === "/dashboard") {
      if (!cookie.includes("session=ok")) {
        res.writeHead(302, { location: "/login" });
        res.end();
        return;
      }
      res.end(
        page("Dashboard", `<h1>Dashboard</h1><p>Signed in as QA</p>`),
      );
      return;
    }
    if (url.pathname === "/admin") {
      res.end(page("Admin", "<h1>Admin</h1><p>Should be excluded</p>"));
      return;
    }
    res.writeHead(404);
    res.end(page("Not found", "<h1>Not found</h1>"));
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

type SavedResult = {
  resultId: string;
  status: string;
  payload: WebResultPayload;
};

test.describe("website testing engine", () => {
  test.describe.configure({ mode: "serial" });

  let server: Server;
  let base: string;
  let artifactsDir: string;
  const credentials: WebCredentials = {
    username: "qa@example.com",
    password: PASSWORD,
  };

  test.beforeAll(async () => {
    artifactsDir = await mkdtemp(path.join(os.tmpdir(), "fharqa-web-test-"));
    const fixture = await startFixture();
    server = fixture.server;
    base = fixture.base;
  });

  test.afterAll(() => {
    server.close();
  });

  function scope(overrides: Partial<WebScope> = {}): WebScope {
    return {
      mode: "full",
      maxPages: 6,
      maxDepth: 1,
      allowedDomain: "127.0.0.1",
      exclusions: ["/admin"],
      sessionTimeoutSec: 30,
      viewportWidth: 1280,
      viewportHeight: 800,
      urls: [],
      ...overrides,
    };
  }

  test("exploration observes real pages, auth and exclusions", async () => {
    const progress: WebPageObservation[][] = [];
    const result = await runExploration(
      {
        kind: "exploreWeb",
        explorationId: "exploration-1",
        testId: "test-1",
        testName: "Fixture",
        baseUrl: base,
        environment: "staging",
        authType: "username_password",
        credentials,
        loginUrl: `${base}/login`,
        scope: scope(),
        testingTypes: ["functional"],
        artifactKey: "explore-1",
      },
      {
        artifactsDir,
        sink: {
          log: () => undefined,
          progress: async (update) => {
            progress.push(update.pages);
          },
        },
      },
    );

    expect(result.loginSucceeded).toBe(true);
    const urls = result.pages.map((entry) => entry.url);
    expect(urls.some((url) => url.endsWith("/"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/products"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/admin"))).toBe(false);
    expect(urls.some((url) => url.includes("example.com"))).toBe(false);
    expect(result.pages.length).toBeLessThanOrEqual(6);

    const dashboard = result.pages.find((entry) => entry.url.endsWith("/dashboard"));
    expect(dashboard?.accessible).toBe(true);
    expect(dashboard?.headings).toContain("Dashboard");

    const home = result.pages.find((entry) => entry.url === `${base}/`);
    expect(home?.title).toBe("Fixture Shop");
    expect(home?.inputs.some((input) => input.type === "password" || input.type === "text")).toBe(true);
    expect(home?.forms.length).toBeGreaterThan(0);
    expect(home?.screenshot).toBeTruthy();
    const screenshot = await stat(path.join(artifactsDir, home!.screenshot!));
    expect(screenshot.size).toBeGreaterThan(1000);

    const missing = result.pages.find((entry) => entry.url.endsWith("/missing"));
    if (missing) {
      expect(missing.accessible).toBe(false);
      expect(missing.status).toBe(404);
    }
    expect(progress.length).toBeGreaterThan(0);
  });

  test("exploration never exceeds the page limit", async () => {
    const result = await runExploration(
      {
        kind: "exploreWeb",
        explorationId: "exploration-2",
        testId: "test-1",
        testName: "Fixture",
        baseUrl: base,
        environment: "staging",
        authType: "none",
        credentials: null,
        scope: scope({ maxPages: 2, maxDepth: 2 }),
        testingTypes: ["functional"],
        artifactKey: "explore-2",
      },
      {
        artifactsDir,
        sink: { log: () => undefined, progress: async () => undefined },
      },
    );
    expect(result.pages.length).toBe(2);
    expect(result.limitations.join(" ")).toContain("2-page limit");
  });

  test("execution verifies real browser state and refuses unverified passes", async () => {
    const saved: SavedResult[] = [];
    const cases: WebCaseInput[] = [
      {
        resultId: "r1",
        caseId: "c1",
        code: "TC-001",
        scenario: "Home page title",
        description: "Verifies the home page title",
        steps: [
          { action: "goto", target: `${base}/` },
          { action: "expect_title", value: "Fixture Shop" },
        ],
        expectedResult: "Title contains Fixture Shop",
        testType: "functional",
        priority: "high",
      },
      {
        resultId: "r2",
        caseId: "c2",
        code: "TC-002",
        scenario: "Wrong text",
        description: "Verifies missing text",
        steps: [
          { action: "goto", target: `${base}/` },
          { action: "expect_text", value: "This phrase does not exist" },
        ],
        expectedResult: "Text is visible",
        testType: "negative",
        priority: "medium",
      },
      {
        resultId: "r3",
        caseId: "c3",
        code: "TC-003",
        scenario: "No verification",
        description: "Only navigates",
        steps: [{ action: "goto", target: `${base}/products` }],
        expectedResult: "Unknown",
        testType: "functional",
        priority: "low",
      },
      {
        resultId: "r4",
        caseId: "c4",
        code: "TC-004",
        scenario: "Authenticated dashboard",
        description: "Signs in then verifies dashboard",
        steps: [
          { action: "goto", target: `${base}/dashboard` },
          { action: "expect_text", value: "Signed in as QA" },
        ],
        expectedResult: "Dashboard text is visible",
        testType: "authentication",
        priority: "critical",
      },
      {
        resultId: "r5",
        caseId: "c5",
        code: "TC-005",
        scenario: "External navigation blocked",
        description: "Attempts an external URL",
        steps: [
          { action: "goto", target: "https://example.com/" },
          { action: "expect_title", value: "Example" },
        ],
        expectedResult: "Navigation stays in domain",
        testType: "error_handling",
        priority: "high",
      },
      {
        resultId: "r6",
        caseId: "c6",
        code: "TC-006",
        scenario: "Form control presence",
        description: "Verifies the search field",
        steps: [
          { action: "goto", target: `${base}/` },
          { action: "expect_visible", target: 'input[name="q"]' },
        ],
        expectedResult: "Search field is visible",
        testType: "form_validation",
        priority: "medium",
      },
    ];

    const outcome = await executeWebCases(
      {
        kind: "executeWeb",
        runId: "run-1",
        testId: "test-1",
        testName: "Fixture",
        baseUrl: base,
        environment: "staging",
        authType: "username_password",
        credentials,
        loginUrl: `${base}/login`,
        scope: scope(),
        testingTypes: ["functional"],
        cases,
        artifactKey: "execute-1",
      },
      {
        artifactsDir,
        sink: {
          log: () => undefined,
          markRunning: async () => undefined,
          isCanceled: async () => false,
          saveResult: async (resultId, payload) => {
            saved.push({ resultId, status: payload.status, payload });
          },
        },
      },
    );

    const byId = new Map(saved.map((entry) => [entry.resultId, entry]));
    expect(outcome.canceled).toBe(false);
    expect(byId.get("r1")?.status).toBe("passed");
    expect(byId.get("r1")?.payload.verification?.performed).toBe(true);
    expect(byId.get("r2")?.status).toBe("failed");
    expect(byId.get("r3")?.status).toBe("blocked");
    expect(byId.get("r3")?.payload.actualResult).toContain("No explicit verification");
    expect(byId.get("r4")?.status).toBe("passed");
    expect(byId.get("r5")?.status).toBe("blocked");
    expect(byId.get("r5")?.payload.actualResult).toContain("outside the allowed domain");
    expect(byId.get("r6")?.status).toBe("passed");

    const screenshot = byId.get("r1")?.payload.evidence[0];
    expect(screenshot?.path).toBe("execute-1/screenshots/TC-001.png");
    const stored = await stat(path.join(artifactsDir, screenshot!.path));
    expect(stored.size).toBeGreaterThan(1000);

    for (const resultId of ["r3", "r5"]) {
      const entry = byId.get(resultId);
      expect(entry?.payload.verification?.performed).toBe(false);
    }
    expect(byId.get("r2")?.payload.verification?.performed).toBe(true);
    expect(byId.get("r2")?.payload.verification?.passed).toBe(false);
    expect(byId.get("r2")?.payload.consoleErrors).toEqual([]);
  });

  test("execution stops before starting when cancellation is requested", async () => {
    const saved: SavedResult[] = [];
    const cases: WebCaseInput[] = [
      {
        resultId: "r7",
        caseId: "c7",
        code: "TC-007",
        scenario: "Canceled case",
        description: "Canceled before running",
        steps: [
          { action: "goto", target: `${base}/` },
          { action: "expect_title", value: "Fixture Shop" },
        ],
        expectedResult: "Title contains Fixture Shop",
        testType: "functional",
        priority: "low",
      },
    ];
    const outcome = await executeWebCases(
      {
        kind: "executeWeb",
        runId: "run-2",
        testId: "test-1",
        testName: "Fixture",
        baseUrl: base,
        environment: "staging",
        authType: "none",
        credentials: null,
        scope: scope(),
        testingTypes: ["functional"],
        cases,
        artifactKey: "execute-2",
      },
      {
        artifactsDir,
        sink: {
          log: () => undefined,
          markRunning: async () => undefined,
          isCanceled: async () => true,
          saveResult: async (resultId, payload) => {
            saved.push({ resultId, status: payload.status, payload });
          },
        },
      },
    );
    expect(outcome.canceled).toBe(true);
    expect(saved).toHaveLength(1);
    expect(saved[0].status).toBe("blocked");
    expect(saved[0].payload.actualResult).toContain("canceled");
  });
});
