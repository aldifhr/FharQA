import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import {
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { priority } from "./lib/validators";
import {
  webAuthType,
  webCaseApproval,
  webCaseSource,
  webEnvironment,
  webScope,
  webStep,
  webTestType,
  webTotals,
} from "./lib/webValidators";
import {
  decryptSecret,
  encryptSecret,
  maskUsername,
  type WebAuthSecret,
} from "./lib/webCrypto";
import { authFromEnvironment, resolveWebAuth } from "./lib/webAuth";
import { environmentForProject } from "./environments";

const now = () => Date.now();
const DEFAULT_MAX_PAGES = 10;
const HARD_MAX_PAGES = 40;
const DEFAULT_TIMEOUT_SEC = 120;

export const authInput = v.object({
  type: webAuthType,
  username: v.optional(v.string()),
  password: v.optional(v.string()),
  basicUsername: v.optional(v.string()),
  basicPassword: v.optional(v.string()),
  loginUrl: v.optional(v.string()),
  loginSelector: v.optional(v.string()),
  instructions: v.optional(v.string()),
  headers: v.optional(
    v.array(v.object({ name: v.string(), value: v.string() })),
  ),
});

function assertHttpUrl(value: string, field: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`${field} must be a valid URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${field} must use http or https.`);
  }
  return url.toString();
}

function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^\.+|\.+$/g, "");
}

function normalizeScope(input: {
  mode: string;
  maxPages: number;
  maxDepth: number;
  allowedDomain: string;
  exclusions: string[];
  sessionTimeoutSec: number;
  viewportWidth: number;
  viewportHeight: number;
  urls: string[];
  sitemapUrl?: string;
}) {
  const maxPages = Math.max(
    1,
    Math.min(Math.round(input.maxPages) || DEFAULT_MAX_PAGES, HARD_MAX_PAGES),
  );
  const maxDepth = Math.max(0, Math.min(Math.round(input.maxDepth) || 2, 6));
  const timeout = Math.max(
    15,
    Math.min(Math.round(input.sessionTimeoutSec) || DEFAULT_TIMEOUT_SEC, 900),
  );
  const width = Math.max(320, Math.min(Math.round(input.viewportWidth) || 1440, 3840));
  const height = Math.max(320, Math.min(Math.round(input.viewportHeight) || 900, 2160));
  return {
    mode: input.mode as "full" | "specific_pages" | "sitemap" | "url_list",
    maxPages,
    maxDepth,
    allowedDomain: normalizeDomain(input.allowedDomain),
    exclusions: input.exclusions
      .map((entry) => entry.trim())
      .filter(Boolean)
      .slice(0, 50),
    sessionTimeoutSec: timeout,
    viewportWidth: width,
    viewportHeight: height,
    urls: input.urls.map((entry) => entry.trim()).filter(Boolean).slice(0, 40),
    sitemapUrl: input.sitemapUrl?.trim() || undefined,
  };
}

function sanitize(test: {
  _id: Id<"webTests">;
  _creationTime: number;
  projectId: Id<"projects">;
  name: string;
  url: string;
  environment: "development" | "staging" | "production";
  description?: string;
  prompt?: string;
  authType: "none" | "username_password" | "basic" | "custom";
  authEnc?: string;
  authUsernameMask?: string;
  loginUrl?: string;
  loginSelector?: string;
  authInstructions?: string;
  scope: {
    mode: "full" | "specific_pages" | "sitemap" | "url_list";
    maxPages: number;
    maxDepth: number;
    allowedDomain: string;
    exclusions: string[];
    sessionTimeoutSec: number;
    viewportWidth: number;
    viewportHeight: number;
    urls: string[];
    sitemapUrl?: string;
  };
  testingTypes: Array<
    | "functional"
    | "ui"
    | "form_validation"
    | "navigation"
    | "authentication"
    | "positive"
    | "negative"
    | "boundary"
    | "error_handling"
  >;
  archived: boolean;
  lastRunAt?: number;
  lastRunId?: Id<"webRuns">;
  lastRunStatus?: "queued" | "running" | "completed" | "aborted" | "error";
  lastPassRate?: number;
  createdAt: number;
  updatedAt: number;
}, environmentVariables?: Record<string, string>) {
  const { authEnc, ...safe } = test;
  const environmentAuth = authFromEnvironment(
    test.authType,
    environmentVariables,
  );
  return {
    ...safe,
    hasCredentials: Boolean(authEnc) || Boolean(environmentAuth?.credentials),
    credentialState: authEnc
      ? ("stored" as const)
      : environmentAuth
        ? ("environment" as const)
        : ("none" as const),
    credentialSource: authEnc
      ? ("test" as const)
      : environmentAuth
        ? ("environment" as const)
        : null,
    effectiveAuthType: authEnc
      ? test.authType
      : (environmentAuth?.authType ?? test.authType),
  };
}

