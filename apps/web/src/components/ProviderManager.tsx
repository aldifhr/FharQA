import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Button,
  ErrorNote,
  Field,
  Modal,
  TextInput,
  smallSelectClassName,
} from "./ui";
import { useTick } from "./RunnerBadge";
import { cn } from "../lib/utils";

const BUILTINS = [
  { id: "openai", label: "OpenAI", kind: "api" as const },
  { id: "opencode", label: "OpenCode", kind: "cli" as const },
  { id: "codex", label: "Codex", kind: "cli" as const },
];

type CustomProvider = {
  id: string;
  label: string;
  baseUrl: string;
  model: string | null;
  apiKeyPreview: string | null;
  hasApiKey: boolean;
};

type ProviderForm = {
  id: string | null;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
};

const EMPTY_FORM: ProviderForm = {
  id: null,
  label: "",
  baseUrl: "",
  apiKey: "",
  model: "",
};

export function ProviderManager() {
  const data = useQuery(api.settings.get, {});
  const runner = useQuery(api.runner.status, {});
  const save = useMutation(api.settings.save);
  const selectModel = useMutation(api.settings.selectModel);
  const detect = useAction(api.settings.detectCustomModels);
  useTick(5000);

  const [form, setForm] = useState<ProviderForm | null>(null);
  const [detected, setDetected] = useState<string[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const customProviders = (data?.customProviders ?? []) as CustomProvider[];
  const current = data?.defaultProvider ?? "openai";

  const cli = (id: string) =>
    runner?.clis?.find((item) => item.id === id) ?? null;
  const runnerOnline = runner ? Date.now() - runner.lastSeen < 30_000 : false;

  async function run(
    patch: Parameters<typeof save>[0],
  ) {
    setBusy(true);
    setError(null);
    try {
      await save(patch);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openNew() {
    setForm({ ...EMPTY_FORM });
    setDetected(null);
    setError(null);
  }

  function openEdit(provider: CustomProvider) {
    setForm({
      id: provider.id,
      label: provider.label,
      baseUrl: provider.baseUrl,
      apiKey: "",
      model: provider.model ?? "",
    });
    setDetected(null);
    setError(null);
  }

  async function detectModels() {
    if (!form) return;
    setDetecting(true);
    setError(null);
    try {
      const result = await detect({
        baseUrl: form.baseUrl,
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
        ...(form.id ? { providerId: form.id } : {}),
      });
      setDetected(result.models);
      if (!form.model) {
        setForm((value) =>
          value ? { ...value, model: result.models[0] ?? "" } : value,
        );
      }
    } catch (cause) {
      setDetected(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setDetecting(false);
    }
  }

  async function submitProvider() {
    if (!form) return;
    const label = form.label.trim();
    const baseUrl = form.baseUrl.trim();
    if (!label || !baseUrl) {
      setError("Name and base URL are required.");
      return;
    }
    const id =
      form.id ?? `custom-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const next = form.id
      ? customProviders.map((item) =>
          item.id === form.id
            ? {
                id,
                label,
                baseUrl,
                model: form.model.trim() || undefined,
                ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
              }
            : {
                id: item.id,
                label: item.label,
                baseUrl: item.baseUrl,
                model: item.model ?? undefined,
              },
        )
      : [
          ...customProviders.map((item) => ({
            id: item.id,
            label: item.label,
            baseUrl: item.baseUrl,
            model: item.model ?? undefined,
          })),
          {
            id,
            label,
            baseUrl,
            model: form.model.trim() || undefined,
            ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
          },
        ];
    const ok = await run({
      customProviders: next,
      ...(form.id ? {} : { defaultProvider: id }),
    });
    if (ok) setForm(null);
  }

  async function removeProvider(provider: CustomProvider) {
    const next = customProviders
      .filter((item) => item.id !== provider.id)
      .map((item) => ({
        id: item.id,
        label: item.label,
        baseUrl: item.baseUrl,
        model: item.model ?? undefined,
      }));
    await run({
      customProviders: next,
      ...(current === provider.id ? { defaultProvider: "openai" } : {}),
    });
  }

  function status(id: string) {
    if (id === "openai") {
      return data?.aiApiKeyPreview || data?.aiApiKeyFromEnv
        ? `API · ${data?.aiModel ?? "default model"} · key ready`
        : `API · ${data?.aiModel ?? "default model"} · no key`;
    }
    const info = cli(id);
    if (!info) {
      return runnerOnline === false
        ? "Runner offline — cannot detect CLI"
        : "Detecting CLI…";
    }
    if (!info.installed) return "Not installed on this PC";
    return `${info.version ?? "installed"}${info.path ? ` · ${info.path}` : ""}`;
  }

  function cliModels(id: string) {
    const info = cli(id);
    if (!info?.installed || info.models.length === 0) return [];
    return info.models.map((item) => item.id);
  }

  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[13px] font-semibold">Providers</h2>
        <span className="text-[11px] text-faint">
          The default provider runs new sessions
        </span>
      </div>

      {error && !form ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="overflow-hidden rounded-xl border border-line bg-card">
        {BUILTINS.map((item) => {
          const info = item.kind === "cli" ? cli(item.id) : null;
          const models = cliModels(item.id);
          const model =
            item.id === "opencode"
              ? data?.opencodeModel ?? null
              : item.id === "codex"
                ? data?.codexModel ?? null
                : null;
          return (
            <div
              key={item.id}
              className="flex items-center gap-3 border-b border-line px-[14px] py-3 last:border-b-0"
            >
              <input
                type="radio"
                name="default-provider"
                checked={current === item.id}
                onChange={() =>
                  void run({ defaultProvider: item.id })
                }
                aria-label={`Use ${item.label} as default`}
                className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                  {item.label}
                  {current === item.id ? (
                    <span className="inline-flex h-4 items-center rounded-full border border-brand/25 bg-brand/10 px-1.5 text-[9.5px] font-medium tracking-[0.03em] text-brand uppercase">
                      Default
                    </span>
                  ) : null}
                  {item.kind === "cli" && info ? (
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        info.installed ? "bg-up" : "bg-warn",
                      )}
                      aria-hidden="true"
                    />
                  ) : null}
                </span>
                <span className="truncate text-[11px] text-faint">
                  {status(item.id)}
                </span>
              </span>
              {models.length > 0 ? (
                <select
                  value={model ?? models[0]}
                  onChange={(event) =>
                    void selectModel({
                      providerId: item.id,
                      model: event.target.value,
                    })
                  }
                  aria-label={`${item.label} model`}
                  className={cn(smallSelectClassName, "max-w-[190px]")}
                >
                  {model && !models.includes(model) ? (
                    <option value={model}>{model}</option>
                  ) : null}
                  {models.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          );
        })}

        {customProviders.map((provider) => (
          <div
            key={provider.id}
            className="flex items-center gap-3 border-b border-line px-[14px] py-3 last:border-b-0"
          >
            <input
              type="radio"
              name="default-provider"
              checked={current === provider.id}
              onChange={() =>
                void run({ defaultProvider: provider.id })
              }
              aria-label={`Use ${provider.label} as default`}
              className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
            />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
                {provider.label}
                {current === provider.id ? (
                  <span className="inline-flex h-4 items-center rounded-full border border-brand/25 bg-brand/10 px-1.5 text-[9.5px] font-medium tracking-[0.03em] text-brand uppercase">
                    Default
                  </span>
                ) : null}
              </span>
              <span className="truncate text-[11px] text-faint">
                {provider.baseUrl}
                {provider.hasApiKey ? " · key saved" : ""}
                {provider.model ? ` · ${provider.model}` : ""}
              </span>
            </span>
            <button
              type="button"
              onClick={() => openEdit(provider)}
              aria-label={`Edit ${provider.label}`}
              title="Edit provider"
              className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
            >
              <Pencil size={12} />
            </button>
            <button
              type="button"
              onClick={() => void removeProvider(provider)}
              aria-label={`Delete ${provider.label}`}
              title="Delete provider"
              className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-down"
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}

        <button
          type="button"
          onClick={openNew}
          disabled={busy}
          className="flex w-full cursor-pointer items-center gap-2 px-[14px] py-2.5 text-left text-[12px] font-medium text-ink-2 hover:bg-soft disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={13} className="text-faint" />
          Add provider
        </button>
      </div>

      {form ? (
        <Modal
          title={form.id ? "Edit provider" : "Add OpenAI-compatible provider"}
          onClose={() => setForm(null)}
          footer={
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => void submitProvider()}
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : null}
                {form.id ? "Save changes" : "Add provider"}
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <Field label="Name" hint="Shown in the agent composer.">
              <TextInput
                value={form.label}
                onChange={(event) =>
                  setForm({ ...form, label: event.target.value })
                }
                placeholder="Local gateway"
              />
            </Field>
            <Field
              label="Base URL"
              hint="OpenAI-compatible endpoint, for example https://host/v1."
            >
              <TextInput
                value={form.baseUrl}
                onChange={(event) =>
                  setForm({ ...form, baseUrl: event.target.value })
                }
                placeholder="https://api.example.com/v1"
              />
            </Field>
            <Field
              label="API key"
              hint={
                form.id
                  ? "Leave blank to keep the saved key."
                  : "Optional for endpoints without auth."
              }
            >
              <TextInput
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(event) =>
                  setForm({ ...form, apiKey: event.target.value })
                }
                placeholder="sk-…"
              />
            </Field>
            <Field label="Model" hint="Detect to load model ids from this endpoint.">
              <div className="flex items-center gap-2">
                {detected && detected.length > 0 ? (
                  <select
                    value={form.model || detected[0]}
                    onChange={(event) =>
                      setForm({ ...form, model: event.target.value })
                    }
                    aria-label="Detected model"
                    className={smallSelectClassName}
                  >
                    {detected.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                ) : (
                  <TextInput
                    value={form.model}
                    onChange={(event) =>
                      setForm({ ...form, model: event.target.value })
                    }
                    placeholder="gpt-4o-mini"
                  />
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void detectModels()}
                  disabled={detecting || !form.baseUrl.trim()}
                >
                  {detecting ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : null}
                  Detect
                </Button>
              </div>
            </Field>
            {detected ? (
              <p className="text-[11px] text-faint">
                {detected.length} model(s) detected from {form.baseUrl}.
              </p>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
