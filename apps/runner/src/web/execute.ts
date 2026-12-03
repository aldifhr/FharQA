import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import type {
  WebCaseInput,
  WebCredentials,
  WebEvidence,
  WebStep,
} from "../types";
import {
  createWebContext,
  isAllowedUrl,
  performLogin,
  resolveUrl,
  scrubCredentials,
  type WebAuthJob,
} from "./auth";

export interface ExecuteWebJob extends WebAuthJob {
  kind: "executeWeb";
  runId: string;
  testId: string;
  testName: string;
  artifactKey: string;
  cases: WebCaseInput[];
}

export interface WebResultPayload {
  status: "passed" | "failed" | "blocked" | "skipped" | "needs_review";
  actualResult: string;
  durationMs: number;
  evidence: WebEvidence[];
  consoleErrors: string[];
  networkFailures: string[];
  logs: string[];
  verification?: {
    performed: boolean;
    passed: boolean;
    detail: string;
  };
}

export interface ExecutionSink {
  log: (line: string) => void;
  markRunning: (resultId: string) => Promise<void>;
  saveResult: (resultId: string, payload: WebResultPayload) => Promise<void>;
  isCanceled: () => Promise<boolean>;
}

function resolveValue(
  value: string | undefined,
  credentials: WebCredentials | null,
  baseUrl: string,
): string {
  if (value === undefined) return "";
  return value
    .replaceAll("{{credentials.username}}", credentials?.username ?? "")
    .replaceAll("{{credentials.password}}", credentials?.password ?? "")
    .replaceAll("{{baseUrl}}", baseUrl);
}

function stepLabel(step: WebStep): string {
  if (step.description) return step.description;
  if (step.action === "fill") {
    return `Fill ${step.target ?? "field"} (value hidden)`;
  }
  return `${step.action}${step.target ? ` ${step.target}` : ""}${
    step.action === "expect_url" || step.action === "expect_title"
      ? ` ${step.value ?? ""}`
      : ""
  }`;
}

function shortError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/\s+/g, " ").slice(0, 800);
  }
  return String(error).slice(0, 800);
}

