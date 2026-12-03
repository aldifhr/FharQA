import { v } from "convex/values";

export const webEnvironment = v.union(
  v.literal("development"),
  v.literal("staging"),
  v.literal("production"),
);

export const webAuthType = v.union(
  v.literal("none"),
  v.literal("username_password"),
  v.literal("basic"),
  v.literal("custom"),
);

export const webScopeMode = v.union(
  v.literal("full"),
  v.literal("specific_pages"),
  v.literal("sitemap"),
  v.literal("url_list"),
);

export const webTestType = v.union(
  v.literal("functional"),
  v.literal("ui"),
  v.literal("form_validation"),
  v.literal("navigation"),
  v.literal("authentication"),
  v.literal("positive"),
  v.literal("negative"),
  v.literal("boundary"),
  v.literal("error_handling"),
);

export const webCaseApproval = v.union(
  v.literal("draft"),
  v.literal("approved"),
  v.literal("rejected"),
);

export const webJobStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("completed"),
  v.literal("error"),
  v.literal("canceled"),
);

export const webRunStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("completed"),
  v.literal("aborted"),
  v.literal("error"),
);

export const webResultStatus = v.union(
  v.literal("not_run"),
  v.literal("pending"),
  v.literal("running"),
  v.literal("passed"),
  v.literal("failed"),
  v.literal("blocked"),
  v.literal("skipped"),
  v.literal("needs_review"),
);

export const webStepAction = v.union(
  v.literal("goto"),
  v.literal("fill"),
  v.literal("click"),
  v.literal("press"),
  v.literal("select"),
  v.literal("wait"),
  v.literal("expect_visible"),
  v.literal("expect_not_visible"),
  v.literal("expect_text"),
  v.literal("expect_url"),
  v.literal("expect_title"),
  v.literal("expect_attribute"),
  v.literal("expect_status"),
);

export const webStep = v.object({
  action: webStepAction,
  target: v.optional(v.string()),
  value: v.optional(v.string()),
  expected: v.optional(v.string()),
  description: v.optional(v.string()),
});

export const webCaseSource = v.union(
  v.literal("ai"),
  v.literal("observations"),
  v.literal("manual"),
);

export const webSeverity = v.union(
  v.literal("critical"),
  v.literal("high"),
  v.literal("medium"),
  v.literal("low"),
);

export const webDefectStatus = v.union(
  v.literal("potential"),
  v.literal("confirmed"),
  v.literal("rejected"),
);

export const webScope = v.object({
  mode: webScopeMode,
  maxPages: v.number(),
  maxDepth: v.number(),
  allowedDomain: v.string(),
  exclusions: v.array(v.string()),
  sessionTimeoutSec: v.number(),
  viewportWidth: v.number(),
  viewportHeight: v.number(),
  urls: v.array(v.string()),
  sitemapUrl: v.optional(v.string()),
});

export const webPage = v.object({
  url: v.string(),
  title: v.string(),
  status: v.number(),
  depth: v.number(),
  accessible: v.boolean(),
  note: v.optional(v.string()),
  screenshot: v.optional(v.string()),
  headings: v.array(v.string()),
  links: v.array(
    v.object({
      text: v.string(),
      href: v.string(),
      external: v.boolean(),
    }),
  ),
  buttons: v.array(v.string()),
  inputs: v.array(
    v.object({
      label: v.string(),
      type: v.string(),
      name: v.string(),
      required: v.boolean(),
      placeholder: v.optional(v.string()),
    }),
  ),
  forms: v.array(
    v.object({
      action: v.string(),
      method: v.string(),
      fields: v.number(),
      submitLabel: v.optional(v.string()),
    }),
  ),
  consoleErrors: v.number(),
  networkFailures: v.number(),
});

export const webTotals = v.object({
  total: v.number(),
  passed: v.number(),
  failed: v.number(),
  blocked: v.number(),
  skipped: v.number(),
  notRun: v.number(),
  needsReview: v.number(),
});

export const webVerification = v.object({
  performed: v.boolean(),
  passed: v.boolean(),
  detail: v.string(),
});

export const webEvidence = v.object({
  kind: v.union(v.literal("screenshot"), v.literal("video"), v.literal("artifact")),
  path: v.string(),
  label: v.string(),
});

export const webComment = v.object({
  author: v.string(),
  body: v.string(),
  createdAt: v.number(),
});

export type WebResultStatus =
  | "not_run"
  | "pending"
  | "running"
  | "passed"
  | "failed"
  | "blocked"
  | "skipped"
  | "needs_review";

export type WebTestType =
  | "functional"
  | "ui"
  | "form_validation"
  | "navigation"
  | "authentication"
  | "positive"
  | "negative"
  | "boundary"
  | "error_handling";

export const WEB_TEST_TYPES: WebTestType[] = [
  "functional",
  "ui",
  "form_validation",
  "navigation",
  "authentication",
  "positive",
  "negative",
  "boundary",
  "error_handling",
];
