import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Check,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Modal,
  PageHeader,
  PriorityPill,
  StatusPill,
  loadingClassName,
  tableClassName,
  tdClassName,
  thClassName,
} from "../components/ui";
import { formatDuration, timeAgo } from "../lib/format";
import { useUiStore } from "../stores/ui";

type ProjectCases = FunctionReturnType<typeof api.qa.projectCases>;
type CaseItem = ProjectCases["cases"][number];
type CaseStatus = CaseItem["status"];
type CasePriority = CaseItem["priority"];
type CaseCategory = CaseItem["category"];

const CATEGORIES: CaseCategory[] = [
  "functional",
  "positive",
  "negative",
  "boundary",
  "ui",
  "navigation",
  "authentication",
  "form_validation",
  "regression",
];

const CATEGORY_LABELS: Record<CaseCategory, string> = {
  functional: "Functional",
  positive: "Positive",
  negative: "Negative",
  boundary: "Boundary",
  ui: "UI",
  navigation: "Navigation",
  authentication: "Authentication",
  form_validation: "Form validation",
  regression: "Regression",
};

const STATUSES: CaseStatus[] = ["draft", "approved", "rejected", "archived"];
const PRIORITIES: CasePriority[] = ["critical", "high", "medium", "low"];

const VERDICT_LABELS: Record<string, string> = {
  fully_verified: "Fully verified",
  partially_verified: "Partially verified",
  bugs_found: "Bugs found",
  blocked: "Blocked",
  cannot_verify: "Cannot verify",
  not_run: "Not run",
};

const VERDICT_TONES: Record<string, string> = {
  fully_verified: "border-up/25 bg-up/10 text-up",
  partially_verified: "border-warn/30 bg-warn/10 text-warn",
  bugs_found: "border-down/25 bg-down/10 text-down",
  blocked: "border-warn/30 bg-warn/10 text-warn",
  cannot_verify: "border-line bg-soft text-faint",
  not_run: "border-line bg-soft text-faint",
};

const toolbarSelectClassName =
  "h-8 w-auto cursor-pointer rounded-lg border border-line-strong bg-card pl-2.5 pr-7 text-[12px] text-ink outline-none focus:border-brand";

const VERDICT_FILTERS = [
  { value: "all", label: "All results" },
  { value: "verified", label: "Verified" },
  { value: "issues", label: "Issues found" },
  { value: "partial", label: "Partially verified" },
  { value: "blocked", label: "Blocked" },
  { value: "not_run", label: "Not run" },
] as const;

function verdictOf(item: CaseItem): string {
  return item.latestResult?.verdict ?? item.lastVerdict ?? "not_run";
}

function matchesVerdict(item: CaseItem, filter: string) {
  const verdict = verdictOf(item);
  if (filter === "all") return true;
  if (filter === "verified") return verdict === "fully_verified";
  if (filter === "issues") return verdict === "bugs_found";
  if (filter === "partial") return verdict === "partially_verified";
  return verdict === filter;
}

