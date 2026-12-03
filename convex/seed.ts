import { v } from "convex/values";
import type { MutationCtx } from "./_generated/server";
import { mutation } from "./_generated/server";

const DEMO_PROJECTS = [
  {
    slug: "fharqa",
    name: "fharQA dashboard",
    description: "The QA command center itself.",
  },
  {
    slug: "storefront",
    name: "Storefront",
    description: "Demo storefront used to exercise website testing.",
    baseUrl: "http://127.0.0.1:5173",
  },
];

async function clearAll(ctx: MutationCtx) {
  const tables = ["projects", "runLogs"] as const;
  for (const table of tables) {
    const rows = await ctx.db.query(table).collect();
    for (const row of rows) {
      await ctx.db.delete(row._id);
    }
  }
}

export const reset = mutation({
  args: {},
  handler: async (ctx) => {
    await clearAll(ctx);
    return { reset: true };
  },
});

export const seedDemo = mutation({
  args: { force: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("projects").first();
    if (existing && !args.force) {
      return { seeded: false, reason: "Data already exists" };
    }
    if (args.force) await clearAll(ctx);

    const ts = Date.now();
    const projectIds = [];
    for (const item of DEMO_PROJECTS) {
      projectIds.push(
        await ctx.db.insert("projects", {
          ...item,
          archived: false,
          createdAt: ts,
          updatedAt: ts,
        }),
      );
    }

    return { seeded: true, projectIds };
  },
});
