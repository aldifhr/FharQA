import { v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { priority } from "./lib/validators";
import { resolveWebAuth } from "./lib/webAuth";
import {
  qaFindingSeverity,
  qaGoalCategory,
  qaGoalSource,
  qaGoalStatus,
  qaVerdict,
} from "./lib/qaValidators";

const now = () => Date.now();

const VERDICTS = [
  "fully_verified",
  "partially_verified",
  "bugs_found",
  "blocked",
  "cannot_verify",
  "not_run",
] as const;

type GoalRow = {
  _id: Id<"qaGoals">;
  testId: Id<"webTests">;
  projectId: Id<"projects">;
  title: string;
  description: string;
  preconditions?: string;
  expectedOutcome: string;
  verification: string[];
  relatedPages: string[];
  priority: "low" | "medium" | "high" | "critical";
  category:
    | "functional"
    | "positive"
    | "negative"
    | "boundary"
    | "ui"
    | "navigation"
    | "authentication"
    | "form_validation"
    | "regression";
  status: "draft" | "approved" | "rejected" | "archived";
  source: "user" | "ai" | "exploration" | "regression";
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  lastExecutionId?: Id<"qaExecutions">;
  lastVerdict?: (typeof VERDICTS)[number];
  lastRunAt?: number;
};

async function latestResultByGoal(
  ctx: QueryCtx | MutationCtx,
  testId: Id<"webTests">,
) {
  const results = await ctx.db
    .query("qaGoalResults")
    .withIndex("by_test", (q) => q.eq("testId", testId))
    .collect();
  const map = new Map<string, (typeof results)[number]>();
  for (const result of results) {
    if (result.status !== "completed") continue;
    const current = map.get(result.goalId);
    if (!current || (result.finishedAt ?? 0) > (current.finishedAt ?? 0)) {
      map.set(result.goalId, result);
    }
  }
  return map;
}

export async function computeCoverage(
  ctx: QueryCtx | MutationCtx,
  testId: Id<"webTests">,
) {
  const pages = (
    await ctx.db
      .query("graphPages")
      .withIndex("by_test", (q) => q.eq("testId", testId))
      .collect()
  ).filter((page) => !page.stale);
  const journeys = (
    await ctx.db
      .query("graphJourneys")
      .withIndex("by_test", (q) => q.eq("testId", testId))
      .collect()
  ).filter((journey) => !journey.stale);
  const goals = await ctx.db
    .query("qaGoals")
    .withIndex("by_test", (q) => q.eq("testId", testId))
    .collect();
  const results = await latestResultByGoal(ctx, testId);

  const testedGoals = goals.filter((goal) => {
    const result = results.get(goal._id);
    return result && result.verdict !== "not_run";
  });
  const testedPaths = new Set<string>();
  for (const goal of testedGoals) {
    for (const path of goal.relatedPages) testedPaths.add(path);
  }
  const testedPages = pages.filter((page) => testedPaths.has(page.path));
  const untestedPages = pages.filter((page) => !testedPaths.has(page.path));

  const testedJourneys = journeys.filter((journey) =>
    journey.steps.every((step) => testedPaths.has(step.path)),
  );
  const untestedJourneys = journeys.filter(
    (journey) => !testedJourneys.some((item) => item._id === journey._id),
  );

  return {
    pages: pages.length,
    testedPages: testedPages.length,
    untestedPages: untestedPages.map((page) => ({
      path: page.path,
      title: page.title,
      pageType: page.pageType,
    })),
    journeys: journeys.length,
    testedJourneys: testedJourneys.length,
    untestedJourneys: untestedJourneys.map((journey) => ({
      key: journey.key,
      name: journey.name,
      steps: journey.steps.length,
    })),
    goals: goals.length,
    testedGoals: testedGoals.length,
    method: {
      pageRule:
        "A page counts as tested only when it is listed in the related pages of a goal that has a completed result whose verdict is not 'not run'.",
      journeyRule:
        "A journey counts as tested only when every page in its discovered steps is covered by a completed goal result. Partial journeys are reported as untested rather than rounded up.",
      caveat:
        "These are structural coverage counts, not a claim that every behavior on a page was exercised. The denominator is the currently non-stale knowledge graph, not every URL on the internet.",
    },
  };
}

export async function computeMetrics(
  ctx: QueryCtx | MutationCtx,
  testId: Id<"webTests">,
) {
  const goals = await ctx.db
    .query("qaGoals")
    .withIndex("by_test", (q) => q.eq("testId", testId))
    .collect();
  const results = await latestResultByGoal(ctx, testId);
  const byVerdict = Object.fromEntries(VERDICTS.map((verdict) => [verdict, 0])) as Record<
    (typeof VERDICTS)[number],
    number
  >;
  let tested = 0;
  let untested = 0;
  for (const goal of goals) {
    const result = results.get(goal._id);
    if (!result || result.verdict === "not_run") {
      untested += 1;
      byVerdict.not_run += 1;
    } else {
      tested += 1;
      byVerdict[result.verdict] += 1;
    }
  }
  return {
    totalGoals: goals.length,
    approvedGoals: goals.filter((goal) => goal.status === "approved").length,
    draftGoals: goals.filter((goal) => goal.status === "draft").length,
    testedGoals: tested,
    untestedGoals: untested,
    byVerdict,
    openDefects: (
      await ctx.db
        .query("qaDefects")
        .withIndex("by_test", (q) => q.eq("testId", testId))
        .collect()
    ).filter((defect) => defect.status !== "rejected").length,
  };
}

export const graph = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) return null;
    const auth = await resolveWebAuth(ctx, test);
    const pages = (
      await ctx.db
        .query("graphPages")
        .withIndex("by_test", (q) => q.eq("testId", args.testId))
        .collect()
    ).sort((a, b) => a.path.localeCompare(b.path));
    const edges = (
      await ctx.db
        .query("graphEdges")
        .withIndex("by_test", (q) => q.eq("testId", args.testId))
        .collect()
    ).sort((a, b) => a.fromPath.localeCompare(b.fromPath));
    const journeys = (
      await ctx.db
        .query("graphJourneys")
        .withIndex("by_test", (q) => q.eq("testId", args.testId))
        .collect()
    ).sort((a, b) => b.confidence - a.confidence);
    const exploration = await ctx.db
      .query("webExplorations")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .first();
    return {
      test: {
        _id: test._id,
        name: test.name,
        url: test.url,
        environment: test.environment,
        authType: auth.authType,
        hasCredentials: Boolean(auth.credentials),
        credentialsSource: auth.source,
        testingTypes: test.testingTypes,
        scope: test.scope,
        description: test.description ?? null,
      },
      pages: pages.filter((page) => !page.stale),
      stalePages: pages.filter((page) => page.stale),
      edges: edges.filter((edge) => !edge.stale),
      journeys: journeys.filter((journey) => !journey.stale),
      staleJourneys: journeys.filter((journey) => journey.stale),
      exploration: exploration
        ? {
            _id: exploration._id,
            status: exploration.status,
            pages: exploration.pages.length,
            requestedAt: exploration.requestedAt,
            finishedAt: exploration.finishedAt ?? null,
            limitations: exploration.limitations,
            authRequired: exploration.authRequired,
            loginSucceeded: exploration.loginSucceeded ?? null,
            error: exploration.error ?? null,
          }
        : null,
    };
  },
});

