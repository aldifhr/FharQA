import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Loader2,
  Search,
  Sparkles,
  Terminal,
  Workflow,
} from "lucide-react";
import { cn } from "../lib/utils";

export type ProviderKind = "openai" | "opencode" | "codex" | "custom";

export type ProviderOption = {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl?: string | null;
  apiKeyPreview?: string | null;
};

export type CliDetection = {
  id: string;
  label: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  models: Array<{ id: string; label?: string }>;
  error: string | null;
  checkedAt: number;
};

type MenuId = "provider" | "model" | "agent";

const DEFAULT_MODELS: Record<ProviderKind, Array<{ id: string; hint?: string }>> =
  {
    openai: [
      { id: "gpt-4o-mini", hint: "fast" },
      { id: "gpt-4o" },
      { id: "gpt-4.1" },
      { id: "gpt-4.1-mini" },
      { id: "o4-mini", hint: "reasoning" },
    ],
    opencode: [
      { id: "opencode/grok-code", hint: "free" },
      { id: "opencode/gpt-5-nano" },
      { id: "anthropic/claude-sonnet-4-5" },
      { id: "openai/gpt-5" },
      { id: "google/gemini-2.5-pro" },
    ],
    codex: [
      { id: "gpt-5-codex", hint: "coding" },
      { id: "gpt-5" },
      { id: "o3" },
      { id: "o4-mini", hint: "fast" },
    ],
    custom: [],
  };

const DEFAULT_AGENTS = [
  { id: "build", hint: "reads and writes" },
  { id: "plan", hint: "read only" },
  { id: "general", hint: "research" },
];

function shortModel(model: string) {
  const slash = model.lastIndexOf("/");
  return slash === -1 ? model : model.slice(slash + 1);
}

const chipClassName =
  "flex h-7 cursor-pointer items-center gap-1.5 rounded-[7px] border border-transparent px-2 text-[11.5px] text-ink-2 transition-colors hover:border-line hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50";

const menuItemClassName =
  "flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-[7px] text-left text-[12px] text-ink-2 hover:bg-soft";

