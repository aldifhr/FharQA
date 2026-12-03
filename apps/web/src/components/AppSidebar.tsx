import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import { Plus, Settings as SettingsIcon, Trash2 } from "lucide-react";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { cn } from "../lib/utils";
import { timeAgo } from "../lib/format";
import { useUiStore } from "../stores/ui";

const NAV = [
  { to: "/", label: "Sessions", icon: "◫", end: true },
  { to: "/test-cases", label: "Test cases", icon: "☑" },
  { to: "/test-suites", label: "Test suites", icon: "▦" },
  { to: "/analytics", label: "Analytics", icon: "▤" },
  { to: "/environments", label: "Environments", icon: "◈" },
  { to: "/test-plans", label: "Test plans", icon: "☑" },
  { to: "/pull-requests", label: "Pull requests", icon: "⑂" },
  { to: "/plugins", label: "Plugins", icon: "⊞" },
];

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

export function AppSidebar() {
  const {
    selectedProjectId,
    setSelectedProject,
    openProjectModal,
    openSettings,
  } = useUiStore();
  const projects = useQuery(api.projects.list, {});
  const tests = useQuery(
    api.webTests.listTests,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const archiveTest = useMutation(api.webTests.archiveTest);
  const archiveProject = useMutation(api.projects.archive);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const activeTestId =
    /^\/(?:session|testing)\/([^/]+)$/.exec(pathname)?.[1];

  const filteredTests = tests ?? [];

  function openSession(testId: Id<"webTests">) {
    void navigate({ to: "/session/$testId", params: { testId } });
  }

  function newSession() {
    void navigate({ to: "/new" });
  }

  async function removeTest(testId: Id<"webTests">, name: string) {
    if (
      !window.confirm(
        `Archive "${name}"? Existing runs and reports stay available in the database.`,
      )
    ) {
      return;
    }
    try {
      await archiveTest({ testId });
      if (testId === activeTestId) void navigate({ to: "/" });
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function removeProject(projectId: Id<"projects">, name: string) {
    if (
      !window.confirm(
        `Delete "${name}"? Its sessions, runs and reports stay in the database, but the project is removed from the switcher.`,
      )
    ) {
      return;
    }
    try {
      await archiveProject({ projectId, archived: true });
      if (projectId === selectedProjectId) {
        const next = projects?.find((item) => item._id !== projectId);
        setSelectedProject(next?._id ?? null);
      }
    } catch (caught) {
      window.alert(caught instanceof Error ? caught.message : String(caught));
    }
  }

  return (
    <aside
      className="sticky top-0 flex h-screen w-[264px] shrink-0 flex-col gap-3 self-start overflow-y-auto border-r border-line bg-side px-3.5 py-[18px] max-lg:static max-lg:z-20 max-lg:h-auto max-lg:w-full max-lg:flex-col max-lg:gap-2 max-lg:border-r-0 max-lg:border-b max-lg:px-3.5 max-lg:py-2.5 max-[480px]:gap-2 max-[480px]:px-2.5 max-[480px]:py-2"
      aria-label="Workspace"
    >
      <div className="flex items-center gap-2.5 px-1.5 py-0.5 max-lg:hidden">
        <span className="grid size-[30px] place-items-center rounded-[9px] bg-brand text-base font-bold text-on-brand">
          f
        </span>
        <strong className="text-[15px] font-semibold">fharQA</strong>
      </div>

      <ProjectSwitcher
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelect={setSelectedProject}
        onNew={openProjectModal}
        onDelete={(projectId, name) => void removeProject(projectId, name)}
      />

      <nav
        className="flex flex-col gap-0.5 max-lg:w-full max-lg:flex-row max-lg:gap-0.5 max-lg:overflow-x-auto"
        aria-label="Sections"
      >
        {NAV.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: Boolean(item.end) }}
            activeProps={{
              className: "active border-brand/20 bg-brand/10 text-ink",
            }}
            inactiveProps={{
              className:
                "border-transparent text-ink-2 hover:bg-soft hover:text-ink",
            }}
            className="group flex h-8 items-center gap-2.5 rounded-[9px] border px-2.5 text-[13px] font-medium hover:no-underline max-lg:h-8 max-lg:shrink-0 max-lg:px-[9px]"
          >
            <span
              className="grid size-4 place-items-center text-center text-[13px] leading-none text-faint group-[.active]:text-brand"
              aria-hidden="true"
            >
              {item.icon}
            </span>
            {item.label}
          </Link>
        ))}
      </nav>

      <div className="flex min-h-[104px] flex-1 flex-col border-t border-line max-lg:hidden">
        <div className="flex items-center justify-between px-1.5 pt-3 pb-1.5">
          <span className="text-[10.5px] font-medium tracking-[0.07em] text-faint uppercase">
            Your sessions
          </span>
          <button
            type="button"
            onClick={newSession}
            title="New session"
            aria-label="New session"
            className="cursor-pointer bg-transparent text-faint hover:text-ink"
          >
            <Plus size={13} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-0.5 pb-2">
          {filteredTests.length === 0 ? (
            <p className="px-1.5 py-2 text-[11.5px] text-faint">
              {tests === undefined ? "Loading sessions…" : "No sessions yet."}
            </p>
          ) : (
            filteredTests.map((item) => {
              const selected = item._id === activeTestId;
              return (
                <div
                  key={item._id}
                  className={cn(
                    "group flex w-full items-stretch gap-1 rounded-lg border pr-1",
                    selected
                      ? "border-brand/25 bg-brand/5"
                      : "border-transparent hover:bg-soft/70",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => openSession(item._id)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-left font-[inherit]"
                  >
                    <span
                      className={cn(
                        "mt-[5px] size-[7px] shrink-0 rounded-full",
                        item.lastRun?.status === "error"
                          ? "bg-down"
                          : item.lastRun?.status === "running"
                            ? "bg-brand"
                            : item.lastRun
                              ? "bg-up"
                              : "bg-line-strong",
                      )}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[12px] font-medium text-ink">
                        {item.name}
                      </span>
                      <span className="truncate text-[10.5px] text-faint">
                        {item.lastExecution
                          ? `${
                              item.lastExecution.status === "completed"
                                ? verdictText(item.lastExecution.verdict)
                                : item.lastExecution.status
                            } · ${timeAgo(item.lastExecution.requestedAt)}`
                          : item.lastRun
                            ? `${item.lastRun.status} · Web ${timeAgo(item.lastRun.requestedAt)}`
                            : "No runs · Web"}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeTest(item._id, item.name)}
                    title="Archive session"
                    aria-label={`Archive ${item.name}`}
                    className="my-1 grid size-6 shrink-0 cursor-pointer place-items-center self-start rounded-md border-0 bg-transparent text-faint opacity-0 hover:bg-soft hover:text-down focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="mt-auto flex shrink-0 flex-col gap-2 max-lg:mt-0 max-lg:flex-row max-lg:items-center max-lg:gap-2.5">
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5 px-1 max-lg:justify-start max-lg:p-0">
          <button
            type="button"
            className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
            title="Settings"
            aria-label="Settings"
            aria-haspopup="dialog"
            onClick={() => openSettings()}
          >
            <SettingsIcon size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
