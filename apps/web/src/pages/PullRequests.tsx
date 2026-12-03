import { useEffect, useMemo, useState } from "react";
import { useAction, useQuery } from "convex/react";
import {
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  RefreshCw,
  Search,
} from "lucide-react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import {
  Button,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  PageHeader,
  TextInput,
  loadingClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  thClassName,
} from "../components/ui";
import { formatNumber, plural, timeAgo } from "../lib/format";
import { cn } from "../lib/utils";
import { useUiStore } from "../stores/ui";

type PullRequest = Doc<"pullRequests">;

type View = "all" | "open" | "draft" | "merged" | "closed";

const VIEWS: Array<{ id: View; label: string }> = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "draft", label: "Draft" },
  { id: "merged", label: "Merged" },
  { id: "closed", label: "Closed" },
];

function matchesView(pull: PullRequest, view: View): boolean {
  if (view === "all") return true;
  if (view === "open") return pull.state === "open";
  if (view === "draft") return pull.state === "open" && pull.draft;
  if (view === "merged") return pull.merged;
  return pull.state === "closed" && !pull.merged;
}

function cleanError(caught: unknown): string {
  const raw = caught instanceof Error ? caught.message : String(caught);
  return raw
    .replace(/^Uncaught Error:\s*/i, "")
    .split("\n    at ")[0]
    .trim();
}

function pullState(pull: PullRequest) {
  if (pull.merged) {
    return {
      label: "Merged",
      className: "border-brand/25 bg-brand/10 text-brand",
    };
  }
  if (pull.state === "closed") {
    return {
      label: "Closed",
      className: "border-line bg-soft text-faint",
    };
  }
  if (pull.draft) {
    return {
      label: "Draft",
      className: "border-warn/30 bg-warn/10 text-warn",
    };
  }
  return {
    label: "Open",
    className: "border-up/25 bg-up/10 text-up",
  };
}

function PullIcon({ pull }: { pull: PullRequest }) {
  if (pull.merged) return <GitMerge size={16} />;
  if (pull.state === "closed") return <GitPullRequestClosed size={16} />;
  return <GitPullRequest size={16} />;
}

function Avatar({ pull }: { pull: PullRequest }) {
  if (pull.authorAvatarUrl) {
    return (
      <img
        src={pull.authorAvatarUrl}
        alt=""
        width={18}
        height={18}
        className="size-[18px] shrink-0 rounded-full border border-line bg-soft"
      />
    );
  }
  return (
    <span className="grid size-[18px] shrink-0 place-items-center rounded-full border border-line bg-soft text-[9px] font-semibold text-faint">
      {pull.author.slice(0, 1).toUpperCase()}
    </span>
  );
}