async function buildAuthPayload(
  ctx: MutationCtx,
  current: { authType: string; authEnc?: string } | null,
  input: {
    type: "none" | "username_password" | "basic" | "custom";
    username?: string;
    password?: string;
    basicUsername?: string;
    basicPassword?: string;
    headers?: Array<{ name: string; value: string }>;
  },
) {
  if (input.type === "none") {
    return { authEnc: undefined, authUsernameMask: undefined };
  }

  let merged: WebAuthSecret = {};
  if (current?.authEnc && current.authType === input.type) {
    merged = (await decryptSecret(current.authEnc)) ?? {};
  }

  if (input.type === "username_password") {
    const username = input.username?.trim() || merged.username;
    const password = input.password || merged.password;
    if (!username || !password) {
      throw new Error("Username and password are required for this authentication type.");
    }
    merged = { username, password };
  } else if (input.type === "basic") {
    const basicUsername = input.basicUsername?.trim() || merged.basicUsername;
    const basicPassword = input.basicPassword || merged.basicPassword;
    if (!basicUsername || !basicPassword) {
      throw new Error("HTTP Basic authentication needs a username and password.");
    }
    merged = { basicUsername, basicPassword };
  } else {
    const headers: Record<string, string> = {};
    for (const header of input.headers ?? []) {
      const name = header.name.trim();
      if (!name) continue;
      headers[name] = header.value;
    }
    if (Object.keys(headers).length === 0) {
      throw new Error("Custom authentication needs at least one header.");
    }
    merged = { headers };
  }

  return {
    authEnc: await encryptSecret(merged),
    authUsernameMask: maskUsername(
      merged.username ?? merged.basicUsername,
    ),
  };
}

export const listTests = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const tests = await ctx.db
      .query("webTests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .take(100);
    const environment = await environmentForProject(ctx, args.projectId);

    return await Promise.all(
      tests
        .filter((test) => !test.archived)
        .map(async (test) => {
          const cases = await ctx.db
            .query("webCases")
            .withIndex("by_test", (q) => q.eq("testId", test._id))
            .collect();
          const exploration = await ctx.db
            .query("webExplorations")
            .withIndex("by_test", (q) => q.eq("testId", test._id))
            .order("desc")
            .first();
          const run = await ctx.db
            .query("webRuns")
            .withIndex("by_test", (q) => q.eq("testId", test._id))
            .order("desc")
            .first();
          const qaExecution = await ctx.db
            .query("qaExecutions")
            .withIndex("by_test", (q) => q.eq("testId", test._id))
            .order("desc")
            .first();
          return {
            ...sanitize(test, environment?.variables),
            caseCount: cases.length,
            approvedCount: cases.filter((item) => item.approvalStatus === "approved")
              .length,
            explorationStatus: exploration?.status ?? null,
            explorationPages: exploration?.pages.length ?? 0,
            lastExecution: qaExecution
              ? {
                  _id: qaExecution._id,
                  status: qaExecution.status,
                  verdict: qaExecution.verdict ?? null,
                  requestedAt: qaExecution.requestedAt,
                  progress: qaExecution.progress,
                }
              : null,
            lastRun: run
              ? {
                  _id: run._id,
                  status: run.status,
                  requestedAt: run.requestedAt,
                  totals: run.totals,
                }
              : null,
          };
        }),
    );
  },
});

export const getTest = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) return null;
    const environment = await environmentForProject(ctx, test.projectId);
    const cases = await ctx.db
      .query("webCases")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const explorations = await ctx.db
      .query("webExplorations")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(10);
    const runs = await ctx.db
      .query("webRuns")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(10);
    const defects = await ctx.db
      .query("webDefects")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(100);

    return {
      test: sanitize(test, environment?.variables),
      cases: cases.sort((a, b) => a.code.localeCompare(b.code)),
      caseCounts: {
        total: cases.length,
        approved: cases.filter((item) => item.approvalStatus === "approved").length,
        draft: cases.filter((item) => item.approvalStatus === "draft").length,
        rejected: cases.filter((item) => item.approvalStatus === "rejected").length,
      },
      explorations,
      latestExploration: explorations[0] ?? null,
      runs,
      latestRun: runs[0] ?? null,
      defects,
    };
  },
});