export const goals = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("qaGoals")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const results = await latestResultByGoal(ctx, args.testId);
    return rows
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((goal) => ({
        ...goal,
        latestResult: results.get(goal._id) ?? null,
      }));
  },
});

export const projectCases = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");

    const tests = await ctx.db
      .query("webTests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const activeTests = tests.filter((test) => !test.archived);
    const testById = new Map(activeTests.map((test) => [test._id, test]));

    const limit = 500;
    const rows = await ctx.db
      .query("qaGoals")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(limit);
    const goals = rows.filter((goal) => testById.has(goal.testId));

    const resultsByTest = new Map<
      Id<"webTests">,
      Awaited<ReturnType<typeof latestResultByGoal>>
    >();
    await Promise.all(
      activeTests.map(async (test) => {
        resultsByTest.set(test._id, await latestResultByGoal(ctx, test._id));
      }),
    );

    const caseCounts = new Map<string, number>();
    for (const goal of rows) {
      caseCounts.set(goal.testId, (caseCounts.get(goal.testId) ?? 0) + 1);
    }

    return {
      truncated: rows.length === limit,
      sessions: activeTests
        .map((test) => ({
          id: test._id,
          name: test.name,
          url: test.url,
          caseCount: caseCounts.get(test._id) ?? 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      cases: goals.map((goal) => {
        const test = testById.get(goal.testId);
        const latest = resultsByTest.get(goal.testId)?.get(goal._id) ?? null;
        return {
          ...goal,
          session: {
            id: goal.testId,
            name: test?.name ?? "Unknown session",
            url: test?.url ?? "",
          },
          latestResult: latest
            ? {
                verdict: latest.verdict,
                reasoning: latest.reasoning,
                confidence: latest.confidence,
                actualOutcome: latest.actualOutcome,
                durationMs: latest.durationMs ?? null,
                finishedAt: latest.finishedAt ?? null,
                defectCode: latest.defectCode ?? null,
              }
            : null,
        };
      }),
    };
  },
});

export const execution = query({
  args: { executionId: v.id("qaExecutions") },
  handler: async (ctx, args) => {
    const execution = await ctx.db.get(args.executionId);
    if (!execution) return null;
    const test = await ctx.db.get(execution.testId);
    const results = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const steps = await ctx.db
      .query("qaSteps")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const defects = await ctx.db
      .query("qaDefects")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const goalRows = await Promise.all(
      execution.goalIds.map((goalId) => ctx.db.get(goalId)),
    );
    return {
      execution,
      test: test
        ? {
            _id: test._id,
            name: test.name,
            url: test.url,
            environment: test.environment,
          }
        : null,
      goals: goalRows.filter((goal): goal is NonNullable<typeof goal> => Boolean(goal)),
      results: results.sort((a, b) => a.goalId.localeCompare(b.goalId)),
      steps: steps.sort((a, b) => a.index - b.index),
      defects,
    };
  },
});

export const executions = query({
  args: { testId: v.id("webTests"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("qaExecutions")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(Math.min(args.limit ?? 30, 100));
    const goalRows = await ctx.db
      .query("qaGoals")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const goalNames = new Map(goalRows.map((goal) => [goal._id, goal.title]));
    return rows.map((execution) => ({
      ...execution,
      goalTitles: execution.goalIds
        .map((goalId) => goalNames.get(goalId))
        .filter((title): title is string => Boolean(title)),
    }));
  },
});

export const coverage = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => await computeCoverage(ctx, args.testId),
});

