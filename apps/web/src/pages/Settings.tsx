import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import {
  Activity,
  ArrowUpRight,
  Cable,
  FolderGit2,
  KeyRound,
  Palette,
  Plug,
  X,
} from "lucide-react";
import type { Id } from "@convex/_generated/dataModel";
import {
  Button,
  EmptyState,
  ErrorNote,
  TextInput,
  loadingClassName,
} from "../components/ui";
import { PluginPanel } from "../components/PluginPanel";
import { RunnerBadge, useTick } from "../components/RunnerBadge";
import { ProviderManager } from "../components/ProviderManager";
import { ThemeToggle } from "../components/ThemeToggle";
import { runnerBaseUrl, timeAgo } from "../lib/format";
import { cn } from "../lib/utils";
import { useUiStore, type SettingsSection } from "../stores/ui";
import { ToolsSection } from "./Tools";

type SectionId = SettingsSection;

const NAV_GROUPS: Array<{
  label: string;
  items: Array<{
    id: SectionId;
    label: string;
    icon: typeof KeyRound;
  }>;
}> = [
  {
    label: "AI",
    items: [{ id: "provider", label: "AI provider", icon: KeyRound }],
  },
  {
    label: "Workspace",
    items: [
      { id: "project", label: "Project", icon: FolderGit2 },
      { id: "integrations", label: "Integrations", icon: Cable },
      { id: "tools", label: "Tools", icon: Plug },
      { id: "runner", label: "Runner", icon: Activity },
    ],
  },
  {
    label: "Preferences",
    items: [{ id: "appearance", label: "Appearance", icon: Palette }],
  },
];

