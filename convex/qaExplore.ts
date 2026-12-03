import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { webEvidence } from "./lib/webValidators";
import { resolveWebAuth } from "./lib/webAuth";
import { resolveAgentConfig } from "./lib/providerConfig";

const now = () => Date.now();

function assertRunner(token: string | undefined) {
  const expected = process.env.RUNNER_TOKEN;
  if (expected && token !== expected) {
    throw new Error("Unauthorized runner: RUNNER_TOKEN mismatch");
  }
}

const emptyCounts = () => ({
  agents: 0,
  cases: 0,
  verified: 0,
  issues: 0,
  bugs: 0,
});

/**
 * Start an LLM-driven exploratory testing run. Unlike `webExplorations`
 * (which crawls links for the knowledge graph), this spawns investigator
 * agents that click, fill and look for bugs like a human tester.
 */
export const startRun = mutation({
  args: {
    testId: v.id("webTests"),
    requestedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Website test not found");
    if (!test.url) throw new Error("Set the target URL before exploring.");

    const active = await ctx.db
      .query("qaExploreRuns")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    if (
      active.some(
        (run) => run.status === "queued" || run.status === "running",
      )
    ) {
      throw new Error("An exploratory run is already active for this test.");
    }

    const runId = await ctx.db.insert("qaExploreRuns", {
      testId: args.testId,
      projectId: test.projectId,
      status: "queued",
      requestedBy: args.requestedBy ?? "session",
      requestedAt: now(),
      counts: emptyCounts(),
      progress: { running: 0, done: 0, total: 0 },
    });
    return runId;
  },
});

export async function claimExploreRun(ctx: MutationCtx) {
  const queued = await ctx.db
    .query("qaExploreRuns")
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

  const settings = await ctx.db
    .query("settings")
    .withIndex("by_key", (q) => q.eq("key", "app"))
    .first();
  const config = resolveAgentConfig(settings);
  if (!config.apiKey) {
    await ctx.db.patch(queued._id, {
      status: "error",
      finishedAt: now(),
      error: "No AI provider key is configured for exploratory testing.",
    });
    return null;
  }

  const auth = await resolveWebAuth(ctx, test);
  await ctx.db.patch(queued._id, {
    status: "running",
    startedAt: now(),
    model: config.model,
    artifactKey: `qa-explore-${test._id}-${queued._id}`,
  });

  return {
    kind: "exploreQa" as const,
    runId: queued._id,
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
    artifactKey: `qa-explore-${test._id}-${queued._id}`,
    llm: { apiKey: config.apiKey, baseUrl: config.baseUrl, model: config.model },
  };
}

export const reportAgent = mutation({
  args: {
    token: v.optional(v.string()),
    runId: v.id("qaExploreRuns"),
    key: v.string(),
    name: v.string(),
    area: v.string(),
    focus: v.string(),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("error"),
    ),
    summary: v.optional(v.string()),
    error: v.optional(v.string()),
    steps: v.optional(v.number()),
    cases: v.optional(v.number()),
    issues: v.optional(v.number()),
    bugs: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Exploratory run not found");

    const existing = await ctx.db
      .query("qaExploreAgents")
      .withIndex("by_run", (q) =>
        q.eq("runId", args.runId).eq("key", args.key),
      )
      .first();

    const payload = {
      runId: args.runId,
      testId: run.testId,
      key: args.key,
      name: args.name,
      area: args.area,
      focus: args.focus,
      status: args.status,
      summary: args.summary,
      error: args.error,
      startedAt: args.startedAt,
      finishedAt: args.finishedAt,
      durationMs: args.durationMs,
      steps: args.steps ?? existing?.steps ?? 0,
      cases: args.cases ?? existing?.cases ?? 0,
      issues: args.issues ?? existing?.issues ?? 0,
      bugs: args.bugs ?? existing?.bugs ?? 0,
    };
    if (existing) {
      await ctx.db.patch(existing._id, payload);
    } else {
      await ctx.db.insert("qaExploreAgents", payload);
    }

    const agents = await ctx.db
      .query("qaExploreAgents")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    await ctx.db.patch(args.runId, {
      counts: {
        agents: agents.length,
        cases: agents.reduce((total, agent) => total + agent.cases, 0),
        verified: agents.reduce(
          (total, agent) => total + (agent.cases - agent.issues),
          0,
        ),
        issues: agents.reduce((total, agent) => total + agent.issues, 0),
        bugs: run.counts.bugs,
      },
      progress: {
        running: agents.filter((agent) => agent.status === "running").length,
        done: agents.filter(
          (agent) =>
            agent.status === "completed" || agent.status === "error",
        ).length,
        total: agents.length,
      },
    });
    return null;
  },
});

