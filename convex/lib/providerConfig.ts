export const DEFAULT_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_MODEL = "gpt-4o-mini";

export type ProviderKind = "openai" | "opencode" | "codex" | "custom";

export type StoredProvider = {
  id: string;
  label: string;
  baseUrl: string;
  apiKey?: string;
  model?: string;
};

export type ProviderSettings = {
  defaultProvider?: string;
  aiApiKey?: string;
  aiBaseUrl?: string;
  aiModel?: string;
  codexModel?: string;
  opencodeModel?: string;
  opencodeAgent?: string;
  customApiKey?: string;
  customBaseUrl?: string;
  customModel?: string;
  customProviders?: StoredProvider[];
};

export function providerKind(id: string | undefined): ProviderKind {
  if (id === "opencode" || id === "codex" || id === "custom") return id;
  if (!id || id === "openai") return "openai";
  return "custom";
}

export function resolveAgentConfig(
  settings: ProviderSettings | null,
  queuedModel?: string,
) {
  const providerId = settings?.defaultProvider ?? "openai";
  const kind = providerKind(providerId);
  const custom =
    kind === "custom"
      ? settings?.customProviders?.find((item) => item.id === providerId) ??
        (providerId === "custom"
          ? {
              id: "custom",
              label: "Custom",
              baseUrl: settings?.customBaseUrl ?? "",
              apiKey: settings?.customApiKey,
              model: settings?.customModel,
            }
          : null)
      : null;

  const env = {
    apiKey: process.env.AI_API_KEY ?? null,
    baseUrl: process.env.AI_BASE_URL ?? null,
    model: process.env.AI_MODEL ?? null,
  };

  const apiKey =
    kind === "custom"
      ? (custom?.apiKey ?? env.apiKey)
      : (settings?.aiApiKey ?? env.apiKey);
  const baseUrl = (
    kind === "custom"
      ? (custom?.baseUrl ?? settings?.aiBaseUrl ?? env.baseUrl ?? DEFAULT_BASE_URL)
      : (settings?.aiBaseUrl ?? env.baseUrl ?? DEFAULT_BASE_URL)
  ).replace(/\/+$/, "");
  const model =
    queuedModel ??
    (kind === "opencode"
      ? (settings?.opencodeModel ?? settings?.aiModel)
      : kind === "codex"
        ? (settings?.codexModel ?? settings?.aiModel)
        : kind === "custom"
          ? (custom?.model ?? settings?.aiModel)
          : settings?.aiModel) ??
    env.model ??
    DEFAULT_MODEL;

  return {
    providerId,
    kind,
    apiKey: apiKey ?? null,
    baseUrl,
    model,
    agent: settings?.opencodeAgent ?? "build",
    label: kind === "custom" ? (custom?.label ?? "Custom") : providerId,
  };
}
