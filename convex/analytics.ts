import { v } from "convex/values";
import { query } from "./_generated/server";

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGE_DAYS = new Set([7, 30, 90]);
const SEVERITIES = ["critical", "high", "medium", "low"] as const;

function dayKey(ts: number) {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function passRate(passed: number, failed: number) {
  const executed = passed + failed;
  return executed > 0 ? passed / executed : null;
}

export const summary = query({
  args: {
    projectId: v.id("projects"),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");

    const days =
      args.days && RANGE_DAYS.has(args.days) ? args.days : 30;
    const now = Date.now();
    const cutoff = now - days * DAY_MS;

    const tests = (
      await ctx.db
        .query("webTests")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .order("desc")
        .take(100)
    ).filter((test) => !test.archived);

    const sessions = await Promise.all(
      tests.map(async (test) => {
        const runs = (
          await ctx.db
            .query("webRuns")
            .withIndex("by_test", (q) => q.eq("testId", test._id))
            .order("desc")
            .take(200)
        ).filter((run) => run.requestedAt >= cutoff);

        const executions = (
          await ctx.db
            .query("qaExecutions")
            .withIndex("by_test", (q) => q.eq("testId", test._id))
            .order("desc")
            .take(200)
        ).filter((execution) => execution.requestedAt >= cutoff);

        const webDefects = await ctx.db
          .query("webDefects")
          .withIndex("by_test", (q) => q.eq("testId", test._id))
          .take(500);
        const qaDefects = await ctx.db
          .query("qaDefects")
          .withIndex("by_test", (q) => q.eq("testId", test._id))
          .take(500);

        return { test, runs, executions, webDefects, qaDefects };
      }),
    );

    const buckets = new Map<
      string,
      {
        date: string;
        webRuns: number;
        passed: number;
        failed: number;
        qaExecutions: number;
        bugsFound: number;
      }
    >();
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const key = dayKey(now - offset * DAY_MS);
      buckets.set(key, {
        date: key,
        webRuns: 0,
        passed: 0,
        failed: 0,
        qaExecutions: 0,
        bugsFound: 0,
      });
    }

    let webRuns = 0;
    let qaExecutions = 0;
    let casesExecuted = 0;
    let totalsPassed = 0;
    let totalsFailed = 0;
    let durationTotal = 0;
    let durationCount = 0;
    const outcomes = {
      passed: 0,
      failed: 0,
      blocked: 0,
      skipped: 0,
      needsReview: 0,
    };
    const verdicts = new Map<string, number>();
    const defectsBySeverity = new Map<string, number>(
      SEVERITIES.map((severity) => [severity, 0]),
    );
    let openDefects = 0;
    let confirmedDefects = 0;
    let rejectedDefects = 0;
    const flakySessions: Array<{
      testId: string;
      name: string;
      passRate: number;
      flakyScore: number;
      runs: number;
      lastRunAt: number | null;
    }> = [];
    const slowestSessions: Array<{
      testId: string;
      name: string;
      averageMs: number;
      runs: number;
    }> = [];
    const recent: Array<{
      id: string;
      testId: string;
      name: string;
      kind: "web" | "qa";
      status: string;
      verdict: string | null;
      at: number;
      durationMs: number | null;
      passRate: number | null;
    }> = [];

    for (const session of sessions) {
      const { test, runs, executions } = session;

      for (const run of runs) {
        webRuns += 1;
        const bucket = buckets.get(dayKey(run.requestedAt));
        if (bucket) bucket.webRuns += 1;

        if (run.status === "completed") {
          totalsPassed += run.totals.passed;
          totalsFailed += run.totals.failed;
          casesExecuted +=
            run.totals.passed +
            run.totals.failed +
            run.totals.blocked +
            run.totals.skipped +
            run.totals.needsReview;
          outcomes.passed += run.totals.passed;
          outcomes.failed += run.totals.failed;
          outcomes.blocked += run.totals.blocked;
          outcomes.skipped += run.totals.skipped;
          outcomes.needsReview += run.totals.needsReview;
          if (bucket) {
            bucket.passed += run.totals.passed;
            bucket.failed += run.totals.failed;
          }
          if (run.durationMs !== undefined) {
            durationTotal += run.durationMs;
            durationCount += 1;
          }
        }

        if (run.finishedAt !== undefined || run.requestedAt) {
          recent.push({
            id: run._id,
            testId: test._id,
            name: test.name,
            kind: "web",
            status: run.status,
            verdict: null,
            at: run.finishedAt ?? run.requestedAt,
            durationMs: run.durationMs ?? null,
            passRate: passRate(run.totals.passed, run.totals.failed) === null
              ? null
              : Math.round(
                  (passRate(run.totals.passed, run.totals.failed) ?? 0) * 1000,
                ) / 10,
          });
        }
      }

      const completedRuns = runs.filter(
        (run) =>
          run.status === "completed" &&
          run.totals.passed + run.totals.failed > 0,
      );
      const recentRuns = completedRuns.slice(0, 10);
      if (recentRuns.length >= 3) {
        const rates = recentRuns.map(
          (run) => run.totals.passed / (run.totals.passed + run.totals.failed),
        );
        const average = rates.reduce((sum, value) => sum + value, 0) / rates.length;
        if (Math.min(...rates) < 1 && Math.max(...rates) > 0) {
          flakySessions.push({
            testId: test._id,
            name: test.name,
            passRate: Math.round(average * 1000) / 10,
            flakyScore:
              Math.round((1 - Math.abs(average - 0.5) * 2) * 100) / 100,
            runs: recentRuns.length,
            lastRunAt:
              recentRuns[0]?.finishedAt ?? recentRuns[0]?.requestedAt ?? null,
          });
        }
      }

      const timedRuns = completedRuns.filter(
        (run) => run.durationMs !== undefined,
      );
      if (timedRuns.length > 0) {
        slowestSessions.push({
          testId: test._id,
          name: test.name,
          averageMs: Math.round(
            timedRuns.reduce((sum, run) => sum + (run.durationMs ?? 0), 0) /
              timedRuns.length,
          ),
          runs: timedRuns.length,
        });
      }

      for (const execution of executions) {
        qaExecutions += 1;
        const verdict = execution.verdict ?? "not_run";
        verdicts.set(verdict, (verdicts.get(verdict) ?? 0) + 1);
        const bucket = buckets.get(dayKey(execution.requestedAt));
        if (bucket) {
          bucket.qaExecutions += 1;
          if (verdict === "bugs_found") bucket.bugsFound += 1;
        }
        recent.push({
          id: execution._id,
          testId: test._id,
          name: test.name,
          kind: "qa",
          status: execution.status,
          verdict: execution.verdict ?? null,
          at: execution.finishedAt ?? execution.requestedAt,
          durationMs: execution.durationMs ?? null,
          passRate: null,
        });
      }

      const defects = [
        ...session.webDefects.map((defect) => ({
          status: defect.status,
          severity: defect.severity,
        })),
        ...session.qaDefects.map((defect) => ({
          status: defect.status,
          severity: defect.severity,
        })),
      ];
      for (const defect of defects) {
        if (defect.status === "potential" || defect.status === "confirmed") {
          openDefects += 1;
          defectsBySeverity.set(
            defect.severity,
            (defectsBySeverity.get(defect.severity) ?? 0) + 1,
          );
          if (defect.status === "confirmed") confirmedDefects += 1;
        } else if (defect.status === "rejected") {
          rejectedDefects += 1;
        }
      }
    }

    flakySessions.sort((a, b) => b.flakyScore - a.flakyScore);
    slowestSessions.sort((a, b) => b.averageMs - a.averageMs);
    recent.sort((a, b) => b.at - a.at);

    const executed = totalsPassed + totalsFailed;

    return {
      project: {
        _id: project._id,
        name: project.name,
      },
      rangeDays: days,
      generatedAt: now,
      kpis: {
        webRuns,
        qaExecutions,
        totalRuns: webRuns + qaExecutions,
        sessions: sessions.length,
        casesExecuted,
        passRate:
          executed > 0 ? Math.round((totalsPassed / executed) * 1000) / 10 : null,
        openDefects,
        confirmedDefects,
        rejectedDefects,
        flakySessions: flakySessions.length,
        averageRunMs:
          durationCount > 0 ? Math.round(durationTotal / durationCount) : null,
      },
      trend: Array.from(buckets.values()),
      outcomes,
      verdicts: Array.from(verdicts.entries())
        .map(([verdict, count]) => ({ verdict, count }))
        .sort((a, b) => b.count - a.count),
      defectsBySeverity: SEVERITIES.map((severity) => ({
        severity,
        count: defectsBySeverity.get(severity) ?? 0,
      })),
      flakySessions: flakySessions.slice(0, 8),
      slowestSessions: slowestSessions.slice(0, 8),
      recent: recent.slice(0, 10),
    };
  },
});