export const appendEvents = mutation({
  args: {
    token: v.optional(v.string()),
    runId: v.id("qaExploreRuns"),
    events: v.array(
      v.object({
        agentKey: v.optional(v.string()),
        kind: v.string(),
        message: v.string(),
        detail: v.optional(v.string()),
        createdAt: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Exploratory run not found");
    for (const event of args.events.slice(-200)) {
      await ctx.db.insert("qaExploreEvents", {
        runId: args.runId,
        testId: run.testId,
        agentKey: event.agentKey,
        kind: event.kind.slice(0, 40),
        message: event.message.slice(0, 500),
        detail: event.detail?.slice(0, 4000),
        createdAt: event.createdAt,
      });
    }
    return null;
  },
});

export const saveFinding = mutation({
  args: {
    token: v.optional(v.string()),
    runId: v.id("qaExploreRuns"),
    agentKey: v.optional(v.string()),
    title: v.string(),
    description: v.string(),
    severity: v.union(
      v.literal("critical"),
      v.literal("high"),
      v.literal("medium"),
      v.literal("low"),
    ),
    stepsToReproduce: v.array(v.string()),
    expectedResult: v.string(),
    actualResult: v.string(),
    path: v.optional(v.string()),
    evidence: v.array(webEvidence),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Exploratory run not found");

    const duplicate = await ctx.db
      .query("qaExploreFindings")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    if (
      duplicate.some(
        (finding) =>
          finding.title.trim().toLowerCase() ===
          args.title.trim().toLowerCase(),
      )
    ) {
      return null;
    }

    await ctx.db.insert("qaExploreFindings", {
      runId: args.runId,
      testId: run.testId,
      agentKey: args.agentKey,
      title: args.title.slice(0, 200),
      description: args.description.slice(0, 4000),
      severity: args.severity,
      status: "needs_review",
      stepsToReproduce: args.stepsToReproduce
        .map((step) => step.slice(0, 400))
        .slice(0, 20),
      expectedResult: args.expectedResult.slice(0, 2000),
      actualResult: args.actualResult.slice(0, 2000),
      path: args.path?.slice(0, 400),
      evidence: args.evidence,
      createdAt: now(),
    });

    const findings = await ctx.db
      .query("qaExploreFindings")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    await ctx.db.patch(args.runId, {
      counts: {
        ...run.counts,
        bugs: findings.length,
      },
    });
    return null;
  },
});

export const finishRun = mutation({
  args: {
    token: v.optional(v.string()),
    runId: v.id("qaExploreRuns"),
    status: v.union(v.literal("completed"), v.literal("error")),
    durationMs: v.number(),
    summary: v.optional(v.string()),
    error: v.optional(v.string()),
    counts: v.optional(
      v.object({
        agents: v.number(),
        cases: v.number(),
        verified: v.number(),
        issues: v.number(),
        bugs: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const run = await ctx.db.get(args.runId);
    if (!run) throw new Error("Exploratory run not found");
    const agents = await ctx.db
      .query("qaExploreAgents")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    const findings = await ctx.db
      .query("qaExploreFindings")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    const cases = agents.reduce((total, agent) => total + agent.cases, 0);
    const bugs = findings.length;
    await ctx.db.patch(args.runId, {
      status: args.status,
      finishedAt: now(),
      durationMs: Math.max(0, Math.round(args.durationMs)),
      summary: args.summary?.slice(0, 2000),
      error: args.error?.slice(0, 2000),
      counts: args.counts ?? {
        agents: agents.length,
        cases,
        verified: Math.max(0, cases - run.counts.issues),
        issues: run.counts.issues,
        bugs,
      },
      progress: {
        running: 0,
        done: agents.length,
        total: agents.length,
      },
    });
    return null;
  },
});

export const run = query({
  args: { runId: v.id("qaExploreRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return null;
    const agents = await ctx.db
      .query("qaExploreAgents")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();
    const events = await ctx.db
      .query("qaExploreEvents")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .order("asc")
      .take(400);
    const findings = await ctx.db
      .query("qaExploreFindings")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .order("desc")
      .take(100);
    return { run, agents, events, findings };
  },
});

export const latest = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("qaExploreRuns")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .first();
  },
});
