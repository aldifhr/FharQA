import { Data } from "effect";

export class RunnerError extends Data.TaggedError("RunnerError")<{
  message: string;
  cause?: unknown;
}> {}

export class ProcessError extends Data.TaggedError("ProcessError")<{
  message: string;
  cause?: unknown;
}> {}

export type LogStream = "stdout" | "stderr" | "system";
export type RunKind = "website";

export interface DetectedCli {
  id: "codex" | "opencode";
  label: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  models: Array<{ id: string; label?: string }>;
  error: string | null;
  checkedAt: number;
}

export interface WebCredentials {
  username?: string;
  password?: string;
  basicUsername?: string;
  basicPassword?: string;
  headers?: Record<string, string>;
}

export interface WebScope {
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
}

export interface WebStep {
  action:
    | "goto"
    | "fill"
    | "click"
    | "press"
    | "select"
    | "wait"
    | "expect_visible"
    | "expect_not_visible"
    | "expect_text"
    | "expect_url"
    | "expect_title"
    | "expect_attribute"
    | "expect_status";
  target?: string;
  value?: string;
  expected?: string;
  description?: string;
}

export interface WebPageObservation {
  url: string;
  title: string;
  status: number;
  depth: number;
  accessible: boolean;
  note?: string;
  screenshot?: string;
  headings: string[];
  links: Array<{ text: string; href: string; external: boolean }>;
  buttons: string[];
  inputs: Array<{
    label: string;
    type: string;
    name: string;
    required: boolean;
    placeholder?: string;
  }>;
  forms: Array<{
    action: string;
    method: string;
    fields: number;
    submitLabel?: string;
  }>;
  consoleErrors: number;
  networkFailures: number;
}

export interface WebCaseInput {
  resultId: string;
  caseId: string;
  code: string;
  scenario: string;
  description: string;
  preconditions?: string;
  steps: WebStep[];
  testData?: string;
  expectedResult: string;
  testType: string;
  priority: string;
}

export interface WebEvidence {
  kind: "screenshot" | "video" | "artifact";
  path: string;
  label: string;
}

export interface LogLine {
  stream: LogStream;
  line: string;
  ts: number;
}

export interface ProjectSummary {
  projectId: string;
  name: string;
  slug: string;
  rootPath?: string;
  baseUrl: string;
}

export type ClaimedJob =
  | {
      kind: "exploreWeb";
      explorationId: string;
      testId: string;
      testName: string;
      baseUrl: string;
      environment: string;
      authType: "none" | "username_password" | "basic" | "custom";
      credentials: WebCredentials | null;
      loginUrl?: string;
      loginSelector?: string;
      authInstructions?: string;
      scope: WebScope;
      testingTypes: string[];
      artifactKey: string;
    }
  | {
      kind: "executeWeb";
      runId: string;
      testId: string;
      testName: string;
      baseUrl: string;
      environment: string;
      authType: "none" | "username_password" | "basic" | "custom";
      credentials: WebCredentials | null;
      loginUrl?: string;
      loginSelector?: string;
      authInstructions?: string;
      scope: WebScope;
      testingTypes: string[];
      cases: WebCaseInput[];
      artifactKey: string;
    }
  | QaAgentJob
  | {
      kind: "exploreQa";
      runId: string;
      testId: string;
      testName: string;
      baseUrl: string;
      environment: string;
      authType: "none" | "username_password" | "basic" | "custom";
      credentials: WebCredentials | null;
      loginUrl?: string;
      loginSelector?: string;
      authInstructions?: string;
      scope: WebScope;
      artifactKey: string;
      llm: { apiKey: string; baseUrl: string; model: string } | null;
    };

export interface QaGoalInput {
  goalId: string;
  title: string;
  description: string;
  preconditions?: string;
  expectedOutcome: string;
  verification: string[];
  relatedPages: string[];
  category: string;
  priority: string;
}

export interface QaPageInput {
  path: string;
  url: string;
  title: string;
  pageType: string;
  summary: string;
  headings: string[];
  elements: Array<{
    ref: string;
    role: string;
    name: string;
    href?: string;
  }>;
}

export interface QaJourneyInput {
  key: string;
  name: string;
  steps: Array<{ path: string; action: string; expected: string }>;
  expectedOutcome: string;
}

export interface QaAgentJob {
  kind: "runQaAgent";
  executionId: string;
  testId: string;
  testName: string;
  baseUrl: string;
  environment: string;
  authType: "none" | "username_password" | "basic" | "custom";
  credentials: WebCredentials | null;
  loginUrl?: string;
  loginSelector?: string;
  authInstructions?: string;
  scope: WebScope;
  testingTypes: string[];
  artifactKey: string;
  agentMode: "ai" | "heuristic";
  llm: { apiKey: string; baseUrl: string; model: string } | null;
  goals: QaGoalInput[];
  pages: QaPageInput[];
  journeys: QaJourneyInput[];
}
