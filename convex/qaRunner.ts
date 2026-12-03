import { v } from "convex/values";
import { mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { redactSecrets } from "./lib/webCrypto";
import { resolveWebAuth } from "./lib/webAuth";
import { webEvidence } from "./lib/webValidators";
import {
  qaStepPhase,
  qaVerificationResult,
  qaVerdict,
  qaFindingSeverity,
} from "./lib/qaValidators";
import { computeCoverage, computeMetrics } from "./qa";
import { resolveAgentConfig } from "./lib/providerConfig";

const now = () => Date.now();

function assertRunner(token: string | undefined) {
  const expected = process.env.RUNNER_TOKEN;
  if (expected && token !== expected) {
    throw new Error("Unauthorized runner: RUNNER_TOKEN mismatch");
  }
}

const assertionValidator = v.object({
  kind: v.string(),
  expected: v.string(),
  requirement: v.string(),
  ref: v.optional(v.string()),
  met: v.boolean(),
  detail: v.string(),
});

const agentGoalValidator = v.object({
  goalId: v.string(),
  title: v.string(),
  description: v.string(),
  preconditions: v.optional(v.string()),
  expectedOutcome: v.string(),
  verification: v.array(v.string()),
  relatedPages: v.array(v.string()),
  category: v.string(),
  priority: v.string(),
});

export async function claimQaJob(ctx: MutationCtx) {
  const queued = await ctx.db
    .query("qaExecutions")
    .withIndex("by_status_requested", (q) => q.eq("status", "queued"))
    .order("asc")
    .first();
  if (!queued) return null;

  const test = await ctx.db.get(queued.testId);
  if (!test) {
    await ctx.db.patch(queued._id, {
      status: "error",
      finishedAt: now(),
      error: "Application not found",
    });
    return null;
  }

  const goals = [];
  for (const goalId of queued.goalIds) {
    const goal = await ctx.db.get(goalId);
    if (!goal || goal.status !== "approved") continue;
    goals.push({
      goalId: goal._id,
      title: goal.title,
      description: goal.description,
      preconditions: goal.preconditions,
      expectedOutcome: goal.expectedOutcome,
      verification: goal.verification,
      relatedPages: goal.relatedPages,
      category: goal.category,
      priority: goal.priority,
    });
  }
  if (goals.length === 0) {
    await ctx.db.patch(queued._id, {
      status: "error",
      finishedAt: now(),
      error: "No approved goals remain in this execution.",
    });
    return null;
  }

  const pages = await ctx.db
    .query("graphPages")
    .withIndex("by_test", (q) => q.eq("testId", queued.testId))
    .collect();
  const journeys = await ctx.db
    .query("graphJourneys")
    .withIndex("by_test", (q) => q.eq("testId", queued.testId))
    .collect();

  const settings = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.eq("key", "app"))
    .first();
  const config = resolveAgentConfig(settings, queued.model);
  const { apiKey, baseUrl, model } = config;

  const ts = now();
  await ctx.db.patch(queued._id, {
    status: "running",
    startedAt: ts,
    agentMode: apiKey ? "ai" : "heuristic",
    model: apiKey ? model : undefined,
  });
  const auth = await resolveWebAuth(ctx, test);

  return {
    kind: "runQaAgent" as const,
    executionId: queued._id,
    testId: test._id,
    testName: test.name,
    baseUrl: test.url,
    environment: test.environment,
    authType: auth.authType,
    credentials: auth.credentials,
    loginUrl: test.loginUrl,
    loginSelector: test.loginSelector,
    authInstructions: test.authInstructions,
    scope: test.scope,
    testingTypes: test.testingTypes,
    artifactKey: `qa-${test._id}-exec-${queued._id}`,
    agentMode: apiKey ? ("ai" as const) : ("heuristic" as const),
    llm: apiKey ? { apiKey, baseUrl, model } : null,
    goals,
    pages: pages
      .filter((page) => !page.stale)
      .map((page) => ({
        path: page.path,
        url: page.url,
        title: page.title,
        pageType: page.pageType,
        summary: page.summary,
        headings: page.headings.slice(0, 6),
        elements: page.elements.slice(0, 30).map((element) => ({
          ref: element.ref,
          role: element.role,
          name: element.name,
          href: element.href,
        })),
      })),
    journeys: journeys
      .filter((journey) => !journey.stale)
      .map((journey) => ({
        key: journey.key,
        name: journey.name,
        steps: journey.steps,
        expectedOutcome: journey.expectedOutcome,
      })),
  };
}

