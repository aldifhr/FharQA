import { useMemo, useState, type FormEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  StatCard,
  StatusPill,
  TextInput,
  cardHeadClassName,
  loadingClassName,
  tableClassName,
  tableWrapClassName,
  tagClassName,
  tagsClassName,
  tdClassName,
  textareaClassName,
  thClassName,
} from "../components/ui";
import { artifactUrl, formatDate, formatDuration, timeAgo } from "../lib/format";
import { cn } from "../lib/utils";

const VERDICT_LABELS: Record<string, string> = {
  fully_verified: "Fully verified",
  partially_verified: "Partially verified",
  bugs_found: "Bugs found",
  blocked: "Blocked",
  cannot_verify: "Cannot verify",
  not_run: "Not run",
};

export function verdictLabel(value: string | null | undefined): string {
  if (!value) return "Not run";
  return VERDICT_LABELS[value] ?? value;
}

function VerdictPill({ verdict }: { verdict: string | null | undefined }) {
  const tone =
    verdict === "fully_verified"
      ? "border-up/30 bg-up/10 text-up"
      : verdict === "bugs_found"
        ? "border-down/30 bg-down/10 text-down"
        : verdict === "blocked"
          ? "border-warn/30 bg-warn/10 text-warn"
          : verdict === "partially_verified"
            ? "border-brand/30 bg-brand/10 text-brand"
            : "border-line bg-soft text-ink-2";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-[2px] text-[11px] font-medium",
        tone,
      )}
    >
      {verdictLabel(verdict)}
    </span>
  );
}

