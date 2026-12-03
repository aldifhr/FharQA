import { v } from "convex/values";
import { query } from "./_generated/server";

export const summary = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");

    const runner = await ctx.db
      .query("runnerStatus")
      .withIndex("by_key", (q) => q.eq("key", "local-runner"))
      .first();

    const tests = (
      await ctx.db
        .query("webTests")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .order("desc")
        .take(100)
    ).filter((test) => !test.archived);

    const sessions = await Promise.all(
      tests.map(async (test) => {
        const cases = await ctx.db
          .query("webCases")
          .withIndex("by_test", (q) => q.eq("testId", test._id))
          .collect();
        const run = await ctx.db
          .query("webRuns")
          .withIndex("by_test", (q) => q.eq("testId", test._id))
          .order("desc")
          .first();
        const execution = await ctx.db
          .query("qaExecutions")
          .withIndex("by_test", (q) => q.eq("testId", test._id))
          .order("desc")
          .first();
        const defects = await ctx.db
          .query("webDefects")
          .withIndex("by_test", (q) => q.eq("testId", test._id))
          .collect();
        return {
          id: test._id,
          name: test.name,
          url: test.url,
          caseCount: cases.length,
          approvedCount: cases.filter(
            (item) => item.approvalStatus === "approved",
          ).length,
          openDefects: defects.filter(
            (defect) =>
              defect.status === "potential" || defect.status === "confirmed",
          ).length,
          lastRun: run
            ? {
                status: run.status,
                at: run.finishedAt ?? run.requestedAt,
                totals: run.totals,
              }
            : null,
          lastExecution: execution
            ? {
                status: execution.status,
                verdict: execution.verdict ?? null,
                at: execution.finishedAt ?? execution.requestedAt,
              }
            : null,
        };
      }),
    );

    return {
      project: { _id: project._id, name: project.name },
      runner: runner
        ? { ...runner, online: Date.now() - runner.lastSeen < 30_000 }
        : null,
      sessions,
      totals: {
        sessions: sessions.length,
        cases: sessions.reduce((sum, session) => sum + session.caseCount, 0),
        approvedCases: sessions.reduce(
          (sum, session) => sum + session.approvedCount,
          0,
        ),
        openDefects: sessions.reduce(
          (sum, session) => sum + session.openDefects,
          0,
        ),
      },
    };
  },
});