export const metrics = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => await computeMetrics(ctx, args.testId),
});

export const dashboard = query({
  args: { projectId: v.id("projects"), testId: v.optional(v.id("webTests")) },
  handler: async (ctx, args) => {
    const apps = await ctx.db
      .query("webTests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const activeApps = apps.filter((app) => !app.archived);
    const cards = [];
    for (const app of activeApps) {
      const pages = await ctx.db
        .query("graphPages")
        .withIndex("by_test", (q) => q.eq("testId", app._id))
        .collect();
      const journeys = await ctx.db
        .query("graphJourneys")
        .withIndex("by_test", (q) => q.eq("testId", app._id))
        .collect();
      const goals = await ctx.db
        .query("qaGoals")
        .withIndex("by_test", (q) => q.eq("testId", app._id))
        .collect();
      const defects = await ctx.db
        .query("qaDefects")
        .withIndex("by_test", (q) => q.eq("testId", app._id))
        .collect();
      const exploration = await ctx.db
        .query("webExplorations")
        .withIndex("by_test", (q) => q.eq("testId", app._id))
        .order("desc")
        .first();
      const auth = await resolveWebAuth(ctx, app);
      cards.push({
        _id: app._id,
        name: app.name,
        url: app.url,
        environment: app.environment,
        description: app.description ?? null,
        authType: auth.authType,
        hasCredentials: Boolean(auth.credentials),
        credentialsSource: auth.source,
        pages: pages.filter((page) => !page.stale).length,
        stalePages: pages.filter((page) => page.stale).length,
        journeys: journeys.filter((journey) => !journey.stale).length,
        goals: goals.length,
        approvedGoals: goals.filter((goal) => goal.status === "approved").length,
        openDefects: defects.filter((defect) => defect.status !== "rejected").length,
        lastExplorationAt: exploration?.finishedAt ?? exploration?.requestedAt ?? null,
        explorationStatus: exploration?.status ?? null,
      });
    }

    const selected = args.testId
      ? cards.find((card) => card._id === args.testId) ?? null
      : cards[0] ?? null;
    const metrics = selected ? await computeMetrics(ctx, selected._id) : null;
    const coverage = selected ? await computeCoverage(ctx, selected._id) : null;
    const recentExecutions = await ctx.db
      .query("qaExecutions")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(12);
    const defects = await ctx.db
      .query("qaDefects")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(20);
    const testNames = new Map(activeApps.map((app) => [app._id, app.name]));
    return {
      apps: cards,
      selected,
      metrics,
      coverage,
      executions: recentExecutions.map((execution) => ({
        ...execution,
        appName: testNames.get(execution.testId) ?? "Application",
      })),
      defects: defects.map((defect) => ({
        ...defect,
        appName: testNames.get(defect.testId) ?? "Application",
      })),
    };
  },
});

export const assistantHistory = query({
  args: {
    projectId: v.id("projects"),
    testId: v.optional(v.id("webTests")),
  },
  handler: async (ctx, args) => {
    if (!args.testId) return [];
    return await ctx.db
      .query("qaAssistantMessages")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("asc")
      .take(100);
  },
});

function cleanLines(values: string[] | undefined, max = 20): string[] {
  return (values ?? []).map((value) => value.trim()).filter(Boolean).slice(0, max);
}

export const createGoal = mutation({
  args: {
    testId: v.id("webTests"),
    title: v.string(),
    description: v.optional(v.string()),
    preconditions: v.optional(v.string()),
    expectedOutcome: v.string(),
    verification: v.array(v.string()),
    relatedPages: v.array(v.string()),
    priority,
    category: qaGoalCategory,
    status: v.optional(qaGoalStatus),
    source: v.optional(qaGoalSource),
    createdBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Application not found");
    const title = args.title.trim();
    const expectedOutcome = args.expectedOutcome.trim();
    if (title.length < 5) throw new Error("Goal title needs at least 5 characters.");
    if (expectedOutcome.length < 5) {
      throw new Error("Expected outcome is required.");
    }
    const verification = cleanLines(args.verification, 12);
    if (verification.length === 0) {
      throw new Error("At least one verification requirement is required.");
    }
    const graphPages = await ctx.db
      .query("graphPages")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const known = new Set(graphPages.filter((page) => !page.stale).map((page) => page.path));
    const relatedPages = cleanLines(args.relatedPages, 12).filter((path) => known.has(path));
    if (relatedPages.length === 0) {
      const fallback = graphPages.find((page) => !page.stale && page.pageType === "home");
      if (!fallback) {
        throw new Error("Explore the application before creating a goal so it can reference a real page.");
      }
      relatedPages.push(fallback.path);
    }
    const ts = now();
    const id = await ctx.db.insert("qaGoals", {
      testId: args.testId,
      projectId: test.projectId,
      title,
      description: args.description?.trim() || title,
      preconditions: args.preconditions?.trim() || undefined,
      expectedOutcome,
      verification,
      relatedPages,
      priority: args.priority,
      category: args.category,
      status: args.status ?? "draft",
      source: args.source ?? "user",
      createdBy: args.createdBy?.trim() || "human",
      createdAt: ts,
      updatedAt: ts,
    });
    await ctx.db.insert("webAudit", {
      testId: args.testId,
      action: "goal.created",
      actor: args.createdBy?.trim() || "human",
      note: title,
      createdAt: ts,
    });
    return id;
  },
});

export const approveDraftGoals = mutation({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const drafts = await ctx.db
      .query("qaGoals")
      .withIndex("by_test_status", (q) =>
        q.eq("testId", args.testId).eq("status", "draft"),
      )
      .collect();
    const ts = now();
    for (const goal of drafts) {
      await ctx.db.patch(goal._id, { status: "approved", updatedAt: ts });
      await ctx.db.insert("webAudit", {
        testId: args.testId,
        action: "goal.approved",
        actor: "session",
        note: goal.title,
        createdAt: ts,
      });
    }
    return drafts.length;
  },
});