export function TestCases() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const data = useQuery(
    api.qa.projectCases,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const setGoalStatus = useMutation(api.qa.setGoalStatus);
  const bulkSetGoalStatus = useMutation(api.qa.bulkSetGoalStatus);
  const deleteGoal = useMutation(api.qa.deleteGoal);

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [priority, setPriority] = useState("all");
  const [verdict, setVerdict] = useState("all");
  const [sessionId, setSessionId] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Id<"qaGoals">[]>([]);
  const [detailId, setDetailId] = useState<Id<"qaGoals"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cases = data?.cases ?? [];
  const sessions = data?.sessions ?? [];

  useEffect(() => {
    setSelectedIds([]);
    setDetailId(null);
  }, [selectedProjectId]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return cases.filter((item) => {
      if (status !== "all" && item.status !== status) return false;
      if (category !== "all" && item.category !== category) return false;
      if (priority !== "all" && item.priority !== priority) return false;
      if (sessionId !== "all" && item.testId !== sessionId) return false;
      if (!matchesVerdict(item, verdict)) return false;
      if (!needle) return true;
      return (
        item.title.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        item.expectedOutcome.toLowerCase().includes(needle) ||
        item.session.name.toLowerCase().includes(needle) ||
        item.relatedPages.some((page) => page.toLowerCase().includes(needle))
      );
    });
  }, [cases, query, status, category, priority, sessionId, verdict]);

  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const filteredIds = useMemo(
    () => filtered.map((item) => item._id),
    [filtered],
  );
  const allVisibleSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));

  const totals = useMemo(
    () => ({
      total: cases.length,
      approved: cases.filter((item) => item.status === "approved").length,
      drafts: cases.filter((item) => item.status === "draft").length,
      verified: cases.filter(
        (item) => verdictOf(item) === "fully_verified",
      ).length,
      issues: cases.filter(
        (item) => verdictOf(item) === "bugs_found",
      ).length,
    }),
    [cases],
  );

  const detail = cases.find((item) => item._id === detailId) ?? null;

  function toggleOne(id: Id<"qaGoals">) {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  function toggleVisible() {
    setSelectedIds((current) => {
      if (allVisibleSelected) {
        return current.filter((id) => !filteredIds.includes(id));
      }
      const next = new Set(current);
      for (const id of filteredIds) next.add(id);
      return [...next];
    });
  }

  async function run(task: () => Promise<unknown>, message?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await task();
      if (message) {
        setNotice(
          typeof result === "number" ? `${result} ${message}` : message,
        );
      }
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function bulkStatus(next: CaseStatus) {
    const ids = selectedIds.slice();
    await run(
      () => bulkSetGoalStatus({ goalIds: ids, status: next, actor: "human" }),
      `test case(s) marked ${next}.`,
    );
    setSelectedIds([]);
  }

  async function singleStatus(item: CaseItem, next: CaseStatus) {
    await run(
      () =>
        setGoalStatus({
          goalId: item._id,
          status: next,
          actor: "human",
        }),
      `"${item.title}" marked ${next}.`,
    );
  }

  async function remove(item: CaseItem) {
    if (
      !window.confirm(
        `Delete "${item.title}"? Approved cases with execution history must be archived instead.`,
      )
    ) {
      return;
    }
    const ok = await run(
      () => deleteGoal({ goalId: item._id }),
      `"${item.title}" deleted.`,
    );
    if (ok) {
      setSelectedIds((current) => current.filter((id) => id !== item._id));
      if (detailId === item._id) setDetailId(null);
    }
  }

  if (!selectedProjectId) {
    return (
      <div data-testid="page-test-cases" className="p-8">
        <EmptyState
          title="No project selected"
          action={
            <Button variant="primary" onClick={openProjectModal}>
              Create a project
            </Button>
          }
        >
          Test cases belong to a project. Pick or create one from the sidebar.
        </EmptyState>
      </div>
    );
  }

  if (data === undefined) {
    return (
      <div
        data-testid="page-test-cases"
        className="mx-auto w-full max-w-[1180px] px-8 pt-7"
      >
        <p className={loadingClassName}>Loading test cases…</p>
      </div>
    );
  }

  return (
    <div
      data-testid="page-test-cases"
      className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-8 pt-7 pb-[72px] max-lg:px-4 max-lg:pt-[18px] max-lg:pb-14 max-[480px]:px-3 max-[480px]:pt-3.5 max-[480px]:pb-12"
    >
      <PageHeader
        title="Test cases"
        subtitle="Every testing case across the sessions in this project, with its latest execution result."
        actions={
          <Link
            to="/new"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-[12.5px] font-medium text-on-brand hover:no-underline"
          >
            <Plus size={14} />
            New session
          </Link>
        }
      />

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? (
        <div className="rounded-[10px] border border-up/25 bg-up/10 px-[13px] py-2.5 text-[12.5px] text-up">
          {notice}
        </div>
      ) : null}
      {data.truncated ? (
        <p className="text-[12px] text-faint">
          Showing the 500 most recently updated cases.
        </p>
      ) : null}

      <div className="grid grid-cols-5 overflow-hidden rounded-xl border border-line bg-card max-[900px]:grid-cols-3 max-[560px]:grid-cols-2">
        {[
          { label: "Cases", value: totals.total },
          { label: "Approved", value: totals.approved },
          { label: "Drafts", value: totals.drafts },
          { label: "Verified", value: totals.verified },
          { label: "Issues found", value: totals.issues },
        ].map((item) => (
          <div
            key={item.label}
            className="border-r border-line px-4 py-3 last:border-r-0 max-[560px]:border-b"
          >
            <span className="block text-[11px] text-faint">{item.label}</span>
            <span className="block text-[20px] font-semibold tabular-nums">
              {item.value}
            </span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-[240px] max-w-[360px] flex-1 items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-faint focus-within:border-line-strong">
          <Search size={14} className="shrink-0" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search test cases"
            aria-label="Search test cases"
            className="min-w-0 flex-1 border-0 bg-transparent font-[inherit] text-[12.5px] text-ink outline-none placeholder:text-faint"
          />
        </label>
        <select
          value={sessionId}
          onChange={(event) => setSessionId(event.target.value)}
          aria-label="Filter by session"
          className={toolbarSelectClassName}
        >
          <option value="all">All sessions</option>
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>
              {session.name}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Filter by status"
          className={toolbarSelectClassName}
        >
          <option value="all">All statuses</option>
          {STATUSES.map((value) => (
            <option key={value} value={value}>
              {value[0].toUpperCase() + value.slice(1)}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          aria-label="Filter by category"
          className={toolbarSelectClassName}
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {CATEGORY_LABELS[value]}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(event) => setPriority(event.target.value)}
          aria-label="Filter by priority"
          className={toolbarSelectClassName}
        >
          <option value="all">All priorities</option>
          {PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {value[0].toUpperCase() + value.slice(1)}
            </option>
          ))}
        </select>
        <select
          value={verdict}
          onChange={(event) => setVerdict(event.target.value)}
          aria-label="Filter by latest result"
          className={toolbarSelectClassName}
        >
          {VERDICT_FILTERS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      {selectedIds.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/25 bg-brand/5 px-3 py-2"
          role="region"
          aria-label="Bulk actions"
        >
          <span className="text-[12.5px] font-medium">
            {selectedIds.length} selected
          </span>
          <Button
            size="sm"
            variant="success"
            disabled={busy}
            onClick={() => void bulkStatus("approved")}
          >
            <Check size={13} />
            Approve
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void bulkStatus("rejected")}
          >
            <X size={13} />
            Reject
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => setSelectedIds([])}
          >
            Clear
          </Button>
        </div>
      ) : null}

      <Card className="overflow-hidden p-0">
        {filtered.length === 0 ? (
          <EmptyState
            title={
              cases.length === 0
                ? "No test cases yet"
                : "No test cases match"
            }
            action={
              cases.length === 0 ? (
                <Link
                  to="/new"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-[12.5px] font-medium text-on-brand hover:no-underline"
                >
                  <Plus size={14} />
                  New session
                </Link>
              ) : (
                <Button
                  onClick={() => {
                    setQuery("");
                    setStatus("all");
                    setCategory("all");
                    setPriority("all");
                    setVerdict("all");
                    setSessionId("all");
                  }}
                >
                  Clear filters
                </Button>
              )
            }
          >
            {cases.length === 0
              ? "Generate test cases from a session, then manage them here."
              : "Adjust the search or filters to see more cases."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={`${thClassName} w-8`}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleVisible}
                      aria-label="Select all visible test cases"
                      className="cursor-pointer accent-[var(--accent)]"
                    />
                  </th>
                  <th className={thClassName}>Test case</th>
                  <th className={thClassName}>Session</th>
                  <th className={thClassName}>Category</th>
                  <th className={thClassName}>Priority</th>
                  <th className={thClassName}>Status</th>
                  <th className={thClassName}>Latest result</th>
                  <th className={`${thClassName} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const latestVerdict = verdictOf(item);
                  return (
                    <tr key={item._id}>
                      <td className={tdClassName}>
                        <input
                          type="checkbox"
                          checked={selected.has(item._id)}
                          onChange={() => toggleOne(item._id)}
                          aria-label={`Select ${item.title}`}
                          className="cursor-pointer accent-[var(--accent)]"
                        />
                      </td>
                      <td className={`${tdClassName} min-w-[260px]`}>
                        <button
                          type="button"
                          onClick={() => setDetailId(item._id)}
                          className="max-w-[300px] cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-[12.5px] font-medium text-ink hover:underline"
                        >
                          {item.title}
                        </button>
                        <p className="mt-0.5 line-clamp-1 max-w-[300px] text-[11.5px] text-faint">
                          {item.expectedOutcome}
                        </p>
                      </td>
                      <td className={`${tdClassName} max-w-[180px]`}>
                        <Link
                          to="/session/$testId"
                          params={{ testId: item.session.id }}
                          className="block truncate text-ink-2 hover:text-ink"
                        >
                          {item.session.name}
                        </Link>
                      </td>
                      <td className={tdClassName}>
                        <span className="whitespace-nowrap text-[11.5px] text-ink-2">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                      </td>
                      <td className={tdClassName}>
                        <PriorityPill priority={item.priority} />
                      </td>
                      <td className={tdClassName}>
                        <StatusPill status={item.status} />
                      </td>
                      <td className={tdClassName}>
                        <span
                          className={`inline-flex h-[22px] items-center rounded-full border px-2.5 text-[11.5px] font-medium whitespace-nowrap ${
                            VERDICT_TONES[latestVerdict] ??
                            "border-line bg-soft text-faint"
                          }`}
                          title={item.latestResult?.reasoning ?? undefined}
                        >
                          {VERDICT_LABELS[latestVerdict] ?? latestVerdict}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] text-faint">
                          {item.latestResult?.finishedAt || item.lastRunAt
                            ? timeAgo(
                                item.latestResult?.finishedAt ??
                                  item.lastRunAt,
                              )
                            : "Never run"}
                          {item.latestResult?.durationMs
                            ? ` · ${formatDuration(item.latestResult.durationMs)}`
                            : ""}
                        </span>
                      </td>
                      <td className={`${tdClassName} text-right`}>
                        <div className="flex items-center justify-end gap-1">
                          {item.status !== "approved" ? (
                            <Button
                              size="sm"
                              variant="success"
                              disabled={busy}
                              onClick={() => void singleStatus(item, "approved")}
                              aria-label={`Approve ${item.title}`}
                            >
                              <Check size={12} />
                            </Button>
                          ) : null}
                          {item.status !== "rejected" ? (
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => void singleStatus(item, "rejected")}
                              aria-label={`Reject ${item.title}`}
                            >
                              <X size={12} />
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busy}
                            onClick={() => void remove(item)}
                            aria-label={`Delete ${item.title}`}
                          >
                            <Trash2 size={12} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-[11.5px] text-faint">
        {filtered.length} of {cases.length} test cases · {sessions.length}{" "}
        session{sessions.length === 1 ? "" : "s"}
      </p>

      {detail ? (
        <Modal
          title={detail.title}
          onClose={() => setDetailId(null)}
          wide
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/session/$testId"
                params={{ testId: detail.session.id }}
                className="text-[12.5px] text-brand hover:underline"
              >
                Open {detail.session.name}
              </Link>
              <div className="flex gap-2">
                {detail.status !== "approved" ? (
                  <Button
                    variant="success"
                    disabled={busy}
                    onClick={() => void singleStatus(detail, "approved")}
                  >
                    Approve
                  </Button>
                ) : null}
                {detail.status !== "rejected" ? (
                  <Button
                    disabled={busy}
                    onClick={() => void singleStatus(detail, "rejected")}
                  >
                    Reject
                  </Button>
                ) : null}
                <Button onClick={() => setDetailId(null)}>Close</Button>
              </div>
            </div>
          }
        >
          <div className="flex flex-col gap-3 text-[12.5px]">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={detail.status} />
              <PriorityPill priority={detail.priority} />
              <span className="rounded-md border border-line bg-soft px-2 py-[3px] text-[11px] text-ink-2">
                {CATEGORY_LABELS[detail.category]}
              </span>
              <span className="text-[11.5px] text-faint">
                {detail.session.name}
              </span>
            </div>

            {detail.description ? (
              <section>
                <h3 className="mb-1 text-[11px] font-medium tracking-[0.05em] uppercase text-faint">
                  Description
                </h3>
                <p className="whitespace-pre-wrap text-ink-2">
                  {detail.description}
                </p>
              </section>
            ) : null}

            {detail.preconditions ? (
              <section>
                <h3 className="mb-1 text-[11px] font-medium tracking-[0.05em] uppercase text-faint">
                  Preconditions
                </h3>
                <p className="whitespace-pre-wrap text-ink-2">
                  {detail.preconditions}
                </p>
              </section>
            ) : null}

            <section>
              <h3 className="mb-1 text-[11px] font-medium tracking-[0.05em] uppercase text-faint">
                Expected outcome
              </h3>
              <p className="whitespace-pre-wrap text-ink-2">
                {detail.expectedOutcome}
              </p>
            </section>

            {detail.verification.length > 0 ? (
              <section>
                <h3 className="mb-1 text-[11px] font-medium tracking-[0.05em] uppercase text-faint">
                  Verification
                </h3>
                <ul className="list-disc pl-5 text-ink-2">
                  {detail.verification.map((item, index) => (
                    <li key={`${item}-${index}`}>{item}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            {detail.relatedPages.length > 0 ? (
              <section>
                <h3 className="mb-1 text-[11px] font-medium tracking-[0.05em] uppercase text-faint">
                  Pages
                </h3>
                <div className="flex flex-wrap gap-1">
                  {detail.relatedPages.map((page) => (
                    <code
                      key={page}
                      className="rounded-md border border-line bg-soft px-1.5 py-0.5 font-mono text-[11px] text-ink-2"
                    >
                      {page}
                    </code>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="rounded-xl border border-line bg-soft/40 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[11px] font-medium tracking-[0.05em] uppercase text-faint">
                  Latest result
                </h3>
                <span
                  className={`inline-flex h-[22px] items-center rounded-full border px-2.5 text-[11.5px] font-medium ${
                    VERDICT_TONES[verdictOf(detail)] ??
                    "border-line bg-soft text-faint"
                  }`}
                >
                  {VERDICT_LABELS[verdictOf(detail)] ?? verdictOf(detail)}
                </span>
                {detail.latestResult ? (
                  <span className="text-[11px] text-faint">
                    {detail.latestResult.finishedAt
                      ? timeAgo(detail.latestResult.finishedAt)
                      : "just now"}
                    {typeof detail.latestResult.confidence === "number"
                      ? ` · ${Math.round(detail.latestResult.confidence * 100)}% confidence`
                      : ""}
                  </span>
                ) : null}
              </div>
              {detail.latestResult ? (
                <div className="mt-2 flex flex-col gap-2">
                  {detail.latestResult.actualOutcome ? (
                    <p className="whitespace-pre-wrap text-ink-2">
                      {detail.latestResult.actualOutcome}
                    </p>
                  ) : null}
                  {detail.latestResult.reasoning ? (
                    <p className="whitespace-pre-wrap text-[11.5px] text-faint">
                      {detail.latestResult.reasoning}
                    </p>
                  ) : null}
                  {detail.latestResult.defectCode ? (
                    <p className="text-[11.5px] text-down">
                      Defect {detail.latestResult.defectCode}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="mt-2 text-[11.5px] text-faint">
                  This case has not been executed yet.
                </p>
              )}
            </section>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
