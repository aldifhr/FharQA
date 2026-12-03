import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const projects = await ctx.db.query("projects").order("asc").collect();
    return args.includeArchived
      ? projects
      : projects.filter((project) => !project.archived);
  },
});

export const get = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.projectId);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    slug: v.optional(v.string()),
    description: v.optional(v.string()),
    rootPath: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (name.length < 2) throw new Error("Project name is too short");
    const rootPath = args.rootPath?.trim() || undefined;
    if (rootPath && !(rootPath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rootPath))) {
      throw new Error("Project folder must be an absolute path");
    }
    const slug = slugify(args.slug || name);
    if (!slug) throw new Error("Project slug is required");
    const existing = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (existing) throw new Error(`Project slug "${slug}" already exists`);

    const ts = Date.now();
    return await ctx.db.insert("projects", {
      slug,
      name,
      description: args.description?.trim() || undefined,
      rootPath,
      archived: false,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const update = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    rootPath: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");
    const rootPath = args.rootPath?.trim();
    if (
      rootPath !== undefined &&
      rootPath &&
      !(rootPath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rootPath))
    ) {
      throw new Error("Project folder must be an absolute path");
    }
    await ctx.db.patch(args.projectId, {
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim() || undefined }
        : {}),
      ...(rootPath !== undefined ? { rootPath: rootPath || undefined } : {}),
      updatedAt: Date.now(),
    });
  },
});

export const archive = mutation({
  args: { projectId: v.id("projects"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");
    await ctx.db.patch(args.projectId, {
      archived: args.archived,
      updatedAt: Date.now(),
    });
  },
});

export const activeProjects = query({
  args: {},
  handler: async (ctx) => {
    const projects = await ctx.db.query("projects").collect();
    return projects
      .filter((project) => !project.archived)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});
