import { v } from "convex/values";

export const priority = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
  v.literal("critical"),
);

export const envVariable = v.object({
  key: v.string(),
  value: v.string(),
  secret: v.boolean(),
});

export const pullRequestLabel = v.object({
  name: v.string(),
  color: v.string(),
});

export const pullRequestFields = {
  number: v.number(),
  title: v.string(),
  state: v.union(v.literal("open"), v.literal("closed")),
  draft: v.boolean(),
  merged: v.boolean(),
  author: v.string(),
  authorAvatarUrl: v.string(),
  authorUrl: v.string(),
  headRef: v.string(),
  baseRef: v.string(),
  url: v.string(),
  labels: v.array(pullRequestLabel),
  comments: v.number(),
  additions: v.number(),
  deletions: v.number(),
  changedFiles: v.number(),
  openedAt: v.number(),
  updatedAt: v.number(),
  mergedAt: v.optional(v.number()),
  closedAt: v.optional(v.number()),
  syncedAt: v.number(),
};

export const pullRequestRecord = v.object(pullRequestFields);

export const detectedCli = v.object({
  id: v.union(v.literal("codex"), v.literal("opencode")),
  label: v.string(),
  installed: v.boolean(),
  path: v.union(v.string(), v.null()),
  version: v.union(v.string(), v.null()),
  models: v.array(
    v.object({
      id: v.string(),
      label: v.optional(v.string()),
    }),
  ),
  error: v.union(v.string(), v.null()),
  checkedAt: v.number(),
});
