import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { KeyRound, Lock, Plus, Star, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  TextInput,
  loadingClassName,
  tagClassName,
  tagsClassName,
} from "../components/ui";
import { cn } from "../lib/utils";
import { plural, timeAgo } from "../lib/format";
import { useUiStore } from "../stores/ui";

type VariableSummary = {
  key: string;
  value: string;
  hasValue: boolean;
  secret: boolean;
};

type EnvironmentSummary = {
  _id: Id<"testEnvironments">;
  name: string;
  description: string | null;
  isDefault: boolean;
  variables: VariableSummary[];
  createdAt: number;
  updatedAt: number;
};

type VariableRow = {
  key: string;
  value: string;
  hasValue: boolean;
  secret: boolean;
};

type VariablePayload = {
  key: string;
  value?: string;
  secret: boolean;
};

type EnvironmentPayload = {
  name: string;
  description: string;
  variables: VariablePayload[];
};

type EditorState =
  | { mode: "create" }
  | { mode: "edit"; environment: EnvironmentSummary };

function emptyRow(): VariableRow {
  return { key: "", value: "", hasValue: false, secret: false };
}

function EnvironmentEditor({
  state,
  busy,
  error,
  onSave,
  onClose,
}: {
  state: EditorState;
  busy: boolean;
  error: string | null;
  onSave: (payload: EnvironmentPayload) => void;
  onClose: () => void;
}) {
  const initial = state.mode === "edit" ? state.environment : null;
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [rows, setRows] = useState<VariableRow[]>(() => {
    const variables = initial?.variables ?? [];
    return variables.length > 0
      ? variables.map((item) => ({
          key: item.key,
          value: item.secret ? "" : item.value,
          hasValue: item.hasValue,
          secret: item.secret,
        }))
      : [emptyRow()];
  });
  const [localError, setLocalError] = useState<string | null>(null);

  function patchRow(index: number, patch: Partial<VariableRow>) {
    setRows((current) =>
      current.map((row, position) =>
        position === index ? { ...row, ...patch } : row,
      ),
    );
  }

  function submit() {
    setLocalError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setLocalError("Environment name needs at least 2 characters.");
      return;
    }
    const filled = rows.filter((row) => row.key.trim().length > 0);
    const variables: VariablePayload[] = [];
    for (const row of filled) {
      if (row.secret && row.value.length === 0 && !row.hasValue) {
        setLocalError(`Secret "${row.key.trim()}" needs a value.`);
        return;
      }
      variables.push({
        key: row.key.trim(),
        secret: row.secret,
        ...(row.value.length > 0 || !row.hasValue
          ? { value: row.value }
          : {}),
      });
    }
    onSave({ name: trimmedName, description, variables });
  }

  return (
    <Modal
      title={state.mode === "edit" ? "Edit environment" : "New environment"}
      onClose={onClose}
      wide
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={busy} onClick={submit}>
            {busy ? "Saving…" : "Save environment"}
          </Button>
        </div>
      }
    >
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {localError ? <ErrorNote>{localError}</ErrorNote> : null}

      <div className="flex flex-col gap-[13px]">
        <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
          <Field label="Name">
            <TextInput
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Staging"
              autoFocus
            />
          </Field>
          <Field label="Description" hint="Optional. What is this environment for?">
            <TextInput
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Shared variables for the staging stack"
            />
          </Field>
        </div>

        <div className="rounded-xl border border-line">
          <div className="flex items-center justify-between gap-3 border-b border-line px-3.5 py-2.5">
            <div className="flex min-w-0 flex-col">
              <span className="text-[12.5px] font-medium text-ink">
                Variables
              </span>
              <span className="text-[11px] text-faint">
                Injected as process environment variables. Secret values are
                encrypted at rest.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setRows((current) => [...current, emptyRow()])}
            >
              <Plus size={13} aria-hidden="true" />
              Add
            </Button>
          </div>

          {rows.length === 0 ? (
            <p className="px-3.5 py-5 text-center text-[12px] text-faint">
              No variables yet. Add the first one.
            </p>
          ) : (
            <div className="flex flex-col gap-2 p-3">
              <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_auto_auto] gap-2 px-1 text-[10.5px] font-semibold tracking-[0.06em] uppercase text-faint max-sm:hidden">
                <span>Key</span>
                <span>Value</span>
                <span>Secret</span>
                <span />
              </div>
              {rows.map((row, index) => (
                <div
                  key={index}
                  className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_auto_auto] items-center gap-2 max-sm:grid-cols-1"
                >
                  <TextInput
                    value={row.key}
                    onChange={(event) =>
                      patchRow(index, { key: event.target.value })
                    }
                    placeholder="QA_USERNAME"
                    aria-label={`Variable ${index + 1} key`}
                    className="font-mono text-xs"
                    spellCheck={false}
                  />
                  <TextInput
                    type={row.secret ? "password" : "text"}
                    value={row.value}
                    onChange={(event) =>
                      patchRow(index, { value: event.target.value })
                    }
                    placeholder={
                      row.secret && row.hasValue
                        ? "Stored secret — leave blank to keep"
                        : row.secret
                          ? "Secret value"
                          : "https://staging.example.com"
                    }
                    aria-label={`Variable ${index + 1} value`}
                    className="font-mono text-xs"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 text-[11.5px] text-faint select-none">
                    <input
                      type="checkbox"
                      checked={row.secret}
                      onChange={(event) =>
                        patchRow(index, { secret: event.target.checked })
                      }
                      className="size-3.5 accent-[var(--accent)]"
                    />
                    Secret
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove variable ${index + 1}`}
                    className="justify-self-end text-faint hover:text-down"
                    onClick={() =>
                      setRows((current) =>
                        current.length === 1
                          ? [emptyRow()]
                          : current.filter((_, position) => position !== index),
                      )
                    }
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="text-[11.5px] leading-relaxed text-faint">
          Variable names must start with a letter or underscore and contain only
          letters, numbers and underscores. Secret values are never returned by
          the API; only the runner receives them when it claims a job.
        </p>
      </div>
    </Modal>
  );
}

export function Environments() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const environments = useQuery(
    api.environments.list,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const createEnvironment = useMutation(api.environments.create);
  const updateEnvironment = useMutation(api.environments.update);
  const setDefaultEnvironment = useMutation(api.environments.setDefault);
  const removeEnvironment = useMutation(api.environments.remove);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const save = (payload: EnvironmentPayload) => {
    if (!selectedProjectId || !editor) return;
    void run(async () => {
      if (editor.mode === "create") {
        await createEnvironment({ projectId: selectedProjectId, ...payload });
      } else {
        await updateEnvironment({
          environmentId: editor.environment._id,
          ...payload,
        });
      }
      setEditor(null);
    });
  };

  if (!selectedProjectId) {
    return (
      <div data-testid="page-environments">
        <PageHeader
          title="Environments"
          subtitle="Manage reusable variables and secrets for tests."
        />
        <Card>
          <EmptyState
            title="No project selected"
            action={
              <Button variant="primary" onClick={openProjectModal}>
                Create a project
              </Button>
            }
          >
            Environments belong to a project, so pick one in the sidebar first.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const rows: EnvironmentSummary[] = environments ?? [];
  const variableCount = rows.reduce(
    (total, item) => total + item.variables.length,
    0,
  );
  const secretCount = rows.reduce(
    (total, item) =>
      total + item.variables.filter((variable) => variable.secret).length,
    0,
  );

  return (
    <div data-testid="page-environments">
      <PageHeader
        title="Environments"
        subtitle="Manage reusable variables and secrets for tests."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setError(null);
              setEditor({ mode: "create" });
            }}
          >
            <Plus size={14} aria-hidden="true" />
            New environment
          </Button>
        }
      />

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="mb-4 rounded-xl border border-brand/20 bg-brand/5 px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
        The <strong className="font-semibold text-ink">default environment</strong>{" "}
        is injected into every website and QA agent job as process environment
        variables, and supplies website test credentials for every website test
        in this project that has none stored. Use{" "}
        <code className="font-mono">QA_USERNAME</code> and{" "}
        <code className="font-mono">QA_PASSWORD</code>; HTTP Basic uses{" "}
        <code className="font-mono">QA_BASIC_USERNAME</code> /{" "}
        <code className="font-mono">QA_BASIC_PASSWORD</code>, and custom headers
        use <code className="font-mono">QA_AUTH_HEADERS</code> (JSON object).
        Secret values are encrypted before they are stored and are only
        decrypted for the runner.
      </div>

      <div className="mb-3.5 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-[var(--shadow-card)]">
        {[
          { label: "Environments", value: rows.length },
          { label: "Variables", value: variableCount },
          { label: "Secrets", value: secretCount },
        ].map((item) => (
          <div key={item.label} className="bg-card px-4 py-3">
            <span className="block text-[10.5px] font-semibold tracking-[0.06em] uppercase text-faint">
              {item.label}
            </span>
            <strong className="mt-0.5 block text-[20px] font-semibold tabular-nums">
              {item.value}
            </strong>
          </div>
        ))}
      </div>

      {environments === undefined ? (
        <div className={loadingClassName}>Loading environments…</div>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title="No environments yet"
            action={
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  setEditor({ mode: "create" });
                }}
              >
                Create the first environment
              </Button>
            }
          >
            Store base URLs, API keys and test accounts once and reuse them
            across website and QA agent jobs.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
          {rows.map((environment) => {
            const secrets = environment.variables.filter(
              (variable) => variable.secret,
            ).length;
            return (
              <Card key={environment._id} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <KeyRound
                        size={14}
                        className="shrink-0 text-faint"
                        aria-hidden="true"
                      />
                      <h2 className="truncate text-[14px] font-semibold">
                        {environment.name}
                      </h2>
                      {environment.isDefault ? (
                        <span className="inline-flex h-5 items-center gap-1 rounded-full border border-brand/25 bg-brand/10 px-1.5 text-[10.5px] font-medium text-brand">
                          <Star size={10} aria-hidden="true" />
                          default
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[12px] leading-relaxed text-faint">
                      {environment.description ??
                        "No description for this environment."}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-faint">
                    {timeAgo(environment.updatedAt)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px] text-faint">
                  <span className="inline-flex h-[22px] items-center rounded-full border border-line bg-soft px-2.5">
                    {plural(environment.variables.length, "variable")}
                  </span>
                  <span className="inline-flex h-[22px] items-center rounded-full border border-line bg-soft px-2.5">
                    {plural(secrets, "secret")}
                  </span>
                </div>

                {environment.variables.length > 0 ? (
                  <div className={tagsClassName}>
                    {environment.variables.slice(0, 8).map((variable) => (
                      <span key={variable.key} className={tagClassName}>
                        {variable.secret ? (
                          <Lock
                            size={9}
                            className="mr-1 text-warn"
                            aria-hidden="true"
                          />
                        ) : null}
                        {variable.key}
                      </span>
                    ))}
                    {environment.variables.length > 8 ? (
                      <span className={tagClassName}>
                        +{environment.variables.length - 8} more
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[11.5px] text-faint">No variables.</p>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  {!environment.isDefault ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          setDefaultEnvironment({
                            environmentId: environment._id,
                          }),
                        )
                      }
                    >
                      <Star size={12} aria-hidden="true" />
                      Set default
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setEditor({ mode: "edit", environment });
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    className={cn("ml-auto text-faint hover:text-down")}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Delete environment "${environment.name}"? Runs will stop receiving its variables.`,
                        )
                      ) {
                        return;
                      }
                      void run(() =>
                        removeEnvironment({
                          environmentId: environment._id,
                        }),
                      );
                    }}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    Delete
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editor ? (
        <EnvironmentEditor
          key={editor.mode === "edit" ? editor.environment._id : "new"}
          state={editor}
          busy={busy}
          error={error}
          onSave={save}
          onClose={() => {
            setEditor(null);
            setError(null);
          }}
        />
      ) : null}
    </div>
  );
}
