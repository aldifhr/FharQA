import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";

const GITHUB_API = "https://api.github.com";
const STATE_TTL_MS = 10 * 60_000;

function randomState(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } })
    .crypto;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID().replace(/-/g, "");
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random()
    .toString(36)
    .slice(2)}`;
}

function siteBase(): string | null {
  const site = process.env.CONVEX_SITE_URL?.trim();
  if (site) return site.replace(/\/+$/, "");
  const redirect = process.env.GITHUB_REDIRECT_URI?.trim();
  if (redirect) {
    try {
      return new URL(redirect).origin;
    } catch {
      return null;
    }
  }
  return null;
}

function redirectUri(): string | null {
  const explicit = process.env.GITHUB_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const site = siteBase();
  return site ? `${site}/oauth/github/callback` : null;
}

export const oauthConfig = query({
  args: {},
  handler: async () => {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim() || null;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim() || null;
    const site = siteBase();
    const missing: string[] = [];
    if (!clientId) missing.push("GITHUB_CLIENT_ID");
    if (!clientSecret) missing.push("GITHUB_CLIENT_SECRET");
    if (!site) missing.push("CONVEX_SITE_URL");
    return {
      configured: missing.length === 0,
      clientId,
      redirectUri: redirectUri(),
      startUrl: site ? `${site}/oauth/github/start` : null,
      missing,
    };
  },
});

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("tools")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    return rows.map(({ token, ...rest }) => ({
      ...rest,
      hasToken: Boolean(token),
    }));
  },
});

export const projectExists = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    return Boolean(await ctx.db.get(args.projectId));
  },
});

export const get = internalQuery({
  args: { projectId: v.id("projects"), provider: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("tools")
      .withIndex("by_project_provider", (q) =>
        q.eq("projectId", args.projectId).eq("provider", args.provider),
      )
      .first();
  },
});

export const createOauthState = internalMutation({
  args: {
    projectId: v.id("projects"),
    provider: v.string(),
    returnUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const cutoff = Date.now() - STATE_TTL_MS;
    const stale = await ctx.db
      .query("toolOauthStates")
      .withIndex("by_created", (q) => q.lt("createdAt", cutoff))
      .collect();
    await Promise.all(stale.map((row) => ctx.db.delete(row._id)));

    const state = randomState();
    await ctx.db.insert("toolOauthStates", {
      state,
      projectId: args.projectId,
      provider: args.provider,
      returnUrl: args.returnUrl,
      createdAt: Date.now(),
    });
    return state;
  },
});

export const consumeOauthState = internalMutation({
  args: { state: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("toolOauthStates")
      .withIndex("by_state", (q) => q.eq("state", args.state))
      .first();
    if (!row) return null;
    await ctx.db.delete(row._id);
    if (Date.now() - row.createdAt > STATE_TTL_MS) return null;
    return {
      projectId: row.projectId,
      provider: row.provider,
      returnUrl: row.returnUrl ?? null,
    };
  },
});

export const saveConnection = internalMutation({
  args: {
    projectId: v.id("projects"),
    provider: v.string(),
    account: v.string(),
    accountUrl: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    scopes: v.array(v.string()),
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("tools")
      .withIndex("by_project_provider", (q) =>
        q.eq("projectId", args.projectId).eq("provider", args.provider),
      )
      .first();
    const now = Date.now();
    const next = {
      projectId: args.projectId,
      provider: args.provider,
      status: "connected",
      account: args.account,
      accountUrl: args.accountUrl,
      avatarUrl: args.avatarUrl,
      scopes: args.scopes,
      token: args.token,
      error: undefined,
      connectedAt: existing?.connectedAt ?? now,
      updatedAt: now,
    };
    if (existing) {
      await ctx.db.patch(existing._id, next);
      return existing._id;
    }
    return await ctx.db.insert("tools", next);
  },
});

export const disconnect = mutation({
  args: { projectId: v.id("projects"), provider: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("tools")
      .withIndex("by_project_provider", (q) =>
        q.eq("projectId", args.projectId).eq("provider", args.provider),
      )
      .first();
    if (!existing) return null;
    await ctx.db.delete(existing._id);
    if (existing.token) {
      await ctx.scheduler.runAfter(0, internal.tools.revokeGithubToken, {
        token: existing.token,
      });
    }
    return existing._id;
  },
});

function base64(value: string): string {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < value.length; index += 3) {
    const first = value.charCodeAt(index);
    const second = value.charCodeAt(index + 1);
    const third = value.charCodeAt(index + 2);
    const hasSecond = !Number.isNaN(second);
    const hasThird = !Number.isNaN(third);
    const chunk =
      (first << 16) | ((hasSecond ? second : 0) << 8) | (hasThird ? third : 0);
    output += alphabet[(chunk >> 18) & 63];
    output += alphabet[(chunk >> 12) & 63];
    output += hasSecond ? alphabet[(chunk >> 6) & 63] : "=";
    output += hasThird ? alphabet[chunk & 63] : "=";
  }
  return output;
}

export const revokeGithubToken = internalAction({
  args: { token: v.string() },
  handler: async (_ctx, args) => {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) return;
    try {
      await fetch(`${GITHUB_API}/applications/${clientId}/token`, {
        method: "DELETE",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Basic ${base64(`${clientId}:${clientSecret}`)}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "fharQA",
        },
        body: JSON.stringify({ access_token: args.token }),
      });
    } catch {
      // Revocation is best effort; the local token is gone either way.
    }
  },
});