export const updateGoal = mutation({
  args: {
    goalId: v.id("qaGoals"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    preconditions: v.optional(v.string()),
    expectedOutcome: v.optional(v.string()),
    verification: v.optional(v.array(v.string())),
    relatedPages: v.optional(v.array(v.string())),
    priority: v.optional(priority),
    category: v.optional(qaGoalCategory),
    status: v.optional(qaGoalStatus),
  },
  handler: async (ctx, args) => {
    const goal = await ctx.db.get(args.goalId);
    if (!goal) throw new Error("Goal not found");
    if (goal.status === "archived") throw new Error("Archived goals cannot be edited.");
    if (args.title !== undefined && args.title.trim().length < 5) {
      throw new Error("Goal title needs at least 5 characters.");
    }
    if (args.expectedOutcome !== undefined && args.expectedOutcome.trim().length < 5) {
      throw new Error("Expected outcome is required.");
    }
    let relatedPages: string[] | undefined;
    if (args.relatedPages) {
      const pages = await ctx.db
        .query("graphPages")
        .withIndex("by_test", (q) => q.eq("testId", goal.testId))
        .collect();
      const known = new Set(pages.filter((page) => !page.stale).map((page) => page.path));
      relatedPages = cleanLines(args.relatedPages, 12).filter((path) => known.has(path));
    }
    await ctx.db.patch(args.goalId, {
      ...(args.title !== undefined ? { title: args.title.trim() } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim() || goal.title }
        : {}),
      ...(args.preconditions !== undefined
        ? { preconditions: args.preconditions.trim() || undefined }
        : {}),
      ...(args.expectedOutcome !== undefined
        ? { expectedOutcome: args.expectedOutcome.trim() }
        : {}),
      ...(args.verification !== undefined
        ? { verification: cleanLines(args.verification, 12) }
        : {}),
      ...(relatedPages !== undefined ? { relatedPages } : {}),
      ...(args.priority !== undefined ? { priority: args.priority } : {}),
      ...(args.category !== undefined ? { category: args.category } : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
      updatedAt: now(),
    });
    return null;
  },
});

export const setGoalStatus = mutation({
  args: {
    goalId: v.id("qaGoals"),
    status: qaGoalStatus,
    actor: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const goal = await ctx.db.get(args.goalId);
    if (!goal) throw new Error("Goal not found");
    await ctx.db.patch(args.goalId, { status: args.status, updatedAt: now() });
    await ctx.db.insert("webAudit", {
      testId: goal.testId,
      action: "goal.status",
      actor: args.actor?.trim() || "human",
      fromStatus: goal.status,
      toStatus: args.status,
      note: goal.title,
      createdAt: now(),
    });
    return null;
  },
});

export const bulkSetGoalStatus = mutation({
  args: {
    goalIds: v.array(v.id("qaGoals")),
    status: qaGoalStatus,
    actor: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (args.goalIds.length === 0) return 0;
    if (args.goalIds.length > 200) {
      throw new Error("Select at most 200 test cases at a time.");
    }
    const ts = now();
    let changed = 0;
    for (const goalId of args.goalIds) {
      const goal = await ctx.db.get(goalId);
      if (!goal || goal.status === args.status) continue;
      await ctx.db.patch(goalId, { status: args.status, updatedAt: ts });
      await ctx.db.insert("webAudit", {
        testId: goal.testId,
        action: "goal.status",
        actor: args.actor?.trim() || "human",
        fromStatus: goal.status,
        toStatus: args.status,
        note: goal.title,
        createdAt: ts,
      });
      changed += 1;
    }
    return changed;
  },
});

export const deleteGoal = mutation({
  args: { goalId: v.id("qaGoals") },
  handler: async (ctx, args) => {
    const goal = await ctx.db.get(args.goalId);
    if (!goal) throw new Error("Goal not found");
    if (goal.status === "approved") {
      throw new Error("Reject or archive an approved goal before deleting it.");
    }
    const results = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_goal", (q) => q.eq("goalId", args.goalId))
      .collect();
    if (results.length > 0) {
      throw new Error("This goal has execution history; archive it instead of deleting.");
    }
    await ctx.db.delete(args.goalId);
    return null;
  },
});

async function createExecution(
  ctx: MutationCtx,
  input: {
    testId: Id<"webTests">;
    goalIds?: Id<"qaGoals">[];
    requestedBy?: string;
    retryOf?: Id<"qaExecutions">;
  },
) {
  const test = await ctx.db.get(input.testId);
  if (!test) throw new Error("Application not found");
  const allGoals = await ctx.db
    .query("qaGoals")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  const wanted = input.goalIds ? new Set(input.goalIds) : null;
  const goals = allGoals.filter(
    (goal) =>
      goal.status === "approved" && (wanted ? wanted.has(goal._id) : true),
  );
  if (goals.length === 0) {
    throw new Error("Approve at least one testing goal before starting an execution.");
  }
  const pages = await ctx.db
    .query("graphPages")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  if (!pages.some((page) => !page.stale)) {
    throw new Error("Explore the application to build its knowledge graph before running goals.");
  }
  const active = await ctx.db
    .query("qaExecutions")
    .withIndex("by_test", (q) => q.eq("testId", input.testId))
    .collect();
  if (active.some((run) => run.status === "queued" || run.status === "running")) {
    throw new Error("An execution is already queued or running for this application.");
  }
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.eq("key", "app"))
    .first();
  const hasKey = Boolean(settings?.aiApiKey ?? process.env.AI_API_KEY);
  const ts = now();
  const id = await ctx.db.insert("qaExecutions", {
    testId: input.testId,
    projectId: test.projectId,
    goalIds: goals.map((goal) => goal._id),
    status: "queued",
    requestedBy: input.requestedBy?.trim() || undefined,
    requestedAt: ts,
    cancelRequested: false,
    progress: { completed: 0, total: goals.length },
    agentMode: hasKey ? "ai" : "heuristic",
    model: hasKey ? settings?.aiModel ?? process.env.AI_MODEL ?? "gpt-4o-mini" : undefined,
    ...(input.retryOf ? { retryOf: input.retryOf } : {}),
  });
  for (const goal of goals) {
    await ctx.db.insert("qaGoalResults", {
      executionId: id,
      goalId: goal._id,
      testId: input.testId,
      status: "not_run",
      verdict: "not_run",
      reasoning: "Not started yet.",
      confidence: 0,
      expectedOutcome: goal.expectedOutcome,
      actualOutcome: "",
      verification: [],
      assertions: [],
      steps: 0,
      evidence: [],
      consoleErrors: [],
      networkFailures: [],
    });
    await ctx.db.patch(goal._id, {
      lastExecutionId: id,
      lastVerdict: "not_run",
      lastRunAt: ts,
      updatedAt: ts,
    });
  }
  await ctx.db.insert("webAudit", {
    testId: input.testId,
    action: input.retryOf ? "execution.retry" : "execution.queued",
    actor: input.requestedBy?.trim() || "human",
    note: `${goals.length} approved goal(s) queued. Agent mode: ${hasKey ? "AI planner" : "deterministic observation planner"}.`,
    createdAt: ts,
  });
  return id;
}

