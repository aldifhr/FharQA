import { v } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { decryptEnvValue, encryptEnvValue } from "./lib/envSecrets";

const VARIABLE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_VARIABLES = 100;

type StoredVariable = {
  key: string;
  value: string;
  secret: boolean;
};

type VariableInput = {
  key: string;
  value?: string;
  secret: boolean;
};

const variableInput = v.object({
  key: v.string(),
  value: v.optional(v.string()),
  secret: v.boolean(),
});

function normalizeName(value: string): string {
  const name = value.trim();
  if (name.length < 2) throw new Error("Environment name needs at least 2 characters.");
  if (name.length > 60) throw new Error("Environment name is too long.");
  return name;
}

function normalizeDescription(value: string | undefined): string | undefined {
  const description = value?.trim();
  if (description && description.length > 300) {
    throw new Error("Description is too long.");
  }
  return description || undefined;
}

async function prepareVariables(
  inputs: VariableInput[],
  existing?: StoredVariable[],
): Promise<StoredVariable[]> {
  if (inputs.length > MAX_VARIABLES) {
    throw new Error(`An environment can hold at most ${MAX_VARIABLES} variables.`);
  }
  const seen = new Set<string>();
  const variables: StoredVariable[] = [];
  for (const input of inputs) {
    const key = input.key.trim();
    if (!VARIABLE_KEY.test(key)) {
      throw new Error(
        `"${input.key}" is not a valid variable name. Use letters, numbers and underscores, starting with a letter or underscore.`,
      );
    }
    if (key.length > 64) {
      throw new Error(`Variable name "${key}" is too long.`);
    }
    if (seen.has(key)) {
      throw new Error(`Duplicate variable "${key}".`);
    }
    seen.add(key);

    if (input.secret) {
      if (input.value !== undefined && input.value.length > 0) {
        variables.push({
          key,
          secret: true,
          value: await encryptEnvValue(input.value),
        });
      } else {
        const previous = existing?.find(
          (item) => item.key === key && item.secret,
        );
        if (!previous) {
          throw new Error(`Secret "${key}" needs a value.`);
        }
        variables.push({ key, secret: true, value: previous.value });
      }
    } else {
      variables.push({ key, secret: false, value: input.value ?? "" });
    }
  }
  return variables;
}

async function assertUniqueName(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  name: string,
  ignoreId?: Id<"testEnvironments">,
) {
  const existing = await ctx.db
    .query("testEnvironments")
    .withIndex("by_project_name", (q) =>
      q.eq("projectId", projectId).eq("name", name),
    )
    .first();
  if (existing && existing._id !== ignoreId) {
    throw new Error(`An environment named "${name}" already exists.`);
  }
}

function toPublic(environment: {
  _id: Id<"testEnvironments">;
  name: string;
  description?: string;
  isDefault: boolean;
  variables: StoredVariable[];
  createdAt: number;
  updatedAt: number;
}) {
  return {
    _id: environment._id,
    name: environment.name,
    description: environment.description ?? null,
    isDefault: environment.isDefault,
    variables: environment.variables.map((item) =>
      item.secret
        ? {
            key: item.key,
            value: "",
            hasValue: item.value.length > 0,
            secret: true,
          }
        : {
            key: item.key,
            value: item.value,
            hasValue: true,
            secret: false,
          },
    ),
    createdAt: environment.createdAt,
    updatedAt: environment.updatedAt,
  };
}

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const environments = await ctx.db
      .query("testEnvironments")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    return environments
      .sort(
        (left, right) =>
          Number(right.isDefault) - Number(left.isDefault) ||
          right.updatedAt - left.updatedAt,
      )
      .map(toPublic);
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    variables: v.optional(v.array(variableInput)),
  },
  handler: async (ctx, args) => {
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found.");
    const name = normalizeName(args.name);
    await assertUniqueName(ctx, args.projectId, name);
    const variables = await prepareVariables(args.variables ?? []);
    const existing = await ctx.db
      .query("testEnvironments")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
    const ts = Date.now();
    return await ctx.db.insert("testEnvironments", {
      projectId: args.projectId,
      name,
      description: normalizeDescription(args.description),
      isDefault: existing.length === 0,
      variables,
      createdAt: ts,
      updatedAt: ts,
    });
  },
});

export const update = mutation({
  args: {
    environmentId: v.id("testEnvironments"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    variables: v.optional(v.array(variableInput)),
  },
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) throw new Error("Environment not found.");
    const name =
      args.name !== undefined ? normalizeName(args.name) : environment.name;
    await assertUniqueName(
      ctx,
      environment.projectId,
      name,
      args.environmentId,
    );
    const variables =
      args.variables !== undefined
        ? await prepareVariables(args.variables, environment.variables)
        : environment.variables;
    await ctx.db.patch(args.environmentId, {
      name,
      description:
        args.description !== undefined
          ? normalizeDescription(args.description)
          : environment.description,
      variables,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const setDefault = mutation({
  args: { environmentId: v.id("testEnvironments") },
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) throw new Error("Environment not found.");
    const siblings = await ctx.db
      .query("testEnvironments")
      .withIndex("by_project", (q) =>
        q.eq("projectId", environment.projectId),
      )
      .collect();
    const ts = Date.now();
    for (const sibling of siblings) {
      if (sibling._id === args.environmentId) continue;
      if (sibling.isDefault) {
        await ctx.db.patch(sibling._id, { isDefault: false, updatedAt: ts });
      }
    }
    await ctx.db.patch(args.environmentId, { isDefault: true, updatedAt: ts });
    return null;
  },
});

export const remove = mutation({
  args: { environmentId: v.id("testEnvironments") },
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) return null;
    await ctx.db.delete(args.environmentId);
    if (environment.isDefault) {
      const remaining = await ctx.db
        .query("testEnvironments")
        .withIndex("by_project", (q) =>
          q.eq("projectId", environment.projectId),
        )
        .collect();
      const next = remaining.sort(
        (left, right) => right.updatedAt - left.updatedAt,
      )[0];
      if (next) {
        await ctx.db.patch(next._id, {
          isDefault: true,
          updatedAt: Date.now(),
        });
      }
    }
    return null;
  },
});

/**
 * Resolve the default environment for a project into plaintext variables.
 * Used by the runner when a website or QA job is claimed.
 */
export async function environmentForProject(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
): Promise<{
  environmentId: Id<"testEnvironments">;
  name: string;
  variables: Record<string, string>;
} | null> {
  const environments = await ctx.db
    .query("testEnvironments")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  if (environments.length === 0) return null;
  const environment =
    environments.find((item) => item.isDefault) ??
    environments.sort((left, right) => right.updatedAt - left.updatedAt)[0];

  const variables: Record<string, string> = {};
  for (const item of environment.variables) {
    const value = item.secret
      ? await decryptEnvValue(item.value)
      : item.value;
    if (value !== null) variables[item.key] = value;
  }
  return {
    environmentId: environment._id,
    name: environment.name,
    variables,
  };
}
