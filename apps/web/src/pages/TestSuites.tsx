import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  ChevronDown,
  Layers,
  ListChecks,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  PriorityPill,
  StatusPill,
  TextInput,
  loadingClassName,
  tagClassName,
  tagsClassName,
  textareaClassName,
} from "../components/ui";
import { cn } from "../lib/utils";
import { plural, timeAgo } from "../lib/format";
import { useUiStore } from "../stores/ui";

type Suites = FunctionReturnType<typeof api.testSuites.list>;
type Suite = Suites[number];
type SuiteRun = NonNullable<Suite["lastRun"]>;
type CaseOptions = FunctionReturnType<typeof api.testSuites.caseOptions>;
type SessionOption = CaseOptions[number];

type EditorState =
  | { mode: "create" }
  | { mode: "edit"; suite: Suite };

function SuiteEditor({
  state,
  busy,
  error,
  onSave,
  onClose,
}: {
  state: EditorState;
  busy: boolean;
  error: string | null;
  onSave: (payload: { name: string; description: string }) => void;
  onClose: () => void;
}) {
  const initial = state.mode === "edit" ? state.suite : null;
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [localError, setLocalError] = useState<string | null>(null);

  function submit() {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setLocalError("Suite name needs at least 2 characters.");
      return;
    }
    setLocalError(null);
    onSave({ name: trimmed, description });
  }

  return (
    <Modal
      title={state.mode === "edit" ? "Edit test suite" : "New test suite"}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" disabled={busy} onClick={submit}>
            {busy ? "Saving…" : state.mode === "edit" ? "Save suite" : "Create suite"}
          </Button>
        </div>
      }
    >
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {localError ? <ErrorNote>{localError}</ErrorNote> : null}

      <div className="flex flex-col gap-[13px]">
        <Field label="Name">
          <TextInput
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Checkout regression"
            autoFocus
          />
        </Field>
        <Field
          label="Description"
          hint="Optional. What does this suite cover?"
        >
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className={textareaClassName}
            rows={3}
            placeholder="Critical checkout and payment journeys run before every release."
          />
        </Field>
      </div>
    </Modal>
  );
}

function SessionGroup({
  session,
  selected,
  onToggle,
  onToggleAll,
}: {
  session: SessionOption;
  selected: Set<Id<"webCases">>;
  onToggle: (caseId: Id<"webCases">) => void;
  onToggleAll: (session: SessionOption, next: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  const allSelected =
    session.cases.length > 0 &&
    session.cases.every((item) => selected.has(item.caseId));
  const ready = session.explorationStatus === "completed";

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center gap-2.5 border-b border-line bg-soft/60 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${session.name}`}
          className="cursor-pointer border-0 bg-transparent p-0 text-faint hover:text-ink"
        >
          <ChevronDown
            size={15}
            className={cn("transition-transform", !open && "-rotate-90")}
          />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="truncate text-[13px] font-semibold text-ink">
              {session.name}
            </strong>
            <span
              className={cn(
                "inline-flex h-5 items-center rounded-full border px-2 text-[10.5px] font-medium",
                ready
                  ? "border-up/25 bg-up/10 text-up"
                  : "border-warn/30 bg-warn/10 text-warn",
              )}
            >
              {ready
                ? "ready"
                : session.explorationStatus
                  ? session.explorationStatus
                  : "not explored"}
            </span>
          </div>
          {session.url ? (
            <span className="block truncate text-[11px] text-faint">
              {session.url}
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={session.cases.length === 0}
          onClick={() => onToggleAll(session, !allSelected)}
        >
          {allSelected ? "Clear" : "Select all"}
        </Button>
      </div>

      {open ? (
        session.cases.length === 0 ? (
          <p className="px-3 py-3 text-[12px] text-faint">
            No approved test cases in this session.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5 p-2.5">
            {session.cases.map((testCase) => {
              const checked = selected.has(testCase.caseId);
              return (
                <label
                  key={testCase.caseId}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors",
                    checked
                      ? "border-brand/25 bg-brand/5"
                      : "border-transparent hover:bg-soft/70",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(testCase.caseId)}
                    className="mt-[3px] size-3.5 shrink-0 accent-[var(--accent)]"
                    aria-label={`${session.name} ${testCase.code}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className={tagClassName}>{testCase.code}</span>
                      <PriorityPill priority={testCase.priority} />
                    </span>
                    <span className="mt-1 block text-[12.5px] leading-snug text-ink-2">
                      {testCase.scenario}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )
      ) : null}
    </div>
  );
}