async function runCase(
  context: BrowserContext,
  job: ExecuteWebJob,
  testCase: WebCaseInput,
  sink: ExecutionSink,
  artifactsDir: string,
): Promise<WebResultPayload> {
  const started = Date.now();
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const networkFailures: string[] = [];
  const logs: string[] = [];
  let lastStatus: number | undefined;
  let verificationPerformed = false;
  let verificationPassed = true;
  const verificationDetails: string[] = [];
  let actionFailure: string | undefined;
  let verificationFailure: string | undefined;

  const onConsole = (message: {
    type: () => string;
    text: () => string;
  }) => {
    if (message.type() === "error" && consoleErrors.length < 30) {
      consoleErrors.push(message.text().slice(0, 1000));
    }
  };
  const onFailed = (request: {
    url: () => string;
    failure: () => { errorText?: string } | null;
  }) => {
    if (networkFailures.length < 30) {
      networkFailures.push(
        `${request.url()} ${request.failure()?.errorText ?? "failed"}`.slice(
          0,
          1000,
        ),
      );
    }
  };
  const onResponse = (response: { status: () => number; url: () => string }) => {
    const status = response.status();
    if (status >= 500 && networkFailures.length < 30) {
      networkFailures.push(`${response.url()} HTTP ${status}`.slice(0, 1000));
    }
  };
  page.on("console", onConsole as never);
  page.on("requestfailed", onFailed as never);
  page.on("response", onResponse as never);

  try {
    for (let index = 0; index < testCase.steps.length; index += 1) {
      const step = testCase.steps[index];
      logs.push(`[step ${index + 1}] ${stepLabel(step)}`);
      if (await sink.isCanceled()) {
        return {
          status: "blocked",
          actualResult: "Execution was canceled by a human before verification completed.",
          durationMs: Date.now() - started,
          evidence: [],
          consoleErrors,
          networkFailures,
          logs,
          verification: {
            performed: verificationPerformed,
            passed: false,
            detail: "Canceled before all verification steps ran.",
          },
        };
      }

      try {
        if (step.action === "goto") {
          const target = resolveUrl(
            resolveValue(step.target ?? job.baseUrl, job.credentials, job.baseUrl),
            job.baseUrl,
          );
          if (!isAllowedUrl(target, job.scope)) {
            actionFailure = `Blocked navigation outside the allowed domain: ${target}`;
            break;
          }
          const response = await page.goto(target, {
            waitUntil: "domcontentloaded",
            timeout: Math.min(job.scope.sessionTimeoutSec * 1000, 45_000),
          });
          lastStatus = response?.status();
          await page
            .waitForLoadState("networkidle", { timeout: 4000 })
            .catch(() => undefined);
          logs.push(`  → ${lastStatus ?? "no status"} ${page.url()}`);
          continue;
        }

        if (step.action === "fill") {
          if (!step.target) throw new Error("fill step has no selector");
          const value = resolveValue(step.value, job.credentials, job.baseUrl);
          await page.locator(step.target).first().fill(value);
          logs.push("  → value entered (hidden)");
          continue;
        }

        if (step.action === "click") {
          if (!step.target) throw new Error("click step has no selector");
          await page.locator(step.target).first().click();
          await page
            .waitForLoadState("domcontentloaded", { timeout: 5000 })
            .catch(() => undefined);
          continue;
        }

        if (step.action === "press") {
          if (!step.target) throw new Error("press step has no selector");
          await page
            .locator(step.target)
            .first()
            .press(resolveValue(step.value, job.credentials, job.baseUrl) || "Enter");
          continue;
        }

        if (step.action === "select") {
          if (!step.target) throw new Error("select step has no selector");
          await page
            .locator(step.target)
            .first()
            .selectOption(resolveValue(step.value, job.credentials, job.baseUrl));
          continue;
        }

        if (step.action === "wait") {
          if (step.target) {
            await page.locator(step.target).first().waitFor({ state: "visible" });
          } else {
            const ms = Math.min(
              Number(resolveValue(step.value, job.credentials, job.baseUrl)) || 500,
              10_000,
            );
            await page.waitForTimeout(ms);
          }
          continue;
        }

        if (step.action === "expect_visible") {
          if (!step.target) throw new Error("expect_visible needs a selector");
          verificationPerformed = true;
          await page
            .locator(step.target)
            .first()
            .waitFor({ state: "visible", timeout: 8000 });
          verificationDetails.push(
            `visible: ${step.target}${step.expected ? ` (${step.expected})` : ""}`,
          );
          continue;
        }

        if (step.action === "expect_not_visible") {
          if (!step.target) throw new Error("expect_not_visible needs a selector");
          verificationPerformed = true;
          await page
            .locator(step.target)
            .first()
            .waitFor({ state: "hidden", timeout: 8000 });
          verificationDetails.push(`hidden: ${step.target}`);
          continue;
        }

        if (step.action === "expect_text") {
          const value = resolveValue(step.value, job.credentials, job.baseUrl);
          if (!value) throw new Error("expect_text needs a text value");
          verificationPerformed = true;
          const locator = step.target
            ? page.locator(step.target).filter({ hasText: value }).first()
            : page.getByText(value, { exact: false }).first();
          await locator.waitFor({ state: "visible", timeout: 8000 });
          verificationDetails.push(`text visible: "${value}"`);
          continue;
        }

        if (step.action === "expect_url") {
          const value = resolveValue(step.value, job.credentials, job.baseUrl);
          verificationPerformed = true;
          if (!value || !page.url().includes(value)) {
            throw new Error(
              `expected URL to include "${value}" but browser is at ${page.url()}`,
            );
          }
          verificationDetails.push(`url contains: "${value}"`);
          continue;
        }

        if (step.action === "expect_title") {
          const value = resolveValue(step.value, job.credentials, job.baseUrl);
          verificationPerformed = true;
          const title = await page.title();
          if (!value || !title.toLowerCase().includes(value.toLowerCase())) {
            throw new Error(
              `expected title to include "${value}" but found "${title}"`,
            );
          }
          verificationDetails.push(`title contains: "${value}"`);
          continue;
        }

        if (step.action === "expect_attribute") {
          if (!step.target || !step.value) {
            throw new Error("expect_attribute needs a selector and attribute name");
          }
          verificationPerformed = true;
          const attribute = await page
            .locator(step.target)
            .first()
            .getAttribute(step.value);
          if (attribute === null) {
            throw new Error(
              `expected attribute "${step.value}" on ${step.target} but it was not present`,
            );
          }
          verificationDetails.push(`attribute ${step.value} present on ${step.target}`);
          continue;
        }

        if (step.action === "expect_status") {
          const expected = Number(
            resolveValue(step.value, job.credentials, job.baseUrl),
          );
          verificationPerformed = true;
          if (!lastStatus || (Number.isFinite(expected) && lastStatus !== expected)) {
            throw new Error(
              `expected HTTP ${step.value} but last navigation returned ${lastStatus ?? "no status"}`,
            );
          }
          verificationDetails.push(`HTTP status: ${lastStatus}`);
          continue;
        }

        actionFailure = `Unknown step action: ${String(step.action)}`;
        break;
      } catch (error) {
        const message = shortError(error);
        const isVerification = step.action.startsWith("expect_");
        if (isVerification) {
          verificationPerformed = true;
          verificationPassed = false;
          verificationFailure = `Step ${index + 1} (${step.action}) failed: ${message}`;
          verificationDetails.push(`FAILED ${step.action}: ${message}`);
          break;
        }
        actionFailure = `Step ${index + 1} (${step.action}) could not execute: ${message}`;
        break;
      }
    }

    let screenshotPath: string | undefined;
    try {
      await scrubCredentials(page, job.credentials);
      const relative = `${job.artifactKey}/screenshots/${testCase.code}.png`;
      await page.screenshot({
        path: path.join(artifactsDir, relative),
        fullPage: true,
      });
      screenshotPath = relative;
    } catch {
      screenshotPath = undefined;
    }

    const evidence: WebEvidence[] = screenshotPath
      ? [
          {
            kind: "screenshot",
            path: screenshotPath,
            label: `${testCase.code} final state`,
          },
        ]
      : [];

    const finalPage = `${await page.title().catch(() => "")} (${page.url()})`;
    if (actionFailure) {
      return {
        status: "blocked",
        actualResult: `Blocked before explicit verification could complete. ${actionFailure}`,
        durationMs: Date.now() - started,
        evidence,
        consoleErrors,
        networkFailures,
        logs,
        verification: {
          performed: verificationPerformed,
          passed: false,
          detail: actionFailure,
        },
      };
    }

    if (!verificationPerformed) {
      return {
        status: "blocked",
        actualResult:
          "No explicit verification step was executed. The case cannot be marked as passed based only on completed actions.",
        durationMs: Date.now() - started,
        evidence,
        consoleErrors,
        networkFailures,
        logs,
        verification: {
          performed: false,
          passed: false,
          detail: "No expect_* verification step was present.",
        },
      };
    }

    if (!verificationPassed) {
      return {
        status: "failed",
        actualResult: `${verificationFailure ?? "Verification failed."} Final page: ${finalPage}`,
        durationMs: Date.now() - started,
        evidence,
        consoleErrors,
        networkFailures,
        logs,
        verification: {
          performed: true,
          passed: false,
          detail: verificationDetails.join("; ").slice(0, 2000),
        },
      };
    }

    return {
      status: "passed",
      actualResult: `Explicit browser verification passed: ${verificationDetails
        .join("; ")
        .slice(0, 1800)}. Final page: ${finalPage}`,
      durationMs: Date.now() - started,
      evidence,
      consoleErrors,
      networkFailures,
      logs,
      verification: {
        performed: true,
        passed: true,
        detail: verificationDetails.join("; ").slice(0, 2000),
      },
    };
  } finally {
    page.off("console", onConsole as never);
    page.off("requestfailed", onFailed as never);
    page.off("response", onResponse as never);
    await page.close().catch(() => undefined);
  }
}