export const createTest = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    url: v.string(),
    environment: webEnvironment,
    description: v.optional(v.string()),
    prompt: v.optional(v.string()),
    auth: authInput,
    scope: webScope,
    testingTypes: v.array(webTestType),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");
    const name = args.name.trim();
    if (name.length < 3) throw new Error("Test name needs at least 3 characters.");
    // A session can start from chat alone; it gets its URL when the human
    // pastes one, so an empty URL is valid at creation time.
    const rawUrl = args.url.trim();
    const url = rawUrl ? assertHttpUrl(rawUrl, "Target website URL") : "";
    const parsed = url ? new URL(url) : null;
    const scope = normalizeScope({
      ...args.scope,
      allowedDomain: args.scope.allowedDomain || parsed?.hostname || "",
    });
    if (url && !scope.allowedDomain) {
      throw new Error("Allowed domain is required.");
    }
    const testingTypes = Array.from(new Set(args.testingTypes));
    if (testingTypes.length === 0) {
      throw new Error("Select at least one testing type.");
    }
    if (args.auth.loginUrl?.trim()) {
      assertHttpUrl(args.auth.loginUrl, "Login URL");
    }

    const existing = await ctx.db
      .query("webTests")
      .withIndex("by_project_name", (q) =>
        q.eq("projectId", args.projectId).eq("name", name),
      )
      .first();
    if (existing && !existing.archived) {
      throw new Error(`A website test named "${name}" already exists.`);
    }

    const auth = await buildAuthPayload(ctx, null, args.auth);
    const ts = now();
    return await ctx.db.insert("webTests", {
      projectId: args.projectId,
      name,
      url,
      environment: args.environment,
      description: args.description?.trim() || undefined,
      prompt: args.prompt?.trim().slice(0, 8000) || undefined,
      authType: args.auth.type,
      ...auth,
      loginUrl: args.auth.loginUrl?.trim() || undefined,
      loginSelector: args.auth.loginSelector?.trim() || undefined,
      authInstructions: args.auth.instructions?.trim() || undefined,
      scope,
      testingTypes,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const updateTest = mutation({
  args: {
    testId: v.id("webTests"),
    name: v.optional(v.string()),
    url: v.optional(v.string()),
    environment: v.optional(webEnvironment),
    description: v.optional(v.string()),
    prompt: v.optional(v.string()),
    auth: v.optional(authInput),
    scope: v.optional(webScope),
    testingTypes: v.optional(v.array(webTestType)),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Website test not found");

    const name = args.name?.trim();
    if (name !== undefined && name.length < 3) {
      throw new Error("Test name needs at least 3 characters.");
    }
    const nextUrl =
      args.url !== undefined
        ? assertHttpUrl(args.url, "Target website URL")
        : undefined;
    if (args.auth?.loginUrl?.trim()) {
      assertHttpUrl(args.auth.loginUrl, "Login URL");
    }

    let auth:
      | { authEnc: string | undefined; authUsernameMask: string | undefined }
      | undefined;
    if (args.auth) {
      auth = await buildAuthPayload(ctx, test, args.auth);
    }

    // A session can be created from chat before its URL is known. When the
    // URL arrives, fill the scope domain the session was missing.
    const scopeInput =
      args.scope ??
      (nextUrl && !test.scope.allowedDomain
        ? {
            ...test.scope,
            allowedDomain: new URL(nextUrl).hostname,
          }
        : null);
    const scope = scopeInput
      ? normalizeScope({
          ...scopeInput,
          allowedDomain: scopeInput.allowedDomain || test.scope.allowedDomain,
        })
      : undefined;

    await ctx.db.patch(args.testId, {
      ...(name !== undefined ? { name } : {}),
      ...(nextUrl !== undefined ? { url: nextUrl } : {}),
      ...(args.environment !== undefined ? { environment: args.environment } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim() || undefined }
        : {}),
      ...(args.prompt !== undefined
        ? { prompt: args.prompt.trim().slice(0, 8000) || undefined }
        : {}),
      ...(args.auth
        ? {
            authType: args.auth.type,
            authEnc: auth?.authEnc,
            authUsernameMask: auth?.authUsernameMask,
            loginUrl: args.auth.loginUrl?.trim() || undefined,
            loginSelector: args.auth.loginSelector?.trim() || undefined,
            authInstructions: args.auth.instructions?.trim() || undefined,
          }
        : {}),
      ...(scope ? { scope } : {}),
      ...(args.testingTypes !== undefined
        ? { testingTypes: Array.from(new Set(args.testingTypes)) }
        : {}),
      updatedAt: now(),
    });
    return null;
  },
});

export const archiveTest = mutation({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.testId, { archived: true, updatedAt: now() });
  },
});

