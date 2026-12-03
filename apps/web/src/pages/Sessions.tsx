import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Plus, Search, Trash2 } from "lucide-react";
import { api } from "@convex/_generated/api";
import {
  Button,
  EmptyState,
  ErrorNote,
  PageHeader,
  StatusPill,
  loadingClassName,
} from "../components/ui";
import { timeAgo } from "../lib/format";
import { useUiStore } from "../stores/ui";

const VERDICT_LABELS: Record<string, string> = {
  fully_verified: "Fully verified",
  partially_verified: "Partially verified",
  bugs_found: "Bugs found",
  blocked: "Blocked",
  cannot_verify: "Cannot verify",
  not_run: "Not run",
};

function verdictText(value: string | null | undefined) {
  if (!value) return "Not run";
  return VERDICT_LABELS[value] ?? value;
}

export function Sessions() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const tests = useQuery(
    api.webTests.listTests,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const archiveTest = useMutation(api.webTests.archiveTest);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const filtered = (tests ?? []).filter((item) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return (
      item.name.toLowerCase().includes(needle) ||
      item.url.toLowerCase().includes(needle) ||
      (item.description ?? "").toLowerCase().includes(needle)
    );
  });

  async function archive(id: (typeof filtered)[number]["_id"], name: string) {
    if (
      !window.confirm(
        `Archive "${name}"? Existing runs and reports stay stored but the session leaves this list.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await archiveTest({ testId: id });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  if (!selectedProjectId) {
    return (
      <div data-testid="page-sessions" className="p-8">
        <EmptyState
          title="No project selected"
          action={
            <Button variant="primary" onClick={openProjectModal}>
              Create a project
            </Button>
          }
        >
          Sessions belong to a project. Pick or create one from the sidebar.
        </EmptyState>
      </div>
    );
  }

  if (tests === undefined) {
    return (
      <div data-testid="page-sessions" className="mx-auto w-full max-w-[1180px] px-8 pt-7">
        <p className={loadingClassName}>Loading sessions…</p>
      </div>
    );
  }

  return (
    <div
      data-testid="page-sessions"
      className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-8 pt-7 pb-[72px] max-lg:px-4 max-lg:pt-[18px] max-lg:pb-14 max-[480px]:px-3 max-[480px]:pt-3.5 max-[480px]:pb-12"
    >
      <PageHeader
        title="Sessions"
        subtitle="Each session is an app URL plus a testing brief. Open one to see its runs and reports."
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

      <label className="flex h-9 max-w-[420px] items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-faint focus-within:border-line-strong">
        <Search size={14} className="shrink-0" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search sessions"
          aria-label="Search sessions"
          className="min-w-0 flex-1 border-0 bg-transparent font-[inherit] text-[12.5px] text-ink outline-none placeholder:text-faint"
        />
      </label>

      {tests.length === 0 ? (
        <EmptyState
          title="No sessions yet"
          action={
            <Link
              to="/new"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-[12.5px] font-medium text-on-brand hover:no-underline"
            >
              <Plus size={14} />
              Start a QA session
            </Link>
          }
        >
          Paste an app URL and say what should be checked. The agent explores
          the app, writes test goals, then runs them in parallel.
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState title="No sessions match">
          Try another name or URL, or start a new session.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2 2xl:grid-cols-3">
          {filtered.map((item) => {
            const status =
              item.lastExecution?.status ?? item.lastRun?.status ?? "not_run";
            const dot =
              status === "running" || status === "queued"
                ? "bg-brand"
                : status === "error" ||
                    item.lastExecution?.verdict === "bugs_found"
                  ? "bg-down"
                  : status === "not_run"
                    ? "bg-line-strong"
                    : "bg-up";
            return (
              <div
                key={item._id}
                className="group relative flex flex-col rounded-xl border border-line bg-card p-3.5 transition-colors hover:border-line-strong"
              >
                <Link
                  to="/session/$testId"
                  params={{ testId: item._id }}
                  className="flex min-w-0 flex-col gap-1.5 pr-6 hover:no-underline"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`size-[7px] shrink-0 rounded-full ${dot}`}
                    />
                    <span className="truncate text-[13px] font-semibold text-ink">
                      {item.name}
                    </span>
                  </div>
                  <span className="truncate font-mono text-[11px] text-faint">
                    {item.url || "No URL yet"}
                  </span>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <StatusPill status={status} />
                    {item.lastExecution ? (
                      <span className="text-[11px] text-faint">
                        {verdictText(item.lastExecution.verdict)} ·{" "}
                        {timeAgo(item.lastExecution.requestedAt)}
                      </span>
                    ) : item.lastRun ? (
                      <span className="text-[11px] text-faint">
                        Web · {timeAgo(item.lastRun.requestedAt)}
                      </span>
                    ) : (
                      <span className="text-[11px] text-faint">
                        No runs yet
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-faint">
                    <span>{item.caseCount} case(s)</span>
                    {item.approvedCount > 0 ? (
                      <span>{item.approvedCount} approved</span>
                    ) : null}
                    <span className="uppercase tracking-[0.05em]">
                      {item.environment}
                    </span>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => void archive(item._id, item.name)}
                  title="Archive session"
                  aria-label={`Archive ${item.name}`}
                  className="absolute top-2.5 right-2.5 grid size-6 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint opacity-0 hover:bg-soft hover:text-down focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