export const startExecution = mutation({
  args: {
    testId: v.id("webTests"),
    goalIds: v.optional(v.array(v.id("qaGoals"))),
    requestedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    await createExecution(ctx, {
      testId: args.testId,
      goalIds: args.goalIds,
      requestedBy: args.requestedBy,
    }),
});

export const cancelExecution = mutation({
  args: { executionId: v.id("qaExecutions"), actor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const execution = await ctx.db.get(args.executionId);
    if (!execution) throw new Error("Execution not found");
    if (execution.status === "completed" || execution.status === "aborted" || execution.status === "error") {
      return null;
    }
    if (execution.status === "queued") {
      await ctx.db.patch(args.executionId, {
        status: "aborted",
        verdict: "not_run",
        cancelRequested: true,
        finishedAt: now(),
        summary: "Canceled before the runner claimed the execution.",
      });
      const results = await ctx.db
        .query("qaGoalResults")
        .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
        .collect();
      for (const result of results) {
        await ctx.db.patch(result._id, {
          status: "completed",
          verdict: "not_run",
          reasoning: "Canceled before execution.",
          actualOutcome: "Not run.",
          finishedAt: now(),
        });
      }
    } else {
      await ctx.db.patch(args.executionId, { cancelRequested: true });
    }
    await ctx.db.insert("webAudit", {
      testId: execution.testId,
      action: "execution.cancel",
      actor: args.actor?.trim() || "human",
      note: "Cancellation requested.",
      createdAt: now(),
    });
    return null;
  },
});

export const retryExecution = mutation({
  args: {
    executionId: v.id("qaExecutions"),
    requestedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const execution = await ctx.db.get(args.executionId);
    if (!execution) throw new Error("Execution not found");
    if (execution.status === "queued" || execution.status === "running") {
      throw new Error("Wait for the active execution to finish before retrying.");
    }
    const results = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", args.executionId))
      .collect();
    const goalIds = results
      .filter((result) =>
        ["bugs_found", "blocked", "cannot_verify", "partially_verified"].includes(
          result.verdict,
        ),
      )
      .map((result) => result.goalId);
    if (goalIds.length === 0) {
      throw new Error("This execution has no failed, blocked, or inconclusive goals to retry.");
    }
    return await createExecution(ctx, {
      testId: execution.testId,
      goalIds,
      requestedBy: args.requestedBy,
      retryOf: args.executionId,
    });
  },
});

export const updateDefect = mutation({
  args: {
    defectId: v.id("qaDefects"),
    status: v.optional(
      v.union(v.literal("potential"), v.literal("confirmed"), v.literal("rejected")),
    ),
    severity: v.optional(qaFindingSeverity),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    actor: v.optional(v.string()),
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
      updatedAt: now(),
    });
    await ctx.db.insert("webAudit", {
      testId: defect.testId,
      action: "defect.review",
      actor: args.actor?.trim() || "human",
      fromStatus: defect.status,
      toStatus: args.status ?? defect.status,
      note: defect.title,
      createdAt: now(),
    });
    return null;
  },
});

