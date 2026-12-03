import { Context, Effect, Layer } from "effect";
import { ConvexClient } from "convex/browser";
import { z } from "zod";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { AppConfig } from "./config";
import { RunnerError } from "./types";
import type {
  ClaimedJob,
  DetectedCli,
  LogLine,
  RunKind,
  WebEvidence,
  WebPageObservation,
} from "./types";

interface ConvexServiceShape {
  heartbeat(input: {
    version: string;
    artifactsUrl: string;
    host: string;
    pid: number;
    clis: DetectedCli[];
  }): Effect.Effect<void, RunnerError>;
  claimNext(): Effect.Effect<ClaimedJob | null, RunnerError>;
  appendLogs(
    runId: string,
    kind: RunKind,
    lines: LogLine[],
  ): Effect.Effect<void, RunnerError>;
  updateWebExploration(input: {
    explorationId: string;
    pages: WebPageObservation[];
    progress: { explored: number; queued: number; total: number };
    limitations: string[];
    authRequired: boolean;
    loginSucceeded?: boolean;
    sitemapUsed: boolean;
  }): Effect.Effect<void, RunnerError>;
  finishWebExploration(input: {
    explorationId: string;
    status: "completed" | "error" | "canceled";
    durationMs: number;
    error?: string;
    artifactDir?: string;
  }): Effect.Effect<void, RunnerError>;
  markWebResultRunning(resultId: string): Effect.Effect<void, RunnerError>;
  saveWebResult(
    resultId: string,
    payload: {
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
    },
  ): Effect.Effect<void, RunnerError>;
  finishWebRun(input: {
    runId: string;
    status: "completed" | "aborted" | "error";
    durationMs: number;
    error?: string;
  }): Effect.Effect<void, RunnerError>;
  isWebRunCanceled(runId: string): Effect.Effect<boolean, RunnerError>;
  isQaCanceled(executionId: string): Effect.Effect<boolean, RunnerError>;
  markQaGoalRunning(executionId: string, goalId: string): Effect.Effect<void, RunnerError>;
  recordQaStep(
    executionId: string,
    step: {
      goalId: string;
      index: number;
      phase: "observe" | "plan" | "act" | "verify" | "finish";
      observation?: string;
      action?: string;
      target?: string;
      value?: string;
      result?: string;
      url?: string;
      screenshot?: string;
      reasoning?: string;
    },
  ): Effect.Effect<void, RunnerError>;
  saveQaGoalResult(
    executionId: string,
    payload: {
      goalId: string;
      verdict:
        | "fully_verified"
        | "partially_verified"
        | "bugs_found"
        | "blocked"
        | "cannot_verify"
        | "not_run";
      reasoning: string;
      confidence: number;
      actualOutcome: string;
      verification: Array<{ requirement: string; met: boolean; detail: string }>;
      assertions: Array<{
        kind: string;
        expected: string;
        requirement: string;
        ref?: string;
        met: boolean;
        detail: string;
      }>;
      steps: number;
      evidence: WebEvidence[];
      consoleErrors: string[];
      networkFailures: string[];
      durationMs: number;
      defect?: {
        title: string;
        description: string;
        severity: "critical" | "high" | "medium" | "low";
        expected: string;
        actual: string;
        stepsToReproduce: string[];
      };
    },
  ): Effect.Effect<void, RunnerError>;
  finishQaExecution(input: {
    executionId: string;
    status: "completed" | "aborted" | "error";
    durationMs: number;
    summary: string;
    error?: string;
    artifactDir?: string;
  }): Effect.Effect<void, RunnerError>;
  reportExploreAgent(input: {
    runId: string;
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
  }): Effect.Effect<void, RunnerError>;
  appendExploreEvents(
    runId: string,
    events: Array<{
      agentKey?: string;
      kind: string;
      message: string;
      detail?: string;
      createdAt: number;
    }>,
  ): Effect.Effect<void, RunnerError>;
  saveExploreFinding(
    runId: string,
    finding: {
      agentKey?: string;
      title: string;
      description: string;
      severity: "critical" | "high" | "medium" | "low";
      stepsToReproduce: string[];
      expectedResult: string;
      actualResult: string;
      path?: string;
      evidence: WebEvidence[];
    },
  ): Effect.Effect<void, RunnerError>;
  finishExploreRun(input: {
    runId: string;
    status: "completed" | "error";
    durationMs: number;
    summary?: string;
    error?: string;
  }): Effect.Effect<void, RunnerError>;
  close(): void;
}

