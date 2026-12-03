import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { detectedCli } from "./lib/validators";
import { claimWebJob } from "./webRuns";
import { claimQaJob } from "./qaRunner";
import { claimExploreRun } from "./qaExplore";

const RUNNER_KEY = "local-runner";
const STALE_MS = 30 * 60 * 1000;

function assertRunner(token: string | undefined) {
  const expected = process.env.RUNNER_TOKEN;
  if (expected && token !== expected) {
    throw new Error("Unauthorized runner: RUNNER_TOKEN mismatch");
  }
}

export const heartbeat = mutation({
  args: {
    token: v.optional(v.string()),
    version: v.string(),
    artifactsUrl: v.string(),
    host: v.optional(v.string()),
    pid: v.optional(v.number()),
    clis: v.optional(v.array(detectedCli)),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    const existing = await ctx.db
      .query("runnerStatus")
      .withIndex("by_key", (q) => q.eq("key", RUNNER_KEY))
      .first();
    const payload = {
      key: RUNNER_KEY,
      version: args.version,
      artifactsUrl: args.artifactsUrl,
      lastSeen: Date.now(),
      host: args.host,
      pid: args.pid,
      clis: args.clis,
    };
    if (existing) {
      await ctx.db.patch(existing._id, payload);
    } else {
      await ctx.db.insert("runnerStatus", payload);
    }
  },
});

export const status = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("runnerStatus")
      .withIndex("by_key", (q) => q.eq("key", RUNNER_KEY))
      .first();
  },
});

async function reapStale(ctx: MutationCtx) {
  const cutoff = Date.now() - STALE_MS;

  const webRuns = await ctx.db
    .query("webRuns")
    .withIndex("by_status_requested", (q) => q.eq("status", "running"))
    .collect();
  for (const run of webRuns) {
    if ((run.startedAt ?? 0) >= cutoff) continue;
    const results = await ctx.db
      .query("webResults")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .collect();
    for (const result of results) {
      if (result.status === "running" || result.status === "pending") {
        await ctx.db.patch(result._id, {
          status: "blocked",
          actualResult:
            "Runner stopped responding before a verified result was recorded.",
        });
      }
    }
    await ctx.db.patch(run._id, {
      status: "error",
      finishedAt: Date.now(),
      error: "Runner stopped responding (stale website test run)",
    });
  }
  const webExplorations = await ctx.db
    .query("webExplorations")
    .withIndex("by_status_requested", (q) => q.eq("status", "running"))
    .collect();
  for (const exploration of webExplorations) {
    if ((exploration.startedAt ?? 0) < cutoff) {
      await ctx.db.patch(exploration._id, {
        status: "error",
        finishedAt: Date.now(),
        error: "Runner stopped responding (stale website exploration)",
      });
    }
  }

  const qaRunning = await ctx.db
    .query("qaExecutions")
    .withIndex("by_status_requested", (q) => q.eq("status", "running"))
    .collect();
  for (const execution of qaRunning) {
    if ((execution.startedAt ?? 0) >= cutoff) continue;
    const results = await ctx.db
      .query("qaGoalResults")
      .withIndex("by_execution", (q) => q.eq("executionId", execution._id))
      .collect();
    for (const result of results) {
      if (result.status === "completed") continue;
      await ctx.db.patch(result._id, {
        status: "completed",
        verdict: "blocked",
        reasoning:
          "Runner stopped responding before this goal produced verified evidence.",
        actualOutcome: "Not verified. The runner was interrupted.",
        finishedAt: Date.now(),
      });
    }
    await ctx.db.patch(execution._id, {
      status: "error",
      verdict: "blocked",
      finishedAt: Date.now(),
      error: "Runner stopped responding (stale QA execution)",
    });
  }

  const exploreRunning = await ctx.db
    .query("qaExploreRuns")
    .withIndex("by_status_requested", (q) => q.eq("status", "running"))
    .collect();
  for (const run of exploreRunning) {
    if ((run.startedAt ?? 0) >= cutoff) continue;
    const agents = await ctx.db
      .query("qaExploreAgents")
      .withIndex("by_run", (q) => q.eq("runId", run._id))
      .collect();
    for (const agent of agents) {
      if (agent.status !== "running" && agent.status !== "queued") continue;
      await ctx.db.patch(agent._id, {
        status: "error",
        error: "Runner stopped responding.",
        finishedAt: Date.now(),
      });
    }
    await ctx.db.patch(run._id, {
      status: "error",
      finishedAt: Date.now(),
      error: "Runner stopped responding (stale exploratory run)",
      progress: { running: 0, done: agents.length, total: agents.length },
    });
  }
}

export const claimNext = mutation({
  args: { token: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    await reapStale(ctx);

    const webJob = await claimWebJob(ctx);
    if (webJob) return webJob;

    const qaJob = await claimQaJob(ctx);
    if (qaJob) return qaJob;

    const exploreJob = await claimExploreRun(ctx);
    if (exploreJob) return exploreJob;

    return null;
  },
});

export const appendLogs = mutation({
  args: {
    token: v.optional(v.string()),
    runId: v.string(),
    kind: v.literal("website"),
    lines: v.array(
      v.object({
        stream: v.union(
          v.literal("stdout"),
          v.literal("stderr"),
          v.literal("system"),
        ),
        line: v.string(),
        ts: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    assertRunner(args.token);
    for (const line of args.lines.slice(0, 300)) {
      await ctx.db.insert("runLogs", {
        runId: args.runId,
        kind: args.kind,
        stream: line.stream,
        line: line.line.slice(0, 4000),
        ts: line.ts,
      });
    }
  },
});

export const logs = query({
  args: {
    runId: v.string(),
    kind: v.literal("website"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("runLogs")
      .withIndex("by_run", (q) =>
        q.eq("kind", args.kind).eq("runId", args.runId),
      )
      .order("desc")
      .take(Math.min(args.limit ?? 300, 1000));
    return rows.reverse();
  },
});