function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] items-center gap-4 border-b border-line px-4 py-[13px] last:border-b-0 max-sm:grid-cols-1 max-sm:items-start max-sm:gap-2">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[12.5px] font-medium text-ink">{label}</span>
        {hint ? (
          <span className="text-[11px] leading-snug text-faint">{hint}</span>
        ) : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ReadonlyValue({ children }: { children: ReactNode }) {
  return (
    <span className="block overflow-hidden font-mono text-[12px] text-ellipsis whitespace-nowrap text-ink-2">
      {children}
    </span>
  );
}

function SectionHeading({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <header className="mb-6">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{title}</h1>
      {description ? (
        <p className="mt-1 text-[13px] text-faint">{description}</p>
      ) : null}
    </header>
  );
}

function IntegrationsSection({
  projectId,
  onOpenProject,
}: {
  projectId: Id<"projects"> | null;
  onOpenProject: () => void;
}) {
  const plugins = useQuery(
    api.plugins.list,
    projectId ? { projectId } : "skip",
  );
  const integrations = (plugins ?? []).filter(
    (plugin) => plugin.category === "Integrations",
  );

  return (
    <div
      role="tabpanel"
      id="settings-panel-integrations"
      aria-labelledby="settings-tab-integrations"
      tabIndex={0}
    >
      <SectionHeading
        title="Integrations"
        description="Connect the QA agent to GitHub, Slack and Jira. Integrations are scoped to the selected project."
      />
      {!projectId ? (
        <EmptyState
          title="No project selected"
          action={
            <Button variant="primary" onClick={onOpenProject}>
              Create a project
            </Button>
          }
        >
          Integrations are enabled per project, so pick or create one first.
        </EmptyState>
      ) : plugins === undefined ? (
        <p className={loadingClassName}>Loading integrations…</p>
      ) : (
        <PluginPanel
          compact
          plugins={integrations}
          projectId={projectId}
        />
      )}
    </div>
  );
}

export function Settings({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const data = useQuery(api.settings.get, {});
  const projects = useQuery(api.projects.list, {});
  const runner = useQuery(api.runner.status, {});
  const save = useMutation(api.settings.save);
  const testAi = useAction(api.llm.testAi);
  const {
    selectedProjectId,
    openProjectModal,
    settingsSection,
    setSettingsSection,
  } = useUiStore();
  useTick(5000);

  const section = settingsSection;
  const setSection = setSettingsSection;
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const noticeTimer = useRef<number | null>(null);

  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || !data) return;
    setApiKey("");
    setBaseUrl(data.aiBaseUrl ?? "");
    setModel(data.aiModel ?? "");
  }, [open, data?.updatedAt]);

  useEffect(() => {
    if (open) return;
    setError(null);
    setNotice(null);
  }, [open]);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => panelRef.current?.focus());

    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = panelRef.current;
      if (!root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((node) => node.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handler);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = bodyOverflow;
      previous?.focus?.();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    };
  }, []);

  function flash(message: string) {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  }

  function payload() {
    return {
      aiApiKey: apiKey.trim() ? apiKey.trim() : undefined,
      aiBaseUrl: baseUrl,
      aiModel: model,
    };
  }

  async function onSubmit(event?: FormEvent) {
    event?.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await save(payload());
      setApiKey("");
      flash("Settings saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  }

  async function onTest() {
    setTesting(true);
    setError(null);
    setNotice(null);
    try {
      await save(payload());
      setApiKey("");
      const result = await testAi({});
      flash(`Connected · ${result.model}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setTesting(false);
    }
  }

  async function onClearKey() {
    setError(null);
    try {
      await save({ aiApiKey: "" });
      flash("API key removed. Environment variables are used as fallback.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  function onNavKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? tabs.length - 1
          : event.key === "ArrowDown"
            ? (index + 1) % tabs.length
            : (index - 1 + tabs.length) % tabs.length;
    tabs[next]?.focus();
  }

  if (!open) return null;

  const keyPlaceholder = data?.aiApiKeyPreview
    ? `Saved ${data.aiApiKeyPreview} — leave blank to keep`
    : data?.aiApiKeyFromEnv
      ? "Using AI_API_KEY from environment"
      : "Not configured";

  const project = projects?.find((item) => item._id === selectedProjectId);
  const online = runner ? Date.now() - runner.lastSeen < 30_000 : false;

  const footerHint =
    section === "provider"
      ? "Changes apply to the QA agent."
      : section === "project"
        ? project
          ? project.name
          : "No project selected."
        : section === "integrations"
          ? project
            ? `Integration settings for ${project.name}.`
            : "No project selected."
          : section === "tools"
            ? project
              ? `Tool connections for ${project.name}.`
              : "No project selected."
            : section === "appearance"
              ? "Saved in this browser."
              : online
                ? "Runner is online."
                : "Runner is offline.";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[rgb(20_20_24/0.36)] p-5 backdrop-blur-[3px] max-sm:p-0"
      onMouseDown={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="flex h-[min(720px,88vh)] w-[min(1000px,100%)] overflow-hidden rounded-2xl border border-line bg-card shadow-[var(--shadow-pop)] outline-none max-sm:h-full max-sm:max-h-none max-sm:w-full max-sm:flex-col max-sm:rounded-none max-sm:border-0"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <aside className="flex w-[236px] shrink-0 flex-col border-r border-line bg-side max-md:w-[210px] max-sm:w-full max-sm:shrink-0 max-sm:border-r-0 max-sm:border-b">
          <div className="flex h-[54px] shrink-0 items-center justify-between gap-2 border-b border-line px-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-brand text-[11px] font-bold text-on-brand">
                f
              </span>
              <span
                id="settings-title"
                className="truncate text-[13px] font-semibold"
              >
                Settings
              </span>
            </div>
            <button
              type="button"
              className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
              onClick={onClose}
              aria-label="Close settings"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div
            ref={navRef}
            role="tablist"
            aria-orientation="vertical"
            aria-label="Settings sections"
            className="flex-1 overflow-y-auto px-2 py-1.5 max-sm:flex max-sm:flex-row max-sm:items-center max-sm:overflow-x-auto max-sm:overflow-y-hidden max-sm:px-2 max-sm:py-1.5"
            onKeyDown={onNavKeyDown}
          >
            {NAV_GROUPS.map((group) => (
              <div
                key={group.label}
                className="max-sm:flex max-sm:items-center max-sm:gap-1"
              >
                <span className="block px-2 pt-3 pb-1 text-[10.5px] font-semibold tracking-[0.08em] uppercase text-faint max-sm:hidden">
                  {group.label}
                </span>
                <div className="flex flex-col gap-0.5 max-sm:flex-row max-sm:gap-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        id={`settings-tab-${item.id}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls={`settings-panel-${item.id}`}
                        tabIndex={active ? 0 : -1}
                        className={cn(
                          "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 text-left text-[12.5px] font-medium transition-colors max-sm:h-8 max-sm:w-auto max-sm:whitespace-nowrap",
                          active
                            ? "bg-soft text-ink"
                            : "bg-transparent text-ink-2 hover:bg-soft/70 hover:text-ink",
                        )}
                        onClick={() => setSection(item.id)}
                      >
                        <Icon
                          size={15}
                          className={cn(
                            "shrink-0",
                            active ? "text-ink-2" : "text-faint",
                          )}
                          aria-hidden="true"
                        />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="shrink-0 border-t border-line p-2.5 max-sm:hidden">
            <RunnerBadge compact />
            <div className="mt-2 flex items-center justify-between px-0.5 text-[11px]">
              <a
                href={`${runnerBaseUrl}/health`}
                target="_blank"
                rel="noreferrer"
                className="text-faint hover:text-ink"
              >
                Runner health
              </a>
              <a
                href={`${runnerBaseUrl}/artifacts/`}
                target="_blank"
                rel="noreferrer"
                className="text-faint hover:text-ink"
              >
                Artifacts
              </a>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col max-sm:min-h-0">
          <div className="min-h-0 flex-1 overflow-y-auto px-7 pt-7 pb-8 max-sm:px-4 max-sm:pt-5">
            <div className="mx-auto w-full max-w-[640px]">
              {section === "provider" ? (
                <div
                  role="tabpanel"
                  id="settings-panel-provider"
                  aria-labelledby="settings-tab-provider"
                  tabIndex={0}
                >
                  <SectionHeading
                    title="AI provider"
                    description="Providers the QA agent can run on. Add any OpenAI-compatible endpoint."
                  />

                  {error ? <ErrorNote>{error}</ErrorNote> : null}
                  {notice ? (
                    <div className="mb-3.5 rounded-[10px] border border-up/30 bg-up/10 px-[13px] py-2.5 text-[12.5px] text-up">
                      {notice}
                    </div>
                  ) : null}

                  <ProviderManager />

                  <h2 className="mb-2 text-[13px] font-semibold">
                    OpenAI connection
                  </h2>
                  <div className="overflow-hidden rounded-xl border border-line bg-card">
                    <SettingRow
                      label="API key"
                      hint="Stored on the Convex deployment. Leave blank to keep the current key or fall back to AI_API_KEY."
                    >
                      <div className="flex items-center gap-2">
                        <TextInput
                          type="password"
                          value={apiKey}
                          onChange={(event) => setApiKey(event.target.value)}
                          placeholder={keyPlaceholder}
                          autoComplete="off"
                          className="min-w-0 flex-1"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={onClearKey}
                          disabled={!data?.aiApiKeyPreview}
                        >
                          Clear
                        </Button>
                      </div>
                    </SettingRow>
                    <SettingRow label="Model" hint="Used by the QA agent.">
                      <TextInput
                        value={model}
                        onChange={(event) => setModel(event.target.value)}
                        placeholder="gpt-4o-mini"
                      />
                    </SettingRow>
                    <SettingRow
                      label="Base URL"
                      hint="Any OpenAI-compatible chat completions endpoint."
                    >
                      <TextInput
                        value={baseUrl}
                        onChange={(event) => setBaseUrl(event.target.value)}
                        placeholder="https://api.openai.com/v1"
                      />
                    </SettingRow>
                  </div>

                  <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[11.5px] text-faint">
                    <span
                      className={cn(
                        "size-[6px] shrink-0 rounded-full",
                        data?.aiApiKeyPreview || data?.aiApiKeyFromEnv
                          ? "bg-up"
                          : "bg-faint",
                      )}
                      aria-hidden="true"
                    />
                    {data?.aiApiKeyPreview
                      ? `Key saved (${data.aiApiKeyPreview})`
                      : data?.aiApiKeyFromEnv
                        ? "Using AI_API_KEY from the environment"
                        : "No API key configured yet"}
                    {data?.updatedAt ? (
                      <span className="text-faint">
                        · updated {timeAgo(data.updatedAt)}
                      </span>
                    ) : null}
                  </p>
                </div>
              ) : null}

              {section === "project" ? (
                <div
                  role="tabpanel"
                  id="settings-panel-project"
                  aria-labelledby="settings-tab-project"
                  tabIndex={0}
                >
                  <SectionHeading
                    title="Project"
                    description="Configuration of the project selected in the workspace."
                  />
                  {projects === undefined ? (
                    <p className={loadingClassName}>Loading projects…</p>
                  ) : !project ? (
                    <EmptyState title="No project selected">
                      Pick a project in the sidebar to see its configuration
                      here.
                    </EmptyState>
                  ) : (
                    <>
                      <div className="overflow-hidden rounded-xl border border-line bg-card">
                        <SettingRow label="Name">
                          <ReadonlyValue>{project.name}</ReadonlyValue>
                        </SettingRow>
                        <SettingRow label="Project folder">
                          <ReadonlyValue>
                            {project.rootPath ?? "Not set"}
                          </ReadonlyValue>
                        </SettingRow>
                      </div>
                      {project.description ? (
                        <p className="mt-3 text-[12px] leading-relaxed text-faint">
                          {project.description}
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              {section === "integrations" ? (
                <IntegrationsSection
                  projectId={selectedProjectId}
                  onOpenProject={openProjectModal}
                />
              ) : null}

              {section === "tools" ? <ToolsSection /> : null}

              {section === "runner" ? (
                <div
                  role="tabpanel"
                  id="settings-panel-runner"
                  aria-labelledby="settings-tab-runner"
                  tabIndex={0}
                >
                  <SectionHeading
                    title="Runner"
                    description="Local worker that runs website exploration and QA jobs."
                  />
                  <div className="mb-3 flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-3.5">
                    <span
                      className={cn(
                        "size-[8px] shrink-0 rounded-full",
                        online
                          ? "bg-live shadow-[0_0_0_3px_color-mix(in_srgb,var(--live)_16%,transparent)]"
                          : "bg-faint",
                      )}
                      aria-hidden="true"
                    />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <strong className="text-[13px] font-semibold">
                        {online ? "Runner online" : "Runner offline"}
                      </strong>
                      <span className="text-[11.5px] text-faint">
                        {runner
                          ? `last seen ${timeAgo(runner.lastSeen)}`
                          : "never connected"}
                      </span>
                    </div>
                    <span className="ml-auto font-mono text-[11px] text-faint max-sm:hidden">
                      {runnerBaseUrl}
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-line bg-card">
                    <SettingRow label="Version">
                      <ReadonlyValue>{runner?.version ?? "—"}</ReadonlyValue>
                    </SettingRow>
                    <SettingRow label="Host">
                      <ReadonlyValue>{runner?.host ?? "—"}</ReadonlyValue>
                    </SettingRow>
                    <SettingRow label="Process ID">
                      <ReadonlyValue>
                        {runner?.pid ? String(runner.pid) : "—"}
                      </ReadonlyValue>
                    </SettingRow>
                    <SettingRow label="Artifacts URL">
                      <ReadonlyValue>
                        {runner?.artifactsUrl ?? `${runnerBaseUrl}/artifacts/`}
                      </ReadonlyValue>
                    </SettingRow>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href={`${runnerBaseUrl}/health`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 text-[12.5px] font-medium text-ink hover:bg-soft hover:no-underline"
                    >
                      Runner health
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                    <a
                      href={`${runnerBaseUrl}/artifacts/`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-card px-3 text-[12.5px] font-medium text-ink hover:bg-soft hover:no-underline"
                    >
                      Artifacts
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              ) : null}

              {section === "appearance" ? (
                <div
                  role="tabpanel"
                  id="settings-panel-appearance"
                  aria-labelledby="settings-tab-appearance"
                  tabIndex={0}
                >
                  <SectionHeading
                    title="Appearance"
                    description="Pick a color theme. System follows your operating system setting."
                  />
                  <h2 className="mb-2 text-[13px] font-semibold">Color theme</h2>
                  <div className="overflow-hidden rounded-xl border border-line bg-card">
                    <SettingRow
                      label="Theme"
                      hint="Saved in this browser only."
                    >
                      <ThemeToggle />
                    </SettingRow>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line px-6 py-3 max-sm:px-4">
            <div className="min-w-0 text-[11.5px]">
              <span className="block overflow-hidden text-ellipsis text-faint">
                {footerHint}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {section === "provider" ? (
                <>
                  <Button
                    type="button"
                    onClick={onTest}
                    disabled={testing || saving || data === undefined}
                  >
                    {testing ? "Testing…" : "Test connection"}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => void onSubmit()}
                    disabled={saving || data === undefined}
                  >
                    {saving ? "Saving…" : "Save changes"}
                  </Button>
                </>
              ) : (
                <Button type="button" onClick={onClose}>
                  Close
                </Button>
              )}
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
