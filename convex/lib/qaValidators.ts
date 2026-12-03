import { v } from "convex/values";

export const qaVerdict = v.union(
  v.literal("fully_verified"),
  v.literal("partially_verified"),
  v.literal("bugs_found"),
  v.literal("blocked"),
  v.literal("cannot_verify"),
  v.literal("not_run"),
);

export type QaVerdictType =
  | "fully_verified"
  | "partially_verified"
  | "bugs_found"
  | "blocked"
  | "cannot_verify"
  | "not_run";

export const qaPageType = v.union(
  v.literal("home"),
  v.literal("auth"),
  v.literal("dashboard"),
  v.literal("listing"),
  v.literal("detail"),
  v.literal("form"),
  v.literal("cart"),
  v.literal("checkout"),
  v.literal("search"),
  v.literal("settings"),
  v.literal("error"),
  v.literal("other"),
);

export type QaPageType =
  | "home"
  | "auth"
  | "dashboard"
  | "listing"
  | "detail"
  | "form"
  | "cart"
  | "checkout"
  | "search"
  | "settings"
  | "error"
  | "other";

export const qaElement = v.object({
  ref: v.string(),
  role: v.string(),
  name: v.string(),
  tag: v.string(),
  type: v.optional(v.string()),
  href: v.optional(v.string()),
  required: v.optional(v.boolean()),
});

export const qaForm = v.object({
  ref: v.optional(v.string()),
  action: v.string(),
  method: v.string(),
  fields: v.number(),
  submitLabel: v.optional(v.string()),
});

export const qaEdgeKind = v.union(
  v.literal("navigation"),
  v.literal("action"),
  v.literal("form"),
);

export const qaGoalCategory = v.union(
  v.literal("functional"),
  v.literal("positive"),
  v.literal("negative"),
  v.literal("boundary"),
  v.literal("ui"),
  v.literal("navigation"),
  v.literal("authentication"),
  v.literal("form_validation"),
  v.literal("regression"),
);

export type QaGoalCategory =
  | "functional"
  | "positive"
  | "negative"
  | "boundary"
  | "ui"
  | "navigation"
  | "authentication"
  | "form_validation"
  | "regression";

export const qaGoalStatus = v.union(
  v.literal("draft"),
  v.literal("approved"),
  v.literal("rejected"),
  v.literal("archived"),
);

export const qaGoalSource = v.union(
  v.literal("user"),
  v.literal("ai"),
  v.literal("exploration"),
  v.literal("regression"),
);

export const qaExecutionStatus = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("completed"),
  v.literal("aborted"),
  v.literal("error"),
);

export const qaStepPhase = v.union(
  v.literal("observe"),
  v.literal("plan"),
  v.literal("act"),
  v.literal("verify"),
  v.literal("finish"),
);

export const qaAssertionKind = v.union(
  v.literal("text_visible"),
  v.literal("text_absent"),
  v.literal("url_contains"),
  v.literal("url_not_contains"),
  v.literal("url_not_equals"),
  v.literal("title_contains"),
  v.literal("element_visible"),
  v.literal("dialog_visible"),
);

export type QaAssertionKind =
  | "text_visible"
  | "text_absent"
  | "url_contains"
  | "url_not_contains"
  | "url_not_equals"
  | "title_contains"
  | "element_visible"
  | "dialog_visible";

export const qaAssertion = v.object({
  kind: qaAssertionKind,
  expected: v.string(),
  ref: v.optional(v.string()),
  requirement: v.string(),
});

export type QaAssertionType = {
  kind: QaAssertionKind;
  expected: string;
  ref?: string;
  requirement: string;
};

export const qaVerificationResult = v.object({
  requirement: v.string(),
  met: v.boolean(),
  detail: v.string(),
});

export const qaFindingSeverity = v.union(
  v.literal("critical"),
  v.literal("high"),
  v.literal("medium"),
  v.literal("low"),
);
