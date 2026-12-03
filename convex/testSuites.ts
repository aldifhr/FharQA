import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { createRunForCases } from "./webRuns";
import { emptyTotals, totalsForRun } from "./webTests";

const now = () => Date.now();
const MAX_ITEMS = 500;

type SuiteTotals = {
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  notRun: number;
  needsReview: number;
};

type SuiteRunStatus =
  | "queued"
  | "running"
  | "completed"
  | "partial"
  | "error";

function emptySuiteTotals(): SuiteTotals {
  return { ...emptyTotals };
}

function addTotals(target: SuiteTotals, source: SuiteTotals) {
  target.total += source.total;
  target.passed += source.passed;
  target.failed += source.failed;
  target.blocked += source.blocked;
  target.skipped += source.skipped;
  target.notRun += source.notRun;
  target.needsReview += source.needsReview;
}

function summarizeRuns(
  runs: Array<{ status: Doc<"webRuns">["status"]; totals: SuiteTotals }>,
): { status: SuiteRunStatus; totals: SuiteTotals } {
  const totals = emptySuiteTotals();
  const children = runs;
  for (const run of children) addTotals(totals, run.totals);

  if (children.length === 0) {
    return { status: "error", totals };
  }

  const queued = children.filter((run) => run.status === "queued").length;
  const running = children.filter((run) => run.status === "running").length;
  if (running > 0) return { status: "running", totals };
  if (queued > 0) return { status: "queued", totals };

  const failed = children.filter(
    (run) => run.status === "aborted" || run.status === "error",
  ).length;
  if (failed === children.length) return { status: "error", totals };
  if (failed > 0) return { status: "partial", totals };
  return { status: "completed", totals };
}

async function suiteItems(ctx: QueryCtx, suiteId: Id<"testSuites">) {
  const items = await ctx.db
    .query("testSuiteItems")
    .withIndex("by_suite", (q) => q.eq("suiteId", suiteId))
    .order("asc")
    .collect();

  const resolved = await Promise.all(
    items.map(async (item) => {
      const testCase = await ctx.db.get(item.caseId);
      if (!testCase) return null;
      const test = await ctx.db.get(item.testId);
      return {
        itemId: item._id,
        caseId: item.caseId,
        testId: item.testId,
        testName: test?.name ?? "Deleted session",
        testArchived: test?.archived ?? true,
        code: testCase.code,
        scenario: testCase.scenario,
        priority: testCase.priority,
        testType: testCase.testType,
        approvalStatus: testCase.approvalStatus,
      };
    }),
  );

  return resolved.filter(
    (item): item is NonNullable<typeof item> => item !== null,
  );
}

async function suiteRunSummary(
  ctx: QueryCtx,
  suiteRun: Doc<"testSuiteRuns"> | null,
) {
  if (!suiteRun) return null;
  const runs = await Promise.all(
    suiteRun.runIds.map((runId) =>
      ctx.db.get(runId).then(async (run) => {
        if (!run) return null;
        const test = await ctx.db.get(run.testId);
        return {
          runId: run._id,
          testId: run.testId,
          testName: test?.name ?? "Deleted session",
          status: run.status,
          totals: run.totals,
          requestedAt: run.requestedAt,
          finishedAt: run.finishedAt ?? null,
        };
      }),
    ),
  );
  const children = runs.filter(
    (run): run is NonNullable<typeof run> => run !== null,
  );
  const { status, totals } = summarizeRuns(
    children.map((child) => ({
      status: child.status,
      totals: child.totals,
    })),
  );

  return {
    _id: suiteRun._id,
    requestedAt: suiteRun.requestedAt,
    requestedBy: suiteRun.requestedBy ?? null,
    canceledAt: suiteRun.canceledAt ?? null,
    status,
    totals,
    processed: children.length,
    total: suiteRun.runIds.length,
    skipped: suiteRun.skipped,
    children,
  };
}

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const suites = await ctx.db
      .query("testSuites")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(100);

    return await Promise.all(
      suites.map(async (suite) => {
        const items = await suiteItems(ctx, suite._id);
        const latestRun = await ctx.db
          .query("testSuiteRuns")
          .withIndex("by_suite", (q) => q.eq("suiteId", suite._id))
          .order("desc")
          .first();
        const testIds = new Set(items.map((item) => item.testId));
        return {
          _id: suite._id,
          name: suite.name,
          description: suite.description ?? null,
          createdAt: suite.createdAt,
          updatedAt: suite.updatedAt,
          items,
          caseCount: items.length,
          testCount: testIds.size,
          lastRun: await suiteRunSummary(ctx, latestRun),
        };
      }),
    );
  },
});