export const listCases = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("webCases")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
  },
});

export const createCase = mutation({
  args: {
    testId: v.id("webTests"),
    scenario: v.string(),
    description: v.optional(v.string()),
    preconditions: v.optional(v.string()),
    steps: v.array(webStep),
    testData: v.optional(v.string()),
    expectedResult: v.string(),
    priority,
    testType: webTestType,
    approvalStatus: v.optional(webCaseApproval),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Website test not found");
    const scenario = args.scenario.trim();
    const expectedResult = args.expectedResult.trim();
    if (scenario.length < 3) throw new Error("Scenario needs at least 3 characters.");
    if (expectedResult.length < 3) {
      throw new Error("Expected result is required.");
    }
    if (args.steps.length === 0) throw new Error("Add at least one step.");
    const cases = await ctx.db
      .query("webCases")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    const next = cases.reduce((max, item) => {
      const match = /^TC-(\d+)$/.exec(item.code);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    const code = `TC-${String(next + 1).padStart(3, "0")}`;
    const ts = now();
    return await ctx.db.insert("webCases", {
      testId: args.testId,
      projectId: test.projectId,
      code,
      scenario,
      description: args.description?.trim() || scenario,
      preconditions: args.preconditions?.trim() || undefined,
      steps: args.steps,
      testData: args.testData?.trim() || undefined,
      expectedResult,
      priority: args.priority,
      testType: args.testType,
      approvalStatus: args.approvalStatus ?? "draft",
      source: "manual",
      observations: [],
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const updateCase = mutation({
  args: {
    caseId: v.id("webCases"),
    scenario: v.optional(v.string()),
    description: v.optional(v.string()),
    preconditions: v.optional(v.string()),
    steps: v.optional(v.array(webStep)),
    testData: v.optional(v.string()),
    expectedResult: v.optional(v.string()),
    priority: v.optional(priority),
    testType: v.optional(webTestType),
  },
  handler: async (ctx, args) => {
    const testCase = await ctx.db.get(args.caseId);
    if (!testCase) throw new Error("Test case not found");
    if (args.scenario !== undefined && args.scenario.trim().length < 3) {
      throw new Error("Scenario needs at least 3 characters.");
    }
    if (args.steps !== undefined && args.steps.length === 0) {
      throw new Error("A test case needs at least one step.");
    }
    await ctx.db.patch(args.caseId, {
      ...(args.scenario !== undefined ? { scenario: args.scenario.trim() } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim() || args.scenario || testCase.scenario }
        : {}),
      ...(args.preconditions !== undefined
        ? { preconditions: args.preconditions.trim() || undefined }
        : {}),
      ...(args.steps !== undefined ? { steps: args.steps } : {}),
      ...(args.testData !== undefined
        ? { testData: args.testData.trim() || undefined }
        : {}),
      ...(args.expectedResult !== undefined
        ? { expectedResult: args.expectedResult.trim() }
        : {}),
      ...(args.priority !== undefined ? { priority: args.priority } : {}),
      ...(args.testType !== undefined ? { testType: args.testType } : {}),
      updatedAt: now(),
    });
    return null;
  },
});

export const setCaseApproval = mutation({
  args: { caseId: v.id("webCases"), approvalStatus: webCaseApproval },
  handler: async (ctx, args) => {
    const testCase = await ctx.db.get(args.caseId);
    if (!testCase) throw new Error("Test case not found");
    await ctx.db.patch(args.caseId, {
      approvalStatus: args.approvalStatus,
      updatedAt: now(),
    });
  },
});

export const bulkApprove = mutation({
  args: { testId: v.id("webTests"), approvalStatus: webCaseApproval },
  handler: async (ctx, args) => {
    const cases = await ctx.db
      .query("webCases")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    for (const item of cases) {
      await ctx.db.patch(item._id, {
        approvalStatus: args.approvalStatus,
        updatedAt: now(),
      });
    }
    return cases.length;
  },
});

export const deleteCase = mutation({
  args: { caseId: v.id("webCases") },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.caseId);
  },
});

export const saveGeneratedCases = mutation({
  args: {
    testId: v.id("webTests"),
    source: webCaseSource,
    replaceDrafts: v.optional(v.boolean()),
    cases: v.array(
      v.object({
        scenario: v.string(),
        description: v.string(),
        preconditions: v.optional(v.string()),
        steps: v.array(webStep),
        testData: v.optional(v.string()),
        expectedResult: v.string(),
        priority,
        testType: webTestType,
        observations: v.array(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Website test not found");
    if (args.cases.length === 0) throw new Error("No test cases were produced.");
    const existing = await ctx.db
      .query("webCases")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();

    if (args.replaceDrafts) {
      for (const item of existing) {
        if (item.approvalStatus === "draft" && item.source !== "manual") {
          await ctx.db.delete(item._id);
        }
      }
    }

    const kept = args.replaceDrafts
      ? existing.filter(
          (item) => item.approvalStatus !== "draft" || item.source === "manual",
        )
      : existing;
    let next = kept.reduce((max, item) => {
      const match = /^TC-(\d+)$/.exec(item.code);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);

    const ts = now();
    for (const item of args.cases.slice(0, 60)) {
      next += 1;
      await ctx.db.insert("webCases", {
        testId: args.testId,
        projectId: test.projectId,
        code: `TC-${String(next).padStart(3, "0")}`,
        scenario: item.scenario.trim(),
        description: item.description.trim() || item.scenario.trim(),
        preconditions: item.preconditions?.trim() || undefined,
        steps: item.steps,
        testData: item.testData?.trim() || undefined,
        expectedResult: item.expectedResult.trim(),
        priority: item.priority,
        testType: item.testType,
        approvalStatus: "draft",
        source: args.source,
        observations: item.observations.slice(0, 20),
        createdAt: ts,
        updatedAt: ts,
      });
    }
    return args.cases.length;
  },
});

export const listExplorations = query({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("webExplorations")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .take(20);
  },
});

export const getExploration = query({
  args: { explorationId: v.id("webExplorations") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.explorationId);
  },
});

export const generationContext = internalQuery({
  args: { testId: v.id("webTests") },
  handler: async (ctx, args) => {
    const test = await ctx.db.get(args.testId);
    if (!test) throw new Error("Website test not found");
    const auth = await resolveWebAuth(ctx, test);
    const exploration = await ctx.db
      .query("webExplorations")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .order("desc")
      .first();
    if (!exploration || exploration.status !== "completed") {
      throw new Error("Run a completed website exploration before generating test cases.");
    }
    const existing = await ctx.db
      .query("webCases")
      .withIndex("by_test", (q) => q.eq("testId", args.testId))
      .collect();
    return {
      test: {
        name: test.name,
        url: test.url,
        environment: test.environment,
        testingTypes: test.testingTypes,
        authType: auth.authType,
        scope: test.scope,
      },
      exploration: {
        _id: exploration._id,
        pages: exploration.pages,
        limitations: exploration.limitations,
        authRequired: exploration.authRequired,
        loginSucceeded: exploration.loginSucceeded ?? null,
      },
      existingCodes: existing.map((item) => item.code),
    };
  },
});

export const totalsForRun = async (
  ctx: MutationCtx,
  runId: Id<"webRuns">,
): Promise<{
  totals: {
    total: number;
    passed: number;
    failed: number;
    blocked: number;
    skipped: number;
    notRun: number;
    needsReview: number;
  };
  completed: number;
}> => {
  const results = await ctx.db
    .query("webResults")
    .withIndex("by_run", (q) => q.eq("runId", runId))
    .collect();
  const totals = {
    total: results.length,
    passed: 0,
    failed: 0,
    blocked: 0,
    skipped: 0,
    notRun: 0,
    needsReview: 0,
  };
  for (const result of results) {
    if (result.status === "passed") totals.passed += 1;
    else if (result.status === "failed") totals.failed += 1;
    else if (result.status === "blocked") totals.blocked += 1;
    else if (result.status === "skipped") totals.skipped += 1;
    else if (result.status === "needs_review") totals.needsReview += 1;
    else totals.notRun += 1;
  }
  return { totals, completed: results.length - totals.notRun };
};

export const emptyTotals = {
  total: 0,
  passed: 0,
  failed: 0,
  blocked: 0,
  skipped: 0,
  notRun: 0,
  needsReview: 0,
} as const;

export const webTotalsValidator = webTotals;