export const appendAssistantMessage = mutation({
  args: {
    testId: v.id("webTests"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    model: v.optional(v.string()),
    error: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Application not found");
    await ctx.db.insert("qaAssistantMessages", {
      testId: args.testId,
      projectId: test.projectId,
      role: args.role,
      content: args.content.slice(0, 8000),
      model: args.model,
      error: args.error,
      createdAt: now(),
    });
    return null;
  },
});

export const clearAssistant = mutation({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("qaAssistantMessages")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    for (const row of rows) await ctx.db.delete(row._id);
    return rows.length;
  },
});

export const report = query({
  args: {
    testId: v.id("webTests"),
    executionId: v.optional(v.id("qaExecutions")),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) return null;
    const execution = args.executionId
      ? await ctx.db.get(args.executionId)
      : await ctx.db
          .query("qaExecutions")
          .withIndex("by_test", (q) => q.eq("testId", args.testId))
          .order("desc")
          .first();
    const results = execution
      ? await ctx.db
          .query("qaGoalResults")
          .withIndex("by_execution", (q) => q.eq("executionId", execution._id))
          .collect()
      : [];
    const goals = await ctx.db
      .query("qaGoals")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const goalMap = new Map(goals.map((goal) => [goal._id, goal]));
    const defects = await ctx.db
      .query("qaDefects")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(100);
    const coverage = await computeCoverage(ctx, args.testId);
    const metrics = await computeMetrics(ctx, args.testId);
    const graph = await ctx.db
      .query("graphPages")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const verdictCounts = Object.fromEntries(
      VERDICTS.map((verdict) => [
        verdict,
        results.filter((result) => result.verdict === verdict).length,
      ]),
    ) as Record<(typeof VERDICTS)[number], number>;
    const verdicts = results.map((result) => result.verdict);
    let assessment: string;
    if (!execution) {
      assessment =
        "Not executed. No goal execution exists for this application yet.";
    } else if (execution.status === "queued" || execution.status === "running") {
      assessment = `In progress. ${execution.progress.completed} of ${execution.progress.total} goal(s) finished.`;
    } else if (verdicts.includes("bugs_found")) {
      assessment = `Bugs found. ${verdictCounts.bugs_found} goal(s) produced a failed, mechanically evaluated assertion. Review the defects and evidence before release.`;
    } else if (verdicts.includes("blocked")) {
      assessment = `Blocked. ${verdictCounts.blocked} goal(s) could not be completed because of authentication, safety, environment, or configuration limits.`;
    } else if (verdicts.includes("cannot_verify")) {
      assessment = `Inconclusive. ${verdictCounts.cannot_verify} goal(s) had insufficient verification evidence and are not treated as passing.`;
    } else if (verdicts.includes("partially_verified")) {
      assessment = `Partially verified. Some verification requirements passed but at least one remained unproven.`;
    } else if (
      verdictCounts.fully_verified > 0 &&
      verdictCounts.fully_verified === results.length
    ) {
      assessment = `Fully verified. All ${results.length} executed goal(s) passed their mechanically evaluated assertions.`;
    } else {
      assessment = "Not run. No goal produced a completed verdict.";
    }
    return {
      generatedAt: now(),
      application: {
        id: test._id,
        name: test.name,
        url: test.url,
        environment: test.environment,
        description: test.description ?? null,
        authentication: test.authType,
        credentialsIncluded: false,
        scope: test.scope,
      },
      execution: execution
        ? {
            id: execution._id,
            status: execution.status,
            verdict: execution.verdict ?? "not_run",
            mode: execution.agentMode,
            model: execution.model ?? null,
            requestedBy: execution.requestedBy ?? null,
            requestedAt: execution.requestedAt,
            startedAt: execution.startedAt ?? null,
            finishedAt: execution.finishedAt ?? null,
            durationMs: execution.durationMs ?? null,
            summary: execution.summary ?? null,
            error: execution.error ?? null,
          }
        : null,
      graph: {
        pages: graph.filter((page) => !page.stale).length,
        stalePages: graph.filter((page) => page.stale).length,
        journeys: coverage.journeys,
      },
      metrics,
      coverage,
      verdictCounts,
      results: results
        .map((result) => {
          const goal = goalMap.get(result.goalId);
          return {
            goalId: result.goalId,
            title: goal?.title ?? "Goal",
            category: goal?.category ?? "functional",
            priority: goal?.priority ?? "medium",
            verdict: result.verdict,
            reasoning: result.reasoning,
            confidence: result.confidence,
            expectedOutcome: result.expectedOutcome,
            actualOutcome: result.actualOutcome,
            verification: result.verification,
            assertions: result.assertions,
            steps: result.steps,
            evidence: result.evidence,
            consoleErrors: result.consoleErrors,
            networkFailures: result.networkFailures,
            durationMs: result.durationMs ?? null,
            defectCode: result.defectCode ?? null,
          };
        })
        .sort((a, b) => a.title.localeCompare(b.title)),
      defects,
      assessment,
      limitations: [
        "Verdicts are based on assertions evaluated against the live browser state, network responses, and captured console output. A successful click alone never produces a passing verdict.",
        "Only the allowed domain is navigated. CAPTCHA, MFA, and access-control mechanisms are never bypassed.",
        "Coverage counts structural pages and journeys from the current knowledge graph; they do not claim that every behavior was exercised.",
      ],
    };
  },
});

