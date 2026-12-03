import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { detectedCli, envVariable, priority, pullRequestFields } from "./lib/validators";
import {
  webAuthType,
  webCaseApproval,
  webCaseSource,
  webComment,
  webDefectStatus,
  webEnvironment,
  webEvidence,
  webJobStatus,
  webPage,
  webResultStatus,
  webRunStatus,
  webScope,
  webSeverity,
  webStep,
  webTestType,
  webTotals,
  webVerification,
} from "./lib/webValidators";
import { testPlanStatus } from "./lib/testPlanValidators";
import {
  qaAssertion,
  qaEdgeKind,
  qaElement,
  qaExecutionStatus,
  qaFindingSeverity,
  qaForm,
  qaGoalCategory,
  qaGoalSource,
  qaGoalStatus,
  qaPageType,
  qaStepPhase,
  qaVerdict,
  qaVerificationResult,
} from "./lib/qaValidators";

export default defineSchema({
  projects: defineTable({
    slug: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    rootPath: v.optional(v.string()),
    // Legacy: no longer written or accepted. Kept optional so older rows still validate.
    baseUrl: v.optional(v.string()),
    archived: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_archived", ["archived"]),

  testEnvironments: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    isDefault: v.boolean(),
    variables: v.array(envVariable),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId", "updatedAt"])
    .index("by_project_name", ["projectId", "name"]),

  webTests: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    url: v.string(),
    environment: webEnvironment,
    description: v.optional(v.string()),
    prompt: v.optional(v.string()),
    authType: webAuthType,
    authEnc: v.optional(v.string()),
    authUsernameMask: v.optional(v.string()),
    loginUrl: v.optional(v.string()),
    loginSelector: v.optional(v.string()),
    authInstructions: v.optional(v.string()),
    scope: webScope,
    testingTypes: v.array(webTestType),
    archived: v.boolean(),
    lastRunAt: v.optional(v.number()),
    lastRunId: v.optional(v.id("webRuns")),
    lastRunStatus: v.optional(webRunStatus),
    lastPassRate: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId", "updatedAt"])
    .index("by_project_name", ["projectId", "name"])
    .index("by_archived", ["archived"]),

  testPlans: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    status: testPlanStatus,
    targetDate: v.optional(v.number()),
    caseIds: v.array(v.id("webCases")),
    createdBy: v.optional(v.string()),
    lastRunAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId", "updatedAt"])
    .index("by_project_name", ["projectId", "name"]),

  webExplorations: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    status: webJobStatus,
    pages: v.array(webPage),
    limitations: v.array(v.string()),
    progress: v.object({
      explored: v.number(),
      queued: v.number(),
      total: v.number(),
    }),
    authRequired: v.boolean(),
    loginSucceeded: v.optional(v.boolean()),
    sitemapUsed: v.boolean(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    error: v.optional(v.string()),
    artifactDir: v.optional(v.string()),
    requestedAt: v.number(),
  })
    .index("by_test", ["testId", "requestedAt"])
    .index("by_status_requested", ["status", "requestedAt"]),

  webCases: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    code: v.string(),
    scenario: v.string(),
    description: v.string(),
    preconditions: v.optional(v.string()),
    steps: v.array(webStep),
    testData: v.optional(v.string()),
    expectedResult: v.string(),
    priority,
    testType: webTestType,
    approvalStatus: webCaseApproval,
    source: webCaseSource,
    observations: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_test", ["testId", "code"])
    .index("by_test_approval", ["testId", "approvalStatus"]),

  webRuns: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    explorationId: v.optional(v.id("webExplorations")),
    status: webRunStatus,
    requestedBy: v.optional(v.string()),
    requestedAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    totals: webTotals,
    progress: v.object({
      completed: v.number(),
      total: v.number(),
    }),
    cancelRequested: v.boolean(),
    error: v.optional(v.string()),
    retryOf: v.optional(v.id("webRuns")),
  })
    .index("by_test", ["testId", "requestedAt"])
    .index("by_status_requested", ["status", "requestedAt"]),

  webResults: defineTable({
    runId: v.id("webRuns"),
    testId: v.id("webTests"),
    caseId: v.id("webCases"),
    caseCode: v.string(),
    scenario: v.string(),
    testType: webTestType,
    priority,
    status: webResultStatus,
    expectedResult: v.string(),
    actualResult: v.optional(v.string()),
    durationMs: v.optional(v.number()),
    evidence: v.array(webEvidence),
    consoleErrors: v.array(v.string()),
    networkFailures: v.array(v.string()),
    logs: v.array(v.string()),
    verification: v.optional(webVerification),
    source: v.union(
      v.literal("browser"),
      v.literal("human"),
      v.literal("ai"),
    ),
    confirmedBy: v.optional(v.string()),
    confirmedAt: v.optional(v.number()),
    comments: v.array(webComment),
    startedAt: v.optional(v.number()),
    executedAt: v.optional(v.number()),
  })
    .index("by_run", ["runId"])
    .index("by_case", ["caseId"]),

  webDefects: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    runId: v.optional(v.id("webRuns")),
    resultId: v.optional(v.id("webResults")),
    caseId: v.optional(v.id("webCases")),
    code: v.string(),
    title: v.string(),
    description: v.string(),
    stepsToReproduce: v.array(v.string()),
    expectedResult: v.string(),
    actualResult: v.string(),
    severity: webSeverity,
    priority,
    environment: webEnvironment,
    evidence: v.array(webEvidence),
    relatedCaseCode: v.optional(v.string()),
    status: webDefectStatus,
    source: v.union(v.literal("ai"), v.literal("human")),
    reviewedBy: v.optional(v.string()),
    reviewedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_test", ["testId", "createdAt"])
    .index("by_run", ["runId"])
    .index("by_status", ["testId", "status"]),

  webAudit: defineTable({
    testId: v.id("webTests"),
    runId: v.optional(v.id("webRuns")),
    resultId: v.optional(v.id("webResults")),
    action: v.string(),
    actor: v.string(),
    fromStatus: v.optional(v.string()),
    toStatus: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_result", ["resultId", "createdAt"])
    .index("by_run", ["runId", "createdAt"]),

  runLogs: defineTable({
    runId: v.string(),
    kind: v.literal("website"),
    stream: v.union(
      v.literal("stdout"),
      v.literal("stderr"),
      v.literal("system"),
    ),
    line: v.string(),
    ts: v.number(),
  }).index("by_run", ["kind", "runId", "ts"]),

  runnerStatus: defineTable({
    key: v.string(),
    version: v.string(),
    artifactsUrl: v.string(),
    lastSeen: v.number(),
    host: v.optional(v.string()),
    pid: v.optional(v.number()),
    clis: v.optional(v.array(detectedCli)),
  }).index("by_key", ["key"]),

  settings: defineTable({
    key: v.string(),
    aiApiKey: v.optional(v.string()),
    aiBaseUrl: v.optional(v.string()),
    aiModel: v.optional(v.string()),
    codexModel: v.optional(v.string()),
    customApiKey: v.optional(v.string()),
    customBaseUrl: v.optional(v.string()),
    customModel: v.optional(v.string()),
    customProviders: v.optional(
      v.array(
        v.object({
          id: v.string(),
          label: v.string(),
          baseUrl: v.string(),
          apiKey: v.optional(v.string()),
          model: v.optional(v.string()),
        }),
      ),
    ),
    opencodeModel: v.optional(v.string()),
    opencodeAgent: v.optional(v.string()),
    defaultProvider: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  tools: defineTable({
    projectId: v.id("projects"),
    provider: v.string(),
    status: v.string(),
    account: v.optional(v.string()),
    accountUrl: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    scopes: v.optional(v.array(v.string())),
    repository: v.optional(v.string()),
    token: v.optional(v.string()),
    error: v.optional(v.string()),
    connectedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_provider", ["projectId", "provider"]),

  pullRequests: defineTable({
    projectId: v.id("projects"),
    repository: v.string(),
    ...pullRequestFields,
  })
    .index("by_project", ["projectId", "updatedAt"])
    .index("by_project_number", ["projectId", "repository", "number"]),

  projectPlugins: defineTable({
    projectId: v.id("projects"),
    key: v.string(),
    enabled: v.boolean(),
    config: v.optional(v.string()),
    installedAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_key", ["projectId", "key"]),

  toolOauthStates: defineTable({
    state: v.string(),
    projectId: v.id("projects"),
    provider: v.string(),
    returnUrl: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_state", ["state"])
    .index("by_created", ["createdAt"]),

  graphPages: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    path: v.string(),
    url: v.string(),
    title: v.string(),
    pageType: qaPageType,
    authRequired: v.boolean(),
    summary: v.string(),
    headings: v.array(v.string()),
    elements: v.array(qaElement),
    forms: v.array(qaForm),
    screenshot: v.optional(v.string()),
    lastExplorationId: v.optional(v.id("webExplorations")),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    contentHash: v.string(),
    stale: v.boolean(),
  })
    .index("by_test", ["testId", "lastSeenAt"])
    .index("by_test_path", ["testId", "path"])
    .index("by_project", ["projectId", "lastSeenAt"]),

  graphEdges: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    fromPath: v.string(),
    toPath: v.string(),
    kind: qaEdgeKind,
    label: v.string(),
    lastSeenAt: v.number(),
    stale: v.boolean(),
  })
    .index("by_test", ["testId"])
    .index("by_test_from", ["testId", "fromPath"]),

  graphJourneys: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    key: v.string(),
    name: v.string(),
    description: v.string(),
    steps: v.array(
      v.object({
        path: v.string(),
        action: v.string(),
        expected: v.string(),
      }),
    ),
    preconditions: v.string(),
    expectedOutcome: v.string(),
    confidence: v.number(),
    source: v.union(
      v.literal("discovered"),
      v.literal("ai"),
      v.literal("user"),
    ),
    stale: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_test", ["testId", "updatedAt"])
    .index("by_test_key", ["testId", "key"]),

  qaGoals: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    title: v.string(),
    description: v.string(),
    preconditions: v.optional(v.string()),
    expectedOutcome: v.string(),
    verification: v.array(v.string()),
    relatedPages: v.array(v.string()),
    priority,
    category: qaGoalCategory,
    status: qaGoalStatus,
    source: qaGoalSource,
    createdBy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastExecutionId: v.optional(v.id("qaExecutions")),
    lastVerdict: v.optional(qaVerdict),
    lastRunAt: v.optional(v.number()),
  })
    .index("by_test", ["testId", "updatedAt"])
    .index("by_test_status", ["testId", "status"])
    .index("by_project", ["projectId", "updatedAt"]),

  qaExecutions: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    goalIds: v.array(v.id("qaGoals")),
    status: qaExecutionStatus,
    verdict: v.optional(qaVerdict),
    requestedBy: v.optional(v.string()),
    requestedAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    cancelRequested: v.boolean(),
    progress: v.object({
      completed: v.number(),
      total: v.number(),
    }),
    agentMode: v.union(v.literal("ai"), v.literal("heuristic")),
    model: v.optional(v.string()),
    summary: v.optional(v.string()),
    error: v.optional(v.string()),
    artifactDir: v.optional(v.string()),
    retryOf: v.optional(v.id("qaExecutions")),
  })
    .index("by_test", ["testId", "requestedAt"])
    .index("by_status_requested", ["status", "requestedAt"])
    .index("by_project", ["projectId", "requestedAt"]),

  qaGoalResults: defineTable({
    executionId: v.id("qaExecutions"),
    goalId: v.id("qaGoals"),
    testId: v.id("webTests"),
    status: v.union(
      v.literal("not_run"),
      v.literal("running"),
      v.literal("completed"),
    ),
    verdict: qaVerdict,
    reasoning: v.string(),
    confidence: v.number(),
    expectedOutcome: v.string(),
    actualOutcome: v.string(),
    verification: v.array(qaVerificationResult),
    assertions: v.array(
      v.object({
        kind: v.string(),
        expected: v.string(),
        requirement: v.string(),
        ref: v.optional(v.string()),
        met: v.boolean(),
        detail: v.string(),
      }),
    ),
    steps: v.number(),
    evidence: v.array(webEvidence),
    consoleErrors: v.array(v.string()),
    networkFailures: v.array(v.string()),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    defectCode: v.optional(v.string()),
  })
    .index("by_execution", ["executionId"])
    .index("by_goal", ["goalId"])
    .index("by_test", ["testId"]),

  qaExploreRuns: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("error"),
    ),
    requestedBy: v.optional(v.string()),
    requestedAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    summary: v.optional(v.string()),
    error: v.optional(v.string()),
    model: v.optional(v.string()),
    artifactKey: v.optional(v.string()),
    counts: v.object({
      agents: v.number(),
      cases: v.number(),
      verified: v.number(),
      issues: v.number(),
      bugs: v.number(),
    }),
    progress: v.object({
      running: v.number(),
      done: v.number(),
      total: v.number(),
    }),
  })
    .index("by_test", ["testId", "requestedAt"])
    .index("by_status_requested", ["status", "requestedAt"]),

  qaExploreAgents: defineTable({
    runId: v.id("qaExploreRuns"),
    testId: v.id("webTests"),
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
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    summary: v.optional(v.string()),
    error: v.optional(v.string()),
    steps: v.number(),
    cases: v.number(),
    issues: v.number(),
    bugs: v.number(),
  }).index("by_run", ["runId", "key"]),

  qaExploreEvents: defineTable({
    runId: v.id("qaExploreRuns"),
    testId: v.id("webTests"),
    agentKey: v.optional(v.string()),
    kind: v.string(),
    message: v.string(),
    detail: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_run", ["runId", "createdAt"]),

  qaExploreFindings: defineTable({
    runId: v.id("qaExploreRuns"),
    testId: v.id("webTests"),
    agentKey: v.optional(v.string()),
    title: v.string(),
    description: v.string(),
    severity: webSeverity,
    status: v.union(
      v.literal("needs_review"),
      v.literal("confirmed"),
      v.literal("rejected"),
    ),
    stepsToReproduce: v.array(v.string()),
    expectedResult: v.string(),
    actualResult: v.string(),
    path: v.optional(v.string()),
    evidence: v.array(webEvidence),
    createdAt: v.number(),
  }).index("by_run", ["runId", "createdAt"]),

  qaSteps: defineTable({
    executionId: v.id("qaExecutions"),
    goalId: v.id("qaGoals"),
    index: v.number(),
    phase: qaStepPhase,
    observation: v.optional(v.string()),
    action: v.optional(v.string()),
    target: v.optional(v.string()),
    value: v.optional(v.string()),
    result: v.optional(v.string()),
    url: v.optional(v.string()),
    screenshot: v.optional(v.string()),
    reasoning: v.optional(v.string()),
    ts: v.number(),
  })
    .index("by_execution", ["executionId", "index"])
    .index("by_goal", ["goalId", "index"]),

  qaDefects: defineTable({
    testId: v.id("webTests"),
    projectId: v.id("projects"),
    executionId: v.id("qaExecutions"),
    goalId: v.id("qaGoals"),
    resultId: v.optional(v.id("qaGoalResults")),
    code: v.string(),
    title: v.string(),
    description: v.string(),
    severity: qaFindingSeverity,
    status: v.union(
      v.literal("potential"),
      v.literal("confirmed"),
      v.literal("rejected"),
    ),
    expected: v.string(),
    actual: v.string(),
    stepsToReproduce: v.array(v.string()),
    evidence: v.array(webEvidence),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_test", ["testId", "createdAt"])
    .index("by_execution", ["executionId"])
    .index("by_status", ["testId", "status"])
    .index("by_project", ["projectId", "createdAt"]),

  qaAssistantMessages: defineTable({
    testId: v.optional(v.id("webTests")),
    projectId: v.optional(v.id("projects")),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    model: v.optional(v.string()),
    error: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_test", ["testId", "createdAt"])
    .index("by_project", ["projectId", "createdAt"]),

  testSuites: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId", "updatedAt"])
    .index("by_project_name", ["projectId", "name"]),

  testSuiteItems: defineTable({
    suiteId: v.id("testSuites"),
    projectId: v.id("projects"),
    testId: v.id("webTests"),
    caseId: v.id("webCases"),
    createdAt: v.number(),
  })
    .index("by_suite", ["suiteId", "createdAt"])
    .index("by_case", ["caseId"])
    .index("by_project", ["projectId"]),

  testSuiteRuns: defineTable({
    suiteId: v.id("testSuites"),
    projectId: v.id("projects"),
    runIds: v.array(v.id("webRuns")),
    skipped: v.array(
      v.object({
        testId: v.id("webTests"),
        testName: v.string(),
        reason: v.string(),
      }),
    ),
    requestedBy: v.optional(v.string()),
    requestedAt: v.number(),
    canceledAt: v.optional(v.number()),
  }).index("by_suite", ["suiteId", "requestedAt"]),
});