export function ComposerModelPicker({
  providerId,
  providers,
  model,
  agent,
  detected,
  runnerOnline,
  disabled,
  onChange,
  onDetectModels,
  onManage,
}: {
  providerId: string;
  providers: ProviderOption[];
  model: string;
  agent: string;
  detected?: CliDetection[] | null;
  runnerOnline?: boolean;
  disabled?: boolean;
  onChange: (patch: {
    defaultProvider?: string;
    model?: string;
    opencodeAgent?: string;
  }) => void;
  onDetectModels: (input: {
    baseUrl: string;
    apiKey: string;
    providerId: string;
  }) => Promise<string[]>;
  onManage: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuId | null>(null);
  const [query, setQuery] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [customKey, setCustomKey] = useState("");
  const [customModels, setCustomModels] = useState<Record<string, string[]>>({});
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);

  const option =
    providers.find((item) => item.id === providerId) ?? providers[0] ?? null;
  const kind: ProviderKind = option?.kind ?? "openai";
  const activeCli =
    kind === "opencode" || kind === "codex"
      ? (detected?.find((item) => item.id === kind) ?? null)
      : null;
  const loadedCustom = kind === "custom" ? customModels[providerId] : undefined;

  useEffect(() => {
    if (kind === "custom") setCustomUrl(option?.baseUrl ?? "");
  }, [kind, option?.baseUrl, providerId]);

  useEffect(() => {
    if (!menu) return;
    setQuery("");
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  async function detectCustom() {
    const baseUrl = customUrl.trim();
    if (!baseUrl || !option) {
      setDetectError("Enter an OpenAI-compatible base URL first.");
      return;
    }
    setDetecting(true);
    setDetectError(null);
    try {
      const list = await onDetectModels({
        baseUrl,
        apiKey: customKey,
        providerId,
      });
      setCustomModels((current) => ({ ...current, [providerId]: list }));
      if (list[0] && !model) onChange({ model: list[0] });
    } catch (cause) {
      setCustomModels((current) => {
        const next = { ...current };
        delete next[providerId];
        return next;
      });
      setDetectError(
        cause instanceof Error ? cause.message : "Could not detect models.",
      );
    } finally {
      setDetecting(false);
    }
  }

  useEffect(() => {
    if (kind !== "custom" || menu !== "model") return;
    if (loadedCustom !== undefined || detecting) return;
    if (!customUrl.trim()) return;
    void detectCustom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, menu, providerId]);

  const models = useMemo(() => {
    const detectedModels =
      kind === "custom"
        ? (loadedCustom ?? []).map((id) => ({ id, hint: "detected" }))
        : (activeCli?.models ?? []).map((item) => ({
            id: item.id,
            hint: item.label === "detected" ? undefined : item.label,
          }));
    const merged: Array<{ id: string; hint?: string }> = [...detectedModels];
    for (const item of DEFAULT_MODELS[kind]) {
      if (!merged.some((entry) => entry.id === item.id)) merged.push(item);
    }
    if (model && !merged.some((entry) => entry.id === model)) {
      merged.unshift({ id: model, hint: "current" });
    }
    const needle = query.trim().toLowerCase();
    return needle
      ? merged.filter((item) => item.id.toLowerCase().includes(needle))
      : merged;
  }, [kind, model, query, activeCli, loadedCustom]);

  const toggle = (id: MenuId) =>
    setMenu((current) => (current === id ? null : id));

  const detectedCount = activeCli?.models.length ?? loadedCustom?.length ?? 0;

  return (
    <div ref={rootRef} className="flex min-w-0 items-center gap-0.5">
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => toggle("provider")}
          aria-haspopup="listbox"
          aria-expanded={menu === "provider"}
          title="CLI and provider"
          className={cn(chipClassName, menu === "provider" && "bg-soft")}
        >
          <Terminal size={12} className="text-faint" />
          <span className="max-w-[92px] truncate font-medium">
            {option?.label ?? providerId}
          </span>
          {kind !== "openai" ? (
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                kind === "custom"
                  ? (option?.baseUrl ?? customUrl)
                    ? "bg-up"
                    : "bg-warn"
                  : !activeCli
                    ? "bg-faint"
                    : activeCli.installed
                      ? "bg-up"
                      : "bg-warn",
              )}
              aria-hidden="true"
            />
          ) : null}
          <ChevronDown size={11} className="text-faint" />
        </button>

        {menu === "provider" ? (
          <div
            role="listbox"
            aria-label="Provider"
            className="absolute bottom-[calc(100%+6px)] left-0 z-30 w-[262px] overflow-hidden rounded-xl border border-line-strong bg-card p-1 shadow-[var(--shadow-pop)]"
          >
            <p className="px-2 pt-1 pb-1.5 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
              Provider
            </p>
            {providers.map((item) => {
              const info =
                item.kind === "opencode" || item.kind === "codex"
                  ? (detected?.find((entry) => entry.id === item.kind) ?? null)
                  : null;
              const hint =
                item.kind === "openai"
                  ? "OpenAI-compatible API"
                  : item.kind === "custom"
                    ? (item.baseUrl ?? "Not configured — set a base URL")
                    : !info
                      ? runnerOnline === false
                        ? "Runner offline — cannot detect"
                        : "Not detected yet"
                      : info.installed
                        ? `${info.version ?? "installed"}${info.path ? ` · ${info.path}` : ""}`
                        : "Not installed on this PC";
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={item.id === providerId}
                  title={hint}
                  className={menuItemClassName}
                  onClick={() => {
                    setMenu(null);
                    if (item.id !== providerId)
                      onChange({ defaultProvider: item.id });
                  }}
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-soft text-faint">
                    <Terminal size={11} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 truncate font-medium text-ink">
                      {item.label}
                      {info ? (
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            info.installed ? "bg-up" : "bg-warn",
                          )}
                          aria-hidden="true"
                        />
                      ) : item.kind === "custom" ? (
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            item.baseUrl ? "bg-up" : "bg-warn",
                          )}
                          aria-hidden="true"
                        />
                      ) : null}
                    </span>
                    <span className="truncate text-[10.5px] text-faint">
                      {hint}
                    </span>
                  </span>
                  {item.id === providerId ? (
                    <Check size={12} className="shrink-0 text-brand" />
                  ) : null}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onManage();
              }}
              className="mt-1 w-full cursor-pointer rounded-lg border-0 border-t border-t-line bg-transparent px-2 py-2 text-left text-[11.5px] text-faint hover:bg-soft hover:text-ink"
            >
              Add or manage providers in Settings
            </button>
          </div>
        ) : null}
      </div>

      <div className="relative min-w-0">
        <button
          type="button"
          disabled={disabled}
          onClick={() => toggle("model")}
          aria-haspopup="listbox"
          aria-expanded={menu === "model"}
          title={`Model: ${model}`}
          className={cn(chipClassName, menu === "model" && "bg-soft")}
        >
          <Sparkles size={12} className="text-faint" />
          <span className="max-w-[150px] truncate font-mono text-[11px]">
            {model ? shortModel(model) : "select model"}
          </span>
          <ChevronDown size={11} className="text-faint" />
        </button>

        {menu === "model" ? (
          <div
            className="absolute bottom-[calc(100%+6px)] left-0 z-30 w-[290px] overflow-hidden rounded-xl border border-line-strong bg-card shadow-[var(--shadow-pop)]"
            role="dialog"
            aria-label="Select model"
          >
            <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-2">
              <Search size={12} className="shrink-0 text-faint" />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search models…"
                aria-label="Search models"
                className="w-full border-0 bg-transparent text-[12px] text-ink outline-none placeholder:text-faint"
              />
            </div>
            {kind === "opencode" || kind === "codex" ? (
              <div className="border-b border-line px-2.5 py-1.5 text-[10.5px]">
                {activeCli?.installed ? (
                  <span className="block truncate text-faint">
                    {activeCli.models.length > 0
                      ? `${activeCli.models.length} model(s) detected · ${activeCli.path}`
                      : "CLI detected · no model list from the CLI"}
                  </span>
                ) : (
                  <span className="block truncate text-warn">
                    {activeCli
                      ? "CLI not installed on this PC — showing presets"
                      : runnerOnline === false
                        ? "Runner offline — cannot detect CLI"
                        : "CLI not detected yet — showing presets"}
                  </span>
                )}
              </div>
            ) : null}
            {kind === "custom" ? (
              <div className="flex flex-col gap-1.5 border-b border-line p-2">
                <input
                  value={customUrl}
                  onChange={(event) => setCustomUrl(event.target.value)}
                  placeholder="https://api.example.com/v1"
                  aria-label="Custom base URL"
                  className="h-7 w-full rounded-md border border-line bg-card px-2 font-mono text-[11px] text-ink outline-none placeholder:text-faint focus:border-brand"
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    value={customKey}
                    onChange={(event) => setCustomKey(event.target.value)}
                    autoComplete="off"
                    placeholder={
                      option?.apiKeyPreview
                        ? `Key saved (${option.apiKeyPreview})`
                        : "API key (optional)"
                    }
                    aria-label="Custom API key"
                    className="h-7 min-w-0 flex-1 rounded-md border border-line bg-card px-2 text-[11px] text-ink outline-none placeholder:text-faint focus:border-brand"
                  />
                  <button
                    type="button"
                    onClick={() => void detectCustom()}
                    disabled={detecting}
                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line-strong bg-card px-2 text-[11px] font-medium text-ink hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {detecting ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : null}
                    Detect
                  </button>
                </div>
                {detectError ? (
                  <p className="text-[10.5px] leading-[1.4] text-down">
                    {detectError}
                  </p>
                ) : loadedCustom ? (
                  <p className="text-[10.5px] text-faint">
                    {loadedCustom.length} model(s) detected
                  </p>
                ) : (
                  <p className="text-[10.5px] text-faint">
                    Detect to list models from this endpoint.
                  </p>
                )}
              </div>
            ) : null}
            <div
              role="listbox"
              aria-label="Model"
              className="max-h-[228px] overflow-y-auto p-1"
            >
              {models.length === 0 ? (
                <p className="px-2 py-3 text-center text-[11.5px] text-faint">
                  {kind === "custom"
                    ? "No models yet — run Detect."
                    : `No model matches “${query}”.`}
                </p>
              ) : (
                models.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={item.id === model}
                    className={menuItemClassName}
                    onClick={() => {
                      setMenu(null);
                      onChange({ model: item.id });
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink">
                      {shortModel(item.id)}
                    </span>
                    {item.hint ? (
                      <span className="shrink-0 text-[10px] text-faint">
                        {item.hint}
                      </span>
                    ) : null}
                    {item.id === model ? (
                      <Check size={12} className="shrink-0 text-brand" />
                    ) : null}
                  </button>
                ))
              )}
            </div>
            {kind === "opencode" ? (
              <div className="border-t border-line p-1">
                <p className="px-2 pt-1 pb-1 flex items-center gap-1.5 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                  <Workflow size={10} /> Agent
                </p>
                {DEFAULT_AGENTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={menuItemClassName}
                    onClick={() => {
                      setMenu(null);
                      onChange({ opencodeAgent: item.id });
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate text-[11.5px]">
                      {item.id}
                    </span>
                    <span className="shrink-0 text-[10px] text-faint">
                      {item.hint}
                    </span>
                    {item.id === agent ? (
                      <Check size={12} className="shrink-0 text-brand" />
                    ) : null}
                  </button>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                onManage();
              }}
              className="w-full cursor-pointer border-0 border-t border-t-line bg-transparent px-2.5 py-2 text-left text-[11.5px] text-faint hover:bg-soft hover:text-ink"
            >
              Manage providers in Settings
            </button>
          </div>
        ) : null}
      </div>

      {kind === "opencode" ? (
        <div className="relative">
          <button
            type="button"
            disabled={disabled}
            onClick={() => toggle("agent")}
            aria-haspopup="listbox"
            aria-expanded={menu === "agent"}
            title="OpenCode agent"
            className={cn(chipClassName, menu === "agent" && "bg-soft")}
          >
            <Workflow size={12} className="text-faint" />
            <span className="max-w-[80px] truncate">{agent}</span>
            <ChevronDown size={11} className="text-faint" />
          </button>

          {menu === "agent" ? (
            <div
              role="listbox"
              aria-label="Agent"
              className="absolute bottom-[calc(100%+6px)] left-0 z-30 w-[220px] overflow-hidden rounded-xl border border-line-strong bg-card p-1 shadow-[var(--shadow-pop)]"
            >
              {DEFAULT_AGENTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={item.id === agent}
                  className={menuItemClassName}
                  onClick={() => {
                    setMenu(null);
                    onChange({ opencodeAgent: item.id });
                  }}
                >
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                    {item.id}
                  </span>
                  <span className="shrink-0 text-[10px] text-faint">
                    {item.hint}
                  </span>
                  {item.id === agent ? (
                    <Check size={12} className="shrink-0 text-brand" />
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
