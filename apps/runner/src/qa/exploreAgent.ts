import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { ClaimedJob, WebEvidence } from "../types";
import {
  createWebContext,
  performLogin,
  type WebStorageState,
} from "../web/auth";
import {
  callLlm,
  extractJson,
  locate,
  observe,
  type ElementDescriptor,
  type PageObservation,
} from "./agent";

type ExploreJob = Extract<ClaimedJob, { kind: "exploreQa" }>;

export interface ExploreSink {
  log: (line: string) => void;
  agent: (input: {
    key: string;
    name: string;
    area: string;
    focus: string;
    status: "queued" | "running" | "completed" | "error";
    summary?: string;
    error?: string;
    steps?: number;
    cases?: number;
    issues?: number;
    bugs?: number;
    startedAt?: number;
    finishedAt?: number;
    durationMs?: number;
  }) => Promise<void>;
  event: (event: {
    agentKey?: string;
    kind: string;
    message: string;
    detail?: string;
    createdAt: number;
  }) => Promise<void>;
  finding: (finding: {
    agentKey?: string;
    title: string;
    description: string;
    severity: "critical" | "high" | "medium" | "low";
    stepsToReproduce: string[];
    expectedResult: string;
    actualResult: string;
    path?: string;
    evidence: WebEvidence[];
  }) => Promise<void>;
}

interface Area {
  key: string;
  name: string;
  area: string;
  focus: string;
  maxSteps: number;
}

interface CaseReport {
  title: string;
  status: "verified" | "issue";
  steps: string[];
  expected: string;
  actual: string;
}

interface FindingReport {
  title: string;
  severity: "critical" | "high" | "medium" | "low";
  description: string;
  steps: string[];
  expected: string;
  actual: string;
}

interface PlannedAction {
  kind: "goto" | "click" | "fill" | "press" | "select" | "finish";
  ref?: string;
  url?: string;
  value?: string;
  summary?: string;
  cases?: CaseReport[];
  findings?: FindingReport[];
}

/** Actions that cannot be undone or that end a session for every investigator. */
const BLOCKED =
  /\b(?:logout|log out|sign out|reset app state|reset|place order|finish|pay|purchase|delete|remove|publish|send|submit order|confirm order|transfer|deactivate|unsubscribe)\b/i;

const AREAS: Area[] = [
  {
    key: "catalog",
    name: "catalog",
    area: "Product browsing",
    focus:
      "product listings, sorting, filters, product detail pages, add-to-cart controls, and content accuracy",
    maxSteps: 14,
  },
  {
    key: "checkout",
    name: "checkout",
    area: "Cart and checkout",
    focus:
      "cart contents, quantities, remove controls, checkout form validation, order overview, totals and taxes",
    maxSteps: 16,
  },
  {
    key: "navigation",
    name: "navigation",
    area: "Menu and session",
    focus:
      "header menu, sidebar links, footer links, deep links, refresh and back-button state, session protection",
    maxSteps: 12,
  },
];

const SYSTEM_PROMPT = `You are an investigator agent doing exploratory testing of one area of a web application.
You control a real Chromium browser through JSON actions. You never see screenshots; you see the page accessibility tree.

Reply with ONE JSON object. Never prose.
Action shapes:
{"thought":"short reasoning","action":{"kind":"goto","url":"https://..."}}
{"thought":"short reasoning","action":{"kind":"click","ref":"e12"}}
{"thought":"short reasoning","action":{"kind":"fill","ref":"e13","value":"..."}}
{"thought":"short reasoning","action":{"kind":"press","ref":"e13","value":"Enter"}}
{"thought":"short reasoning","action":{"kind":"select","ref":"e14","value":"Option text"}}
{"thought":"short reasoning","action":{"kind":"finish"},"summary":"what you covered","cases":[...],"findings":[...]}

Rules:
- Use only refs from the latest observation. Never invent refs or URLs.
- Work breadth first: open menus, follow links, try every list and form in your area before going deep.
- You may fill forms with test data (First Name QA, Last Name Explorer, Zip 12345, email qa.explore@example.com), but never submit passwords or payment data.
- Irreversible actions (Finish, Place order, Pay, Delete, Remove item, Logout, Reset) are rejected by the harness. Do not plan them.
- Before finishing, verify what you claim. A case is "verified" only if you saw the expected result on the page. Use "issue" when the page really contradicts the expectation.
- A finding is a confirmed bug with reproduction steps, expected and actual result. Do not report style opinions or unverified guesses. Severity is critical|high|medium|low.
- Record 3-8 cases in every finish. Each case is one check you actually performed, with its steps and what you observed.
- Finish no later than the action limit. Do not end with an empty report.

Finish example:
{"thought":"covered catalog","action":{"kind":"finish"},"summary":"Checked 6 products, sorting and detail pages.","cases":[{"title":"Sort by price changes product order","status":"verified","steps":["Open inventory","Select Price (low to high)"],"expected":"Cheapest product first","actual":"Sauce Labs Onesie listed first"}],"findings":[{"title":"...","severity":"medium","description":"...","steps":["..."],"expected":"...","actual":"..."}]}`;

