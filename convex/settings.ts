import { v } from "convex/values";
import { action, internalQuery, mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  DEFAULT_BASE_URL,
  providerKind,
  resolveAgentConfig,
} from "./lib/providerConfig";

const KEY = "app";

function normalizeBaseUrl(value: string): string {
  const url = value.trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
  } catch {
    throw new Error("Base URL must be a valid http(s) URL.");
  }
  return url;
}

function preview(value: string | undefined): string | null {
  if (!value) return null;
  if (value.length <= 8) return "••••";
  return `${value.slice(0, 3)}…${value.slice(-4)}`;
}

type SettingsRow = {
  _id: Id<"settings">;
  aiApiKey?: string;
  aiBaseUrl?: string;
  aiModel?: string;
  codexModel?: string;
  customApiKey?: string;
  customBaseUrl?: string;
  customModel?: string;
  customProviders?: Array<{
    id: string;
    label: string;
    baseUrl: string;
    apiKey?: string;
    model?: string;
  }>;
  opencodeModel?: string;
  opencodeAgent?: string;
  defaultProvider?: string;
  updatedAt?: number;
};

export const get = query({
  args: {},
  handler: async (ctx) => {
    const row = (await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", KEY))
      .first()) as SettingsRow | null;
    return {
      aiApiKeyPreview: preview(row?.aiApiKey),
      aiApiKeyFromEnv: !row?.aiApiKey && Boolean(process.env.AI_API_KEY),
      aiBaseUrl: row?.aiBaseUrl ?? process.env.AI_BASE_URL ?? null,
      aiModel: row?.aiModel ?? process.env.AI_MODEL ?? null,
      codexModel: row?.codexModel ?? null,
      customApiKeyPreview: preview(row?.customApiKey),
      customBaseUrl: row?.customBaseUrl ?? null,
      customModel: row?.customModel ?? null,
      customProviders: (row?.customProviders ?? []).map((provider) => ({
        id: provider.id,
        label: provider.label,
        baseUrl: provider.baseUrl,
        model: provider.model ?? null,
        apiKeyPreview: preview(provider.apiKey),
        hasApiKey: Boolean(provider.apiKey),
      })),
      opencodeModel: row?.opencodeModel ?? null,
      opencodeAgent: row?.opencodeAgent ?? null,
      defaultProvider: row?.defaultProvider ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  },
});

export const agentConfig = internalQuery({
  args: {},
  handler: async (ctx) => {
    const row = (await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", KEY))
      .first()) as SettingsRow | null;
    return resolveAgentConfig(row);
  },
});

export const customConfig = internalQuery({
  args: { providerId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = (await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", KEY))
      .first()) as SettingsRow | null;
    const custom = args.providerId
      ? row?.customProviders?.find((item) => item.id === args.providerId)
      : null;
    if (custom) {
      return {
        baseUrl: custom.baseUrl,
        apiKey: custom.apiKey ?? row?.aiApiKey ?? null,
      };
    }
    return {
      baseUrl:
        row?.customBaseUrl ?? row?.aiBaseUrl ?? process.env.AI_BASE_URL ?? null,
      apiKey:
        row?.customApiKey ?? row?.aiApiKey ?? process.env.AI_API_KEY ?? null,
    };
  },
});

type ModelsPayload = {
  data?: Array<{ id?: unknown; name?: unknown } | string>;
  models?: Array<{ id?: unknown; name?: unknown } | string>;
};

export const detectCustomModels = action({
  args: {
    baseUrl: v.optional(v.string()),
    apiKey: v.optional(v.string()),
    providerId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ models: string[]; baseUrl: string }> => {
    const stored = (await ctx.runQuery(internal.settings.customConfig, {
      providerId: args.providerId,
    })) as { baseUrl: string | null; apiKey: string | null };
    const baseUrl = normalizeBaseUrl(
      args.baseUrl ?? stored.baseUrl ?? DEFAULT_BASE_URL,
    );
    const apiKey = (args.apiKey ?? stored.apiKey ?? "").trim();

    const response = await fetch(`${baseUrl}/models`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    }).catch((cause: unknown) => {
      throw new Error(
        `Could not reach ${baseUrl}: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `Provider returned ${response.status}${body ? `: ${body.slice(0, 160)}` : ""}`,
      );
    }

    const payload = (await response.json()) as ModelsPayload;
    const entries = [...(payload.data ?? []), ...(payload.models ?? [])];
    const models = Array.from(
      new Set(
        entries
          .map((entry) => {
            if (typeof entry === "string") return entry;
            if (typeof entry?.id === "string") return entry.id;
            if (typeof entry?.name === "string") return entry.name;
            return null;
          })
          .filter((id): id is string => Boolean(id)),
      ),
    ).sort();

    if (models.length === 0) {
      throw new Error("The endpoint returned no models.");
    }
    return { models, baseUrl };
  },
});

export const save = mutation({
  args: {
    aiApiKey: v.optional(v.string()),
    aiBaseUrl: v.optional(v.string()),
    aiModel: v.optional(v.string()),
    codexModel: v.optional(v.string()),
    customApiKey: v.optional(v.string()),
    customBaseUrl: v.optional(v.string()),
    customModel: v.optional(v.string()),
    customProviders: v.optional(
      v.array(
        v.object({
          id: v.string(),
          label: v.string(),
          baseUrl: v.string(),
          apiKey: v.optional(v.string()),
          model: v.optional(v.string()),
        }),
      ),
    ),
    opencodeModel: v.optional(v.string()),
    opencodeAgent: v.optional(v.string()),
    defaultProvider: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const baseUrl = args.aiBaseUrl?.trim()
      ? normalizeBaseUrl(args.aiBaseUrl)
      : undefined;
    const customBaseUrl = args.customBaseUrl?.trim()
      ? normalizeBaseUrl(args.customBaseUrl)
      : undefined;

    const existing = (await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", KEY))
      .first()) as SettingsRow | null;

    let customProviders = existing?.customProviders;
    if (args.customProviders !== undefined) {
      const existingById = new Map(
        (existing?.customProviders ?? []).map((item) => [item.id, item]),
      );
      customProviders = args.customProviders.map((provider) => {
        const id = provider.id.trim();
        const label = provider.label.trim();
        if (!id) throw new Error("Every provider needs an id.");
        if (!label) throw new Error("Every provider needs a name.");
        return {
          id,
          label,
          baseUrl: normalizeBaseUrl(provider.baseUrl),
          apiKey: provider.apiKey?.trim() || existingById.get(id)?.apiKey,
          model: provider.model?.trim() || undefined,
        };
      });
    }

    if (args.defaultProvider) {
      const known = new Set([
        "openai",
        "opencode",
        "codex",
        "custom",
        ...(customProviders ?? []).map((item) => item.id),
      ]);
      if (!known.has(args.defaultProvider)) {
        throw new Error("Unknown default provider.");
      }
    }

    const now = Date.now();
    const next = {
      aiApiKey:
        args.aiApiKey !== undefined
          ? args.aiApiKey.trim() || undefined
          : existing?.aiApiKey,
      aiBaseUrl:
        args.aiBaseUrl !== undefined
          ? baseUrl || undefined
          : existing?.aiBaseUrl,
      aiModel:
        args.aiModel !== undefined
          ? args.aiModel.trim() || undefined
          : existing?.aiModel,
      codexModel:
        args.codexModel !== undefined
          ? args.codexModel.trim() || undefined
          : existing?.codexModel,
      customApiKey:
        args.customApiKey !== undefined
          ? args.customApiKey.trim() || undefined
          : existing?.customApiKey,
      customBaseUrl:
        args.customBaseUrl !== undefined
          ? customBaseUrl || undefined
          : existing?.customBaseUrl,
      customModel:
        args.customModel !== undefined
          ? args.customModel.trim() || undefined
          : existing?.customModel,
      customProviders,
      opencodeModel:
        args.opencodeModel !== undefined
          ? args.opencodeModel || undefined
          : existing?.opencodeModel,
      opencodeAgent:
        args.opencodeAgent !== undefined
          ? args.opencodeAgent.trim() || undefined
          : existing?.opencodeAgent,
      defaultProvider:
        args.defaultProvider !== undefined
          ? args.defaultProvider || undefined
          : existing?.defaultProvider,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, next);
    } else {
      await ctx.db.insert("settings", { key: KEY, ...next });
    }
    return null;
  },
});

export const selectModel = mutation({
  args: { providerId: v.string(), model: v.string() },
  handler: async (ctx, args) => {
    const row = (await ctx.db
      .query("settings")
      .withIndex("by_key", (q) => q.eq("key", KEY))
      .first()) as SettingsRow | null;
    const model = args.model.trim();
    if (!model) throw new Error("Pick a model first.");
    if (!row) throw new Error("Save provider settings first.");

    const kind = providerKind(args.providerId);
    if (kind === "openai") {
      await ctx.db.patch(row._id, { aiModel: model, updatedAt: Date.now() });
      return null;
    }
    if (kind === "opencode") {
      await ctx.db.patch(row._id, {
        opencodeModel: model,
        updatedAt: Date.now(),
      });
      return null;
    }
    if (kind === "codex") {
      await ctx.db.patch(row._id, {
        codexModel: model,
        updatedAt: Date.now(),
      });
      return null;
    }

    const providers = row?.customProviders ?? [];
    const index = providers.findIndex((item) => item.id === args.providerId);
    if (index === -1) {
      if (args.providerId !== "custom") {
        throw new Error("Unknown provider.");
      }
      await ctx.db.patch(row._id, {
        customModel: model,
        updatedAt: Date.now(),
      });
      return null;
    }
    const next = providers.map((item, position) =>
      position === index ? { ...item, model } : item,
    );
    await ctx.db.patch(row._id, {
      customProviders: next,
      updatedAt: Date.now(),
    });
    return null;
  },
});
