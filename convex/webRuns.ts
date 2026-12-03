import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  webDefectStatus,
  webEvidence,
  webResultStatus,
  webSeverity,
} from "./lib/webValidators";
import { redactSecrets } from "./lib/webCrypto";
import { resolveWebAuth } from "./lib/webAuth";
import { emptyTotals, totalsForRun } from "./webTests";
import { upsertKnowledge } from "./lib/knowledge";

const now = () => Date.now();

function assertRunner(token: string | undefined) {
  const expected = process.env.RUNNER_TOKEN;
  if (expected && token !== expected) {
    throw new Error("Unauthorized runner: RUNNER_TOKEN mismatch");
  }
}

async function nextDefectCode(ctx: MutationCtx, testId: Id<"webTests">) {
  const defects = await ctx.db
    .query("webDefects")
    .withIndex("by_test", (q) => q.eq("testId", testId))
    .collect();
  const next = defects.reduce((max, item) => {
    const match = /^DEF-(\d+)$/.exec(item.code);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `DEF-${String(next + 1).padStart(3, "0")}`;
}

export const startExploration = mutation({
  args: { testId: v.id("webTests"), requestedBy: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Website test not found");
    const active = await ctx.db
      .query("webExplorations")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    if (
      active.some(
        (item) => item.status === "queued" || item.status === "running",
      )
    ) {
      throw new Error("An exploration is already queued or running for this test.");
    }
    const activeRun = await ctx.db
      .query("webRuns")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    if (activeRun.some((item) => item.status === "queued" || item.status === "running")) {
      throw new Error("Stop or finish the active test run before exploring again.");
    }
    const ts = now();
    const id = await ctx.db.insert("webExplorations", {
      testId: args.testId,
      projectId: test.projectId,
      status: "queued",
      pages: [],
      limitations: [],
      progress: { explored: 0, queued: 0, total: test.scope.maxPages },
      authRequired: test.authType !== "none",
      sitemapUsed: test.scope.mode === "sitemap",
      requestedAt: ts,
    });
    await ctx.db.patch(args.testId, { updatedAt: ts });
    await ctx.db.insert("webAudit", {
      testId: args.testId,
      action: "exploration.queued",
      actor: args.requestedBy?.trim() || "system",
      note: `Exploration queued (${test.scope.mode}, max ${test.scope.maxPages} pages).`,
      createdAt: ts,
    });
    return id;
  },
});

export async function createRunForCases(
  ctx: MutationCtx,
  input: {
    testId: Id<"webTests">;
    caseIds?: Id<"webCases">[];
    requestedBy?: string;
    retryOf?: Id<"webRuns">;
    explorationId?: Id<"webExplorations">;
  },
) {
  const test = await ctx.db.get(input.testId);
  if (!test) throw new Error("Website test not found");

  const allCases = await ctx.db
    .query("webCases")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  const wanted = input.caseIds ? new Set(input.caseIds) : null;
  const cases = allCases.filter((item) =>
    wanted
      ? wanted.has(item._id) && item.approvalStatus === "approved"
      : item.approvalStatus === "approved",
  );
  if (cases.length === 0) {
    throw new Error("Approve at least one test case before starting execution.");
  }

  const exploration =
    (input.explorationId ? await ctx.db.get(input.explorationId) : null) ??
    (await ctx.db
      .query("webExplorations")
      .withIndex("by_test", (q) => q.eq("testId", input.testId))
      .order("desc")
      .first());
  if (!exploration || exploration.status !== "completed") {
    throw new Error("Run a completed exploration before executing test cases.");
  }

  const active = await ctx.db
    .query("webRuns")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  if (active.some((item) => item.status === "queued" || item.status === "running")) {
    throw new Error("A test run is already queued or running.");
  }

  const ts = now();
  const runId = await ctx.db.insert("webRuns", {
    testId: input.testId,
    projectId: test.projectId,
    explorationId: exploration._id,
    status: "queued",
    requestedBy: input.requestedBy?.trim() || undefined,
    requestedAt: ts,
    totals: { ...emptyTotals, total: cases.length, notRun: cases.length },
    progress: { completed: 0, total: cases.length },
    cancelRequested: false,
    ...(input.retryOf ? { retryOf: input.retryOf } : {}),
  });

  for (const item of cases) {
    await ctx.db.insert("webResults", {
      runId,
      testId: input.testId,
      caseId: item._id,
      caseCode: item.code,
      scenario: item.scenario,
      testType: item.testType,
      priority: item.priority,
      status: "pending",
      expectedResult: item.expectedResult,
      evidence: [],
      consoleErrors: [],
      networkFailures: [],
      logs: [],
      source: "browser",
      comments: [],
    });
  }

  await ctx.db.insert("webAudit", {
    testId: input.testId,
    runId,
    action: input.retryOf ? "run.retry" : "run.queued",
    actor: input.requestedBy?.trim() || "system",
    note: `${cases.length} approved case(s) queued for browser execution.`,
    createdAt: ts,
  });
  await ctx.db.patch(input.testId, {
    updatedAt: ts,
    lastRunId: runId,
    lastRunStatus: "queued",
  });
  return runId;
}

export const startRun = mutation({
  args: {
    testId: v.id("webTests"),
    caseIds: v.optional(v.array(v.id("webCases"))),
    requestedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await createRunForCases(ctx, {
      testId: args.testId,
      caseIds: args.caseIds,
      requestedBy: args.requestedBy,
    });
  },
});

export const retryFailed = mutation({
  args: { runId: v.id("webRuns"), requestedBy: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Run not found");
    if (run.status === "queued" || run.status === "running") {
      throw new Error("Wait for the current run to finish before retrying.");
    }
    const results = await ctx.db
      .query("webResults")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    const failed = results
      .filter(
        (item) =>
          item.status === "failed" ||
          item.status === "blocked" ||
          item.status === "needs_review",
      )
      .map((item) => item.caseId);
    if (failed.length === 0) {
      throw new Error("This run has no failed or blocked cases to retry.");
    }
    return await createRunForCases(ctx, {
      testId: run.testId,
      caseIds: failed,
      requestedBy: args.requestedBy,
      retryOf: args.runId,
      explorationId: run.explorationId,
    });
  },
});

export const cancelRun = mutation({
  args: { runId: v.id("webRuns"), actor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Run not found");
    if (run.status === "completed" || run.status === "aborted" || run.status === "error") {
      return null;
    }
    if (run.status === "queued") {
      await ctx.db.patch(args.runId, {
        status: "aborted",
        finishedAt: now(),
        cancelRequested: true,
      });
      const results = await ctx.db
        .query("webResults")
        .withIndex("by_run", (q) => q.eq("runId", args.runId))
        .collect();
      for (const result of results) {
        await ctx.db.patch(result._id, {
          status: "skipped",
          actualResult: "Run canceled before execution.",
        });
      }
      const { totals } = await totalsForRun(ctx, args.runId);
      await ctx.db.patch(args.runId, { totals });
      const test = await ctx.db.get(run.testId);
      if (test) {
        await ctx.db.patch(test._id, {
          lastRunStatus: "aborted",
          updatedAt: now(),
        });
      }
    } else {
      await ctx.db.patch(args.runId, { cancelRequested: true });
    }
    await ctx.db.insert("webAudit", {
      testId: run.testId,
      runId: args.runId,
      action: "run.cancel",
      actor: args.actor?.trim() || "human",
      note: "Cancellation requested.",
      createdAt: now(),
    });
    return null;
  },
});

/** Runner queue claim. Called by convex/runner.ts. */
export async function claimWebJob(ctx: MutationCtx) {
  const nextExploration = await ctx.db
    .query("webExplorations")
    .withIndex("by_status_requested", (q) => q.eq("status", "queued"))
    .order("asc")
    .first();

  const queuedRuns = await ctx.db
    .query("webRuns")
    .withIndex("by_status_requested", (q) => q.eq("status", "queued"))
    .order("asc")
    .first();

  if (!nextExploration && !queuedRuns) return null;

  const pickExploration =
    nextExploration &&
    (!queuedRuns || nextExploration.requestedAt <= queuedRuns.requestedAt);

  if (pickExploration && nextExploration) {
    const test = await ctx.db.get(nextExploration.testId);
    if (!test) {
      await ctx.db.patch(nextExploration._id, {
        status: "error",
        error: "Website test not found",
        finishedAt: now(),
      });
      return null;
    }
    const ts = now();
    await ctx.db.patch(nextExploration._id, {
      status: "running",
      startedAt: ts,
    });
    const auth = await resolveWebAuth(ctx, test);
    return {
      kind: "exploreWeb" as const,
      explorationId: nextExploration._id,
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
      artifactKey: `website-${test._id}-explore-${nextExploration._id}`,
    };
  }

  if (queuedRuns) {
    const test = await ctx.db.get(queuedRuns.testId);
    if (!test) {
      await ctx.db.patch(queuedRuns._id, {
        status: "error",
        error: "Website test not found",
        finishedAt: now(),
      });
      return null;
    }
    const results = await ctx.db
      .query("webResults")
      .withIndex("by_run", (q) => q.eq("runId", queuedRuns._id))
      .collect();
    const cases = [];
    for (const result of results) {
      const testCase = await ctx.db.get(result.caseId);
      if (!testCase) continue;
      cases.push({
        resultId: result._id,
        caseId: testCase._id,
        code: testCase.code,
        scenario: testCase.scenario,
        description: testCase.description,
        preconditions: testCase.preconditions,
        steps: testCase.steps,
        testData: testCase.testData,
        expectedResult: testCase.expectedResult,
        testType: testCase.testType,
        priority: testCase.priority,
      });
    }
    if (cases.length === 0) {
      await ctx.db.patch(queuedRuns._id, {
        status: "error",
        error: "No executable approved cases in this run.",
        finishedAt: now(),
      });
      return null;
    }
    const ts = now();
    await ctx.db.patch(queuedRuns._id, { status: "running", startedAt: ts });
    const testDoc = await ctx.db.get(test._id);
    if (testDoc) {
      await ctx.db.patch(testDoc._id, { lastRunStatus: "running", updatedAt: ts });
    }
    const auth = await resolveWebAuth(ctx, test);
    return {
      kind: "executeWeb" as const,
      runId: queuedRuns._id,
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
      cases,
      artifactKey: `website-${test._id}-run-${queuedRuns._id}`,
    };
  }

  return null;
}

export const isCanceled = mutation({
  args: { token: v.optional(v.string()), runId: v.id("webRuns") },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const run = await ctx.db.get(args.runId);
    return Boolean(run?.cancelRequested);
  },
});

export const markResultRunning = mutation({
  args: { token: v.optional(v.string()), resultId: v.id("webResults") },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const result = await ctx.db.get(args.resultId);
    if (!result) return null;
    await ctx.db.patch(args.resultId, {
      status: "running",
      startedAt: now(),
    });
    return null;
  },
});

