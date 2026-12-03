import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { testPlanStatus } from "./lib/testPlanValidators";
import { createRunForCases } from "./webRuns";

const MAX_CASES = 200;
const MAX_NAME = 120;
const MAX_DESCRIPTION = 2000;
const now = () => Date.now();

function cleanName(value: string): string {
  const name = value.trim();
  if (name.length < 3) throw new Error("Plan name needs at least 3 characters.");
  return name.slice(0, MAX_NAME);
}

function cleanDescription(value: string | undefined): string | undefined {
  const description = value?.trim();
  return description ? description.slice(0, MAX_DESCRIPTION) : undefined;
}

function assertTargetDate(value: number | undefined) {
  if (value === undefined) return;
  if (!Number.isFinite(value) || value < 0) {
    throw new Error("Target date must be a valid timestamp.");
  }
}

async function assertUniqueName(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  name: string,
  exceptId?: Id<"testPlans">,
) {
  const existing = await ctx.db
    .query("testPlans")
    .withIndex("by_project_name", (q) =>
      q.eq("projectId", projectId).eq("name", name),
    )
    .collect();
  if (
    existing.some(
      (plan) =>
        plan._id !== exceptId && plan.status !== "archived",
    )
  ) {
    throw new Error(`A test plan named "${name}" already exists.`);
  }
}

export const list = query({
  args: {
    projectId: v.id("projects"),
    includeArchived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const plans = await ctx.db
      .query("testPlans")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(200);

    return plans
      .filter((plan) => args.includeArchived || plan.status !== "archived")
      .map((plan) => ({
        ...plan,
        caseCount: plan.caseIds.length,
      }));
  },
});

export const get = query({
  args: { planId: v.id("testPlans") },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan) return null;

    const tests = await ctx.db
      .query("webTests")
      .withIndex("by_project", (q) => q.eq("projectId", plan.projectId))
      .collect();
    const testById = new Map(tests.map((test) => [test._id, test]));
    const planCaseIds = new Set(plan.caseIds);

    const cases = [];
    let missingCount = 0;
    for (const caseId of plan.caseIds) {
      const testCase = await ctx.db.get(caseId);
      if (!testCase) {
        missingCount += 1;
        continue;
      }
      const latestResult = await ctx.db
        .query("webResults")
        .withIndex("by_case", (q) => q.eq("caseId", caseId))
        .order("desc")
        .first();
      cases.push({
        _id: testCase._id,
        testId: testCase.testId,
        testName: testById.get(testCase.testId)?.name ?? "Unknown session",
        code: testCase.code,
        scenario: testCase.scenario,
        description: testCase.description,
        priority: testCase.priority,
        testType: testCase.testType,
        approvalStatus: testCase.approvalStatus,
        expectedResult: testCase.expectedResult,
        lastResult: latestResult
          ? {
              status: latestResult.status,
              executedAt: latestResult.executedAt ?? null,
              runId: latestResult.runId,
            }
          : null,
      });
    }
    cases.sort((a, b) =>
      a.testName === b.testName
        ? a.code.localeCompare(b.code)
        : a.testName.localeCompare(b.testName),
    );

    const available = [];
    for (const test of tests) {
      if (test.archived) continue;
      const testCases = await ctx.db
        .query("webCases")
        .withIndex("by_test", (q) => q.eq("testId", test._id))
        .collect();
      for (const testCase of testCases) {
        if (
          testCase.approvalStatus !== "approved" ||
          planCaseIds.has(testCase._id)
        ) {
          continue;
        }
        available.push({
          _id: testCase._id,
          testId: test._id,
          testName: test.name,
          code: testCase.code,
          scenario: testCase.scenario,
          priority: testCase.priority,
          testType: testCase.testType,
        });
      }
    }
    available.sort((a, b) =>
      a.testName === b.testName
        ? a.code.localeCompare(b.code)
        : a.testName.localeCompare(b.testName),
    );

    return {
      plan: {
        ...plan,
        caseCount: plan.caseIds.length,
      },
      cases,
      missingCount,
      available,
      sessions: tests
        .filter((test) => !test.archived)
        .map((test) => ({ _id: test._id, name: test.name, url: test.url })),
    };
  },
});

