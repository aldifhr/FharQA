import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { findPlugin, PLUGIN_CATALOG } from "./lib/pluginCatalog";

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("projectPlugins")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const byKey = new Map(rows.map((row) => [row.key, row] as const));

    return [...PLUGIN_CATALOG]
      .sort((a, b) => {
        const category = a.category.localeCompare(b.category);
        return category !== 0 ? category : a.name.localeCompare(b.name);
      })
      .map((plugin) => {
        const row = byKey.get(plugin.key);
        return {
          ...plugin,
          enabled: row?.enabled ?? false,
          config: row?.config ?? null,
          updatedAt: row?.updatedAt ?? null,
        };
      });
  },
});

export const setEnabled = mutation({
  args: {
    projectId: v.id("projects"),
    key: v.string(),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    const plugin = findPlugin(args.key);
    if (!plugin) throw new Error(`Unknown plugin "${args.key}"`);
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");

    const existing = await ctx.db
      .query("projectPlugins")
      .withIndex("by_project_key", (q) =>
        q.eq("projectId", args.projectId).eq("key", args.key),
      )
      .first();
    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, {
        enabled: args.enabled,
        updatedAt: now,
      });
      return { key: args.key, enabled: args.enabled };
    }

    if (!args.enabled) return { key: args.key, enabled: false };

    await ctx.db.insert("projectPlugins", {
      projectId: args.projectId,
      key: args.key,
      enabled: true,
      installedAt: now,
      updatedAt: now,
    });
    return { key: args.key, enabled: true };
  },
});

export const updateConfig = mutation({
  args: {
    projectId: v.id("projects"),
    key: v.string(),
    config: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const plugin = findPlugin(args.key);
    if (!plugin) throw new Error(`Unknown plugin "${args.key}"`);
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");

    const existing = await ctx.db
      .query("projectPlugins")
      .withIndex("by_project_key", (q) =>
        q.eq("projectId", args.projectId).eq("key", args.key),
      )
      .first();
    const config = args.config?.trim() || undefined;
    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, { config, updatedAt: now });
      return { key: args.key };
    }

    await ctx.db.insert("projectPlugins", {
      projectId: args.projectId,
      key: args.key,
      enabled: false,
      config,
      installedAt: now,
      updatedAt: now,
    });
    return { key: args.key };
  },
});
