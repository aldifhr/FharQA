import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Plus, Search } from "lucide-react";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  StatusPill,
  TextInput,
  loadingClassName,
  modalActionsClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  textareaClassName,
  thClassName,
} from "../components/ui";
import { plural, timeAgo } from "../lib/format";
import { cn } from "../lib/utils";
import { useUiStore } from "../stores/ui";

type PlanRow = NonNullable<
  FunctionReturnType<typeof api.testPlans.list>
>[number];

type View = "all" | "draft" | "active" | "completed" | "archived";

const VIEWS: Array<{ id: View; label: string }> = [
  { id: "all", label: "All" },
  { id: "draft", label: "Draft" },
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "archived", label: "Archived" },
];

function cleanError(caught: unknown): string {
  const raw = caught instanceof Error ? caught.message : String(caught);
  return raw.replace(/^Uncaught Error:\s*/i, "").split("\n    at ")[0].trim();
}

function formatDate(value: number | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function PlanRowView({ plan }: { plan: PlanRow }) {
  return (
    <tr>
      <td className={tdClassName}>
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            to="/test-plans/$planId"
            params={{ planId: plan._id }}
            className="truncate text-[13px] font-medium text-ink hover:text-brand hover:underline"
            title={plan.name}
          >
            {plan.name}
          </Link>
          <span className="truncate text-[11px] text-faint">
            {plan.description || "No description"}
          </span>
        </div>
      </td>
      <td className={tdClassName}>
        <span className="tabular-nums text-ink-2">
          {plural(plan.caseCount, "case")}
        </span>
      </td>
      <td className={tdClassName}>
        <StatusPill status={plan.status} />
      </td>
      <td
        className={cn(
          tdClassName,
          "whitespace-nowrap text-[11.5px] text-faint",
        )}
      >
        {formatDate(plan.targetDate)}
      </td>
      <td
        className={cn(
          tdClassName,
          "whitespace-nowrap text-[11.5px] text-faint",
        )}
      >
        {plan.lastRunAt ? `ran ${timeAgo(plan.lastRunAt)}` : "never run"}
      </td>
      <td
        className={cn(
          tdClassName,
          "whitespace-nowrap text-right text-[11.5px] text-faint",
        )}
      >
        {timeAgo(plan.updatedAt)}
      </td>
    </tr>
  );
}

export function TestPlans() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const navigate = useNavigate();
  const plans = useQuery(
    api.testPlans.list,
    selectedProjectId
      ? { projectId: selectedProjectId, includeArchived: true }
      : "skip",
  );
  const createPlan = useMutation(api.testPlans.createPlan);

  const [view, setView] = useState<View>("all");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = useMemo(() => plans ?? [], [plans]);
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((plan) => {
      if (view !== "all" && plan.status !== view) return false;
      if (!term) return true;
      return [plan.name, plan.description ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [items, search, view]);

  const counts = useMemo(() => {
    const base: Record<View, number> = {
      all: items.length,
      draft: 0,
      active: 0,
      completed: 0,
      archived: 0,
    };
    for (const plan of items) base[plan.status] += 1;
    return base;
  }, [items]);

  function openCreate() {
    setName("");
    setDescription("");
    setTargetDate("");
    setError(null);
    setModalOpen(true);
  }

  async function submit() {
    if (!selectedProjectId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const planId = await createPlan({
        projectId: selectedProjectId,
        name,
        description: description || undefined,
        targetDate: targetDate
          ? new Date(`${targetDate}T00:00:00`).getTime()
          : undefined,
      });
      setModalOpen(false);
      void navigate({
        to: "/test-plans/$planId",
        params: { planId },
      });
    } catch (caught) {
      setError(cleanError(caught));
    } finally {
      setBusy(false);
    }
  }

  if (!selectedProjectId) {
    return (
      <div data-testid="page-test-plans">
        <PageHeader
          title="Test plans"
          subtitle="Group approved test cases from your sessions into a plan your team can review and run together."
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
            Test plans are scoped to a project.
          </EmptyState>
        </Card>
      </div>
    );
  }

  return (
    <div data-testid="page-test-plans">
      <PageHeader
        title="Test plans"
        subtitle="Group approved test cases from one or more sessions into a plan, track the latest outcome, and run the whole plan."
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus size={14} />
            New test plan
          </Button>
        }
      />

      {plans === undefined ? (
        <div className={loadingClassName}>Loading test plans…</div>
      ) : (
        <Card className="p-0">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2.5">
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Filter test plans"
            >
              {VIEWS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={view === item.id}
                  onClick={() => setView(item.id)}
                  className={cn(
                    "inline-flex h-[27px] cursor-pointer items-center gap-1.5 rounded-[7px] border px-2.5 text-[12px] font-medium",
                    view === item.id
                      ? "border-brand/25 bg-brand/10 text-brand"
                      : "border-transparent text-faint hover:bg-soft hover:text-ink",
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      "text-[10.5px] tabular-nums",
                      view === item.id ? "text-brand/70" : "text-faint/80",
                    )}
                  >
                    {counts[item.id]}
                  </span>
                </button>
              ))}
            </div>
            <div className="relative ml-auto w-[220px] max-sm:w-full">
              <Search
                size={13}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint"
              />
              <TextInput
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search test plans…"
                aria-label="Search test plans"
                className="h-[30px] rounded-[7px] pl-7 text-[12px]"
              />
            </div>
          </div>

          {items.length === 0 ? (
            <EmptyState
              title="No test plans yet"
              action={
                <Button variant="primary" onClick={openCreate}>
                  <Plus size={14} />
                  New test plan
                </Button>
              }
            >
              Create a plan, then add approved cases from your sessions.
            </EmptyState>
          ) : visible.length === 0 ? (
            <EmptyState title="No matches">
              Try another filter or a different search term.
            </EmptyState>
          ) : (
            <div className={cn(tableWrapClassName, "mx-0 mb-0 rounded-b-2xl")}>
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={thClassName}>Plan</th>
                    <th className={thClassName}>Cases</th>
                    <th className={thClassName}>Status</th>
                    <th className={thClassName}>Target</th>
                    <th className={thClassName}>Last run</th>
                    <th className={cn(thClassName, "text-right")}>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((plan) => (
                    <PlanRowView key={plan._id} plan={plan} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {modalOpen ? (
        <Modal
          title="New test plan"
          onClose={() => {
            if (!busy) setModalOpen(false);
          }}
        >
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-col gap-[13px]">
            <Field label="Name">
              <TextInput
                autoFocus
                value={name}
                placeholder="Checkout regression — Q1"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Description">
              <textarea
                className={textareaClassName}
                rows={3}
                value={description}
                placeholder="What this plan covers and who it is for."
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <Field label="Target date" hint="Optional review deadline.">
              <TextInput
                type="date"
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
              />
            </Field>
          </div>
          <div className={modalActionsClassName}>
            <Button
              onClick={() => setModalOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy || name.trim().length < 3}
              onClick={() => void submit()}
            >
              {busy ? "Creating…" : "Create plan"}
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