export const caseOptions = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const tests = await ctx.db
      .query("webTests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(100);

    const sessions = [];
    for (const test of tests) {
      if (test.archived) continue;
      const cases = await ctx.db
        .query("webCases")
        .withIndex("by_test", (q) => q.eq("testId", test._id))
        .collect();
      const approved = cases
        .filter((item) => item.approvalStatus === "approved")
        .sort((a, b) => a.code.localeCompare(b.code));
      const latestExploration = await ctx.db
        .query("webExplorations")
        .withIndex("by_test", (q) => q.eq("testId", test._id))
        .order("desc")
        .first();
      sessions.push({
        _id: test._id,
        name: test.name,
        url: test.url,
        explorationStatus: latestExploration?.status ?? null,
        cases: approved.map((item) => ({
          caseId: item._id,
          code: item.code,
          scenario: item.scenario,
          priority: item.priority,
          testType: item.testType,
        })),
      });
    }
    return sessions;
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");
    const name = args.name.trim();
    if (name.length < 2) {
      throw new Error("Suite name needs at least 2 characters.");
    }
    if (name.length > 80) throw new Error("Suite name is too long.");

    const existing = await ctx.db
      .query("testSuites")
      .withIndex("by_project_name", (q) =>
        q.eq("projectId", args.projectId).eq("name", name),
      )
      .first();
    if (existing) throw new Error(`A test suite named "${name}" already exists.`);

    const ts = now();
    return await ctx.db.insert("testSuites", {
      projectId: args.projectId,
      name,
      description: args.description?.trim().slice(0, 500) || undefined,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const update = mutation({
  args: {
    suiteId: v.id("testSuites"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const suite = await ctx.db.get(args.suiteId);
    if (!suite) throw new Error("Test suite not found");
    const name = args.name?.trim();
    if (name !== undefined && name.length < 2) {
      throw new Error("Suite name needs at least 2 characters.");
    }
    if (name !== undefined && name.length > 80) {
      throw new Error("Suite name is too long.");
    }
    if (name !== undefined && name !== suite.name) {
      const existing = await ctx.db
        .query("testSuites")
        .withIndex("by_project_name", (q) =>
          q.eq("projectId", suite.projectId).eq("name", name),
        )
        .first();
      if (existing && existing._id !== suite._id) {
        throw new Error(`A test suite named "${name}" already exists.`);
      }
    }

    await ctx.db.patch(args.suiteId, {
      ...(name !== undefined ? { name } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim().slice(0, 500) || undefined }
        : {}),
      updatedAt: now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: { suiteId: v.id("testSuites") },
  handler: async (ctx, args) => {
    const suite = await ctx.db.get(args.suiteId);
    if (!suite) return null;

    const items = await ctx.db
      .query("testSuiteItems")
      .withIndex("by_suite", (q) => q.eq("suiteId", args.suiteId))
      .collect();
    for (const item of items) await ctx.db.delete(item._id);

    const runs = await ctx.db
      .query("testSuiteRuns")
      .withIndex("by_suite", (q) => q.eq("suiteId", args.suiteId))
      .collect();
    for (const run of runs) await ctx.db.delete(run._id);

    await ctx.db.delete(args.suiteId);
    return null;
  },
});

export const setCases = mutation({
  args: {
    suiteId: v.id("testSuites"),
    caseIds: v.array(v.id("webCases")),
  },
  handler: async (ctx, args) => {
    const suite = await ctx.db.get(args.suiteId);
    if (!suite) throw new Error("Test suite not found");
    const wanted = Array.from(new Set(args.caseIds));
    if (wanted.length > MAX_ITEMS) {
      throw new Error(`A suite can hold at most ${MAX_ITEMS} test cases.`);
    }

    const existing = await ctx.db
      .query("testSuiteItems")
      .withIndex("by_suite", (q) => q.eq("suiteId", args.suiteId))
      .collect();
    const existingByCase = new Map(
      existing.map((item) => [item.caseId, item]),
    );

    for (const caseId of wanted) {
      if (existingByCase.has(caseId)) continue;
      const testCase = await ctx.db.get(caseId);
      if (!testCase) throw new Error("A selected test case no longer exists.");
      if (testCase.projectId !== suite.projectId) {
        throw new Error("Selected test cases must belong to this project.");
      }
      await ctx.db.insert("testSuiteItems", {
        suiteId: args.suiteId,
        projectId: suite.projectId,
        testId: testCase.testId,
        caseId,
        createdAt: now(),
      });
    }

    const keep = new Set(wanted);
    for (const item of existing) {
      if (!keep.has(item.caseId)) await ctx.db.delete(item._id);
    }

    await ctx.db.patch(args.suiteId, { updatedAt: now() });
    return wanted.length;
  },
});

export const startRun = mutation({
  args: {
    suiteId: v.id("testSuites"),
    requestedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const suite = await ctx.db.get(args.suiteId);
    if (!suite) throw new Error("Test suite not found");

    const items = await runnableItems(ctx, args.suiteId);
    if (items.length === 0) {
      throw new Error("Add at least one approved test case before running this suite.");
    }

    const byTest = new Map<Id<"webTests">, Id<"webCases">[]>();
    for (const item of items) {
      const group = byTest.get(item.testId) ?? [];
      group.push(item.caseId);
      byTest.set(item.testId, group);
    }

    const requestedBy = args.requestedBy?.trim() || undefined;
    const runIds: Id<"webRuns">[] = [];
    const skipped: Array<{
      testId: Id<"webTests">;
      testName: string;
      reason: string;
    }> = [];

    for (const [testId, caseIds] of byTest) {
      try {
        const runId = await createRunForCases(ctx, {
          testId,
          caseIds,
          requestedBy,
        });
        runIds.push(runId);
      } catch (caught) {
        const test = await ctx.db.get(testId);
        skipped.push({
          testId,
          testName: test?.name ?? "Unknown session",
          reason:
            caught instanceof Error ? caught.message : String(caught),
        });
      }
    }

    if (runIds.length === 0) {
      const detail = skipped
        .map((item) => `${item.testName}: ${item.reason}`)
        .join(" | ");
      throw new Error(
        `Could not start any suite runs. ${detail || "No runnable cases."}`,
      );
    }

    return await ctx.db.insert("testSuiteRuns", {
      suiteId: args.suiteId,
      projectId: suite.projectId,
      runIds,
      skipped,
      ...(requestedBy ? { requestedBy } : {}),
      requestedAt: now(),
    });
  },
});

export const cancelRun = mutation({
  args: { suiteRunId: v.id("testSuiteRuns") },
  handler: async (ctx, args) => {
    const suiteRun = await ctx.db.get(args.suiteRunId);
    if (!suiteRun) throw new Error("Suite run not found");
    const ts = now();

    for (const runId of suiteRun.runIds) {
      const run = await ctx.db.get(runId);
      if (!run) continue;
      if (run.status === "queued") {
        await ctx.db.patch(run._id, {
          status: "aborted",
          finishedAt: ts,
          cancelRequested: true,
        });
        const results = await ctx.db
          .query("webResults")
          .withIndex("by_run", (q) => q.eq("runId", run._id))
          .collect();
        for (const result of results) {
          if (result.status !== "pending" && result.status !== "running") continue;
          await ctx.db.patch(result._id, {
            status: "skipped",
            actualResult: "Suite run canceled before execution.",
          });
        }
        const { totals } = await totalsForRun(ctx, run._id);
        await ctx.db.patch(run._id, { totals });
        const test = await ctx.db.get(run.testId);
        if (test) {
          await ctx.db.patch(test._id, {
            lastRunStatus: "aborted",
            updatedAt: ts,
          });
        }
      } else if (run.status === "running") {
        await ctx.db.patch(run._id, { cancelRequested: true });
      }
    }

    await ctx.db.patch(args.suiteRunId, { canceledAt: ts });
    return null;
  },
});

async function runnableItems(
  ctx: MutationCtx,
  suiteId: Id<"testSuites">,
) {
  const items = await ctx.db
    .query("testSuiteItems")
    .withIndex("by_suite", (q) => q.eq("suiteId", suiteId))
    .collect();
  const resolved = [];
  for (const item of items) {
    const testCase = await ctx.db.get(item.caseId);
    if (!testCase || testCase.approvalStatus !== "approved") continue;
    resolved.push({ testId: item.testId, caseId: item.caseId });
  }
  return resolved;
}