export const createPlan = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    targetDate: v.optional(v.number()),
    createdBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");
    const name = cleanName(args.name);
    assertTargetDate(args.targetDate);
    await assertUniqueName(ctx, args.projectId, name);

    const ts = now();
    return await ctx.db.insert("testPlans", {
      projectId: args.projectId,
      name,
      description: cleanDescription(args.description),
      status: "draft",
      targetDate: args.targetDate,
      caseIds: [],
      createdBy: args.createdBy?.trim() || undefined,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const updatePlan = mutation({
  args: {
    planId: v.id("testPlans"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(testPlanStatus),
    targetDate: v.optional(v.number()),
    clearTargetDate: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new Error("Test plan not found");

    let name: string | undefined;
    if (args.name !== undefined) {
      name = cleanName(args.name);
      await assertUniqueName(ctx, plan.projectId, name, plan._id);
    }
    assertTargetDate(args.targetDate);

    await ctx.db.patch(args.planId, {
      ...(name !== undefined ? { name } : {}),
      ...(args.description !== undefined
        ? { description: cleanDescription(args.description) }
        : {}),
      ...(args.status !== undefined ? { status: args.status } : {}),
      ...(args.targetDate !== undefined ? { targetDate: args.targetDate } : {}),
      ...(args.clearTargetDate ? { targetDate: undefined } : {}),
      updatedAt: now(),
    });
    return null;
  },
});

export const addCases = mutation({
  args: {
    planId: v.id("testPlans"),
    caseIds: v.array(v.id("webCases")),
  },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new Error("Test plan not found");
    if (args.caseIds.length === 0) return plan.caseIds.length;

    const next = new Set(plan.caseIds);
    for (const caseId of args.caseIds) {
      const testCase = await ctx.db.get(caseId);
      if (!testCase) throw new Error("Test case not found");
      if (testCase.projectId !== plan.projectId) {
        throw new Error(`Test case ${testCase.code} belongs to another project.`);
      }
      if (testCase.approvalStatus !== "approved") {
        throw new Error(`Test case ${testCase.code} is not approved yet.`);
      }
      next.add(caseId);
    }
    if (next.size > MAX_CASES) {
      throw new Error(`A test plan can hold at most ${MAX_CASES} cases.`);
    }
    await ctx.db.patch(args.planId, {
      caseIds: Array.from(next),
      updatedAt: now(),
    });
    return next.size;
  },
});

export const removeCase = mutation({
  args: {
    planId: v.id("testPlans"),
    caseId: v.id("webCases"),
  },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new Error("Test plan not found");
    await ctx.db.patch(args.planId, {
      caseIds: plan.caseIds.filter((id) => id !== args.caseId),
      updatedAt: now(),
    });
    return null;
  },
});

export const removeMissing = mutation({
  args: { planId: v.id("testPlans") },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new Error("Test plan not found");
    const kept: Id<"webCases">[] = [];
    for (const caseId of plan.caseIds) {
      if (await ctx.db.get(caseId)) kept.push(caseId);
    }
    await ctx.db.patch(args.planId, {
      caseIds: kept,
      updatedAt: now(),
    });
    return plan.caseIds.length - kept.length;
  },
});

export const removePlan = mutation({
  args: { planId: v.id("testPlans") },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.planId);
    return null;
  },
});

export const startRun = mutation({
  args: {
    planId: v.id("testPlans"),
    requestedBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new Error("Test plan not found");
    if (plan.status === "archived") {
      throw new Error("Reopen this plan before running it.");
    }

    const groups = new Map<Id<"webTests">, Id<"webCases">[]>();
    let approved = 0;
    for (const caseId of plan.caseIds) {
      const testCase = await ctx.db.get(caseId);
      if (!testCase || testCase.projectId !== plan.projectId) continue;
      if (testCase.approvalStatus !== "approved") continue;
      const group = groups.get(testCase.testId) ?? [];
      group.push(testCase._id);
      groups.set(testCase.testId, group);
      approved += 1;
    }
    if (approved === 0 || groups.size === 0) {
      throw new Error("This plan has no approved test cases to run.");
    }

    const runIds = [];
    for (const [testId, caseIds] of groups) {
      const runId = await createRunForCases(ctx, {
        testId,
        caseIds,
        requestedBy: args.requestedBy?.trim() || "test plan",
      });
      runIds.push(runId);
    }

    const ts = now();
    await ctx.db.patch(args.planId, {
      status: plan.status === "draft" ? "active" : plan.status,
      lastRunAt: ts,
      updatedAt: ts,
    });
    return { runs: runIds.length, cases: approved };
  },
});