export async function executeWebCases(
  job: ExecuteWebJob,
  options: { artifactsDir: string; sink: ExecutionSink },
): Promise<{ canceled: boolean; results: Array<{ code: string; status: string }> }> {
  await mkdir(path.join(options.artifactsDir, job.artifactKey, "screenshots"), {
    recursive: true,
  });
  const browser = await chromium.launch({ headless: true });
  const context = await createWebContext(browser, job);
  let canceled = false;
  const summary: Array<{ code: string; status: string }> = [];

  try {
    let authBlocked: string | undefined;
    if (job.authType !== "none") {
      const login = await performLogin(context, job, options.sink.log);
      await login.page.close().catch(() => undefined);
      if (!login.succeeded) {
        authBlocked =
          login.limitation ??
          "Authentication did not succeed, so authenticated execution is blocked.";
        options.sink.log(`[auth] ${authBlocked}`);
      } else {
        options.sink.log("[auth] session established for execution.");
      }
    }

    for (const testCase of job.cases) {
      if (await options.sink.isCanceled()) {
        canceled = true;
        break;
      }
      await options.sink.markRunning(testCase.resultId);
      if (authBlocked) {
        await options.sink.saveResult(testCase.resultId, {
          status: "blocked",
          actualResult: `Blocked by authentication: ${authBlocked}`,
          durationMs: 0,
          evidence: [],
          consoleErrors: [],
          networkFailures: [],
          logs: ["No browser steps were executed because authentication did not succeed."],
          verification: {
            performed: false,
            passed: false,
            detail: "Authentication prerequisite failed.",
          },
        });
        summary.push({ code: testCase.code, status: "blocked" });
        options.sink.log(`${testCase.code} blocked: authentication failed`);
        continue;
      }

      options.sink.log(`Executing ${testCase.code}: ${testCase.scenario}`);
      try {
        const payload = await runCase(
          context,
          job,
          testCase,
          options.sink,
          options.artifactsDir,
        );
        await options.sink.saveResult(testCase.resultId, payload);
        summary.push({ code: testCase.code, status: payload.status });
        options.sink.log(
          `${testCase.code} ${payload.status} · ${(payload.durationMs / 1000).toFixed(1)}s`,
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        await options.sink.saveResult(testCase.resultId, {
          status: "blocked",
          actualResult: `Execution engine error: ${message.slice(0, 1500)}`,
          durationMs: 0,
          evidence: [],
          consoleErrors: [],
          networkFailures: [],
          logs: [message.slice(0, 2000)],
          verification: {
            performed: false,
            passed: false,
            detail: "Engine error before verification.",
          },
        });
        summary.push({ code: testCase.code, status: "blocked" });
        options.sink.log(`${testCase.code} blocked: ${message}`);
      }
    }

    if (canceled) {
      for (const testCase of job.cases) {
        if (summary.some((item) => item.code === testCase.code)) continue;
        await options.sink.saveResult(testCase.resultId, {
          status: "blocked",
          actualResult: "Execution was canceled by a human before this case ran.",
          durationMs: 0,
          evidence: [],
          consoleErrors: [],
          networkFailures: [],
          logs: [],
          verification: {
            performed: false,
            passed: false,
            detail: "Canceled by human.",
          },
        });
        summary.push({ code: testCase.code, status: "blocked" });
      }
    }

    return { canceled, results: summary };
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
}