export class ConvexService extends Context.Tag("ConvexService")<
  ConvexService,
  ConvexServiceShape
>() {}

function toRunnerError(error: unknown): RunnerError {
  return new RunnerError({
    message: error instanceof Error ? error.message : String(error),
    cause: error,
  });
}

const webScopeSchema = z.object({
  mode: z.enum(["full", "specific_pages", "sitemap", "url_list"]),
  maxPages: z.number(),
  maxDepth: z.number(),
  allowedDomain: z.string(),
  exclusions: z.array(z.string()),
  sessionTimeoutSec: z.number(),
  viewportWidth: z.number(),
  viewportHeight: z.number(),
  urls: z.array(z.string()),
  sitemapUrl: z.string().optional(),
});

const webCredentialsSchema = z
  .object({
    username: z.string().optional(),
    password: z.string().optional(),
    basicUsername: z.string().optional(),
    basicPassword: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
  })
  .nullable();

const webStepSchema = z.object({
  action: z.enum([
    "goto",
    "fill",
    "click",
    "press",
    "select",
    "wait",
    "expect_visible",
    "expect_not_visible",
    "expect_text",
    "expect_url",
    "expect_title",
    "expect_attribute",
    "expect_status",
  ]),
  target: z.string().optional(),
  value: z.string().optional(),
  expected: z.string().optional(),
  description: z.string().optional(),
});

const webAuthFields = {
  authType: z.enum(["none", "username_password", "basic", "custom"]),
  credentials: webCredentialsSchema,
  loginUrl: z.string().optional(),
  loginSelector: z.string().optional(),
  authInstructions: z.string().optional(),
  scope: webScopeSchema,
  testingTypes: z.array(z.string()),
  artifactKey: z.string(),
};

const claimedJobSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("exploreWeb"),
    explorationId: z.string(),
    testId: z.string(),
    testName: z.string(),
    baseUrl: z.string(),
    environment: z.string(),
    ...webAuthFields,
  }),
  z.object({
    kind: z.literal("executeWeb"),
    runId: z.string(),
    testId: z.string(),
    testName: z.string(),
    baseUrl: z.string(),
    environment: z.string(),
    ...webAuthFields,
    cases: z.array(
      z.object({
        resultId: z.string(),
        caseId: z.string(),
        code: z.string(),
        scenario: z.string(),
        description: z.string(),
        preconditions: z.string().optional(),
        steps: z.array(webStepSchema),
        testData: z.string().optional(),
        expectedResult: z.string(),
        testType: z.string(),
        priority: z.string(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("runQaAgent"),
    executionId: z.string(),
    testId: z.string(),
    testName: z.string(),
    baseUrl: z.string(),
    environment: z.string(),
    ...webAuthFields,
    agentMode: z.enum(["ai", "heuristic"]),
    llm: z
      .object({
        apiKey: z.string(),
        baseUrl: z.string(),
        model: z.string(),
      })
      .nullable(),
    goals: z.array(
      z.object({
        goalId: z.string(),
        title: z.string(),
        description: z.string(),
        preconditions: z.string().optional(),
        expectedOutcome: z.string(),
        verification: z.array(z.string()),
        relatedPages: z.array(z.string()),
        category: z.string(),
        priority: z.string(),
      }),
    ),
    pages: z.array(
      z.object({
        path: z.string(),
        url: z.string(),
        title: z.string(),
        pageType: z.string(),
        summary: z.string(),
        headings: z.array(z.string()),
        elements: z.array(
          z.object({
            ref: z.string(),
            role: z.string(),
            name: z.string(),
            href: z.string().optional(),
          }),
        ),
      }),
    ),
    journeys: z.array(
      z.object({
        key: z.string(),
        name: z.string(),
        steps: z.array(
          z.object({
            path: z.string(),
            action: z.string(),
            expected: z.string(),
          }),
        ),
        expectedOutcome: z.string(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("exploreQa"),
    runId: z.string(),
    testId: z.string(),
    testName: z.string(),
    baseUrl: z.string(),
    environment: z.string(),
    authType: z.enum(["none", "username_password", "basic", "custom"]),
    credentials: webCredentialsSchema,
    loginUrl: z.string().optional(),
    loginSelector: z.string().optional(),
    authInstructions: z.string().optional(),
    scope: webScopeSchema,
    artifactKey: z.string(),
    llm: z
      .object({
        apiKey: z.string(),
        baseUrl: z.string(),
        model: z.string(),
      })
      .nullable(),
  }),
]);

export const ConvexServiceLive = Layer.effect(
  ConvexService,
  Effect.gen(function* () {
    const config = yield* AppConfig;
    const client = new ConvexClient(config.convexUrl);

    const call = <A>(run: () => Promise<A>) =>
      Effect.tryPromise({ try: run, catch: toRunnerError });

    return {
      heartbeat: (input) =>
        call(async () => {
          await client.mutation(api.runner.heartbeat, {
            token: config.token,
            version: input.version,
            artifactsUrl: input.artifactsUrl,
            host: input.host,
            pid: input.pid,
            clis: input.clis,
          });
        }),

      claimNext: () =>
        call(async () => {
          const job = await client.mutation(api.runner.claimNext, {
            token: config.token,
          });
          if (job === null) return null;
          const parsed = claimedJobSchema.safeParse(job);
          if (!parsed.success) {
            throw new Error(
              `Unexpected job payload: ${z.prettifyError(parsed.error)}`,
            );
          }
          return parsed.data as ClaimedJob;
        }),

      appendLogs: (runId, kind, lines) =>
        call(async () => {
          if (lines.length === 0) return;
          await client.mutation(api.runner.appendLogs, {
            token: config.token,
            runId,
            kind,
            lines,
          });
        }),

      updateWebExploration: (input) =>
        call(async () => {
          await client.mutation(api.webRuns.updateExplorationProgress, {
            token: config.token,
            explorationId: input.explorationId as Id<"webExplorations">,
            pages: input.pages,
            progress: input.progress,
            limitations: input.limitations,
            authRequired: input.authRequired,
            loginSucceeded: input.loginSucceeded,
            sitemapUsed: input.sitemapUsed,
          });
        }),

      finishWebExploration: (input) =>
        call(async () => {
          await client.mutation(api.webRuns.finishExploration, {
            token: config.token,
            explorationId: input.explorationId as Id<"webExplorations">,
            status: input.status,
            durationMs: input.durationMs,
            error: input.error,
            artifactDir: input.artifactDir,
          });
        }),

      markWebResultRunning: (resultId) =>
        call(async () => {
          await client.mutation(api.webRuns.markResultRunning, {
            token: config.token,
            resultId: resultId as Id<"webResults">,
          });
        }),

      saveWebResult: (resultId, payload) =>
        call(async () => {
          await client.mutation(api.webRuns.saveResult, {
            token: config.token,
            resultId: resultId as Id<"webResults">,
            status: payload.status,
            actualResult: payload.actualResult,
            durationMs: payload.durationMs,
            evidence: payload.evidence,
            consoleErrors: payload.consoleErrors,
            networkFailures: payload.networkFailures,
            logs: payload.logs,
            verification: payload.verification,
          });
        }),

      finishWebRun: (input) =>
        call(async () => {
          await client.mutation(api.webRuns.finishRun, {
            token: config.token,
            runId: input.runId as Id<"webRuns">,
            status: input.status,
            durationMs: input.durationMs,
            error: input.error,
          });
        }),

      isWebRunCanceled: (runId) =>
        call(async () => {
          return await client.mutation(api.webRuns.isCanceled, {
            token: config.token,
            runId: runId as Id<"webRuns">,
          });
        }),

      isQaCanceled: (executionId) =>
        call(async () => {
          return await client.mutation(api.qaRunner.isQaExecutionCanceled, {
            token: config.token,
            executionId: executionId as Id<"qaExecutions">,
          });
        }),

      markQaGoalRunning: (executionId, goalId) =>
        call(async () => {
          await client.mutation(api.qaRunner.markGoalRunning, {
            token: config.token,
            executionId: executionId as Id<"qaExecutions">,
            goalId: goalId as Id<"qaGoals">,
          });
        }),

      recordQaStep: (executionId, step) =>
        call(async () => {
          await client.mutation(api.qaRunner.recordStep, {
            token: config.token,
            executionId: executionId as Id<"qaExecutions">,
            goalId: step.goalId as Id<"qaGoals">,
            index: step.index,
            phase: step.phase,
            observation: step.observation,
            action: step.action,
            target: step.target,
            value: step.value,
            result: step.result,
            url: step.url,
            screenshot: step.screenshot,
            reasoning: step.reasoning,
          });
        }),

      saveQaGoalResult: (executionId, payload) =>
        call(async () => {
          await client.mutation(api.qaRunner.saveGoalResult, {
            token: config.token,
            executionId: executionId as Id<"qaExecutions">,
            goalId: payload.goalId as Id<"qaGoals">,
            verdict: payload.verdict,
            reasoning: payload.reasoning,
            confidence: payload.confidence,
            actualOutcome: payload.actualOutcome,
            verification: payload.verification,
            assertions: payload.assertions,
            steps: payload.steps,
            evidence: payload.evidence,
            consoleErrors: payload.consoleErrors,
            networkFailures: payload.networkFailures,
            durationMs: payload.durationMs,
            defect: payload.defect,
          });
        }),

      finishQaExecution: (input) =>
        call(async () => {
          await client.mutation(api.qaRunner.finishQaExecution, {
            token: config.token,
            executionId: input.executionId as Id<"qaExecutions">,
            status: input.status,
            durationMs: input.durationMs,
            summary: input.summary,
            error: input.error,
            artifactDir: input.artifactDir,
          });
        }),

      reportExploreAgent: (input) =>
        call(async () => {
          await client.mutation(api.qaExplore.reportAgent, {
            token: config.token,
            runId: input.runId as Id<"qaExploreRuns">,
            key: input.key,
            name: input.name,
            area: input.area,
            focus: input.focus,
            status: input.status,
            summary: input.summary,
            error: input.error,
            steps: input.steps,
            cases: input.cases,
            issues: input.issues,
            bugs: input.bugs,
            startedAt: input.startedAt,
            finishedAt: input.finishedAt,
            durationMs: input.durationMs,
          });
        }),

      appendExploreEvents: (runId, events) =>
        call(async () => {
          if (events.length === 0) return;
          await client.mutation(api.qaExplore.appendEvents, {
            token: config.token,
            runId: runId as Id<"qaExploreRuns">,
            events,
          });
        }),

      saveExploreFinding: (runId, finding) =>
        call(async () => {
          await client.mutation(api.qaExplore.saveFinding, {
            token: config.token,
            runId: runId as Id<"qaExploreRuns">,
            agentKey: finding.agentKey,
            title: finding.title,
            description: finding.description,
            severity: finding.severity,
            stepsToReproduce: finding.stepsToReproduce,
            expectedResult: finding.expectedResult,
            actualResult: finding.actualResult,
            path: finding.path,
            evidence: finding.evidence,
          });
        }),

      finishExploreRun: (input) =>
        call(async () => {
          await client.mutation(api.qaExplore.finishRun, {
            token: config.token,
            runId: input.runId as Id<"qaExploreRuns">,
            status: input.status,
            durationMs: input.durationMs,
            summary: input.summary,
            error: input.error,
          });
        }),

      close: () => client.close(),
    };
  }),
);