export function KnowledgeTab({
  testId,
  reviewer,
}: {
  testId: Id<"webTests">;
  reviewer: string;
}) {
  const graph = useQuery(api.qa.graph, { testId });
  const startExploration = useMutation(api.webRuns.startExploration);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!graph) return <p className={loadingClassName}>Loading knowledge graph…</p>;

  const explorationActive =
    graph.exploration?.status === "queued" || graph.exploration?.status === "running";

  async function explore() {
    setBusy(true);
    setError(null);
    try {
      await startExploration({
        testId,
        requestedBy: reviewer.trim() || undefined,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">Knowledge graph</h2>
            <p className="mt-0.5 text-[12px] text-faint">
              Structured pages, controls, edges, and journeys persisted from the
              last exploration. Not a raw HTML dump.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {graph.exploration ? (
              <StatusPill status={graph.exploration.status} />
            ) : null}
            <Button
              variant="primary"
              size="sm"
              disabled={busy || explorationActive}
              onClick={() => void explore()}
            >
              {explorationActive ? "Exploring…" : "Explore application"}
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-3 max-[700px]:grid-cols-2">
          <StatCard label="Fresh pages" value={graph.pages.length} />
          <StatCard label="Stale pages" value={graph.stalePages.length} />
          <StatCard label="Journeys" value={graph.journeys.length} />
          <StatCard label="Edges" value={graph.edges.length} />
        </div>
        {graph.exploration ? (
          <p className="mt-3 border-t border-line pt-2.5 text-[11.5px] text-faint">
            Last exploration {timeAgo(graph.exploration.finishedAt ?? graph.exploration.requestedAt)} ·{" "}
            {graph.exploration.pages} observed page(s)
            {graph.exploration.authRequired ? " · authentication required" : ""}
            {graph.exploration.loginSucceeded === false ? " · login did not succeed" : ""}
            {graph.exploration.error ? ` · error: ${graph.exploration.error}` : ""}
          </p>
        ) : null}
      </Card>

      {graph.journeys.length > 0 ? (
        <Card>
          <h2 className="mb-2 text-[14px] font-semibold">Discovered journeys</h2>
          <div className="grid grid-cols-2 gap-2.5 max-lg:grid-cols-1">
            {graph.journeys.map((journey) => (
              <div
                key={journey._id}
                className="rounded-xl border border-line bg-soft/40 px-3 py-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-[13px]">{journey.name}</strong>
                  <span className="font-mono text-[10.5px] text-faint">
                    {Math.round(journey.confidence * 100)}%
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-ink-2">{journey.description}</p>
                <ol className="mt-1.5 ml-4 list-decimal text-[11.5px] text-faint">
                  {journey.steps.map((step, index) => (
                    <li key={`${journey._id}-${index}`}>
                      <code className="font-mono">{step.path}</code> · {step.action}
                    </li>
                  ))}
                </ol>
                <p className="mt-1.5 text-[11.5px] text-faint">
                  Expected: {journey.expectedOutcome}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card>
        <h2 className="mb-2 text-[14px] font-semibold">
          Pages ({graph.pages.length})
        </h2>
        {graph.pages.length === 0 ? (
          <EmptyState title="No pages yet">
            Run an exploration so the agent has a real structural map to reason
            from.
          </EmptyState>
        ) : (
          <div className={tableWrapClassName}>
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={thClassName}>Path</th>
                  <th className={thClassName}>Title</th>
                  <th className={thClassName}>Type</th>
                  <th className={thClassName}>Auth</th>
                  <th className={thClassName}>Elements</th>
                  <th className={thClassName}>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {graph.pages.map((page) => (
                  <tr key={page._id}>
                    <td className={tdClassName}>
                      <code className="font-mono text-[11.5px]">{page.path}</code>
                    </td>
                    <td className={tdClassName}>{page.title}</td>
                    <td className={tdClassName}>
                      <span className={tagClassName}>{page.pageType}</span>
                    </td>
                    <td className={tdClassName}>{page.authRequired ? "yes" : "no"}</td>
                    <td className={tdClassName}>{page.elements.length}</td>
                    <td className={tdClassName}>{timeAgo(page.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {graph.stalePages.length > 0 ? (
          <p className="mt-2.5 text-[11.5px] text-warn">
            {graph.stalePages.length} page(s) were not observed in the latest
            exploration and are marked stale. Stale pages are excluded from
            coverage denominators.
          </p>
        ) : null}
      </Card>
    </div>
  );
}

interface GoalDraft {
  title: string;
  description: string;
  preconditions: string;
  expectedOutcome: string;
  verification: string;
  relatedPages: string[];
  priority: "low" | "medium" | "high" | "critical";
  category:
    | "functional"
    | "positive"
    | "negative"
    | "boundary"
    | "ui"
    | "navigation"
    | "authentication"
    | "form_validation"
    | "regression";
}

const EMPTY_DRAFT: GoalDraft = {
  title: "",
  description: "",
  preconditions: "",
  expectedOutcome: "",
  verification: "",
  relatedPages: [],
  priority: "medium",
  category: "functional",
};

export function GoalsTab({
  testId,
  reviewer,
}: {
  testId: Id<"webTests">;
  reviewer: string;
}) {
  const goals = useQuery(api.qa.goals, { testId });
  const graph = useQuery(api.qa.graph, { testId });
  const createGoal = useMutation(api.qa.createGoal);
  const updateGoal = useMutation(api.qa.updateGoal);
  const setGoalStatus = useMutation(api.qa.setGoalStatus);
  const deleteGoal = useMutation(api.qa.deleteGoal);
  const startExecution = useMutation(api.qa.startExecution);
  const generate = useAction(api.qaPlanning.generateGoals);
  const [draft, setDraft] = useState<GoalDraft | null>(null);
  const [editingId, setEditingId] = useState<Id<"qaGoals"> | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState("");

  const pagePaths = useMemo(
    () => (graph?.pages ?? []).map((page) => page.path),
    [graph],
  );

  if (!goals || !graph) return <p className={loadingClassName}>Loading goals…</p>;

  function beginCreate() {
    setEditingId(null);
    setDraft({ ...EMPTY_DRAFT, relatedPages: pagePaths.slice(0, 1) });
    setError(null);
  }

  function beginEdit(goal: NonNullable<FunctionReturnType<typeof api.qa.goals>>[number]) {
    setEditingId(goal._id);
    setDraft({
      title: goal.title,
      description: goal.description,
      preconditions: goal.preconditions ?? "",
      expectedOutcome: goal.expectedOutcome,
      verification: goal.verification.join("\n"),
      relatedPages: goal.relatedPages,
      priority: goal.priority,
      category: goal.category,
    });
    setError(null);
  }

  async function submitGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const verification = draft.verification
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (verification.length === 0) {
      setError("Add at least one verification requirement, one per line.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (editingId) {
        await updateGoal({
          goalId: editingId,
          title: draft.title,
          description: draft.description,
          preconditions: draft.preconditions,
          expectedOutcome: draft.expectedOutcome,
          verification,
          relatedPages: draft.relatedPages,
          priority: draft.priority,
          category: draft.category,
        });
      } else {
        await createGoal({
          testId,
          title: draft.title,
          description: draft.description,
          preconditions: draft.preconditions || undefined,
          expectedOutcome: draft.expectedOutcome,
          verification,
          relatedPages: draft.relatedPages,
          priority: draft.priority,
          category: draft.category,
          status: "draft",
          createdBy: reviewer.trim() || undefined,
        });
      }
      setDraft(null);
      setEditingId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(goalId: Id<"qaGoals">, status: "approved" | "rejected" | "archived" | "draft") {
    setError(null);
    try {
      await setGoalStatus({
        goalId,
        status,
        actor: reviewer.trim() || undefined,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function remove(goalId: Id<"qaGoals">) {
    if (!window.confirm("Delete this draft goal? Goals with history cannot be deleted.")) {
      return;
    }
    setError(null);
    try {
      await deleteGoal({ goalId });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function run(goalIds?: Id<"qaGoals">[]) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const executionId = await startExecution({
        testId,
        goalIds,
        requestedBy: reviewer.trim() || undefined,
      });
      setNotice(`Execution queued: ${executionId}. Open Agent runs to follow it.`);
      setSelected(new Set());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function generateGoals() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await generate({
        testId,
        focus: focus.trim() || undefined,
        count: 6,
      });
      setNotice(
        `${result.created} draft goal(s) proposed by ${result.model}. Review before approving.${result.skipped.length > 0 ? ` Skipped ${result.skipped.length}.` : ""}`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  const approved = goals.filter((goal) => goal.status === "approved");
  const approvedSelected = ([...selected] as Id<"qaGoals">[]).filter((id) =>
    approved.some((goal) => goal._id === id),
  );

  return (
    <div className="flex flex-col gap-3.5">
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <div className="mb-3 rounded-[10px] border border-brand/25 bg-brand/10 px-[13px] py-2.5 text-[12.5px]">
          {notice}
        </div>
      ) : null}

      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">Testing goals</h2>
            <p className="mt-0.5 text-[12px] text-faint">
              A goal describes what should be true. The agent decides the actions
              at runtime from live observations. Goals must be approved before
              execution.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={beginCreate}>
              New goal
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void generateGoals()}>
              Generate with AI
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2.5">
          <Field label="AI focus (optional)">
            <TextInput
              value={focus}
              onChange={(event) => setFocus(event.target.value)}
              placeholder="e.g. checkout, search, form validation"
              className="w-[320px] max-[700px]:w-full"
            />
          </Field>
          <Button
            variant="primary"
            disabled={busy || approved.length === 0}
            onClick={() => void run(approvedSelected.length > 0 ? approvedSelected : undefined)}
          >
            {approvedSelected.length > 0
              ? `Run ${approvedSelected.length} selected`
              : `Run all approved (${approved.length})`}
          </Button>
        </div>
      </Card>

      {goals.length === 0 ? (
        <Card>
          <EmptyState title="No goals yet">
            Explore the application, then create a goal or generate grounded
            drafts with AI. Nothing is executed until you approve it.
          </EmptyState>
        </Card>
      ) : (
        <div className="flex flex-col gap-2.5">
          {goals.map((goal) => (
            <Card key={goal._id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <label className="flex min-w-0 items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selected.has(goal._id)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(goal._id);
                      else next.delete(goal._id);
                      setSelected(next);
                    }}
                    aria-label={`Select ${goal.title}`}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[13.5px]">{goal.title}</strong>
                      <span className={tagClassName}>{goal.category}</span>
                      <span className={tagClassName}>{goal.priority}</span>
                      <StatusPill status={goal.status} />
                      <VerdictPill verdict={goal.lastVerdict} />
                      <span className="font-mono text-[10.5px] text-faint">
                        {goal.source}
                      </span>
                    </span>
                    <span className="mt-1 block text-[12.5px] text-ink-2">
                      {goal.description}
                    </span>
                    <span className="mt-1 block text-[11.5px] text-faint">
                      Expected: {goal.expectedOutcome}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {goal.relatedPages.map((path) => (
                        <code
                          key={path}
                          className="rounded border border-line bg-soft px-1.5 py-[1px] font-mono text-[10.5px]"
                        >
                          {path}
                        </code>
                      ))}
                    </span>
                    <span className="mt-1 block text-[11.5px] text-faint">
                      Verification: {goal.verification.join(" · ")}
                    </span>
                    {goal.latestResult ? (
                      <span className="mt-1 block text-[11.5px] text-faint">
                        Last result {timeAgo(goal.latestResult.finishedAt)} ·{" "}
                        {goal.latestResult.assertions.length} assertion(s) ·{" "}
                        {goal.latestResult.reasoning.slice(0, 240)}
                      </span>
                    ) : null}
                  </span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {goal.status !== "approved" ? (
                    <Button size="sm" onClick={() => void changeStatus(goal._id, "approved")}>
                      Approve
                    </Button>
                  ) : null}
                  {goal.status !== "rejected" ? (
                    <Button size="sm" onClick={() => void changeStatus(goal._id, "rejected")}>
                      Reject
                    </Button>
                  ) : null}
                  <Button size="sm" onClick={() => beginEdit(goal)}>
                    Edit
                  </Button>
                  {goal.status === "approved" ? (
                    <Button size="sm" disabled={busy} onClick={() => void run([goal._id])}>
                      Run
                    </Button>
                  ) : null}
                  <Button size="sm" variant="danger" onClick={() => void remove(goal._id)}>
                    Delete
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {draft ? (
        <Modal
          title={editingId ? "Edit goal" : "New testing goal"}
          onClose={() => setDraft(null)}
          wide
        >
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <form className="flex flex-col gap-3" onSubmit={submitGoal}>
            <Field label="Goal title">
              <TextInput
                required
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                placeholder="A visitor can reach checkout from the cart"
              />
            </Field>
            <Field label="Description">
              <textarea
                className={textareaClassName}
                rows={2}
                value={draft.description}
                onChange={(event) =>
                  setDraft({ ...draft, description: event.target.value })
                }
              />
            </Field>
            <Field label="Preconditions">
              <textarea
                className={textareaClassName}
                rows={2}
                value={draft.preconditions}
                onChange={(event) =>
                  setDraft({ ...draft, preconditions: event.target.value })
                }
                placeholder="An item is already in the cart."
              />
            </Field>
            <Field label="Expected outcome">
              <textarea
                className={textareaClassName}
                rows={2}
                required
                value={draft.expectedOutcome}
                onChange={(event) =>
                  setDraft({ ...draft, expectedOutcome: event.target.value })
                }
              />
            </Field>
            <Field
              label="Verification requirements"
              hint="One observable statement per line. Each must be checkable from visible page state."
            >
              <textarea
                className={textareaClassName}
                rows={4}
                required
                value={draft.verification}
                onChange={(event) =>
                  setDraft({ ...draft, verification: event.target.value })
                }
                placeholder={"The URL contains /checkout\nThe heading Checkout is visible"}
              />
            </Field>
            <Field label="Related pages" hint="Only pages in the knowledge graph can be selected.">
              <div className="flex flex-wrap gap-1.5">
                {pagePaths.map((path) => {
                  const active = draft.relatedPages.includes(path);
                  return (
                    <button
                      key={path}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          relatedPages: active
                            ? draft.relatedPages.filter((item) => item !== path)
                            : [...draft.relatedPages, path],
                        })
                      }
                      className={cn(
                        "cursor-pointer rounded-full border px-2 py-[3px] font-mono text-[11px]",
                        active
                          ? "border-brand/30 bg-brand/10 text-ink"
                          : "border-line bg-card text-ink-2",
                      )}
                    >
                      {path}
                    </button>
                  );
                })}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
              <Field label="Priority">
                <select
                  className="h-9 rounded-lg border border-line bg-card px-2.5 text-[13px]"
                  value={draft.priority}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      priority: event.target.value as GoalDraft["priority"],
                    })
                  }
                >
                  {["low", "medium", "high", "critical"].map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Category">
                <select
                  className="h-9 rounded-lg border border-line bg-card px-2.5 text-[13px]"
                  value={draft.category}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      category: event.target.value as GoalDraft["category"],
                    })
                  }
                >
                  {[
                    "functional",
                    "positive",
                    "negative",
                    "boundary",
                    "ui",
                    "navigation",
                    "authentication",
                    "form_validation",
                    "regression",
                  ].map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="-mx-[18px] -mb-[18px] mt-[6px] flex justify-end gap-2 border-t border-line px-[18px] py-[13px]">
              <Button type="button" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {editingId ? "Save goal" : "Create draft"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

export function AgentRunsTab({
  testId,
  reviewer,
}: {
  testId: Id<"webTests">;
  reviewer: string;
}) {
  const executions = useQuery(api.qa.executions, { testId, limit: 30 });
  const cancelExecution = useMutation(api.qa.cancelExecution);
  const retryExecution = useMutation(api.qa.retryExecution);
  const [selectedId, setSelectedId] = useState<Id<"qaExecutions"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const detail = useQuery(
    api.qa.execution,
    selectedId ? { executionId: selectedId } : "skip",
  );
  const active = selectedId ?? executions?.[0]?._id ?? null;
  const activeDetail = useQuery(
    api.qa.execution,
    selectedId ? { executionId: selectedId } : active ? { executionId: active } : "skip",
  );

  if (!executions) return <p className={loadingClassName}>Loading executions…</p>;
  void detail;

  async function cancel(executionId: Id<"qaExecutions">) {
    setError(null);
    try {
      await cancelExecution({ executionId, actor: reviewer.trim() || undefined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function retry(executionId: Id<"qaExecutions">) {
    setError(null);
    try {
      await retryExecution({ executionId, requestedBy: reviewer.trim() || undefined });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {executions.length === 0 ? (
        <Card>
          <EmptyState title="No agent executions yet">
            Approve at least one goal, then start an execution from the Goals tab.
            Every execution runs in the background through the real browser
            runner.
          </EmptyState>
        </Card>
      ) : (
        <Card>
          <h2 className="mb-2 text-[14px] font-semibold">Executions</h2>
          <div className="flex flex-col gap-1.5">
            {executions.map((execution) => (
              <button
                key={execution._id}
                type="button"
                onClick={() => setSelectedId(execution._id)}
                className={cn(
                  "cursor-pointer rounded-xl border px-3 py-2 text-left",
                  active === execution._id
                    ? "border-brand/25 bg-brand/10"
                    : "border-line bg-card hover:bg-soft",
                )}
              >
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status={execution.status} />
                  <VerdictPill verdict={execution.verdict} />
                  <span className="text-[11.5px] text-faint">
                    {timeAgo(execution.requestedAt)} ·{" "}
                    {execution.progress.completed}/{execution.progress.total} goal(s) ·{" "}
                    {execution.agentMode} mode
                    {execution.model ? ` · ${execution.model}` : ""}
                  </span>
                  <span className="ml-auto font-mono text-[10.5px] text-faint">
                    {execution._id.slice(-8)}
                  </span>
                </span>
                <span className="mt-1 block text-[11.5px] text-faint">
                  {execution.goalTitles.join(" · ") || "No goals"}
                </span>
                {execution.summary ? (
                  <span className="mt-0.5 block text-[11.5px] text-ink-2">
                    {execution.summary.slice(0, 300)}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </Card>
      )}

      {active && activeDetail ? (
        <>
          <Card>
            <div className={cardHeadClassName}>
              <div>
                <h2 className="text-[15px] font-semibold">Execution detail</h2>
                <p className="mt-0.5 text-[12px] text-faint">
                  {activeDetail.execution.status} ·{" "}
                  {formatDuration(activeDetail.execution.durationMs)}
                </p>
              </div>
              <div className="flex gap-1.5">
                {["queued", "running"].includes(activeDetail.execution.status) ? (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => void cancel(active)}
                  >
                    Cancel
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={() => void retry(active)}
                  >
                    Retry failed goals
                  </Button>
                )}
              </div>
            </div>
            {activeDetail.execution.error ? (
              <ErrorNote>{activeDetail.execution.error}</ErrorNote>
            ) : null}
            <div className="flex flex-col gap-3">
              {activeDetail.results.map((result) => {
                const goal = activeDetail.goals.find((item) => item._id === result.goalId);
                return (
                  <div
                    key={result._id}
                    className="rounded-xl border border-line bg-soft/30 px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[13px]">
                        {goal?.title ?? "Goal"}
                      </strong>
                      <VerdictPill verdict={result.verdict} />
                      <span className="text-[11px] text-faint">
                        confidence {Math.round(result.confidence * 100)}% ·{" "}
                        {result.steps} step(s) ·{" "}
                        {formatDuration(result.durationMs)}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-ink-2">{result.reasoning}</p>
                    <p className="mt-1 text-[11.5px] text-faint">
                      Expected: {result.expectedOutcome}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-[11.5px] text-faint">
                      Actual: {result.actualOutcome}
                    </p>
                    <ul className="mt-1.5 flex flex-col gap-0.5 text-[11.5px]">
                      {result.assertions.map((assertion, index) => (
                        <li key={`${result._id}-a-${index}`}>
                          <span
                            className={cn(
                              "font-mono",
                              assertion.met ? "text-up" : "text-down",
                            )}
                          >
                            {assertion.met ? "PASS" : "FAIL"}
                          </span>{" "}
                          <span className="text-ink-2">
                            {assertion.kind} “{assertion.expected}” →{" "}
                            {assertion.detail}
                          </span>
                        </li>
                      ))}
                      {result.assertions.length === 0 ? (
                        <li className="text-warn">
                          No assertion was mechanically evaluated, so this result
                          cannot be counted as passing.
                        </li>
                      ) : null}
                    </ul>
                    {result.consoleErrors.length > 0 ||
                    result.networkFailures.length > 0 ? (
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-[11.5px] text-faint">
                          Console and network issues (
                          {result.consoleErrors.length + result.networkFailures.length})
                        </summary>
                        <ul className="mt-1 flex flex-col gap-0.5 text-[11px] text-ink-2">
                          {[...result.consoleErrors, ...result.networkFailures].map(
                            (line, index) => (
                              <li key={`${result._id}-e-${index}`} className="break-all">
                                {line}
                              </li>
                            ),
                          )}
                        </ul>
                      </details>
                    ) : null}
                    {result.evidence.length > 0 ? (
                      <div className={cn("mt-1.5", tagsClassName)}>
                        {result.evidence.map((evidence) => {
                          const url = artifactUrl(evidence.path);
                          return url ? (
                            <a
                              key={evidence.path}
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className={tagClassName}
                            >
                              {evidence.label}
                            </a>
                          ) : null;
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <h2 className="mb-2 text-[14px] font-semibold">Agent timeline</h2>
            {activeDetail.steps.length === 0 ? (
              <EmptyState title="No steps recorded yet">
                The runner records observe, plan, act, and verify steps as the
                agent works.
              </EmptyState>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {activeDetail.steps.map((step) => {
                  const goal = activeDetail.goals.find((item) => item._id === step.goalId);
                  return (
                    <li
                      key={step._id}
                      className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-[11.5px]"
                    >
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10.5px] text-faint">
                          {step.index}
                        </span>
                        <span className="rounded border border-line bg-soft px-1.5 py-[1px] font-mono text-[10px] uppercase">
                          {step.phase}
                        </span>
                        <span className="text-ink-2">
                          {goal?.title ?? "Goal"} · {step.action ?? ""}{" "}
                          {step.target ? `→ ${step.target}` : ""}
                        </span>
                        <span className="ml-auto text-faint">
                          {timeAgo(step.ts)}
                        </span>
                      </span>
                      {step.observation ? (
                        <pre className="mt-1 max-h-[120px] overflow-auto whitespace-pre-wrap font-sans text-[11px] text-faint">
                          {step.observation}
                        </pre>
                      ) : null}
                      {step.result ? (
                        <p className="mt-0.5 text-[11px] text-ink-2">{step.result}</p>
                      ) : null}
                      {step.reasoning ? (
                        <p className="mt-0.5 text-[11px] text-faint">
                          Reasoning: {step.reasoning}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>

          {activeDetail.defects.length > 0 ? (
            <Card>
              <h2 className="mb-2 text-[14px] font-semibold">Defects raised</h2>
              <ul className="flex flex-col gap-1.5 text-[12px]">
                {activeDetail.defects.map((defect) => (
                  <li key={defect._id} className="rounded-lg border border-line px-2.5 py-1.5">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <code className="font-mono text-[10.5px] text-faint">
                        {defect.code}
                      </code>
                      <strong>{defect.title}</strong>
                      <StatusPill status={defect.status} />
                      <span className={tagClassName}>{defect.severity}</span>
                    </span>
                    <p className="mt-0.5 text-[11.5px] text-faint">
                      Expected: {defect.expected} · Actual: {defect.actual}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function DashboardTab({
  testId,
  projectId,
}: {
  testId: Id<"webTests">;
  projectId: Id<"projects">;
}) {
  const dashboard = useQuery(api.qa.dashboard, { projectId, testId });
  if (!dashboard) return <p className={loadingClassName}>Loading dashboard…</p>;
  const { metrics, coverage } = dashboard;
  if (!metrics || !coverage) {
    return <EmptyState title="No application data yet" />;
  }

  const verdictRows = Object.entries(metrics.byVerdict) as Array<[string, number]>;

  return (
    <div className="flex flex-col gap-3.5">
      <Card>
        <h2 className="mb-2 text-[15px] font-semibold">Application overview</h2>
        <div className="grid grid-cols-4 gap-3 max-[700px]:grid-cols-2">
          <StatCard label="Goals" value={metrics.totalGoals} hint={`${metrics.approvedGoals} approved`} />
          <StatCard label="Tested goals" value={metrics.testedGoals} hint={`${metrics.untestedGoals} never run`} />
          <StatCard
            label="Structural coverage"
            value={`${coverage.testedPages}/${coverage.pages}`}
            hint="pages referenced by completed goals"
          />
          <StatCard label="Open defects" value={metrics.openDefects} tone={metrics.openDefects > 0 ? "danger" : undefined} />
        </div>
      </Card>

      <div className="grid grid-cols-2 items-start gap-3.5 max-lg:grid-cols-1">
        <Card>
          <h2 className="mb-2 text-[14px] font-semibold">Verdicts</h2>
          <ul className="flex flex-col gap-1 text-[12.5px]">
            {verdictRows.map(([verdict, count]) => (
              <li key={verdict} className="flex items-center justify-between gap-2">
                <VerdictPill verdict={verdict} />
                <span className="font-mono tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 border-t border-line pt-2 text-[11.5px] text-faint">
            These counts come from the latest completed result per goal. A goal
            with no completed result is counted as “Not run”, never as passing.
          </p>
        </Card>

        <Card>
          <h2 className="mb-2 text-[14px] font-semibold">Coverage method</h2>
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12px]">
            <dt className="text-faint">Pages</dt>
            <dd>
              {coverage.testedPages} tested of {coverage.pages} fresh pages
            </dd>
            <dt className="text-faint">Journeys</dt>
            <dd>
              {coverage.testedJourneys} fully covered of {coverage.journeys}
            </dd>
            <dt className="text-faint">Goals</dt>
            <dd>
              {coverage.testedGoals} tested of {coverage.goals}
            </dd>
          </dl>
          <ul className="mt-2 flex flex-col gap-1 border-t border-line pt-2 text-[11.5px] text-faint">
            <li>{coverage.method.pageRule}</li>
            <li>{coverage.method.journeyRule}</li>
            <li>{coverage.method.caveat}</li>
          </ul>
        </Card>
      </div>

      <Card>
        <h2 className="mb-2 text-[14px] font-semibold">Untested pages</h2>
        {coverage.untestedPages.length === 0 ? (
          <p className="text-[12px] text-faint">
            Every fresh page is referenced by at least one completed goal.
          </p>
        ) : (
          <div className={tagsClassName}>
            {coverage.untestedPages.map((page) => (
              <span key={page.path} className={tagClassName}>
                {page.path} · {page.pageType}
              </span>
            ))}
          </div>
        )}
        {coverage.untestedJourneys.length > 0 ? (
          <>
            <h3 className="mt-3 mb-1.5 text-[13px] font-semibold">Untested journeys</h3>
            <ul className="flex flex-col gap-1 text-[12px] text-ink-2">
              {coverage.untestedJourneys.map((journey) => (
                <li key={journey.key}>
                  {journey.name} · {journey.steps} step(s)
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Card>

      <Card>
        <h2 className="mb-2 text-[14px] font-semibold">Recent executions</h2>
        {dashboard.executions.length === 0 ? (
          <p className="text-[12px] text-faint">No executions recorded.</p>
        ) : (
          <div className={tableWrapClassName}>
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={thClassName}>Requested</th>
                  <th className={thClassName}>Application</th>
                  <th className={thClassName}>Status</th>
                  <th className={thClassName}>Verdict</th>
                  <th className={thClassName}>Goals</th>
                  <th className={thClassName}>Mode</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.executions.map((execution) => (
                  <tr key={execution._id}>
                    <td className={tdClassName}>{formatDate(execution.requestedAt)}</td>
                    <td className={tdClassName}>{execution.appName}</td>
                    <td className={tdClassName}>
                      <StatusPill status={execution.status} />
                    </td>
                    <td className={tdClassName}>
                      <VerdictPill verdict={execution.verdict} />
                    </td>
                    <td className={tdClassName}>
                      {execution.progress.completed}/{execution.progress.total}
                    </td>
                    <td className={tdClassName}>{execution.agentMode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h2 className="mb-2 text-[14px] font-semibold">Defects</h2>
        {dashboard.defects.length === 0 ? (
          <p className="text-[12px] text-faint">No defects recorded.</p>
        ) : (
          <ul className="flex flex-col gap-1.5 text-[12px]">
            {dashboard.defects.map((defect) => (
              <li key={defect._id} className="rounded-lg border border-line px-2.5 py-1.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <code className="font-mono text-[10.5px] text-faint">{defect.code}</code>
                  <strong>{defect.title}</strong>
                  <StatusPill status={defect.status} />
                  <span className={tagClassName}>{defect.severity}</span>
                  <span className="text-[11px] text-faint">{defect.appName}</span>
                </span>
                <p className="mt-0.5 text-[11.5px] text-faint">
                  Expected: {defect.expected} · Actual: {defect.actual}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function AssistantTab({
  testId,
  projectId,
}: {
  testId: Id<"webTests">;
  projectId: Id<"projects">;
}) {
  const history = useQuery(api.qa.assistantHistory, { projectId, testId });
  const ask = useAction(api.qaPlanning.askAssistant);
  const startExecution = useMutation(api.qa.startExecution);
  const clear = useMutation(api.qa.clearAssistant);
  const generate = useAction(api.qaPlanning.generateGoals);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<{
    kind: string;
    reason: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await ask({ testId, question });
      setQuestion("");
      setProposal(result.proposedAction);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmProposal() {
    if (!proposal) return;
    setBusy(true);
    setError(null);
    try {
      if (proposal.kind === "start_execution") {
        await startExecution({ testId });
        setNotice("Execution queued after explicit confirmation.");
      } else if (proposal.kind === "generate_goals") {
        const result = await generate({ testId, count: 6 });
        setNotice(`${result.created} draft goal(s) created. Review them in Goals.`);
      } else {
        setNotice(
          "Exploration can be started from the Knowledge tab. The assistant does not start it without confirmation there.",
        );
      }
      setProposal(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <div className="mb-3 rounded-[10px] border border-brand/25 bg-brand/10 px-[13px] py-2.5 text-[12.5px]">
          {notice}
        </div>
      ) : null}
      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">QA assistant</h2>
            <p className="mt-0.5 text-[12px] text-faint">
              Answers come from this application's stored graph, goals, verdicts,
              defects, and coverage. Discussion never executes anything; only an
              explicit confirmation button does.
            </p>
          </div>
          <Button size="sm" onClick={() => void clear({ testId })}>
            Clear thread
          </Button>
        </div>
        <div className="flex max-h-[460px] flex-col gap-2 overflow-auto">
          {(history ?? []).length === 0 ? (
            <EmptyState title="Ask about this application">
              Examples: “Which journeys are untested?”, “What did the last run
              verify?”, “Why is this goal blocked?”
            </EmptyState>
          ) : (
            (history ?? []).map((message) => (
              <div
                key={message._id}
                className={cn(
                  "rounded-xl border px-3 py-2 text-[12.5px]",
                  message.role === "user"
                    ? "ml-8 border-brand/20 bg-brand/10"
                    : "mr-8 border-line bg-soft/40",
                )}
              >
                <span className="mb-1 block text-[10.5px] uppercase tracking-[0.06em] text-faint">
                  {message.role === "user" ? "You" : "Assistant"}
                  {message.model ? ` · ${message.model}` : ""}
                </span>
                <div className="whitespace-pre-wrap">{message.content}</div>
              </div>
            ))
          )}
        </div>
        {proposal ? (
          <div className="mt-3 rounded-xl border border-warn/30 bg-warn/10 px-3 py-2.5 text-[12.5px]">
            <p>
              The assistant proposes <strong>{proposal.kind.replace("_", " ")}</strong>
              {proposal.reason ? `: ${proposal.reason}` : "."} Nothing has run yet.
            </p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="primary" disabled={busy} onClick={() => void confirmProposal()}>
                Confirm and run
              </Button>
              <Button size="sm" onClick={() => setProposal(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        ) : null}
        <form className="mt-3 flex items-end gap-2 border-t border-line pt-2.5" onSubmit={send}>
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs font-medium text-ink-2">Question</span>
            <textarea
              className={textareaClassName}
              rows={2}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="What is not covered yet, and why?"
            />
          </label>
          <Button type="submit" variant="primary" disabled={busy || !question.trim()}>
            {busy ? "Thinking…" : "Ask"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