function PullRow({ pull, repository }: { pull: PullRequest; repository: string }) {
  const state = pullState(pull);
  return (
    <tr>
      <td className={cn(tdClassName, "min-w-[320px]")}>
        <div className="flex items-start gap-2.5">
          <span
            className={cn(
              "mt-[1px] grid size-5 shrink-0 place-items-center rounded-md border",
              state.className,
            )}
          >
            <PullIcon pull={pull} />
          </span>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <a
                href={pull.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 truncate text-[13px] font-medium text-ink hover:text-brand hover:underline"
                title={pull.title}
              >
                {pull.title}
              </a>
              <a
                href={pull.url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-faint hover:text-brand"
                aria-label={`Open pull request #${pull.number} on GitHub`}
              >
                <ExternalLink size={12} />
              </a>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
              <span
                className={cn(
                  "inline-flex h-[17px] items-center rounded-full border px-1.5 text-[10px] font-medium",
                  state.className,
                )}
              >
                {state.label}
              </span>
              <span className="font-mono">
                {repository}#{pull.number}
              </span>
              <span aria-hidden="true">·</span>
              <span>opened {timeAgo(pull.openedAt)}</span>
              {pull.comments > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{plural(pull.comments, "comment")}</span>
                </>
              ) : null}
            </div>
            {pull.labels.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {pull.labels.slice(0, 4).map((label) => (
                  <span
                    key={label.name}
                    className="inline-flex h-[18px] items-center rounded-full border px-1.5 text-[10px] font-medium text-ink-2"
                    style={{
                      borderColor: `#${label.color}55`,
                      backgroundColor: `#${label.color}18`,
                    }}
                  >
                    {label.name}
                  </span>
                ))}
                {pull.labels.length > 4 ? (
                  <span className="text-[10px] text-faint">
                    +{pull.labels.length - 4}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </td>
      <td className={tdClassName}>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Avatar pull={pull} />
          {pull.authorUrl ? (
            <a
              href={pull.authorUrl}
              target="_blank"
              rel="noreferrer"
              className="text-ink-2 hover:text-brand hover:underline"
            >
              {pull.author}
            </a>
          ) : (
            <span className="text-ink-2">{pull.author}</span>
          )}
        </div>
      </td>
      <td className={tdClassName}>
        <div className="flex max-w-[260px] flex-col gap-0.5 font-mono text-[11px] text-faint">
          <span className="truncate" title={pull.headRef}>
            {pull.headRef || "—"}
          </span>
          <span className="truncate" title={`into ${pull.baseRef}`}>
            → {pull.baseRef || "—"}
          </span>
        </div>
      </td>
      <td className={tdClassName}>
        <div className="flex flex-col items-end gap-0.5 whitespace-nowrap text-[11.5px] tabular-nums">
          <span>
            <span className="text-up">+{formatNumber(pull.additions)}</span>{" "}
            <span className="text-down">−{formatNumber(pull.deletions)}</span>
          </span>
          <span className="text-faint">
            {plural(pull.changedFiles, "file")}
          </span>
        </div>
      </td>
      <td className={cn(tdClassName, "text-right whitespace-nowrap text-[11.5px] text-faint")}>
        {pull.mergedAt ? `merged ${timeAgo(pull.mergedAt)}` : timeAgo(pull.updatedAt)}
      </td>
    </tr>
  );
}

export function PullRequests() {
  const { selectedProjectId, openProjectModal, openSettings } = useUiStore();
  const connections = useQuery(
    api.tools.list,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const data = useQuery(
    api.pullRequests.list,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const sync = useAction(api.pullRequests.sync);

  const [repository, setRepository] = useState("");
  const [edited, setEdited] = useState(false);
  const [view, setView] = useState<View>("all");
  const [search, setSearch] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const github = connections?.find((row) => row.provider === "github");
  const connected = github?.status === "connected";
  const savedRepository = data?.repository ?? github?.repository ?? "";

  useEffect(() => {
    if (!edited) setRepository(savedRepository);
  }, [edited, savedRepository]);

  useEffect(() => {
    setEdited(false);
    setView("all");
    setSearch("");
    setError(null);
    setNotice(null);
  }, [selectedProjectId]);

  const items = useMemo(() => data?.items ?? [], [data?.items]);

  const counts = useMemo(() => {
    const base: Record<View, number> = {
      all: items.length,
      open: 0,
      draft: 0,
      merged: 0,
      closed: 0,
    };
    for (const pull of items) {
      for (const item of VIEWS) {
        if (item.id !== "all" && matchesView(pull, item.id)) base[item.id] += 1;
      }
    }
    return base;
  }, [items]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((pull) => {
      if (!matchesView(pull, view)) return false;
      if (!term) return true;
      return [
        pull.title,
        pull.author,
        pull.headRef,
        pull.baseRef,
        `#${pull.number}`,
        ...pull.labels.map((label) => label.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [items, search, view]);

  async function runSync(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!selectedProjectId || syncing) return;
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const result = await sync({
        projectId: selectedProjectId,
        ...(repository.trim() ? { repository: repository.trim() } : {}),
      });
      setRepository(result.repository);
      setEdited(false);
      setNotice(
        `Synced ${plural(result.fetched, "pull request")} from ${result.repository}.`,
      );
    } catch (caught) {
      setError(cleanError(caught));
    } finally {
      setSyncing(false);
    }
  }

  if (!selectedProjectId) {
    return (
      <div data-testid="page-pull-requests">
        <PageHeader
          title="Pull requests"
          subtitle="Review GitHub pull requests before they reach the branch your tests run against."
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
            Pull requests are scoped to a project so QA can tell which changes
            need verification.
          </EmptyState>
        </Card>
      </div>
    );
  }

  return (
    <div data-testid="page-pull-requests">
      <PageHeader
        title="Pull requests"
        subtitle="Sync open and recently closed pull requests from the project repository and keep an eye on what needs QA."
        actions={
          <Button
            variant="primary"
            onClick={() => void runSync()}
            disabled={!connected || syncing || !repository.trim()}
          >
            <RefreshCw size={13} className={syncing ? "animate-spin" : undefined} />
            {syncing ? "Syncing…" : "Sync pull requests"}
          </Button>
        }
      />

      {connections === undefined || data === undefined ? (
        <div className={loadingClassName}>Loading pull requests…</div>
      ) : !connected ? (
        <Card>
          <EmptyState
            title="GitHub is not connected"
            action={
              <Button
                variant="primary"
                onClick={() => openSettings("tools")}
              >
                Open Tools
              </Button>
            }
          >
            Connect GitHub for this project to load pull requests from a
            repository the saved token can read.
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card className="mb-3.5">
            <form
              className="flex flex-wrap items-end gap-2.5"
              onSubmit={(event) => void runSync(event)}
            >
              <div className="min-w-[240px] flex-1">
                <Field
                  label="Repository"
                  hint="Paste owner/repository or a full GitHub URL."
                >
                  <TextInput
                    name="repository"
                    value={repository}
                    placeholder="acme/web"
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => {
                      setRepository(event.target.value);
                      setEdited(true);
                    }}
                  />
                </Field>
              </div>
              <div className="flex h-9 items-center text-[11.5px] text-faint">
                {data.syncedAt > 0
                  ? `Synced ${timeAgo(data.syncedAt)}`
                  : "Never synced"}
              </div>
            </form>
          </Card>

          {error ? <ErrorNote>{error}</ErrorNote> : null}
          {notice ? (
            <div className="mb-3.5 rounded-lg border border-up/25 bg-up/10 px-3 py-2 text-[12px] text-up">
              {notice}
            </div>
          ) : null}

          <Card className="p-0">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2.5">
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="Filter pull requests"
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
                  placeholder="Search pull requests…"
                  aria-label="Search pull requests"
                  className="h-[30px] rounded-[7px] pl-7 text-[12px]"
                />
              </div>
            </div>

            {items.length === 0 ? (
              <EmptyState
                title={data.syncedAt > 0 ? "No pull requests found" : "No pull requests synced"}
                action={
                  <Button
                    variant="primary"
                    onClick={() => void runSync()}
                    disabled={syncing || !repository.trim()}
                  >
                    <RefreshCw size={13} className={syncing ? "animate-spin" : undefined} />
                    {syncing ? "Syncing…" : "Sync now"}
                  </Button>
                }
              >
                {data.syncedAt > 0
                  ? `${repository || "This repository"} has no pull requests.`
                  : "Set the repository above, then sync to load its pull requests."}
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
                      <th className={thClassName}>Pull request</th>
                      <th className={thClassName}>Author</th>
                      <th className={thClassName}>Branches</th>
                      <th className={cn(thClassName, "text-right")}>Changes</th>
                      <th className={cn(thClassName, "text-right")}>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((pull) => (
                      <PullRow
                        key={pull._id}
                        pull={pull}
                        repository={data.repository ?? ""}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
