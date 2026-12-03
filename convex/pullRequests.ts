import { v } from "convex/values";
import {
  action,
  internalMutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { pullRequestRecord } from "./lib/validators";

const GITHUB_API = "https://api.github.com";

type GithubLabel = {
  name?: unknown;
  color?: unknown;
};

type GithubPull = {
  number?: unknown;
  title?: unknown;
  state?: unknown;
  draft?: unknown;
  merged_at?: unknown;
  html_url?: unknown;
  user?: {
    login?: unknown;
    avatar_url?: unknown;
    html_url?: unknown;
  } | null;
  head?: { ref?: unknown } | null;
  base?: { ref?: unknown } | null;
  labels?: unknown;
  comments?: unknown;
  additions?: unknown;
  deletions?: unknown;
  changed_files?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  closed_at?: unknown;
};

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function timestamp(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function normalizeRepository(
  input: string | null | undefined,
): string | null {
  if (!input) return null;
  let value = input.trim();
  if (!value) return null;
  value = value.replace(/^git@github\.com:/i, "");
  value = value.replace(/^https?:\/\/(?:www\.)?github\.com\//i, "");
  value = value.replace(/\/+$/, "");
  value = value.replace(/\.git$/i, "");
  value = value.replace(/\/(?:pull|issues)\/\d+$/i, "");
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(value);
  return match ? `${match[1]}/${match[2]}` : null;
}

function mapPull(pull: GithubPull, syncedAt: number) {
  const labels = Array.isArray(pull.labels)
    ? (pull.labels as GithubLabel[])
        .map((label) => ({
          name: text(label?.name),
          color: text(label?.color, "d0d7de"),
        }))
        .filter((label) => label.name.length > 0)
    : [];
  const mergedAt = timestamp(pull.merged_at);

  return {
    number: count(pull.number),
    title: text(pull.title, "(untitled pull request)"),
    state: pull.state === "closed" ? ("closed" as const) : ("open" as const),
    draft: pull.draft === true,
    merged: mergedAt !== undefined,
    author: text(pull.user?.login, "unknown"),
    authorAvatarUrl: text(pull.user?.avatar_url),
    authorUrl: text(pull.user?.html_url),
    headRef: text(pull.head?.ref),
    baseRef: text(pull.base?.ref),
    url: text(pull.html_url),
    labels,
    comments: count(pull.comments),
    additions: count(pull.additions),
    deletions: count(pull.deletions),
    changedFiles: count(pull.changed_files),
    openedAt: timestamp(pull.created_at) ?? syncedAt,
    updatedAt: timestamp(pull.updated_at) ?? syncedAt,
    mergedAt,
    closedAt: timestamp(pull.closed_at),
    syncedAt,
  };
}

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("pullRequests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const items = rows.sort((a, b) => b.updatedAt - a.updatedAt);
    const connection = await ctx.db
      .query("tools")
      .withIndex("by_project_provider", (q) =>
        q.eq("projectId", args.projectId).eq("provider", "github"),
      )
      .first();
    return {
      items,
      repository: connection?.repository ?? null,
      syncedAt: items.reduce(
        (latest, item) => Math.max(latest, item.syncedAt),
        0,
      ),
    };
  },
});

export const saveSync = internalMutation({
  args: {
    projectId: v.id("projects"),
    repository: v.string(),
    pulls: v.array(pullRequestRecord),
    syncedAt: v.number(),
  },
  handler: async (ctx, args) => {
    let inserted = 0;
    let updated = 0;

    const rows = await ctx.db
      .query("pullRequests")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const existingByNumber = new Map(
      rows
        .filter((row) => row.repository === args.repository)
        .map((row) => [row.number, row]),
    );

    for (const pull of args.pulls) {
      const existing = existingByNumber.get(pull.number);
      if (existing) {
        await ctx.db.patch(existing._id, pull);
        updated += 1;
      } else {
        await ctx.db.insert("pullRequests", {
          projectId: args.projectId,
          repository: args.repository,
          ...pull,
        });
        inserted += 1;
      }
    }

    // A project tracks one repository at a time. Drop cached pull requests from
    // the previous repository once the new one has synced successfully.
    const stale = rows.filter((row) => row.repository !== args.repository);
    await Promise.all(stale.map((row) => ctx.db.delete(row._id)));

    const connection = await ctx.db
      .query("tools")
      .withIndex("by_project_provider", (q) =>
        q.eq("projectId", args.projectId).eq("provider", "github"),
      )
      .first();
    if (connection && connection.repository !== args.repository) {
      await ctx.db.patch(connection._id, {
        repository: args.repository,
        updatedAt: args.syncedAt,
      });
    }

    return { inserted, updated, removed: stale.length };
  },
});

export const sync = action({
  args: {
    projectId: v.id("projects"),
    repository: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    repository: string;
    syncedAt: number;
    fetched: number;
    inserted: number;
    updated: number;
    removed: number;
    rateLimitRemaining: number;
  }> => {
    const connection = await ctx.runQuery(internal.tools.get, {
      projectId: args.projectId,
      provider: "github",
    });
    if (!connection?.token) {
      throw new Error("Connect GitHub for this project first.");
    }

    const repository = normalizeRepository(
      args.repository ?? connection.repository,
    );
    if (!repository) {
      throw new Error("Set a repository to sync, for example acme/web.");
    }

    const response = await fetch(
      `${GITHUB_API}/repos/${repository}/pulls?state=all&sort=updated&direction=desc&per_page=100`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${connection.token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "fharQA",
        },
      },
    );

    if (!response.ok) {
      const remaining = response.headers.get("x-ratelimit-remaining");
      if (response.status === 401) {
        throw new Error(
          "GitHub rejected the saved token. Reconnect GitHub in Tools.",
        );
      }
      if (response.status === 404) {
        throw new Error(
          `Repository ${repository} was not found, or the saved token cannot access it.`,
        );
      }
      if (response.status === 403 && remaining === "0") {
        throw new Error(
          "GitHub rate limit reached. Wait for the limit to reset, then sync again.",
        );
      }
      throw new Error(
        `GitHub returned ${response.status} while loading pull requests.`,
      );
    }

    const payload = (await response.json()) as unknown;
    if (!Array.isArray(payload)) {
      throw new Error("GitHub returned an unexpected response.");
    }

    const syncedAt = Date.now();
    const pulls = (payload as GithubPull[])
      .filter((pull) => typeof pull?.number === "number")
      .map((pull) => mapPull(pull, syncedAt));

    const result = await ctx.runMutation(internal.pullRequests.saveSync, {
      projectId: args.projectId,
      repository,
      pulls,
      syncedAt,
    });

    return {
      repository,
      syncedAt,
      fetched: pulls.length,
      ...result,
      rateLimitRemaining: Number(
        response.headers.get("x-ratelimit-remaining") ?? -1,
      ),
    };
  },
});