function CasePicker({
  suite,
  options,
  busy,
  error,
  onSave,
  onClose,
}: {
  suite: Suite;
  options: CaseOptions;
  busy: boolean;
  error: string | null;
  onSave: (caseIds: Id<"webCases">[]) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Set<Id<"webCases">>>(
    () =>
      new Set(
        suite.items
          .filter((item) => item.approvalStatus === "approved")
          .map((item) => item.caseId),
      ),
  );
  const [search, setSearch] = useState("");

  const term = search.trim().toLowerCase();

  const visible = useMemo(() => {
    if (!term) return options;
    return options
      .map((session) => {
        const sessionMatch = `${session.name} ${session.url}`
          .toLowerCase()
          .includes(term);
        return {
          ...session,
          cases: sessionMatch
            ? session.cases
            : session.cases.filter((item) =>
                `${item.code} ${item.scenario}`.toLowerCase().includes(term),
              ),
        };
      })
      .filter((session) => session.cases.length > 0);
  }, [options, term]);

  function toggle(caseId: Id<"webCases">) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(caseId)) next.delete(caseId);
      else next.add(caseId);
      return next;
    });
  }

  function toggleAll(session: SessionOption, next: boolean) {
    setSelected((current) => {
      const updated = new Set(current);
      for (const item of session.cases) {
        if (next) updated.add(item.caseId);
        else updated.delete(item.caseId);
      }
      return updated;
    });
  }

  function toggleVisible(next: boolean) {
    setSelected((current) => {
      if (!next) return new Set();
      const updated = new Set(current);
      for (const session of visible) {
        for (const item of session.cases) updated.add(item.caseId);
      }
      return updated;
    });
  }

  return (
    <Modal
      title={`Test cases · ${suite.name}`}
      onClose={onClose}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-faint">
            {plural(selected.size, "case")} selected
          </span>
          <div className="flex gap-2">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy}
              onClick={() => onSave(Array.from(selected))}
            >
              {busy ? "Saving…" : "Save cases"}
            </Button>
          </div>
        </div>
      }
    >
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
          />
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search sessions, cases or scenarios…"
            aria-label="Search test cases"
            className="pl-8"
          />
        </label>
        <Button
          type="button"
          size="sm"
          onClick={() => toggleVisible(true)}
          disabled={visible.length === 0}
        >
          Select visible
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => toggleVisible(false)}
          disabled={selected.size === 0}
        >
          Clear
        </Button>
      </div>

      <div className="max-h-[54vh] overflow-y-auto pr-1">
        {visible.length === 0 ? (
          <div className="rounded-xl border border-line px-4 py-6 text-center text-[12.5px] text-faint">
            {options.length === 0
              ? "No approved test cases in this project yet. Approve cases in a session first."
              : "No sessions or cases match this search."}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {visible.map((session) => (
              <SessionGroup
                key={session._id}
                session={session}
                selected={selected}
                onToggle={toggle}
                onToggleAll={toggleAll}
              />
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function RunSummary({ run }: { run: SuiteRun }) {
  const executed =
    run.totals.passed +
    run.totals.failed +
    run.totals.blocked +
    run.totals.needsReview;
  const passRate =
    executed > 0 ? Math.round((run.totals.passed / executed) * 100) : 0;

  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-soft/40 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
        <StatusPill status={run.status} />
        <span className="tabular-nums">
          {run.totals.passed}/{run.totals.total} passed
        </span>
        {executed > 0 ? (
          <span className="text-faint tabular-nums">· {passRate}%</span>
        ) : null}
        <span className="ml-auto text-[11px] text-faint">
          {timeAgo(run.requestedAt)}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-faint">
        <span>{plural(run.processed, "session run")}</span>
        {run.totals.failed > 0 ? (
          <span className="text-down">{run.totals.failed} failed</span>
        ) : null}
        {run.totals.blocked > 0 ? (
          <span className="text-warn">{run.totals.blocked} blocked</span>
        ) : null}
        {run.totals.notRun > 0 ? <span>{run.totals.notRun} not run</span> : null}
      </div>
      {run.skipped.length > 0 ? (
        <div className="flex flex-col gap-0.5 border-t border-line pt-1.5 text-[11px] text-warn">
          {run.skipped.map((item) => (
            <span key={item.testId} className="truncate" title={item.reason}>
              {item.testName} skipped: {item.reason}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TestSuites() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const suites = useQuery(
    api.testSuites.list,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const options = useQuery(
    api.testSuites.caseOptions,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const createSuite = useMutation(api.testSuites.create);
  const updateSuite = useMutation(api.testSuites.update);
  const removeSuite = useMutation(api.testSuites.remove);
  const setCases = useMutation(api.testSuites.setCases);
  const startSuiteRun = useMutation(api.testSuites.startRun);
  const cancelSuiteRun = useMutation(api.testSuites.cancelRun);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [picker, setPicker] = useState<Suite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const saveSuite = (payload: { name: string; description: string }) => {
    if (!selectedProjectId || !editor) return;
    void run(async () => {
      if (editor.mode === "create") {
        await createSuite({ projectId: selectedProjectId, ...payload });
      } else {
        await updateSuite({ suiteId: editor.suite._id, ...payload });
      }
      setEditor(null);
    });
  };

  if (!selectedProjectId) {
    return (
      <div data-testid="page-test-suites">
        <PageHeader
          title="Test suites"
          subtitle="Group approved test cases across sessions and run them together."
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
            Test suites belong to a project, so pick one in the sidebar first.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const rows: Suite[] = suites ?? [];
  const totalCases = rows.reduce((total, suite) => total + suite.caseCount, 0);
  const totalSessions = rows.reduce(
    (total, suite) => total + suite.testCount,
    0,
  );

  return (
    <div data-testid="page-test-suites">
      <PageHeader
        title="Test suites"
        subtitle="Group approved test cases across sessions and run them together."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setError(null);
              setNotice(null);
              setEditor({ mode: "create" });
            }}
          >
            <Plus size={14} aria-hidden="true" />
            New suite
          </Button>
        }
      />

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <div className="mb-3.5 rounded-[10px] border border-up/25 bg-up/10 px-[13px] py-2.5 text-[12.5px] text-up">
          {notice}
        </div>
      ) : null}

      <div className="mb-4 rounded-xl border border-brand/20 bg-brand/5 px-3.5 py-3 text-[12px] leading-relaxed text-ink-2">
        A suite runs one browser job per session. Only{" "}
        <strong className="font-semibold text-ink">approved</strong> cases are
        scheduled, and each session needs a completed exploration before it can
        run.
      </div>

      <div className="mb-3.5 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-[var(--shadow-card)]">
        {[
          { label: "Suites", value: rows.length },
          { label: "Cases", value: totalCases },
          { label: "Sessions", value: totalSessions },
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

      {suites === undefined ? (
        <div className={loadingClassName}>Loading test suites…</div>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title="No test suites yet"
            action={
              <Button
                variant="primary"
                onClick={() => {
                  setError(null);
                  setEditor({ mode: "create" });
                }}
              >
                Create the first suite
              </Button>
            }
          >
            Build a release pack from approved cases across sessions, then run
            the whole pack with one click.
          </EmptyState>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 max-[1000px]:grid-cols-1">
          {rows.map((suite) => {
            const lastRun = suite.lastRun;
            const active =
              lastRun?.status === "queued" || lastRun?.status === "running";
            return (
              <Card key={suite._id} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex items-center gap-1.5">
                      <Layers
                        size={14}
                        className="shrink-0 text-faint"
                        aria-hidden="true"
                      />
                      <h2 className="truncate text-[14px] font-semibold">
                        {suite.name}
                      </h2>
                    </div>
                    <p className="text-[12px] leading-relaxed text-faint">
                      {suite.description ??
                        "No description for this test suite."}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-faint">
                    {timeAgo(suite.updatedAt)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
                  <span className="inline-flex h-[22px] items-center gap-1 rounded-full border border-line bg-soft px-2.5">
                    <ListChecks size={11} aria-hidden="true" />
                    {plural(suite.caseCount, "case")}
                  </span>
                  <span className="inline-flex h-[22px] items-center rounded-full border border-line bg-soft px-2.5">
                    {plural(suite.testCount, "session")}
                  </span>
                </div>

                {suite.items.length > 0 ? (
                  <div className={tagsClassName}>
                    {suite.items.slice(0, 7).map((item) => (
                      <span
                        key={item.itemId}
                        className={tagClassName}
                        title={`${item.testName} · ${item.scenario}`}
                      >
                        {item.code}
                      </span>
                    ))}
                    {suite.items.length > 7 ? (
                      <span className={tagClassName}>
                        +{suite.items.length - 7} more
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[11.5px] text-faint">
                    No cases selected yet.
                  </p>
                )}

                {suite.lastRun ? <RunSummary run={suite.lastRun} /> : null}

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={busy || suite.caseCount === 0 || active}
                    onClick={() =>
                      void run(async () => {
                        await startSuiteRun({ suiteId: suite._id });
                        setNotice(
                          `Suite "${suite.name}" queued. The runner will pick up each session job.`,
                        );
                      })
                    }
                  >
                    <Play size={12} aria-hidden="true" />
                    {active ? "Running…" : "Run suite"}
                  </Button>
                  {active && lastRun ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await cancelSuiteRun({ suiteRunId: lastRun._id });
                          setNotice(`Cancel requested for "${suite.name}".`);
                        })
                      }
                    >
                      Stop
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setPicker(suite);
                    }}
                  >
                    <ListChecks size={12} aria-hidden="true" />
                    Manage cases
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setEditor({ mode: "edit", suite });
                    }}
                  >
                    <Pencil size={12} aria-hidden="true" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    className="ml-auto text-faint hover:text-down"
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Delete test suite "${suite.name}"? Sessions and their runs stay available.`,
                        )
                      ) {
                        return;
                      }
                      void run(async () => {
                        await removeSuite({ suiteId: suite._id });
                        setNotice(`Suite "${suite.name}" deleted.`);
                      });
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
        <SuiteEditor
          key={editor.mode === "edit" ? editor.suite._id : "new"}
          state={editor}
          busy={busy}
          error={error}
          onSave={saveSuite}
          onClose={() => {
            setEditor(null);
            setError(null);
          }}
        />
      ) : null}

      {picker ? (
        <CasePicker
          key={picker._id}
          suite={picker}
          options={options ?? []}
          busy={busy}
          error={error}
          onSave={(caseIds) =>
            void run(async () => {
              await setCases({ suiteId: picker._id, caseIds });
              setPicker(null);
              setNotice(
                `Updated cases for "${picker.name}" (${plural(caseIds.length, "case")}).`,
              );
            })
          }
          onClose={() => {
            setPicker(null);
            setError(null);
          }}
        />
      ) : null}
    </div>
  );
}