export const saveResult = mutation({
  args: {
    token: v.optional(v.string()),
    resultId: v.id("webResults"),
    status: webResultStatus,
    actualResult: v.string(),
    durationMs: v.number(),
    evidence: v.array(webEvidence),
    consoleErrors: v.array(v.string()),
    networkFailures: v.array(v.string()),
    logs: v.array(v.string()),
    verification: v.optional(
      v.object({
        performed: v.boolean(),
        passed: v.boolean(),
        detail: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found");
    const run = await ctx.db.get(result.runId);
    if (!run) throw new Error("Run not found");
    const test = await ctx.db.get(result.testId);
    if (!test) throw new Error("Website test not found");

    const secret = (await resolveWebAuth(ctx, test)).credentials;
    const clean = (value: string, max = 4000) =>
      redactSecrets(value, secret).slice(0, max);

    await ctx.db.patch(args.resultId, {
      status: args.status,
      actualResult: clean(args.actualResult, 12000),
      durationMs: Math.max(0, Math.round(args.durationMs)),
      evidence: args.evidence.slice(0, 20),
      consoleErrors: args.consoleErrors.map((item) => clean(item, 1200)).slice(0, 40),
      networkFailures: args.networkFailures
        .map((item) => clean(item, 1200))
        .slice(0, 40),
      logs: args.logs.map((item) => clean(item, 4000)).slice(0, 200),
      verification: args.verification,
      source: "browser",
      executedAt: now(),
    });

    if (args.status === "failed" || args.status === "blocked") {
      const existing = await ctx.db
        .query("webDefects")
        .withIndex("by_run", (q) => q.eq("runId", result.runId))
        .collect();
      const duplicate = existing.find(
        (item) =>
          item.resultId === args.resultId && item.status !== "rejected",
      );
      if (!duplicate) {
        const testCase = await ctx.db.get(result.caseId);
        const code = await nextDefectCode(ctx, result.testId);
        await ctx.db.insert("webDefects", {
          testId: result.testId,
          projectId: test.projectId,
          runId: result.runId,
          resultId: args.resultId,
          caseId: result.caseId,
          code,
          title: `${result.caseCode}: ${result.scenario}`,
          description: `Potential defect detected by the Playwright verification engine. ${
            args.status === "blocked"
              ? "The verification was inconclusive and needs human review."
              : "The explicit verification condition did not pass."
          }`,
          stepsToReproduce: (testCase?.steps ?? []).map((step, index) =>
            `${index + 1}. ${step.description ?? step.action}${
              step.target ? ` ${step.target}` : ""
            }`,
          ),
          expectedResult: result.expectedResult,
          actualResult: clean(args.actualResult, 4000),
          severity:
            result.priority === "critical"
              ? "critical"
              : result.priority === "high"
                ? "high"
                : "medium",
          priority: result.priority,
          environment: test.environment,
          evidence: args.evidence.slice(0, 10),
          relatedCaseCode: result.caseCode,
          status: "potential",
          source: "ai",
          createdAt: now(),
          updatedAt: now(),
        });
      }
    }

    const { totals, completed } = await totalsForRun(ctx, result.runId);
    await ctx.db.patch(result.runId, {
      totals,
      progress: { completed, total: totals.total },
    });
    return null;
  },
});

export const finishRun = mutation({
  args: {
    token: v.optional(v.string()),
    runId: v.id("webRuns"),
    status: v.union(
      v.literal("completed"),
      v.literal("aborted"),
      v.literal("error"),
    ),
    durationMs: v.number(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Run not found");
    if (run.status === "aborted") return null;
    const { totals } = await totalsForRun(ctx, args.runId);
    const test = await ctx.db.get(run.testId);
    if (test) {
      const executed = totals.passed + totals.failed + totals.blocked + totals.needsReview;
      await ctx.db.patch(test._id, {
        lastRunAt: now(),
        lastRunStatus: args.status,
        lastPassRate: executed > 0 ? totals.passed / executed : 0,
        updatedAt: now(),
      });
    }
    const secret = test ? (await resolveWebAuth(ctx, test)).credentials : null;
    await ctx.db.patch(args.runId, {
      status: args.status,
      finishedAt: now(),
      durationMs: Math.max(0, Math.round(args.durationMs)),
      totals,
      error: args.error ? redactSecrets(args.error, secret).slice(0, 2000) : undefined,
    });
    await ctx.db.insert("webAudit", {
      testId: run.testId,
      runId: args.runId,
      action: "run.finished",
      actor: "runner",
      toStatus: args.status,
      note: `${totals.passed} passed · ${totals.failed} failed · ${totals.blocked} blocked · ${totals.needsReview} needs review`,
      createdAt: now(),
    });
    return null;
  },
});

export const updateExplorationProgress = mutation({
  args: {
    token: v.optional(v.string()),
    explorationId: v.id("webExplorations"),
    pages: v.array(
      v.object({
        url: v.string(),
        title: v.string(),
        status: v.number(),
        depth: v.number(),
        accessible: v.boolean(),
        note: v.optional(v.string()),
        screenshot: v.optional(v.string()),
        headings: v.array(v.string()),
        links: v.array(
          v.object({
            text: v.string(),
            href: v.string(),
            external: v.boolean(),
          }),
        ),
        buttons: v.array(v.string()),
        inputs: v.array(
          v.object({
            label: v.string(),
            type: v.string(),
            name: v.string(),
            required: v.boolean(),
            placeholder: v.optional(v.string()),
          }),
        ),
        forms: v.array(
          v.object({
            action: v.string(),
            method: v.string(),
            fields: v.number(),
            submitLabel: v.optional(v.string()),
          }),
        ),
        consoleErrors: v.number(),
        networkFailures: v.number(),
      }),
    ),
    progress: v.object({
      explored: v.number(),
      queued: v.number(),
      total: v.number(),
    }),
    limitations: v.array(v.string()),
    authRequired: v.boolean(),
    loginSucceeded: v.optional(v.boolean()),
    sitemapUsed: v.boolean(),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const exploration = await ctx.db.get(args.explorationId);
    if (!exploration) throw new Error("Exploration not found");
    const test = await ctx.db.get(exploration.testId);
    const secret = test ? (await resolveWebAuth(ctx, test)).credentials : null;
    await ctx.db.patch(args.explorationId, {
      pages: args.pages.slice(0, 60).map((page) => ({
        ...page,
        note: page.note
          ? redactSecrets(page.note, secret).slice(0, 500)
          : undefined,
      })),
      progress: args.progress,
      limitations: args.limitations
        .map((item) => redactSecrets(item, secret).slice(0, 500))
        .slice(0, 30),
      authRequired: args.authRequired,
      ...(args.loginSucceeded !== undefined
        ? { loginSucceeded: args.loginSucceeded }
        : {}),
      sitemapUsed: args.sitemapUsed,
    });
    return null;
  },
});

export const finishExploration = mutation({
  args: {
    token: v.optional(v.string()),
    explorationId: v.id("webExplorations"),
    status: v.union(
      v.literal("completed"),
      v.literal("error"),
      v.literal("canceled"),
    ),
    durationMs: v.number(),
    error: v.optional(v.string()),
    artifactDir: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const exploration = await ctx.db.get(args.explorationId);
    if (!exploration) throw new Error("Exploration not found");
    const test = await ctx.db.get(exploration.testId);
    const secret = test ? (await resolveWebAuth(ctx, test)).credentials : null;
    await ctx.db.patch(args.explorationId, {
      status: args.status,
      finishedAt: now(),
      durationMs: Math.max(0, Math.round(args.durationMs)),
      error: args.error
        ? redactSecrets(args.error, secret).slice(0, 2000)
        : undefined,
      artifactDir: args.artifactDir,
    });

    let knowledgeNote: string | undefined;
    if (args.status === "completed" && test) {
      const graph = await upsertKnowledge(ctx, {
        testId: exploration.testId,
        projectId: exploration.projectId,
        explorationId: args.explorationId,
        baseUrl: test.url,
        pages: exploration.pages,
      });
      knowledgeNote = `Knowledge graph updated: ${graph.pages} page(s), ${graph.edges} edge(s), ${graph.journeys} journey(s), ${graph.stalePages} stale page(s).`;

      // A re-exploration with credentials replaces the login-only graph. AI
      // goals that point at pages that no longer exist would be planned into
      // cases the agent cannot run, so archive them instead of leaving traps.
      const live = new Set(
        (await ctx.db
          .query("graphPages")
          .withIndex("by_test", (q) => q.eq("testId", exploration.testId))
          .collect())
          .filter((page) => !page.stale)
          .map((page) => page.path),
      );
      const goals = await ctx.db
        .query("qaGoals")
        .withIndex("by_test", (q) => q.eq("testId", exploration.testId))
        .collect();
      let archived = 0;
      for (const goal of goals) {
        if (goal.source !== "ai") continue;
        if (goal.status !== "draft" && goal.status !== "approved") continue;
        if (goal.relatedPages.some((path) => live.has(path))) continue;
        await ctx.db.patch(goal._id, { status: "archived", updatedAt: now() });
        await ctx.db.insert("webAudit", {
          testId: exploration.testId,
          action: "goal.archived",
          actor: "runner",
          note: `${goal.title} (pages no longer observed)`,
          createdAt: now(),
        });
        archived += 1;
      }
      if (archived > 0) {
        knowledgeNote += ` Archived ${archived} AI goal(s) whose pages disappeared.`;
      }
    }

    await ctx.db.insert("webAudit", {
      testId: exploration.testId,
      action: "exploration.finished",
      actor: "runner",
      toStatus: args.status,
      note: knowledgeNote,
      createdAt: now(),
    });
    return null;
  },
});

export const getRun = query({
  args: { runId: v.id("webRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    const test = await ctx.db.get(run.testId);
    const results = await ctx.db
      .query("webResults")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    const audits = await ctx.db
      .query("webAudit")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .order("desc")
      .take(200);
    const defects = await ctx.db
      .query("webDefects")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    return {
      run,
      test: test ? { _id: test._id, name: test.name, url: test.url } : null,
      results: results.sort((a, b) => a.caseCode.localeCompare(b.caseCode)),
      audits,
      defects,
    };
  },
});

export const overrideResult = mutation({
  args: {
    resultId: v.id("webResults"),
    status: webResultStatus,
    actualResult: v.optional(v.string()),
    actor: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found");
    const actor = args.actor.trim();
    if (!actor) throw new Error("A reviewer name is required for manual results.");
    await ctx.db.patch(args.resultId, {
      status: args.status,
      ...(args.actualResult !== undefined
        ? { actualResult: args.actualResult.trim().slice(0, 12000) }
        : {}),
      source: "human",
      confirmedBy: actor,
      confirmedAt: now(),
    });
    const { totals, completed } = await totalsForRun(ctx, result.runId);
    await ctx.db.patch(result.runId, {
      totals,
      progress: { completed, total: totals.total },
    });
    await ctx.db.insert("webAudit", {
      testId: result.testId,
      runId: result.runId,
      resultId: args.resultId,
      action: "result.override",
      actor,
      fromStatus: result.status,
      toStatus: args.status,
      note: args.note?.trim() || args.actualResult?.trim().slice(0, 500),
      createdAt: now(),
    });
    return null;
  },
});

export const addComment = mutation({
  args: { resultId: v.id("webResults"), author: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found");
    const author = args.author.trim();
    const body = args.body.trim();
    if (!author || !body) throw new Error("Comment author and body are required.");
    await ctx.db.patch(args.resultId, {
      comments: [
        ...result.comments,
        { author, body: body.slice(0, 2000), createdAt: now() },
      ].slice(-50),
    });
    await ctx.db.insert("webAudit", {
      testId: result.testId,
      runId: result.runId,
      resultId: args.resultId,
      action: "result.comment",
      actor: author,
      note: body.slice(0, 500),
      createdAt: now(),
    });
    return null;
  },
});

export const addEvidence = mutation({
  args: {
    resultId: v.id("webResults"),
    kind: v.union(v.literal("screenshot"), v.literal("artifact")),
    path: v.string(),
    label: v.string(),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found");
    const path = args.path.trim();
    if (!path) throw new Error("Evidence path is required.");
    if (!/^[a-zA-Z0-9/_\-.]+$/.test(path) || path.includes("..")) {
      throw new Error("Evidence path must be a relative artifact path.");
    }
    await ctx.db.patch(args.resultId, {
      evidence: [
        ...result.evidence,
        {
          kind: args.kind,
          path,
          label: args.label.trim().slice(0, 200) || "Human evidence",
        },
      ].slice(-30),
    });
    await ctx.db.insert("webAudit", {
      testId: result.testId,
      runId: result.runId,
      resultId: args.resultId,
      action: "result.evidence",
      actor: args.actor.trim() || "human",
      note: path,
      createdAt: now(),
    });
    return null;
  },
});

export const listRuns = query({
  args: { testId: v.id("webTests"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("webRuns")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(Math.min(args.limit ?? 20, 100));
  },
});

export const createDefect = mutation({
  args: {
    resultId: v.id("webResults"),
    title: v.string(),
    description: v.string(),
    severity: webSeverity,
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found");
    const run = await ctx.db.get(result.runId);
    if (!run) throw new Error("Run not found");
    const test = await ctx.db.get(result.testId);
    if (!test) throw new Error("Website test not found");
    const testCase = await ctx.db.get(result.caseId);
    const code = await nextDefectCode(ctx, result.testId);
    const ts = now();
    const id = await ctx.db.insert("webDefects", {
      testId: result.testId,
      projectId: test.projectId,
      runId: result.runId,
      resultId: args.resultId,
      caseId: result.caseId,
      code,
      title: args.title.trim().slice(0, 200) || result.scenario,
      description: args.description.trim().slice(0, 4000),
      stepsToReproduce: (testCase?.steps ?? []).map(
        (step, index) =>
          `${index + 1}. ${step.description ?? step.action}${
            step.target ? ` ${step.target}` : ""
          }`,
      ),
      expectedResult: result.expectedResult,
      actualResult: result.actualResult ?? "No browser observation recorded.",
      severity: args.severity,
      priority: result.priority,
      environment: test.environment,
      evidence: result.evidence,
      relatedCaseCode: result.caseCode,
      status: "potential",
      source: "human",
      createdAt: ts,
      updatedAt: ts,
    });
    await ctx.db.insert("webAudit", {
      testId: result.testId,
      runId: result.runId,
      resultId: args.resultId,
      action: "defect.created",
      actor: args.actor.trim() || "human",
      note: code,
      createdAt: ts,
    });
    return id;
  },
});

export const updateDefect = mutation({
  args: {
    defectId: v.id("webDefects"),
    status: v.optional(webDefectStatus),
    severity: v.optional(webSeverity),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const defect = await ctx.db.get(args.defectId);
    if (!defect) throw new Error("Defect not found");
    await ctx.db.patch(args.defectId, {
      ...(args.status !== undefined ? { status: args.status } : {}),
      ...(args.severity !== undefined ? { severity: args.severity } : {}),
      ...(args.title !== undefined ? { title: args.title.trim().slice(0, 200) } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim().slice(0, 4000) }
        : {}),
      reviewedBy: args.actor.trim() || "human",
      reviewedAt: now(),
      updatedAt: now(),
    });
    await ctx.db.insert("webAudit", {
      testId: defect.testId,
      runId: defect.runId,
      action: "defect.review",
      actor: args.actor.trim() || "human",
      fromStatus: defect.status,
      toStatus: args.status ?? defect.status,
      createdAt: now(),
    });
    return null;
  },
});

export const markNeedsReview = mutation({
  args: {
    resultId: v.id("webResults"),
    actor: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const result = await ctx.db.get(args.resultId);
    if (!result) throw new Error("Result not found");
    await ctx.db.patch(args.resultId, {
      status: "needs_review",
      source: "human",
      confirmedBy: args.actor.trim() || "human",
      confirmedAt: now(),
    });
    const { totals, completed } = await totalsForRun(ctx, result.runId);
    await ctx.db.patch(result.runId, {
      totals,
      progress: { completed, total: totals.total },
    });
    await ctx.db.insert("webAudit", {
      testId: result.testId,
      runId: result.runId,
      resultId: args.resultId,
      action: "result.needs_review",
      actor: args.actor.trim() || "human",
      fromStatus: result.status,
      toStatus: "needs_review",
      note: args.note?.trim(),
      createdAt: now(),
    });
    return null;
  },
});