const REPORT_PROMPT = `You write the final report for one investigator agent after exploratory testing.
You saw the accessibility tree of every page, not screenshots. Return one JSON object only:
{"summary":"2-4 sentences about what you covered","cases":[{"title":"...","status":"verified"|"issue","steps":["..."],"expected":"...","actual":"..."}],"findings":[{"title":"...","severity":"critical"|"high"|"medium"|"low","description":"...","steps":["..."],"expected":"...","actual":"..."}]}
Only mark a case "verified" when the observed page matched the expectation. Use "issue" when it contradicted it. Report 3-8 cases. Findings are confirmed bugs with reproduction steps; use an empty array when there are none.`;

function compact(observation: PageObservation): string {
  const elements = observation.elements
    .slice(0, 70)
    .map((element) => `${element.ref} ${element.role} "${element.name.slice(0, 80)}"${element.disabled ? " (disabled)" : ""}`)
    .join("\n");
  return [
    `URL: ${observation.url}`,
    `Title: ${observation.title}`,
    observation.headings.length > 0
      ? `Headings: ${observation.headings.slice(0, 6).join(" | ")}`
      : "",
    observation.dialogs.length > 0
      ? `Dialogs: ${observation.dialogs.join(" | ")}`
      : "",
    `Text:\n${observation.text.slice(0, 1400)}`,
    `Elements:\n${elements}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function descriptorFor(
  observation: PageObservation,
  ref: string | undefined,
): ElementDescriptor | undefined {
  return ref
    ? observation.elements.find((element) => element.ref === ref)
    : undefined;
}

function stepLabel(action: PlannedAction, observation: PageObservation): string {
  if (action.kind === "goto") return `Open ${action.url ?? ""}`;
  if (action.kind === "finish") return "Finish";
  const name = descriptorFor(observation, action.ref)?.name ?? action.ref ?? "";
  if (action.kind === "click") return `Click ${JSON.stringify(name)}`;
  if (action.kind === "fill") return `Type into ${JSON.stringify(name)}`;
  if (action.kind === "select") return `Select ${JSON.stringify(action.value)} in ${JSON.stringify(name)}`;
  return `Press ${action.value ?? ""} on ${JSON.stringify(name)}`;
}

async function runInvestigator(
  browser: Browser,
  job: ExploreJob,
  area: Area,
  startUrl: string,
  storageState: WebStorageState | undefined,
  artifactsDir: string,
  sink: ExploreSink,
): Promise<void> {
  const startedAt = Date.now();
  await sink.agent({
    key: area.key,
    name: area.name,
    area: area.area,
    focus: area.focus,
    status: "running",
    startedAt,
    steps: 0,
    cases: 0,
    issues: 0,
    bugs: 0,
  });
  await sink.event({
    agentKey: area.key,
    kind: "agent",
    message: `Investigator agent exploring ${area.area.toLowerCase()}`,
    detail: area.focus,
    createdAt: Date.now(),
  });

  let context: BrowserContext | undefined;
  let steps = 0;
  const performed: string[] = [];
  let cases = 0;
  let issues = 0;
  let bugs = 0;
  let finished = false;
  let error: string | undefined;
  let summary: string | undefined;

  try {
    context = await createWebContext(browser, job, storageState);
    let page = await context.newPage();
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => undefined));

    const go = async (url: string) => {
      await page
        .goto(url, {
          waitUntil: "domcontentloaded",
          timeout: Math.min(job.scope.sessionTimeoutSec * 1000, 45_000),
        })
        .catch(() => undefined);
      await page.waitForTimeout(400);
    };
    await go(startUrl);

    const messages: Array<{ role: "system" | "user"; content: string }> = [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `Area: ${area.area}\nFocus: ${area.focus}\nStart URL: ${startUrl}\nYou have at most ${area.maxSteps} actions. Begin by observing the page and acting.`,
      },
    ];

    let observation = await observe(page);
    let invalid = 0;

    const applyReport = async (action: PlannedAction) => {
      finished = true;
      summary = action.summary?.trim() || `${area.area} explored.`;
      for (const item of action.cases ?? []) {
        if (!item?.title) continue;
        cases += 1;
        if (item.status === "issue") issues += 1;
      }
      for (const finding of action.findings ?? []) {
        if (!finding?.title || !finding.description) continue;
        try {
          const shot = `finding-${area.key}-${bugs + 1}.png`;
          await page
            .screenshot({
              path: path.join(artifactsDir, "findings", shot),
              fullPage: true,
            })
            .catch(() => undefined);
          await sink.finding({
            agentKey: area.key,
            title: finding.title,
            description: finding.description,
            severity: finding.severity ?? "medium",
            stepsToReproduce: finding.steps ?? [],
            expectedResult: finding.expected ?? "",
            actualResult: finding.actual ?? "",
            path: new URL(page.url()).pathname,
            evidence: [
              {
                kind: "screenshot",
                path: `${job.artifactKey}/findings/${shot}`,
                label: finding.title,
              },
            ],
          });
          bugs += 1;
          await sink.event({
            agentKey: area.key,
            kind: "finding",
            message: `Reported ${finding.severity ?? "medium"} finding: ${finding.title}`,
            detail: finding.description,
            createdAt: Date.now(),
          });
        } catch (caught) {
          sink.log(
            `[explore] could not save finding "${finding.title}": ${
              caught instanceof Error ? caught.message : String(caught)
            }`,
          );
        }
      }
      await sink.event({
        agentKey: area.key,
        kind: "report",
        message: `Finished ${area.name}`,
        detail: summary,
        createdAt: Date.now(),
      });
    };

    while (!finished && steps < area.maxSteps) {
      messages.push({ role: "user", content: compact(observation) });
      let raw: string;
      try {
        raw = await callLlm(job.llm, messages, 1600);
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
        break;
      }
      let parsed: { thought?: string; action?: PlannedAction };
      try {
        parsed = extractJson(raw) as { thought?: string; action?: PlannedAction };
      } catch {
        invalid += 1;
        messages.push({
          role: "user",
          content: "Your reply was not valid JSON. Reply with one JSON object only.",
        });
        if (invalid >= 2) {
          error = "The investigator did not return valid JSON.";
          break;
        }
        continue;
      }
      invalid = 0;
      const action = parsed.action;
      if (!action || typeof action.kind !== "string") {
        messages.push({
          role: "user",
          content: "Missing action object. Reply with one valid action JSON.",
        });
        continue;
      }
      messages.push({
        role: "user",
        content: `Previous action executed: ${stepLabel(action, observation)}.`,
      });

      if (action.kind === "finish") {
        await applyReport(action);
        break;
      }

      if (BLOCKED.test(stepLabel(action, observation))) {
        messages.push({
          role: "user",
          content:
            "That action is blocked because it is irreversible or ends the session. Choose a different action.",
        });
        continue;
      }

      steps += 1;
      const label = stepLabel(action, observation);
      const before = page.url();
      try {
        if (action.kind === "goto" && action.url) {
          const url = new URL(action.url, page.url()).toString();
          if (!url.startsWith("http")) throw new Error("Invalid URL");
          await go(url);
        } else {
          const resolved = await locate(page, observation, action.ref);
          if (!resolved) throw new Error(`Element ${action.ref ?? ""} not found`);
          if (action.kind === "click") {
            await resolved.locator.click({ timeout: 5000 });
          } else if (action.kind === "fill") {
            await resolved.locator.fill(action.value ?? "", { timeout: 5000 });
          } else if (action.kind === "select") {
            await resolved.locator.selectOption(
              action.value ? { label: action.value } : { index: 1 },
            );
          } else if (action.kind === "press") {
            await resolved.locator.press(action.value ?? "Enter");
          }
          await page
            .waitForLoadState("domcontentloaded", { timeout: 5000 })
            .catch(() => undefined);
          await page.waitForTimeout(500);
        }

        // A click may open a popup; adopt it so the next observation is live.
        const fresh = context.pages().filter((candidate) => candidate !== page);
        if (fresh.length > 0) {
          const popup = fresh[fresh.length - 1];
          await page.close().catch(() => undefined);
          page = popup;
          await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => undefined);
        }
        observation = await observe(page);
        performed.push(`${label} -> ${page.url()}`);
        await sink.event({
          agentKey: area.key,
          kind: "step",
          message: label,
          detail:
            page.url() !== before
              ? `Now at ${page.url()}`
              : `On ${page.url()}`,
          createdAt: Date.now(),
        });
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        messages.push({
          role: "user",
          content: `Action failed: ${message.slice(0, 200)}. Observe again and try a different action.`,
        });
        observation = await observe(page).catch(() => observation);
        await sink.event({
          agentKey: area.key,
          kind: "step",
          message: `${label} failed`,
          detail: message.slice(0, 300),
          createdAt: Date.now(),
        });
      }
    }

    if (!finished && !error) {
      // Investigators tend to keep acting until the budget is gone. Ask for the
      // report explicitly so verified cases and findings are not lost.
      messages.push({
        role: "user",
        content:
          "Action limit reached. Do not act further. Reply with the finish JSON now: summary, cases (status verified|issue with steps, expected, actual) and findings.",
      });
      try {
        const raw = await callLlm(job.llm, messages, 2400);
        const parsed = extractJson(raw) as { action?: PlannedAction };
        if (parsed.action?.kind === "finish") {
          await applyReport(parsed.action);
        }
      } catch {
        // The run still keeps the steps it performed.
      }
    }
    if (cases === 0 && performed.length > 0) {
      // The model finished without recording checks. Ask once more with a
      // report-only prompt so the counters reflect what was actually covered.
      try {
        const raw = await callLlm(
          job.llm,
          [
            { role: "system", content: REPORT_PROMPT },
            {
              role: "user",
              content: [
                `Area: ${area.area}`,
                `Focus: ${area.focus}`,
                `Steps performed:\n${performed.join("\n")}`,
                `Last page:\n${compact(await observe(page))}`,
              ].join("\n\n"),
            },
          ],
          2400,
        );
        const report = extractJson(raw) as {
          summary?: string;
          cases?: CaseReport[];
          findings?: FindingReport[];
        };
        await applyReport({
          kind: "finish",
          summary: report.summary,
          cases: report.cases,
          findings: report.findings,
        });
      } catch {
        // Keep the coverage that was already recorded.
      }
    }
    if (!finished) {
      summary = `${area.area} explored; no final report was produced.`;
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    await context?.close().catch(() => undefined);
    await sink.agent({
      key: area.key,
      name: area.name,
      area: area.area,
      focus: area.focus,
      status: error ? "error" : "completed",
      summary,
      error,
      steps,
      cases,
      issues,
      bugs,
      startedAt,
      finishedAt: Date.now(),
      durationMs: Date.now() - startedAt,
    });
  }
}

export async function runExploreAgent(
  job: ExploreJob,
  options: {
    artifactsDir: string;
    sink: ExploreSink;
  },
): Promise<{ error?: string; summary: string; agents: number; bugs: number }> {
  const dir = path.join(options.artifactsDir, job.artifactKey);
  await mkdir(path.join(dir, "findings"), { recursive: true });
  const sink = options.sink;

  const browser = await chromium.launch({ headless: true });
  let report = { error: undefined as string | undefined, summary: "", agents: 0, bugs: 0 };
  try {
    let storageState: WebStorageState | undefined;
    let startUrl = job.baseUrl;

    if (job.authType !== "none") {
      const bootstrap = await createWebContext(browser, job);
      try {
        const login = await performLogin(bootstrap, job, sink.log);
        if (!login.succeeded) {
          throw new Error(
            login.limitation ??
              "Authentication failed, so exploratory testing cannot start.",
          );
        }
        startUrl = login.page.url() || job.baseUrl;
        await login.page.close().catch(() => undefined);
        storageState = await bootstrap.storageState();
      } finally {
        await bootstrap.close().catch(() => undefined);
      }
    }

    await sink.event({
      kind: "run",
      message: `Exploratory run started with ${AREAS.length} investigators`,
      detail: `Target ${startUrl}`,
      createdAt: Date.now(),
    });

    const results: Array<string | undefined> = new Array(AREAS.length);
    let next = 0;
    const workers = new Array(Math.min(3, AREAS.length)).fill(null).map(async () => {
      while (next < AREAS.length) {
        const index = next;
        next += 1;
        const area = AREAS[index];
        try {
          await runInvestigator(
            browser,
            job,
            area,
            startUrl,
            storageState,
            dir,
            sink,
          );
          results[index] = undefined;
        } catch (caught) {
          results[index] = caught instanceof Error ? caught.message : String(caught);
        }
      }
    });
    await Promise.all(workers);

    const failed = results.filter(Boolean);
    report = {
      agents: AREAS.length,
      bugs: 0,
      summary: failed.length
        ? `${AREAS.length - failed.length}/${AREAS.length} investigators finished; ${failed.length} failed.`
        : `${AREAS.length} investigators finished exploratory testing.`,
      error: failed.length === AREAS.length ? failed[0] : undefined,
    };
    return report;
  } catch (caught) {
    report.summary = "Exploratory testing failed.";
    report.error = caught instanceof Error ? caught.message : String(caught);
    return report;
  } finally {
    await browser.close().catch(() => undefined);
  }
}