export const isQaExecutionCanceled = mutation({
  args: { token: v.optional(v.string()), executionId: v.id("qaExecutions") },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const execution = await ctx.db.get(args.executionId);
    return execution?.cancelRequested ?? true;
  },
});

export const markGoalRunning = mutation({
  args: {
    token: v.optional(v.string()),
    executionId: v.id("qaExecutions"),
    goalId: v.id("qaGoals"),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const result = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const row = result.find((item) => item.goalId === args.goalId);
    if (!row) return null;
    await ctx.db.patch(row._id, { status: "running", startedAt: now() });
    return row._id;
  },
});

export const recordStep = mutation({
  args: {
    token: v.optional(v.string()),
    executionId: v.id("qaExecutions"),
    goalId: v.id("qaGoals"),
    index: v.number(),
    phase: qaStepPhase,
    observation: v.optional(v.string()),
    action: v.optional(v.string()),
    target: v.optional(v.string()),
    value: v.optional(v.string()),
    result: v.optional(v.string()),
    url: v.optional(v.string()),
    screenshot: v.optional(v.string()),
    reasoning: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const execution = await ctx.db.get(args.executionId);
    if (!execution) return null;
    const test = await ctx.db.get(execution.testId);
    const secret = test ? (await resolveWebAuth(ctx, test)).credentials : null;
    const clean = (value: string | undefined, limit = 1200) =>
      value === undefined ? undefined : redactSecrets(value, secret).slice(0, limit);
    await ctx.db.insert("qaSteps", {
      executionId: args.executionId,
      goalId: args.goalId,
      index: args.index,
      phase: args.phase,
      observation: clean(args.observation, 2000),
      action: args.action,
      target: clean(args.target, 300),
      value: args.value ? "[redacted input]" : undefined,
      result: clean(args.result),
      url: args.url,
      screenshot: args.screenshot,
      reasoning: clean(args.reasoning, 1500),
      ts: now(),
    });
    return null;
  },
});

