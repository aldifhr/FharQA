import { v } from "convex/values";
import { query } from "./_generated/server";
import { resolveWebAuth } from "./lib/webAuth";

function iso(value: number | undefined): string | null {
  return value ? new Date(value).toISOString() : null;
}

export const getReport = query({
  args: {
    testId: v.id("webTests"),
    runId: v.optional(v.id("webRuns")),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) return null;
    const auth = await resolveWebAuth(ctx, test);

    const run = args.runId
      ? await ctx.db.get(args.runId)
      : await ctx.db
          .query("webRuns")
          .withIndex("by_test", (q) => q.eq("testId", args.testId))
          .order("desc")
          .first();

    const exploration = run?.explorationId
      ? await ctx.db.get(run.explorationId)
      : await ctx.db
          .query("webExplorations")
          .withIndex("by_test", (q) => q.eq("testId", args.testId))
          .order("desc")
          .first();

    const results = run
      ? await ctx.db
          .query("webResults")
          .withIndex("by_run", (q) => q.eq("runId", run._id))
          .collect()
      : [];

    const defects = run
      ? await ctx.db
          .query("webDefects")
          .withIndex("by_run", (q) => q.eq("runId", run._id))
          .collect()
      : await ctx.db
          .query("webDefects")
          .withIndex("by_test", (q) => q.eq("testId", args.testId))
          .order("desc")
          .take(100);

    const audits = run
      ? await ctx.db
          .query("webAudit")
          .withIndex("by_run", (q) => q.eq("runId", run._id))
          .order("desc")
          .take(200)
      : [];

    const sorted = results.sort((a, b) => a.caseCode.localeCompare(b.caseCode));
    const totals = run?.totals ?? {
      total: 0,
      passed: 0,
      failed: 0,
      blocked: 0,
      skipped: 0,
      notRun: 0,
      needsReview: 0,
    };
    const executed =
      totals.passed + totals.failed + totals.blocked + totals.needsReview;
    const passRate = executed > 0 ? totals.passed / executed : null;
    const accessiblePages =
      exploration?.pages.filter((page) => page.accessible).length ?? 0;

    const failedCases = sorted
      .filter((result) => result.status === "failed")
      .map((result) => ({
        code: result.caseCode,
        scenario: result.scenario,
        expectedResult: result.expectedResult,
        actualResult: result.actualResult ?? null,
        durationMs: result.durationMs ?? null,
      }));
    const blockedCases = sorted
      .filter(
        (result) =>
          result.status === "blocked" || result.status === "needs_review",
      )
      .map((result) => ({
        code: result.caseCode,
        scenario: result.scenario,
        status: result.status,
        actualResult: result.actualResult ?? null,
      }));

    let assessment: string;
    if (!run) {
      assessment =
        "Not executed. Explore the website, generate test cases, and approve at least one case before a QA assessment can be made.";
    } else if (executed === 0) {
      assessment =
        "Not executed. The run exists but no case has produced a verified browser result.";
    } else if (totals.failed > 0) {
      assessment = `Fail. ${totals.failed} of ${executed} executed case(s) failed explicit verification. Review the failed cases and potential defects before release.`;
    } else if (totals.blocked > 0 || totals.needsReview > 0) {
      assessment = `Needs review. ${totals.blocked + totals.needsReview} case(s) were inconclusive or require human confirmation. Do not treat this run as a pass.`;
    } else if (totals.passed === totals.total && totals.total > 0) {
      assessment = `Pass. All ${totals.total} approved case(s) passed their explicit browser verification.`;
    } else {
      assessment = `Incomplete. ${totals.passed} case(s) passed, but ${totals.notRun} approved case(s) were not executed.`;
    }

    const evidence = sorted.flatMap((result) =>
      result.evidence.map((item) => ({
        caseCode: result.caseCode,
        scenario: result.scenario,
        ...item,
      })),
    );

    const humanOverrides = audits.filter(
      (entry) =>
        entry.action === "result.override" ||
        entry.action === "result.needs_review" ||
        entry.action === "defect.review",
    );

    return {
      generatedAt: Date.now(),
      test: {
        id: test._id,
        name: test.name,
        url: test.url,
        environment: test.environment,
        description: test.description ?? null,
        authType: auth.authType,
        credentialsIncluded: false,
        testingTypes: test.testingTypes,
        scope: test.scope,
      },
      website: {
        url: test.url,
        allowedDomain: test.scope.allowedDomain,
        environment: test.environment,
        authentication: auth.authType,
      },
      exploration: exploration
        ? {
            id: exploration._id,
            status: exploration.status,
            requestedAt: iso(exploration.requestedAt),
            startedAt: iso(exploration.startedAt),
            finishedAt: iso(exploration.finishedAt),
            durationMs: exploration.durationMs ?? null,
            pageCount: exploration.pages.length,
            accessiblePages,
            excludedPages: exploration.pages.filter((page) => !page.accessible)
              .length,
            pages: exploration.pages.map((page) => ({
              url: page.url,
              title: page.title,
              status: page.status,
              depth: page.depth,
              accessible: page.accessible,
              note: page.note ?? null,
              forms: page.forms.length,
              inputs: page.inputs.length,
              links: page.links.length,
              consoleErrors: page.consoleErrors,
              networkFailures: page.networkFailures,
            })),
            limitations: exploration.limitations,
            authRequired: exploration.authRequired,
            loginSucceeded: exploration.loginSucceeded ?? null,
            sitemapUsed: exploration.sitemapUsed,
            error: exploration.error ?? null,
          }
        : null,
      run: run
        ? {
            id: run._id,
            status: run.status,
            requestedAt: iso(run.requestedAt),
            startedAt: iso(run.startedAt),
            finishedAt: iso(run.finishedAt),
            durationMs: run.durationMs ?? null,
            requestedBy: run.requestedBy ?? null,
            retryOf: run.retryOf ?? null,
            cancelRequested: run.cancelRequested,
            error: run.error ?? null,
          }
        : null,
      summary: {
        totals,
        executed,
        passRate,
        executionProgress:
          totals.total > 0 ? totals.total - totals.notRun : 0,
        totalCases: totals.total,
        approvedCases: totals.total,
        explorationCoverage: accessiblePages,
      },
      results: sorted.map((result) => ({
        id: result._id,
        code: result.caseCode,
        scenario: result.scenario,
        testType: result.testType,
        priority: result.priority,
        status: result.status,
        expectedResult: result.expectedResult,
        actualResult: result.actualResult ?? null,
        durationMs: result.durationMs ?? null,
        executedAt: iso(result.executedAt),
        verification: result.verification ?? null,
        evidence: result.evidence,
        consoleErrors: result.consoleErrors,
        networkFailures: result.networkFailures,
        source: result.source,
        confirmedBy: result.confirmedBy ?? null,
        confirmedAt: iso(result.confirmedAt),
        comments: result.comments,
        needsReview:
          result.status === "blocked" || result.status === "needs_review",
      })),
      failedCases,
      blockedCases,
      defects: defects.map((defect) => ({
        code: defect.code,
        title: defect.title,
        description: defect.description,
        status: defect.status,
        severity: defect.severity,
        priority: defect.priority,
        environment: defect.environment,
        stepsToReproduce: defect.stepsToReproduce,
        expectedResult: defect.expectedResult,
        actualResult: defect.actualResult,
        evidence: defect.evidence,
        relatedCaseCode: defect.relatedCaseCode ?? null,
        reviewedBy: defect.reviewedBy ?? null,
      })),
      evidence,
      limitations: [
        ...(exploration?.limitations ?? []),
        ...(exploration?.pages
          .filter((page) => !page.accessible)
          .map(
            (page) =>
              `${page.url} was not explored: ${page.note ?? "inaccessible page"}.`,
          ) ?? []),
        ...(run?.error ? [`Execution limitation: ${run.error}`] : []),
        "Exploration only follows in-domain links. CAPTCHA, MFA, and access-control mechanisms are never bypassed.",
        "Forms are detected but not submitted during exploration. Generated form cases verify field presence and constraints unless a human edits them.",
      ],
      manualReview: humanOverrides.map((entry) => ({
        action: entry.action,
        actor: entry.actor,
        note: entry.note ?? null,
        at: iso(entry.createdAt),
      })),
      assessment,
    };
  },
});
