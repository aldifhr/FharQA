import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  ArrowLeft,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  PriorityPill,
  StatCard,
  StatusPill,
  TextInput,
  loadingClassName,
  modalActionsClassName,
  selectClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  textareaClassName,
  thClassName,
} from "../components/ui";
import { formatNumber, plural, timeAgo } from "../lib/format";
import { cn } from "../lib/utils";

type PlanData = NonNullable<FunctionReturnType<typeof api.testPlans.get>>;
type PlanCase = PlanData["cases"][number];
type AvailableCase = PlanData["available"][number];
type PlanStatus = Doc<"testPlans">["status"];

const STATUSES: Array<{ value: PlanStatus; label: string }> = [
  { value: "draft", label: "Draft" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
];

function cleanError(caught: unknown): string {
  const raw = caught instanceof Error ? caught.message : String(caught);
  return raw.replace(/^Uncaught Error:\s*/i, "").split("\n    at ")[0].trim();
}

function toDateInput(value: number | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function fromDateInput(value: string): number | undefined {
  return value ? new Date(`${value}T00:00:00`).getTime() : undefined;
}

function resultStatus(item: PlanCase): string {
  return item.lastResult?.status ?? "not_run";
}

function groupAvailable(items: AvailableCase[]) {
  const groups = new Map<string, AvailableCase[]>();
  for (const item of items) {
    const group = groups.get(item.testName) ?? [];
    group.push(item);
    groups.set(item.testName, group);
  }
  return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
}

export function TestPlanDetail() {
  const { planId } = useParams({ strict: false }) as { planId?: string };
  const navigate = useNavigate();
  const data = useQuery(
    api.testPlans.get,
    planId ? { planId: planId as Id<"testPlans"> } : "skip",
  );
  const updatePlan = useMutation(api.testPlans.updatePlan);
  const addCases = useMutation(api.testPlans.addCases);
  const removeCase = useMutation(api.testPlans.removeCase);
  const removeMissing = useMutation(api.testPlans.removeMissing);
  const removePlan = useMutation(api.testPlans.removePlan);
  const startRun = useMutation(api.testPlans.startRun);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<PlanStatus>("draft");
  const [targetDate, setTargetDate] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const cases = useMemo(() => data?.cases ?? [], [data?.cases]);
  const available = useMemo(() => data?.available ?? [], [data?.available]);
  const stats = useMemo(() => {
    const counts = {
      total: cases.length,
      passed: 0,
      failed: 0,
      blocked: 0,
      pending: 0,
      notRun: 0,
    };
    for (const item of cases) {
      const value = resultStatus(item);
      if (value === "passed") counts.passed += 1;
      else if (value === "failed") counts.failed += 1;
      else if (value === "blocked") counts.blocked += 1;
      else if (value === "needs_review") counts.blocked += 1;
      else if (value === "pending" || value === "running") counts.pending += 1;
      else counts.notRun += 1;
    }
    const executed = counts.passed + counts.failed + counts.blocked;
    return {
      ...counts,
      passRate: executed > 0 ? Math.round((counts.passed / executed) * 100) : null,
    };
  }, [cases]);

  const filteredAvailable = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return available;
    return available.filter((item) =>
      [item.code, item.scenario, item.testName]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [available, search]);
  const groupedAvailable = useMemo(
    () => groupAvailable(filteredAvailable),
    [filteredAvailable],
  );

  function openEdit() {
    if (!data) return;
    setName(data.plan.name);
    setDescription(data.plan.description ?? "");
    setStatus(data.plan.status);
    setTargetDate(toDateInput(data.plan.targetDate));
    setError(null);
    setEditOpen(true);
  }

  function openAdd() {
    setSelected(new Set());
    setSearch("");
    setError(null);
    setAddOpen(true);
  }

  async function saveEdit() {
    if (!data || saving) return;
    setSaving(true);
    setError(null);
    try {
      await updatePlan({
        planId: data.plan._id,
        name,
        description,
        status,
        ...(targetDate
          ? { targetDate: fromDateInput(targetDate)! }
          : { clearTargetDate: true }),
      });
      setEditOpen(false);
    } catch (caught) {
      setError(cleanError(caught));
    } finally {
      setSaving(false);
    }
  }

  async function submitAdd() {
    if (!data || saving || selected.size === 0) return;
    setSaving(true);
    setError(null);
    try {
      await addCases({
        planId: data.plan._id,
        caseIds: Array.from(selected) as Id<"webCases">[],
      });
      setAddOpen(false);
      setNotice(`Added ${plural(selected.size, "case")} to the plan.`);
    } catch (caught) {
      setError(cleanError(caught));
    } finally {
      setSaving(false);
    }
  }

  async function onRemove(item: PlanCase) {
    if (!data) return;
    if (
      !window.confirm(
        `Remove ${item.code} from "${data.plan.name}"? The test case stays in its session.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await removeCase({ planId: data.plan._id, caseId: item._id });
    } catch (caught) {
      setError(cleanError(caught));
    }
  }

  async function onRemoveMissing() {
    if (!data) return;
    setError(null);
    try {
      const removed = await removeMissing({ planId: data.plan._id });
      setNotice(`Removed ${plural(removed, "missing case")}.`);
    } catch (caught) {
      setError(cleanError(caught));
    }
  }

  async function onRun() {
    if (!data || running) return;
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await startRun({ planId: data.plan._id });
      setNotice(
        `Queued ${plural(result.cases, "case")} across ${plural(result.runs, "session")}. Results update live.`,
      );
    } catch (caught) {
      setError(cleanError(caught));
    } finally {
      setRunning(false);
    }
  }

  async function onDelete() {
    if (!data) return;
    if (
      !window.confirm(
        `Delete "${data.plan.name}"? The plan is removed but its test cases stay in their sessions.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await removePlan({ planId: data.plan._id });
      void navigate({ to: "/test-plans" });
    } catch (caught) {
      setError(cleanError(caught));
    }
  }

  if (!planId) {
    return (
      <div data-testid="page-test-plan">
        <Card>
          <EmptyState title="Test plan not found">
            Open a plan from the test plans list.
          </EmptyState>
        </Card>
      </div>
    );
  }

  if (data === undefined) {
    return <div className={loadingClassName}>Loading test plan…</div>;
  }

  if (data === null) {
    return (
      <div data-testid="page-test-plan">
        <PageHeader title="Test plan" />
        <Card>
          <EmptyState
            title="Test plan not found"
            action={
              <Button onClick={() => void navigate({ to: "/test-plans" })}>
                Back to test plans
              </Button>
            }
          >
            This plan may have been deleted.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const plan = data.plan;

  return (
    <div data-testid="page-test-plan">
      <div className="mb-3">
        <Link
          to="/test-plans"
          className="inline-flex items-center gap-1.5 text-[12px] text-faint hover:text-ink"
        >
          <ArrowLeft size={13} />
          All test plans
        </Link>
      </div>

      <PageHeader
        title={plan.name}
        subtitle={plan.description || "No description for this plan yet."}
        actions={
          <>
            <Button onClick={openEdit}>
              <Pencil size={13} />
              Edit
            </Button>
            <Button
              variant="primary"
              disabled={running || stats.total === 0}
              onClick={() => void onRun()}
            >
              <Play size={13} />
              {running ? "Queueing…" : "Run plan"}
            </Button>
            <Button variant="ghost" onClick={() => void onDelete()}>
              <Trash2 size={13} />
              Delete
            </Button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px] text-faint">
        <StatusPill status={plan.status} />
        <span aria-hidden="true">·</span>
        <span>Created {timeAgo(plan.createdAt)}</span>
        <span aria-hidden="true">·</span>
        <span>
          {plan.targetDate
            ? `Target ${new Date(plan.targetDate).toLocaleDateString()}`
            : "No target date"}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {plan.lastRunAt ? `Last run ${timeAgo(plan.lastRunAt)}` : "Never run"}
        </span>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <div className="mb-3.5 rounded-lg border border-up/25 bg-up/10 px-3 py-2 text-[12px] text-up">
          {notice}
        </div>
      ) : null}
      {data.missingCount > 0 ? (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-[12px] text-warn">
          <span>
            {plural(data.missingCount, "case")} in this plan no longer exist.
          </span>
          <Button size="sm" onClick={() => void onRemoveMissing()}>
            Remove missing
          </Button>
        </div>
      ) : null}

      <div className="mb-3.5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-[var(--shadow-card)] lg:grid-cols-4">
        <StatCard
          label="Cases"
          value={formatNumber(stats.total)}
          hint={`${formatNumber(stats.notRun)} not run yet`}
        />
        <StatCard
          label="Pass rate"
          value={stats.passRate === null ? "—" : `${stats.passRate}%`}
          hint={`${formatNumber(stats.passed)} passed · ${formatNumber(stats.failed)} failed`}
          tone={
            stats.passRate !== null && stats.passRate < 80 ? "danger" : undefined
          }
        />
        <StatCard
          label="Failed"
          value={formatNumber(stats.failed)}
          hint={`${formatNumber(stats.blocked)} blocked or needs review`}
          tone={stats.failed > 0 ? "danger" : undefined}
        />
        <StatCard
          label="Pending"
          value={formatNumber(stats.pending)}
          hint="queued or running right now"
        />
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-3">
          <div>
            <h2 className="text-[15px] font-semibold">Plan cases</h2>
            <p className="mt-0.5 text-[12px] text-faint">
              Latest result per case, across all runs.
            </p>
          </div>
          <Button onClick={openAdd}>
            <Plus size={13} />
            Add cases
          </Button>
        </div>

        {cases.length === 0 ? (
          <EmptyState
            title="No cases in this plan yet"
            action={
              <Button variant="primary" onClick={openAdd}>
                <Plus size={13} />
                Add approved cases
              </Button>
            }
          >
            A plan can include approved cases from any session in this project.
          </EmptyState>
        ) : (
          <div className={cn(tableWrapClassName, "mx-0 mb-0 rounded-b-2xl")}>
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={thClassName}>Case</th>
                  <th className={thClassName}>Session</th>
                  <th className={thClassName}>Priority</th>
                  <th className={thClassName}>Latest result</th>
                  <th className={cn(thClassName, "text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((item) => (
                  <tr key={item._id}>
                    <td className={cn(tdClassName, "min-w-[280px]")}>
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] text-faint">
                            {item.code}
                          </span>
                          <span className="truncate text-[12.5px] font-medium text-ink">
                            {item.scenario}
                          </span>
                        </div>
                        <span className="truncate text-[11px] text-faint">
                          {item.testType.replaceAll("_", " ")}
                        </span>
                      </div>
                    </td>
                    <td className={tdClassName}>
                      <Link
                        to="/session/$testId"
                        params={{ testId: item.testId }}
                        className="text-[12px] text-ink-2 hover:text-brand hover:underline"
                      >
                        {item.testName}
                      </Link>
                    </td>
                    <td className={tdClassName}>
                      <PriorityPill priority={item.priority} />
                    </td>
                    <td className={tdClassName}>
                      <div className="flex flex-col gap-0.5">
                        <StatusPill status={resultStatus(item)} />
                        <span className="text-[10.5px] text-faint">
                          {item.lastResult?.executedAt
                            ? timeAgo(item.lastResult.executedAt)
                            : "no run yet"}
                        </span>
                      </div>
                    </td>
                    <td className={cn(tdClassName, "text-right")}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void onRemove(item)}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editOpen ? (
        <Modal
          title="Edit test plan"
          onClose={() => {
            if (!saving) setEditOpen(false);
          }}
        >
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-col gap-[13px]">
            <Field label="Name">
              <TextInput
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Description">
              <textarea
                className={textareaClassName}
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
              <Field label="Status">
                <select
                  className={selectClassName}
                  value={status}
                  onChange={(event) =>
                    setStatus(event.target.value as PlanStatus)
                  }
                >
                  {STATUSES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Target date">
                <TextInput
                  type="date"
                  value={targetDate}
                  onChange={(event) => setTargetDate(event.target.value)}
                />
              </Field>
            </div>
          </div>
          <div className={modalActionsClassName}>
            <Button onClick={() => setEditOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={saving || name.trim().length < 3}
              onClick={() => void saveEdit()}
            >
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </Modal>
      ) : null}

      {addOpen ? (
        <Modal
          title="Add approved cases"
          onClose={() => {
            if (!saving) setAddOpen(false);
          }}
          wide
        >
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          {available.length === 0 ? (
            <EmptyState title="No approved cases available">
              Approve test cases in a session first, or every approved case is
              already in this plan.
            </EmptyState>
          ) : (
            <>
              <div className="mb-3 flex items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search
                    size={13}
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint"
                  />
                  <TextInput
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search cases or sessions…"
                    aria-label="Search approved cases"
                    className="h-[30px] rounded-[7px] pl-7 text-[12px]"
                  />
                </div>
                <span className="text-[11.5px] text-faint">
                  {selected.size} selected
                </span>
              </div>
              <div className="max-h-[46vh] overflow-y-auto rounded-lg border border-line">
                {groupedAvailable.length === 0 ? (
                  <p className="px-3 py-4 text-[12.5px] text-faint">
                    No cases match this search.
                  </p>
                ) : (
                  groupedAvailable.map(([session, items]) => (
                    <div key={session}>
                      <div className="sticky top-0 border-b border-line bg-soft px-3 py-1.5 text-[11px] font-medium tracking-[0.03em] text-faint">
                        {session}
                      </div>
                      {items.map((item) => {
                        const checked = selected.has(item._id);
                        return (
                          <label
                            key={item._id}
                            className="flex cursor-pointer items-center gap-2.5 border-b border-line px-3 py-2 last:border-b-0 hover:bg-soft/60"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelected((current) => {
                                  const next = new Set(current);
                                  if (next.has(item._id)) next.delete(item._id);
                                  else next.add(item._id);
                                  return next;
                                })
                              }
                            />
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="flex items-center gap-1.5">
                                <span className="font-mono text-[10.5px] text-faint">
                                  {item.code}
                                </span>
                                <span className="truncate text-[12px] text-ink">
                                  {item.scenario}
                                </span>
                              </span>
                              <span className="text-[10.5px] text-faint">
                                {item.testType.replaceAll("_", " ")}
                              </span>
                            </span>
                            <PriorityPill priority={item.priority} />
                          </label>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
          <div className={modalActionsClassName}>
            <Button onClick={() => setAddOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={saving || selected.size === 0}
              onClick={() => void submitAdd()}
            >
              {saving
                ? "Adding…"
                : `Add ${plural(selected.size, "case")}`}
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