// Raw dump of everything recorded for one session, for offline analysis.
// Credentials are stripped; artifact paths stay relative so the runner still
// serves them. Caps keep the response small enough to ship over one query.
export const exportSession = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) return null;
    const { authEnc: _authEnc, ...safeTest } = test;
    const project = await ctx.db.get(test.projectId);

    const pages = await ctx.db
      .query("graphPages")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const edges = await ctx.db
      .query("graphEdges")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const journeys = await ctx.db
      .query("graphJourneys")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const goals = await ctx.db
      .query("qaGoals")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const executions = await ctx.db
      .query("qaExecutions")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(10);
    const defects = await ctx.db
      .query("qaDefects")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const assistantMessages = await ctx.db
      .query("qaAssistantMessages")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("asc")
      .take(200);
    const exploration =
      (await ctx.db
        .query("webExplorations")
        .withIndex("by_test", (q) => q.eq("testId", args.testId))
        .order("desc")
        .first()) ?? null;

    const results = [];
    const steps = [];
    for (const execution of executions) {
      const executionResults = await ctx.db
        .query("qaGoalResults")
        .withIndex("by_execution", (q) => q.eq("executionId", execution._id))
        .collect();
      results.push(...executionResults);
      if (steps.length >= 4000) continue;
      const executionSteps = await ctx.db
        .query("qaSteps")
        .withIndex("by_execution", (q) => q.eq("executionId", execution._id))
        .collect();
      steps.push(...executionSteps.slice(0, 4000 - steps.length));
    }

    return {
      version: 1,
      exportedAt: Date.now(),
      project: project
        ? { _id: project._id, slug: project.slug, name: project.name }
        : null,
      test: safeTest,
      exploration,
      pages,
      edges,
      journeys,
      goals,
      executions,
      results,
      steps,
      defects,
      assistantMessages,
    };
  },
});