export const saveGoalResult = mutation({
  args: {
    token: v.optional(v.string()),
    executionId: v.id("qaExecutions"),
    goalId: v.id("qaGoals"),
    verdict: qaVerdict,
    reasoning: v.string(),
    confidence: v.number(),
    actualOutcome: v.string(),
    verification: v.array(qaVerificationResult),
    assertions: v.array(assertionValidator),
    steps: v.number(),
    evidence: v.array(webEvidence),
    consoleErrors: v.array(v.string()),
    networkFailures: v.array(v.string()),
    durationMs: v.number(),
    defect: v.optional(
      v.object({
        title: v.string(),
        description: v.string(),
        severity: qaFindingSeverity,
        expected: v.string(),
        actual: v.string(),
        stepsToReproduce: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const execution = await ctx.db.get(args.executionId);
    if (!execution) return null;
    const test = await ctx.db.get(execution.testId);
    if (!test) return null;
    const secret = (await resolveWebAuth(ctx, test)).credentials;
    const clean = (value: string, limit = 4000) =>
      redactSecrets(value, secret).slice(0, limit);

    const rows = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const row = rows.find((item) => item.goalId === args.goalId);
    if (!row) return null;

    const goal = await ctx.db.get(args.goalId);
    const finishedAt = now();
    const defectCode =
      args.verdict === "bugs_found"
        ? `QA-${args.executionId.slice(-6).toUpperCase()}-${args.goalId.slice(-4).toUpperCase()}`
        : undefined;

    await ctx.db.patch(row._id, {
      status: "completed",
      verdict: args.verdict,
      reasoning: clean(args.reasoning, 6000),
      confidence: Math.max(0, Math.min(1, args.confidence)),
      actualOutcome: clean(args.actualOutcome, 4000),
      verification: args.verification.map((item) => ({
        requirement: clean(item.requirement, 500),
        met: item.met,
        detail: clean(item.detail, 800),
      })),
      assertions: args.assertions.map((item) => ({
        ...item,
        expected: clean(item.expected, 500),
        requirement: clean(item.requirement, 500),
        detail: clean(item.detail, 800),
      })),
      steps: args.steps,
      evidence: args.evidence,
      consoleErrors: args.consoleErrors
        .map((line) => clean(line, 600))
        .slice(0, 30),
      networkFailures: args.networkFailures
        .map((line) => clean(line, 600))
        .slice(0, 30),
      finishedAt,
      durationMs: Math.max(0, Math.round(args.durationMs)),
      defectCode,
    });

    if (goal) {
      await ctx.db.patch(goal._id, {
        lastExecutionId: args.executionId,
        lastVerdict: args.verdict,
        lastRunAt: finishedAt,
        updatedAt: finishedAt,
      });
    }

    if (args.defect && goal) {
      const existing = await ctx.db
        .query("qaDefects")
        .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
        .collect();
      const current = existing.find((item) => item.goalId === args.goalId);
      const payload = {
        testId: execution.testId,
        projectId: execution.projectId,
        executionId: args.executionId,
        goalId: args.goalId,
        resultId: row._id,
        code: defectCode ?? `QA-${args.goalId.slice(-4).toUpperCase()}`,
        title: clean(args.defect.title, 200),
        description: clean(args.defect.description, 4000),
        severity: args.defect.severity,
        status: "potential" as const,
        expected: clean(args.defect.expected, 1500),
        actual: clean(args.defect.actual, 1500),
        stepsToReproduce: args.defect.stepsToReproduce
          .map((step) => clean(step, 400))
          .slice(0, 20),
        evidence: args.evidence,
        updatedAt: finishedAt,
      };
      if (current) await ctx.db.patch(current._id, payload);
      else
        await ctx.db.insert("qaDefects", {
          ...payload,
          createdAt: finishedAt,
        });
    }

    const completed = rows.filter(
      (item) => item._id !== row._id && item.status === "completed",
    ).length;
    await ctx.db.patch(args.executionId, {
      progress: { completed: completed + 1, total: execution.goalIds.length },
    });

    await ctx.db.insert("webAudit", {
      testId: execution.testId,
      action: "goal.result",
      actor: "runner",
      toStatus: args.verdict,
      note: `${goal?.title ?? "Goal"} → ${args.verdict}`,
      createdAt: finishedAt,
    });
    return null;
  },
});

export const finishQaExecution = mutation({
  args: {
    token: v.optional(v.string()),
    executionId: v.id("qaExecutions"),
    status: v.union(
      v.literal("completed"),
      v.literal("aborted"),
      v.literal("error"),
    ),
    durationMs: v.number(),
    summary: v.string(),
    error: v.optional(v.string()),
    artifactDir: v.optional(v.string()),
    verdict: v.optional(qaVerdict),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const execution = await ctx.db.get(args.executionId);
    if (!execution) return null;
    const test = await ctx.db.get(execution.testId);
    const secret = test ? (await resolveWebAuth(ctx, test)).credentials : null;
    const clean = (value: string, limit = 4000) =>
      redactSecrets(value, secret).slice(0, limit);

    const results = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const finishedAt = now();

    if (args.status === "aborted" || args.status === "error") {
      for (const result of results) {
        if (result.status === "completed") continue;
        await ctx.db.patch(result._id, {
          status: "completed",
          verdict: args.status === "aborted" ? "not_run" : "blocked",
          reasoning: clean(
            args.status === "aborted"
              ? "Execution was canceled before this goal finished."
              : `Execution engine error: ${args.error ?? "unknown error"}`,
            1500,
          ),
          actualOutcome:
            args.status === "aborted"
              ? "Not run. Execution canceled."
              : "Not run. Execution engine failed.",
          finishedAt,
        });
      }
    }

    const finalResults = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const verdicts = finalResults.map((result) => result.verdict);
    const verdict =
      args.verdict ??
      (verdicts.includes("bugs_found")
        ? ("bugs_found" as const)
        : verdicts.includes("blocked")
          ? ("blocked" as const)
          : verdicts.includes("cannot_verify")
            ? ("cannot_verify" as const)
            : verdicts.includes("partially_verified")
              ? ("partially_verified" as const)
              : verdicts.length > 0 && verdicts.every((item) => item === "fully_verified")
                ? ("fully_verified" as const)
                : ("not_run" as const));

    await ctx.db.patch(args.executionId, {
      status: args.status,
      verdict,
      finishedAt,
      durationMs: Math.max(0, Math.round(args.durationMs)),
      summary: clean(args.summary, 2000),
      error: args.error ? clean(args.error, 2000) : undefined,
      artifactDir: args.artifactDir,
      progress: { completed: finalResults.length, total: execution.goalIds.length },
    });

    await ctx.db.insert("webAudit", {
      testId: execution.testId,
      action: "execution.finished",
      actor: "runner",
      toStatus: verdict,
      note: clean(args.summary, 500),
      createdAt: finishedAt,
    });

    if (test) {
      await ctx.db.patch(test._id, {
        lastRunStatus: args.status,
        lastRunAt: finishedAt,
        updatedAt: finishedAt,
      });
    }

    return {
      verdict,
      coverage: await computeCoverage(ctx, execution.testId),
      metrics: await computeMetrics(ctx, execution.testId),
    };
  },
});
