import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction, useMutation, useQuery } from "convex/react";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  ArrowUp,
  Bug,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  ClipboardList,
  FileJson,
  FileText,
  Info,
  KeyRound,
  Lightbulb,
  Loader2,
  Maximize2,
  PanelRight,
  Plus,
  Puzzle,
  Search,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { MessageBody } from "../components/MessageBody";
import { LiveBrowser } from "../components/LiveBrowser";
import {
  ComposerModelPicker,
  type ProviderKind,
  type ProviderOption,
} from "../components/ComposerModelPicker";
import {
  Button,
  EmptyState,
  ErrorNote,
  StatusPill,
  loadingClassName,
  smallSelectClassName,
  TextInput,
} from "../components/ui";
import { cn } from "../lib/utils";
import { describeError } from "../lib/errors";
import { artifactUrl, formatDuration, timeAgo } from "../lib/format";
import { downloadText } from "../lib/web";
import { detectLoginFields } from "../lib/loginFields";
import {
  sessionExportSlug,
  sessionExportToJson,
  sessionExportToMarkdown,
} from "../lib/sessionExport";
import { useUiStore } from "../stores/ui";

type BoardState = "working" | "ready" | "done";
type InspectorTab = "agents" | "cases" | "bugs";
type InspectorResizeDrag = { startX: number; startWidth: number };

const INSPECTOR_MIN_WIDTH = 320;
const INSPECTOR_DEFAULT_WIDTH = 404;
const INSPECTOR_WIDE_WIDTH = 560;
const INSPECTOR_HARD_MAX_WIDTH = 880;
const INSPECTOR_KEYBOARD_STEP = 24;
const INSPECTOR_WIDTH_KEY = "fharqa-inspector-width";

/** The inspector never eats more than the viewport leaves for the chat pane. */
function inspectorMaxWidth(): number {
  if (typeof window === "undefined") return INSPECTOR_HARD_MAX_WIDTH;
  return Math.max(
    INSPECTOR_MIN_WIDTH,
    Math.min(INSPECTOR_HARD_MAX_WIDTH, window.innerWidth - 420),
  );
}

function clampInspectorWidth(width: number): number {
  return Math.round(
    Math.min(inspectorMaxWidth(), Math.max(INSPECTOR_MIN_WIDTH, width)),
  );
}

function readStoredInspectorWidth(): number {
  if (typeof window === "undefined") return INSPECTOR_DEFAULT_WIDTH;
  try {
    const stored = Number(window.localStorage.getItem(INSPECTOR_WIDTH_KEY));
    if (Number.isFinite(stored) && stored > 0) {
      return clampInspectorWidth(stored);
    }
  } catch {
    // localStorage may be unavailable; fall back to the default width.
  }
  return INSPECTOR_DEFAULT_WIDTH;
}

const STATE_META: Record<
  BoardState,
  { dot: string; text: string; label: string }
> = {
  working: { dot: "bg-brand", text: "text-brand", label: "Working" },
  ready: { dot: "bg-faint", text: "text-faint", label: "Ready" },
  done: { dot: "bg-up", text: "text-up", label: "Done" },
};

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

const ACTION_LABELS: Record<string, string> = {
  click: "Click",
  fill: "Type into",
  goto: "Open",
  check: "Toggle",
  finish: "Check",
  press: "Press",
  select: "Select",
};

function stepTitle(
  action: string | null | undefined,
  target: string | null | undefined,
  phase: string,
) {
  if (!action) return phase === "observe" ? "Observe page" : phase;
  const label = ACTION_LABELS[action] ?? action;
  return target ? `${label} ${target}` : label;
}

function agentName(goal: { category: string; relatedPages: string[] }) {
  const path = goal.relatedPages?.[0];
  const segment = path?.split("/").filter(Boolean).pop();
  if (segment) return segment;
  return goal.category.replace(/_/g, " ");
}

const URL_WITH_SCHEME = /\bhttps?:\/\/[^\s<>"')]+/i;
const URL_BARE_HOST =
  /(?:^|[\s(])((?:(?:[a-z0-9-]+\.)+[a-z]{2,}|localhost|127\.0\.0\.1)(?::\d{2,5})?(?:\/[^\s<>"')]*)?)/i;
const KNOWN_TLD =
  /^(?:com|net|org|io|app|dev|ai|co|id|xyz|site|online|shop|store|tech|cloud|edu|gov|me|info|biz|uk|au|sg|my|de|fr|nl|jp|cn|us)$/i;

// Accept both "https://app.test" and the bare "app.test" a human usually types.
function matchUrl(text: string): { url: string; raw: string } | null {
  const scheme = text.match(URL_WITH_SCHEME);
  if (scheme) {
    const raw = scheme[0].replace(/[),.;!?]+$/, "");
    return { url: raw, raw };
  }
  const bare = text.match(URL_BARE_HOST);
  if (!bare?.[1]) return null;
  const raw = bare[1].replace(/[),.;!?]+$/, "");
  const local = /^(?:localhost|127\.0\.0\.1)(?::|\/|$)/i.test(raw);
  const host = raw.split(/[/:]/, 1)[0] ?? "";
  const tld = host.split(".").pop() ?? "";
  if (!local && !KNOWN_TLD.test(tld)) return null;
  return { url: `${local ? "http" : "https"}://${raw}`, raw };
}

const findUrl = (text: string) => matchUrl(text)?.url ?? null;

// Batas jam lokal: pagi 05–11, siang 12–16, sore 17–20, malam 21–04.
function greeting(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 21) return "Good evening";
  return "Good night";
}

const SUGGESTIONS: { label: string; prompt: string }[] = [
  {
    label: "Login flow",
    prompt:
      "Check login with valid and invalid credentials, then verify the page shown after sign-in.",
  },
  {
    label: "Form validation",
    prompt:
      "Test every form on the signup and login pages with empty, invalid, and valid input. Report the exact error messages.",
  },
  {
    label: "Keyboard & focus",
    prompt:
      "Tab through the main flow without a mouse. Report focus traps, missing labels, and elements with no visible focus state.",
  },
];

function PromptBubble({ text, ts }: { text: string; ts: number }) {
  return (
    <div className="flex flex-col items-end gap-1 self-end">
      <div className="flex items-center gap-1.5 text-[10px] text-faint">
        <span>You</span>
        <span>{timeAgo(ts)}</span>
      </div>
      <MessageBody
        text={text}
        className="max-w-[88%] border-brand/20 bg-brand/5"
      />
    </div>
  );
}

function ThinkingBubble() {
  return (
    <div className="flex flex-col items-start gap-1 self-start" aria-live="polite">
      <div className="flex items-center gap-1.5 text-[10px] text-faint">
        <span>QA assistant</span>
        <span>thinking…</span>
      </div>
      <div
        className="flex h-[34px] items-center gap-1.5 rounded-xl border border-line bg-soft px-3"
        role="status"
        aria-label="QA assistant is thinking"
      >
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="size-1.5 rounded-full bg-faint motion-safe:animate-bounce motion-reduce:animate-pulse"
            style={{ animationDelay: `${delay}ms`, animationDuration: "900ms" }}
          />
        ))}
      </div>
    </div>
  );
}

type FeedEvent =
  | {
      kind: "step";
      key: string;
      ts: number;
      phase: string;
      action: string | null;
      target: string | null;
      result: string | null;
      reasoning: string | null;
      agent: string;
      goal: string | null;
    }
  | {
      kind: "report";
      key: string;
      ts: number;
      agent: string;
      goal: string;
      verdict: string;
      reasoning: string;
      assertions: number;
      durationMs: number | null;
    }
  | {
      kind: "message";
      key: string;
      ts: number;
      role: "user" | "assistant";
      content: string;
      model: string | null;
      error: boolean;
    }
  | {
      kind: "defect";
      key: string;
      ts: number;
      code: string;
      title: string;
      severity: string;
      status: string;
    };

// Survives the remount when a brand-new session moves from "/new" to
// "/session/$testId", so the exploration keeps auto-planning afterwards.
let pendingAutoRun: Id<"webTests"> | null = null;
// Set when exploration has to run again after credentials arrive, so the
// completion handler regenerates goals against the full graph instead of
// rerunning the login-only goals it already has.
let replanAfterExplore = false;

export function AgentWorkspace({ sessionId }: { sessionId?: string } = {}) {
  const {
    selectedProjectId,
    setSelectedProject,
    openSettings,
    thinkingTestIds,
    startThinking,
    stopThinking,
  } = useUiStore();
  const navigate = useNavigate();
  const sessionTestId =
    sessionId && /^[a-z0-9]{32}$/.test(sessionId)
      ? (sessionId as Id<"webTests">)
      : null;

  const tests = useQuery(
    api.webTests.listTests,
    selectedProjectId ? { projectId: selectedProjectId } : "skip",
  );
  const projects = useQuery(api.projects.list, {});
  const activeProject =
    projects?.find((item) => item._id === selectedProjectId) ?? null;
  const activeProjectName = activeProject?.name ?? null;
  const sessionTest = useQuery(
    api.webTests.getTest,
    sessionTestId ? { testId: sessionTestId } : "skip",
  );
  const [testId, setTestId] = useState<Id<"webTests"> | null>(sessionTestId);
  const [draft, setDraft] = useState(!sessionTestId);
  const [autoRun, setAutoRun] = useState<Id<"webTests"> | null>(null);
  const [executionId, setExecutionId] = useState<Id<"qaExecutions"> | null>(null);
  const [tab, setTab] = useState<InspectorTab>("agents");
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorWidth, setInspectorWidth] = useState(readStoredInspectorWidth);
  const [resizingInspector, setResizingInspector] = useState(false);
  const inspectorResizeRef = useRef<InspectorResizeDrag | null>(null);
  const [agentQuery, setAgentQuery] = useState("");
  const [agentKind, setAgentKind] = useState("all");
  const [agentPhase, setAgentPhase] = useState("all");
  const [caseQuery, setCaseQuery] = useState("");
  const [bugQuery, setBugQuery] = useState("");
  const [detailAgentId, setDetailAgentId] = useState<string | null>(null);

  useEffect(() => {
    if (!resizingInspector) return;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const onPointerMove = (event: PointerEvent) => {
      const drag = inspectorResizeRef.current;
      if (!drag) return;
      setInspectorWidth(
        clampInspectorWidth(drag.startWidth + drag.startX - event.clientX),
      );
    };
    const stopResize = () => {
      inspectorResizeRef.current = null;
      setResizingInspector(false);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", stopResize);
    window.addEventListener("pointercancel", stopResize);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stopResize);
      window.removeEventListener("pointercancel", stopResize);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [resizingInspector]);

  // Persist only once the drag settles, not on every pointer move.
  useEffect(() => {
    if (resizingInspector) return;
    try {
      window.localStorage.setItem(INSPECTOR_WIDTH_KEY, String(inspectorWidth));
    } catch {
      // Ignore: the width still applies for this session.
    }
  }, [inspectorWidth, resizingInspector]);

  useEffect(() => {
    const onWindowResize = () =>
      setInspectorWidth((width) => clampInspectorWidth(width));
    window.addEventListener("resize", onWindowResize);
    return () => window.removeEventListener("resize", onWindowResize);
  }, []);

  function startInspectorResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    inspectorResizeRef.current = {
      startX: event.clientX,
      startWidth: inspectorWidth,
    };
    setResizingInspector(true);
  }

  function resizeInspectorWithKeyboard(
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    const step = event.shiftKey
      ? INSPECTOR_KEYBOARD_STEP * 3
      : INSPECTOR_KEYBOARD_STEP;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = inspectorWidth + step;
    else if (event.key === "ArrowRight") next = inspectorWidth - step;
    else if (event.key === "Home") next = INSPECTOR_DEFAULT_WIDTH;
    else if (event.key === "End") next = inspectorMaxWidth();
    if (next === null) return;
    event.preventDefault();
    setInspectorWidth(clampInspectorWidth(next));
  }

  useEffect(() => {
    if (!sessionTest || !projects) return;
    const sessionProjectId = sessionTest.test.projectId;
    if (sessionProjectId === selectedProjectId) return;
    // Never switch to a project that no longer exists: the App-level effect
    // would immediately switch back and the two effects would ping-pong.
    if (!projects.some((item) => item._id === sessionProjectId)) return;
    setSelectedProject(sessionProjectId);
  }, [sessionTest, projects, selectedProjectId, setSelectedProject]);

  useEffect(() => {
    setAutoRun(
      pendingAutoRun === sessionTestId ? sessionTestId : null,
    );
    setTestId(sessionTestId);
    setDraft(!sessionTestId);
  }, [sessionTestId]);

  useEffect(() => {
    if (!tests) return;
    if (draft || autoRun) return;
    if (sessionTestId) return;
    if (testId && tests.some((item) => item._id === testId)) return;
    setTestId(tests[0]?._id ?? null);
  }, [tests, testId, draft, autoRun, sessionTestId]);

  useEffect(() => {
    setExecutionId(null);
    setAgentQuery("");
    setAgentPhase("all");
    setAgentKind("all");
    setCaseQuery("");
    setBugQuery("");
    setDetailAgentId(null);
    setCredIdentity("");
    setCredPassword("");
    setCredError(null);
  }, [testId]);

  // /session/$testId can be opened directly, before listTests (which scans
  // every test in the project) resolves. Fall back to the single-test query so
  // the header, prompt, and export do not sit on "Loading session".
  const test =
    tests?.find((item) => item._id === testId) ?? sessionTest?.test ?? null;
  const sessionPrompt =
    test?.prompt ??
    (test?.description ? `${test.url}\n${test.description}` : null);
  const goals = useQuery(api.qa.goals, testId ? { testId } : "skip");
  const executions = useQuery(
    api.qa.executions,
    testId ? { testId, limit: 12 } : "skip",
  );
  const execution = useQuery(
    api.qa.execution,
    executionId ? { executionId } : "skip",
  );
  const graph = useQuery(api.qa.graph, testId ? { testId } : "skip");
  const history = useQuery(
    api.qa.assistantHistory,
    selectedProjectId && testId
      ? { projectId: selectedProjectId, testId }
      : "skip",
  );
  // New sessions persist their first message, so the synthetic prompt bubble is
  // only needed for sessions created before that write existed.
  const sessionPromptInHistory =
    sessionPrompt !== null &&
    (history ?? []).some(
      (item) => item.role === "user" && item.content === sessionPrompt,
    );
  const exportData = useQuery(
    api.qa.exportSession,
    testId ? { testId } : "skip",
  );
  const settings = useQuery(api.settings.get, {});
  const runner = useQuery(api.runner.status, {});
  const saveSettings = useMutation(api.settings.save);
  const selectModel = useMutation(api.settings.selectModel);
  const detectModels = useAction(api.settings.detectCustomModels);
  const ask = useAction(api.qaPlanning.askAssistant);
  const chat = useAction(api.qaPlanning.chat);
  const generateGoals = useAction(api.qaPlanning.generateGoals);
  const approveDrafts = useMutation(api.qa.approveDraftGoals);
  const startExecution = useMutation(api.qa.startExecution);
  const cancelExecution = useMutation(api.qa.cancelExecution);
  const createTest = useMutation(api.webTests.createTest);
  const updateTest = useMutation(api.webTests.updateTest);
  const appendAssistantMessage = useMutation(api.qa.appendAssistantMessage);
  const startExploration = useMutation(api.webRuns.startExploration);

  const [message, setMessage] = useState("");
  const [credIdentity, setCredIdentity] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [credBusy, setCredBusy] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);
  // Work in flight belongs to a single session. The workspace instance stays
  // mounted when the route switches sessions, so a plain boolean would keep
  // the thinking bubble on every session opened while another one waits.
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const busyKey = testId ?? "draft";
  const busy = busyKeys.has(busyKey);
  const beginBusy = (key: string) =>
    setBusyKeys((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  const endBusy = (key: string) =>
    setBusyKeys((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  // The first chat message remounts the workspace when the new session moves to
  // its own URL, so pending replies live in the shared UI store and survive it.
  const waitingForReply =
    testId !== null && thinkingTestIds.includes(testId);
  const [error, setError] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  const providerOptions = useMemo<ProviderOption[]>(() => {
    const custom = (settings?.customProviders ?? []).map((item) => ({
      id: item.id,
      label: item.label,
      kind: "custom" as const,
      baseUrl: item.baseUrl,
      apiKeyPreview: item.apiKeyPreview,
    }));
    return [
      { id: "openai", label: "OpenAI", kind: "openai" as const },
      { id: "opencode", label: "OpenCode", kind: "opencode" as const },
      { id: "codex", label: "Codex", kind: "codex" as const },
      ...custom,
    ];
  }, [settings?.customProviders]);

  const providerId =
    providerOptions.find((item) => item.id === settings?.defaultProvider)?.id ??
    "openai";
  const providerKind: ProviderKind =
    providerOptions.find((item) => item.id === providerId)?.kind ?? "openai";
  const activeModel =
    providerKind === "opencode"
      ? settings?.opencodeModel ?? "opencode/grok-code"
      : providerKind === "codex"
        ? settings?.codexModel ?? "gpt-5-codex"
        : providerKind === "custom"
          ? (settings?.customProviders?.find((item) => item.id === providerId)
              ?.model ?? "")
          : settings?.aiModel ?? "gpt-4o-mini";
  const activeAgent = settings?.opencodeAgent ?? "build";

  async function updateAgentSettings(patch: {
    defaultProvider?: string;
    codexModel?: string;
    opencodeModel?: string;
    opencodeAgent?: string;
  }) {
    setError(null);
    try {
      await saveSettings(patch);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the agent settings.",
      );
    }
  }

  async function applyModel(model: string) {
    setError(null);
    try {
      await selectModel({ providerId, model });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the model.",
      );
    }
  }

  async function runCustomDetection(input: {
    baseUrl: string;
    apiKey: string;
    providerId: string;
  }): Promise<string[]> {
    const baseUrl = input.baseUrl.trim();
    const apiKey = input.apiKey.trim();
    const existing = settings?.customProviders ?? [];
    if (existing.some((item) => item.id === input.providerId)) {
      await saveSettings({
        customProviders: existing.map((item) => ({
          id: item.id,
          label: item.label,
          baseUrl: item.id === input.providerId ? baseUrl : item.baseUrl,
          model: item.model ?? undefined,
          ...(item.id === input.providerId && apiKey ? { apiKey } : {}),
        })),
      });
    }
    const result = await detectModels({
      baseUrl,
      providerId: input.providerId,
      ...(apiKey ? { apiKey } : {}),
    });
    return result.models;
  }

  useEffect(() => {
    if (!executions) return;
    if (executionId && executions.some((item) => item._id === executionId)) {
      return;
    }
    setExecutionId(executions[0]?._id ?? null);
  }, [executions, executionId]);

  const approvedGoals = goals?.filter((goal) => goal.status === "approved") ?? [];
  const pageCount = graph?.pages.length ?? 0;
  const boardGoals = execution?.goals.length ? execution.goals : approvedGoals;
  const resultByGoal = new Map(
    (execution?.results ?? []).map((result) => [result.goalId, result] as const),
  );

  const groups: Record<BoardState, typeof boardGoals> = {
    working: [],
    ready: [],
    done: [],
  };
  for (const goal of boardGoals) {
    const result = resultByGoal.get(goal._id);
    const state: BoardState =
      result?.status === "running"
        ? "working"
        : result?.status === "completed"
          ? "done"
          : "ready";
    groups[state].push(goal);
  }

  const total = boardGoals.length;
  const done = groups.done.length;
  const working = groups.working.length;
  const activeRun =
    execution?.execution.status === "queued" ||
    execution?.execution.status === "running";
  const exploration = graph?.exploration ?? null;
  const explorationInFlight =
    exploration?.status === "queued" || exploration?.status === "running";

  const steps = execution?.steps ?? [];
  const goalById = new Map(
    (execution?.goals ?? []).map((goal) => [goal._id, goal] as const),
  );

  const loginFields = detectLoginFields(
    (graph?.pages ?? []).map((page) => ({
      url: page.url,
      elements: page.elements,
    })),
  );
  // Only ask once the agent has a login form it cannot pass on its own. If a
  // run already verified the app, the credentials came from elsewhere (or were
  // not needed) and the card would just be noise.
  const agentReachedApp = (execution?.results ?? []).some(
    (result) => result.verdict === "fully_verified",
  );
  const needsCredentials =
    Boolean(testId && graph) &&
    graph?.test.authType === "none" &&
    !graph?.test.hasCredentials &&
    loginFields.required &&
    !agentReachedApp;

  const feed: FeedEvent[] = [];
  // A plan step points at an observation ref (e1); the verify step recorded
  // right after it already carries the human-readable element name.
  const verifyTargets = new Map<string, string>();
  for (const step of steps) {
    if (step.phase === "verify" && step.target) {
      verifyTargets.set(`${step.goalId}:${step.index}`, step.target);
    }
  }
  const resolveTarget = (step: (typeof steps)[number]): string | null => {
    const raw = step.target ?? null;
    if (!raw) return null;
    if (/^e\d+$/.test(raw)) {
      return verifyTargets.get(`${step.goalId}:${step.index + 1}`) ?? raw;
    }
    if (raw.startsWith("/") && test?.url) {
      try {
        return new URL(raw, test.url).toString();
      } catch {
        return raw;
      }
    }
    return raw;
  };
  // A finished run records an observation for every action, so rendering each
  // phase triples the log. Show one row per planned action instead: the plan
  // carries the reasoning and the verify step right after it carries the
  // outcome. Observe rows are only kept when a run has no plan steps at all.
  const verifyByKey = new Map<string, (typeof steps)[number]>();
  for (const step of steps) {
    if (step.phase === "verify") {
      verifyByKey.set(`${step.goalId}:${step.index}`, step);
    }
  }
  const planned = steps.filter((step) => step.phase === "plan");
  if (planned.length > 0) {
    const start = steps.find(
      (step) => step.phase === "observe" && step.action === "goto",
    );
    if (start) {
      feed.push({
        kind: "step",
        key: `step-${start._id}`,
        ts: start.ts,
        phase: "action",
        action: start.action ?? null,
        target: resolveTarget(start),
        result: start.result ?? null,
        reasoning: start.reasoning ?? null,
        agent: "agent",
        goal: null,
      });
    }
    for (const step of planned) {
      // The finish step has no browser action; the report row right after it
      // already states the verdict, so it would only add a "planned" row.
      if (step.action === "finish" || step.action === "done") continue;
      const goal = goalById.get(step.goalId);
      const verify = verifyByKey.get(`${step.goalId}:${step.index + 1}`);
      // The finish step dumps every assertion at once; the report row below
      // already summarises the goal, so it is not the outcome of this action.
      const check = verify?.action === "finish" ? undefined : verify;
      feed.push({
        kind: "step",
        key: `step-${step._id}`,
        ts: step.ts,
        phase: "action",
        action: step.action ?? null,
        target: resolveTarget(step) ?? check?.target ?? null,
        result: check?.result ?? null,
        reasoning: step.reasoning ?? check?.reasoning ?? null,
        agent: goal ? agentName(goal) : "agent",
        goal: goal?.title ?? null,
      });
    }
  } else {
    for (const step of steps) {
      const goal = goalById.get(step.goalId);
      feed.push({
        kind: "step",
        key: `step-${step._id}`,
        ts: step.ts,
        phase: step.phase,
        action: step.action ?? null,
        target: resolveTarget(step),
        result: step.result ?? null,
        reasoning: step.reasoning ?? null,
        agent: goal ? agentName(goal) : "agent",
        goal: goal?.title ?? null,
      });
    }
  }
  for (const goal of boardGoals) {
    const result = resultByGoal.get(goal._id);
    if (!result || result.status !== "completed" || !result.finishedAt) continue;
    feed.push({
      kind: "report",
      key: `report-${goal._id}`,
      ts: result.finishedAt,
      agent: agentName(goal),
      goal: goal.title,
      verdict: result.verdict,
      reasoning: result.reasoning,
      assertions: result.assertions.length,
      durationMs: result.durationMs ?? null,
    });
  }
  for (const item of history ?? []) {
    feed.push({
      kind: "message",
      key: `message-${item._id}`,
      ts: item.createdAt,
      role: item.role,
      content: item.content,
      model: item.model ?? null,
      error: item.error === true,
    });
  }
  for (const defect of execution?.defects ?? []) {
    feed.push({
      kind: "defect",
      key: `defect-${defect._id}`,
      ts: defect.createdAt,
      code: defect.code,
      title: defect.title,
      severity: defect.severity,
      status: defect.status,
    });
  }
  feed.sort((a, b) => a.ts - b.ts);

  const results = execution?.results ?? [];
  const counts = {
    total: results.length,
    verified: results.filter((item) => item.verdict === "fully_verified")
      .length,
    issues: results.filter((item) => item.verdict === "bugs_found").length,
    partial: results.filter((item) => item.verdict === "partially_verified")
      .length,
    blocked: results.filter(
      (item) => item.verdict === "blocked" || item.verdict === "cannot_verify",
    ).length,
    notRun: results.filter((item) => item.verdict === "not_run").length,
  };
  const finishedExecution =
    execution && !activeRun && execution.execution.finishedAt
      ? execution.execution
      : null;

  const toolStep =
    [...steps].reverse().find((step) => step.action || step.result || step.observation) ??
    null;
  const toolPayload = toolStep
    ? JSON.stringify(
        {
          phase: toolStep.phase,
          action: toolStep.action ?? null,
          target: toolStep.target ?? null,
          result: toolStep.result ?? null,
          observation: toolStep.observation ?? null,
        },
        null,
        2,
      )
    : null;

  const categories = [...new Set(boardGoals.map((goal) => goal.category))];

  const latestStepByGoal = new Map<string, (typeof steps)[number]>();
  for (const step of steps) {
    if (step.phase === "plan") continue;
    latestStepByGoal.set(step.goalId, step);
  }

  const agentEntries = boardGoals.map((goal) => {
    const result = resultByGoal.get(goal._id);
    const state: BoardState =
      result?.status === "running"
        ? "working"
        : result?.status === "completed"
          ? "done"
          : "ready";
    return {
      goal,
      result,
      state,
      step: latestStepByGoal.get(goal._id) ?? null,
    };
  });

  const agentItems = agentEntries.filter((item) => {
    const query = agentQuery.trim().toLowerCase();
    if (query && !item.goal.title.toLowerCase().includes(query)) return false;
    if (agentKind !== "all" && item.goal.category !== agentKind) return false;
    if (agentPhase !== "all" && item.state !== agentPhase) return false;
      return true;
    });

  const filteredCases = boardGoals
    .map((goal) => ({ goal, result: resultByGoal.get(goal._id) }))
    .filter(({ goal }) => {
      const query = caseQuery.trim().toLowerCase();
      if (!query) return true;
      return (
        goal.title.toLowerCase().includes(query) ||
        goal.description.toLowerCase().includes(query) ||
        goal.expectedOutcome.toLowerCase().includes(query)
      );
    });

  const defects = execution?.defects ?? [];
  const filteredDefects = defects.filter((item) => {
    const query = bugQuery.trim().toLowerCase();
    if (!query) return true;
    return (
      item.code.toLowerCase().includes(query) ||
      item.title.toLowerCase().includes(query)
    );
  });

  const detailIndex = detailAgentId
    ? agentEntries.findIndex((item) => item.goal._id === detailAgentId)
    : -1;
  const detailAgent = detailIndex >= 0 ? agentEntries[detailIndex] : null;
  const detailSteps = detailAgent
    ? steps.filter(
        (item) =>
          item.goalId === detailAgent.goal._id && item.phase !== "plan",
      )
    : [];
  const detailDefects = detailAgent
    ? defects.filter((item) => item.goalId === detailAgent.goal._id)
    : [];
  const detailVerdict = detailAgent?.result?.verdict ?? null;
  const detailPassed = detailVerdict === "fully_verified";
  const detailFailed = detailVerdict === "bugs_found";
  const detailEvidence = detailAgent?.result?.evidence ?? [];
  const detailVideos = detailEvidence.filter((item) => item.kind === "video");
  const detailShots = detailEvidence.filter((item) => item.kind !== "video");

  useEffect(() => {
    const node = feedRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [feed.length, busy, executionId]);

  async function runNow() {
    if (!testId) return;
    const key = testId;
    beginBusy(key);
    setError(null);
    try {
      const id = await startExecution({ testId });
      setExecutionId(id);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      endBusy(key);
    }
  }

  async function stopRun() {
    if (!executionId) return;
    const key = testId ?? "draft";
    beginBusy(key);
    setError(null);
    try {
      await cancelExecution({ executionId });
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      endBusy(key);
    }
  }

  function sessionStamp() {
    return new Date().toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function sessionName(url: string | null | undefined) {
    const stamp = sessionStamp();
    if (!url) return `Session ${stamp}`;
    try {
      return `Session ${new URL(url).hostname} ${stamp}`;
    } catch {
      return `Session ${stamp}`;
    }
  }

  function defaultScope(hostname: string) {
    return {
      mode: "full" as const,
      maxPages: 25,
      maxDepth: 2,
      allowedDomain: hostname,
      exclusions: [],
      sessionTimeoutSec: 120,
      viewportWidth: 1280,
      viewportHeight: 720,
      urls: [],
    };
  }

  // The first message always creates a session, even without a URL. That way
  // the chat is saved right away instead of appearing later out of nowhere.
  async function startSession(input: string) {
    if (!selectedProjectId) {
      throw new Error("Select a project first.");
    }
    const match = matchUrl(input);
    const url = match?.url ?? null;
    const parsed = url ? new URL(url) : null;
    const brief = match
      ? input.replace(match.raw, "").trim() ||
        "Explore the app and verify its main user flows."
      : null;
    const text = input.trim();
    const id = await createTest({
      projectId: selectedProjectId,
      name: sessionName(url),
      url: url ?? "",
      environment: "staging",
      ...(brief ? { description: brief } : {}),
      ...(url ? { prompt: text.trim() } : {}),
      auth: { type: "none" },
      scope: defaultScope(parsed?.hostname ?? ""),
      testingTypes: ["functional", "ui", "form_validation", "navigation"],
    });
    setDraft(false);
    setTestId(id);
    if (url) pendingAutoRun = id;
    // Save the first message before the URL switches to the session id, so the
    // remounted workspace shows it immediately, the reply is not orphaned, and
    // later assistant turns have it in their conversation history.
    await appendAssistantMessage({
      testId: id,
      role: "user",
      content: text.trim(),
    });
    // Set after the save so a failed save cannot leave the session thinking.
    startThinking(id);
    try {
      await navigate({
        to: "/session/$testId",
        params: { testId: id },
        replace: true,
      });
      if (url) {
        await startExploration({ testId: id });
      } else {
        await replyToChat(id, text);
      }
    } finally {
      stopThinking(id);
    }
  }

  async function persistChat(id: Id<"webTests">, text: string) {
    await appendAssistantMessage({ testId: id, role: "user", content: text });
    await replyToChat(id, text);
  }

  async function replyToChat(id: Id<"webTests">, text: string) {
    try {
      const reply = await chat({
        message: text,
        ...(selectedProjectId ? { projectId: selectedProjectId } : {}),
      });
      await appendAssistantMessage({
        testId: id,
        role: "assistant",
        content: reply.answer,
        ...(reply.model ? { model: reply.model } : {}),
      });
    } catch (caught) {
      const reason = describeError(caught);
      await appendAssistantMessage({
        testId: id,
        role: "assistant",
        content: reason
          ? `I could not reach the model. ${reason}`
          : "I could not reach the model right now. Check the provider key and model in Settings, then try again.",
        error: true,
      });
    }
  }

  // A session that started from chat upgrades to a real QA run once its URL
  // arrives.
  async function attachUrl(text: string) {
    if (!testId) return;
    const match = matchUrl(text);
    if (!match) return;
    const parsed = new URL(match.url);
    const brief =
      text.replace(match.raw, "").trim() ||
      "Explore the app and verify its main user flows.";
    await updateTest({
      testId,
      url: match.url,
      name: sessionName(match.url),
      description: brief,
      prompt: text.trim(),
      scope: defaultScope(parsed.hostname),
    });
    setAutoRun(testId);
    await startExploration({ testId });
  }

  async function planAndRun(focus?: string) {
    if (!testId) return;
    const key = testId;
    beginBusy(key);
    setError(null);
    try {
      const result = await generateGoals({
        testId,
        // More observed pages deserve more goals; six is only enough for a
        // login screen, which is what produced login-only sessions before.
        count: Math.min(10, Math.max(6, pageCount + 2)),
        ...(focus?.trim() ? { focus: focus.trim() } : {}),
      });
      const approved = await approveDrafts({ testId });
      if (approved === 0) {
        throw new Error(
          result.skipped[0] ??
            "No goals were generated. Check the AI key in Settings.",
        );
      }
      const id = await startExecution({ testId });
      setExecutionId(id);
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      endBusy(key);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = message.trim();
    if (!text || busy || waitingForReply) return;
    const targetId = testId;
    const key = targetId ?? "draft";
    beginBusy(key);
    setError(null);
    try {
      if (!targetId) {
        await startSession(text);
      } else {
        startThinking(targetId);
        try {
          if (test && !test.url) {
            if (findUrl(text)) {
              await attachUrl(text);
            } else {
              await persistChat(targetId, text);
            }
          } else {
            // Intent comes from the model's structured proposal, not a keyword
            // list, so any phrasing can start exploration, planning or a run.
            const reply = await ask({ testId: targetId, question: text });
            const kind = reply.proposedAction?.kind;
            const exploring =
              Boolean(autoRun) || graph?.exploration?.status === "running";
            if (!activeRun && !exploring && kind === "explore") {
              await startExploration({ testId: targetId });
            } else if (!activeRun && !exploring && kind === "generate_goals") {
              await planAndRun(text);
            } else if (!activeRun && !exploring && kind === "start_execution") {
              if (approvedGoals.length > 0) {
                await runNow();
              } else {
                await planAndRun(text);
              }
            }
          }
        } finally {
          stopThinking(targetId);
        }
      }
      setMessage("");
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      endBusy(key);
    }
  }

  async function saveCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!testId || !graph) return;
    const username = credIdentity.trim();
    const password = credPassword;
    if (!username || !password) {
      setCredError("Enter the credentials and password first.");
      return;
    }
    setCredBusy(true);
    setCredError(null);
    try {
      await updateTest({
        testId,
        auth: {
          type: "username_password",
          username,
          password,
          ...(loginFields.loginUrl ? { loginUrl: loginFields.loginUrl } : {}),
        },
      });
      setCredIdentity("");
      setCredPassword("");
      // The earlier crawl only saw the login screen. With credentials saved,
      // crawl the authenticated app first; goal generation runs afterwards.
      const loginMissing =
        loginFields.required && graph.exploration?.loginSucceeded !== true;
      if (loginMissing && !explorationInFlight) {
        replanAfterExplore = true;
        setAutoRun(testId);
        await startExploration({ testId });
      } else if (pageCount === 0) {
        setAutoRun(testId);
        await startExploration({ testId });
      } else if (approvedGoals.length === 0) {
        await planAndRun();
      } else {
        await runNow();
      }
    } catch (caught) {
      setCredError(describeError(caught));
    } finally {
      setCredBusy(false);
    }
  }

  function exportSession(format: "json" | "md") {
    if (!exportData) return;
    const base = sessionExportSlug(exportData);
    if (format === "json") {
      downloadText(
        `${base}.json`,
        sessionExportToJson(exportData),
        "application/json",
      );
      return;
    }
    downloadText(
      `${base}.md`,
      sessionExportToMarkdown(exportData),
      "text/markdown",
    );
  }

  useEffect(() => {
    if (!autoRun || autoRun !== testId) return;
    if (!graph) return;
    // Clear the hand-off only once the run is actually consumed: React
    // StrictMode re-invokes the mount effect, so consuming it on the first
    // pass would leave autoRun null and the new session idle forever.
    const consumeAutoRun = () => {
      if (pendingAutoRun === autoRun) pendingAutoRun = null;
      setAutoRun(null);
    };
    if (graph.exploration?.status === "error") {
      consumeAutoRun();
      replanAfterExplore = false;
      setError(graph.exploration.error ?? "Exploration failed.");
      return;
    }
    if (graph.exploration?.status !== "completed") return;
    if (pageCount === 0) {
      consumeAutoRun();
      replanAfterExplore = false;
      const detail =
        graph.exploration.limitations[0] ?? graph.exploration.error ?? "";
      setError(
        detail
          ? `Exploration found no usable pages. ${detail}`
          : "Exploration finished without finding any pages. Check the app URL and try again.",
      );
      return;
    }
    consumeAutoRun();
    if (replanAfterExplore) {
      replanAfterExplore = false;
      void planAndRun();
      return;
    }
    if (approvedGoals.length > 0) {
      void runNow();
      return;
    }
    void planAndRun();
  }, [autoRun, testId, graph, pageCount, approvedGoals.length]);

  if (!selectedProjectId) {
    return (
      <div data-testid="page-workspace" className="p-8">
        <EmptyState title="No project selected">
          Pick a project from the sidebar to open the agent workspace.
        </EmptyState>
      </div>
    );
  }

  if (tests === undefined) {
    return (
      <div data-testid="page-workspace" className={loadingClassName}>
        Loading workspace…
      </div>
    );
  }

  return (
    <div
      data-testid="page-workspace"
      className="flex h-screen min-h-[620px] w-full overflow-hidden bg-canvas"
    >
      <section className="flex min-w-0 flex-1 flex-col bg-card">
        <header className="flex h-[58px] shrink-0 items-center gap-2.5 border-b border-line px-4">
          <Info size={15} className="shrink-0 text-brand" />
          <h1 className="min-w-0 truncate text-[14px] font-semibold">
            {test?.name ?? (draft ? "New session" : "Agent workspace")}
          </h1>
          {test ? (
            <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-line bg-soft px-2 text-[11px] text-ink-2">
              <span className="size-[6px] rounded-full bg-up" />
              Web
            </span>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {total > 0 ? (
              <span className="hidden font-mono text-[11px] text-faint sm:inline">
                {done}/{total} agents
              </span>
            ) : null}
            {steps.length > 0 ? (
              <span className="hidden font-mono text-[11px] text-faint sm:inline">
                {steps.filter((step) => step.phase !== "plan").length} steps
              </span>
            ) : null}
            {execution?.execution.durationMs ? (
              <span className="font-mono text-[11px] text-faint">
                {formatDuration(execution.execution.durationMs)}
              </span>
            ) : null}
            {execution ? (
              <StatusPill status={execution.execution.status} />
            ) : null}
            {testId ? (
              <div className="flex items-center overflow-hidden rounded-md border border-line text-[11px] text-ink-2">
                <button
                  type="button"
                  onClick={() => exportSession("json")}
                  disabled={!exportData}
                  title="Download the raw session data as JSON"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 px-2 hover:bg-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileJson size={12} />
                  JSON
                </button>
                <span className="h-4 w-px bg-line" />
                <button
                  type="button"
                  onClick={() => exportSession("md")}
                  disabled={!exportData}
                  title="Download the raw session data as Markdown"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 px-2 hover:bg-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FileText size={12} />
                  MD
                </button>
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => setShowInspector((value) => !value)}
              title={showInspector ? "Hide inspector" : "Show inspector"}
              aria-label={showInspector ? "Hide inspector" : "Show inspector"}
              className="grid size-7 cursor-pointer place-items-center rounded-md border border-transparent text-faint hover:bg-soft hover:text-ink"
            >
              <PanelRight size={14} />
            </button>
          </div>
        </header>

        <div ref={feedRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[780px] flex-col gap-4 px-5 py-5">
            {test && sessionPrompt && history !== undefined && !sessionPromptInHistory ? (
              <PromptBubble text={sessionPrompt} ts={test.createdAt} />
            ) : null}
            {!test ? (
              testId ? (
                <>
                  <div className="flex items-center gap-2 px-1 py-6 text-[11.5px] text-faint">
                    <Loader2 size={12} className="animate-spin" />
                    Loading session…
                  </div>
                  {waitingForReply ? <ThinkingBubble /> : null}
                </>
              ) : (
              <>
                <div className="relative overflow-hidden px-5 py-12">
                  <div className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-brand/10 blur-3xl" />
                  <div className="relative flex flex-col items-center gap-7 text-center">
                    <button
                      type="button"
                      onClick={() => openSettings("tools")}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-card py-1.5 pr-2.5 pl-3 text-[12.5px] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:bg-soft"
                    >
                      <span className="flex items-center gap-0.5">
                        <Puzzle size={13} className="text-brand" />
                        <Zap size={13} className="text-up" />
                      </span>
                      Connect your tools
                      <ChevronRight size={13} className="text-faint" />
                    </button>
                    <div className="flex flex-col items-center gap-2">
                      <div className="flex items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#5b9bf8] to-[#1b4bc0] text-white shadow-[0_4px_14px_rgba(37,99,235,0.35)]">
                          <Zap size={18} fill="currentColor" />
                        </span>
                        <h2 className="text-[26px] font-semibold tracking-tight">
                          {greeting()}
                        </h2>
                      </div>
                      <p className="text-[14px] text-ink-2">
                        What should we test
                        {activeProjectName ? (
                          <>
                            {" "}
                            in{" "}
                            <span className="font-medium text-ink">
                              {activeProjectName}
                            </span>
                          </>
                        ) : null}
                        ?
                      </p>
                    </div>
                    <div className="flex flex-col items-center gap-2">
                      <span className="text-[10.5px] font-medium tracking-[0.07em] text-faint uppercase">
                        Need an idea?
                      </span>
                      <div className="flex flex-wrap justify-center gap-1.5">
                        {SUGGESTIONS.map((suggestion) => (
                          <button
                            key={suggestion.label}
                            type="button"
                            onClick={() => setMessage(suggestion.prompt)}
                            title={suggestion.prompt}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-[11.5px] text-ink-2 transition-colors hover:border-line-strong hover:bg-soft hover:text-ink"
                          >
                            <Lightbulb size={12} className="text-brand" />
                            {suggestion.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

              {busy || waitingForReply || explorationInFlight ? <ThinkingBubble /> : null}
              </>
              )
            ) : (
              <>
                {activeRun && toolStep && toolPayload ? (
                  <>
                    <div className="overflow-hidden rounded-xl border border-line bg-card">
                      <div className="flex h-9 items-center gap-2 border-b border-line bg-soft/50 px-3">
                        <FileJson size={13} className="shrink-0 text-faint" />
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-2">
                          {toolStep.phase}-{toolStep.index}.json
                        </span>
                        <span className="shrink-0 text-[10.5px] text-faint">
                          {timeAgo(toolStep.ts)}
                        </span>
                      </div>
                      <div className="px-3 py-2.5">
                        <span className="text-[11px] font-medium text-ink-2">
                          Output
                        </span>
                        <pre className="mt-1.5 max-h-[190px] overflow-auto font-mono text-[11px] leading-[1.55] whitespace-pre-wrap break-words text-ink-2">
                          {toolPayload}
                        </pre>
                      </div>
                    </div>

                    {toolStep.observation || toolStep.reasoning ? (
                      <details className="rounded-xl border border-line bg-soft/30 px-3 py-2">
                        <summary className="cursor-pointer text-[11.5px] text-faint select-none">
                          Full tool call
                        </summary>
                        {toolStep.observation ? (
                          <pre className="mt-2 whitespace-pre-wrap font-sans text-[11.5px] leading-[1.55] text-ink-2">
                            {toolStep.observation}
                          </pre>
                        ) : null}
                        {toolStep.reasoning ? (
                          <p className="mt-1.5 text-[11.5px] text-faint">
                            Reasoning: {toolStep.reasoning}
                          </p>
                        ) : null}
                      </details>
                    ) : null}
                  </>
                ) : null}

                {activeRun && feed.length === 0 ? (
                  <div className="flex items-center gap-2 px-1 py-1.5 text-[11.5px] text-faint">
                    <Loader2 size={12} className="animate-spin" />
                    Checking agent updates…
                  </div>
                ) : null}
                {feed.length > 0 ? (
                  <div className="flex flex-col gap-2.5">
                    {feed.map((event) => {
                      if (event.kind === "message") {
                        return (
                          <div
                            key={event.key}
                            className={cn(
                              "flex flex-col gap-1",
                              event.role === "user"
                                ? "items-end self-end"
                                : "items-start",
                            )}
                          >
                            <div className="flex items-center gap-1.5 text-[10px] text-faint">
                              <span>
                                {event.role === "user"
                                  ? "You"
                                  : `QA assistant${event.model ? ` · ${event.model}` : ""}`}
                              </span>
                              <span>{timeAgo(event.ts)}</span>
                            </div>
                            <MessageBody
                              text={event.content}
                              className={cn(
                                "max-w-[88%]",
                                event.role === "user"
                                  ? "border-brand/20 bg-brand/5"
                                  : "bg-soft",
                                event.error &&
                                  "border-down/25 bg-down/5 text-down",
                              )}
                            />
                          </div>
                        );
                      }

                      if (event.kind === "report") {
                        return (
                          <div
                            key={event.key}
                            className="flex items-start gap-2.5 rounded-lg border border-line/70 bg-soft/40 px-2.5 py-2"
                          >
                            <span
                              className={cn(
                                "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border",
                                event.verdict === "bugs_found"
                                  ? "border-down/25 bg-down/10 text-down"
                                  : event.verdict === "fully_verified"
                                    ? "border-up/25 bg-up/10 text-up"
                                    : "border-line bg-soft text-faint",
                              )}
                            >
                              <Sparkles size={11} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12.5px] text-ink">
                                Read subagent report from{" "}
                                <span className="font-medium">
                                  {event.agent}
                                </span>
                              </p>
                              <p className="truncate text-[11px] text-faint">
                                {event.goal} · {verdictText(event.verdict)} ·{" "}
                                {event.assertions} assertion(s)
                              </p>
                              {event.reasoning ? (
                                <details className="mt-1">
                                  <summary className="cursor-pointer text-[11px] text-faint select-none">
                                    Report
                                  </summary>
                                  <p className="mt-1 line-clamp-4 text-[11.5px] leading-[1.55] text-ink-2">
                                    {event.reasoning}
                                  </p>
                                </details>
                              ) : null}
                            </div>
                            <span className="shrink-0 font-mono text-[10px] text-faint">
                              {event.durationMs
                                ? formatDuration(event.durationMs)
                                : timeAgo(event.ts)}
                            </span>
                          </div>
                        );
                      }

                      if (event.kind === "defect") {
                        return (
                          <div
                            key={event.key}
                            className="flex items-start gap-2.5 rounded-lg px-1 py-1.5"
                          >
                            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border border-down/25 bg-down/10 text-down">
                              <Bug size={11} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12.5px] text-ink">
                                Read a bug report{" "}
                                <span className="font-medium">
                                  {event.title}
                                </span>
                              </p>
                              <p className="truncate text-[11px] text-faint">
                                {event.code} · {event.severity} ·{" "}
                                {event.status}
                              </p>
                            </div>
                            <span className="shrink-0 text-[10px] text-faint">
                              {timeAgo(event.ts)}
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={event.key}
                          className="flex items-start gap-2.5 rounded-lg px-1 py-1.5"
                        >
                          <span
                            className={cn(
                              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border",
                              /FAIL|not met|failed|rejected/i.test(
                                event.result ?? "",
                              )
                                ? "border-down/25 bg-down/10 text-down"
                                : "border-line bg-soft text-faint",
                            )}
                          >
                            {/FAIL|not met|failed|rejected/i.test(
                              event.result ?? "",
                            ) ? (
                              <Bug size={11} />
                            ) : event.phase === "observe" ? (
                              <Terminal size={11} />
                            ) : event.phase === "verify" ? (
                              <Sparkles size={11} />
                            ) : (
                              <Wrench size={11} />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] text-ink">
                              <span className="font-medium capitalize">
                                {event.agent}
                              </span>{" "}
                              {stepTitle(
                                event.action,
                                event.target,
                                event.phase,
                              )}
                              <ChevronRight
                                size={12}
                                className="ml-1 inline text-faint"
                              />
                            </p>
                            <p className="truncate text-[11px] text-faint">
                              {event.result ??
                                (event.phase === "action"
                                  ? "planned"
                                  : event.phase)}
                            </p>
                            {event.reasoning ? (
                              <p className="mt-0.5 line-clamp-2 text-[11px] leading-[1.5] text-faint">
                                {event.reasoning}
                              </p>
                            ) : null}
                          </div>
                          <span className="shrink-0 text-[10px] text-faint">
                            {timeAgo(event.ts)}
                          </span>
                        </div>
                      );
                    })}

                    {activeRun ? (
                      <div className="flex items-center gap-2 px-1 py-1.5 text-[11.5px] text-faint">
                        <Loader2 size={12} className="animate-spin" />
                        Checking agent updates…
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {busy || ((waitingForReply || explorationInFlight) && !activeRun) ? (
                  <ThinkingBubble />
                ) : null}
                {needsCredentials ? (
                  <form
                    onSubmit={saveCredentials}
                    className="rounded-xl border border-warn/30 bg-warn/5 px-4 py-3.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-warn/15 text-warn">
                        <KeyRound size={11} />
                      </span>
                      <span className="text-[12.5px] font-semibold">
                        Login credentials required
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-[1.5] text-ink-2">
                      {loginFields.identity === "email"
                        ? "The login form asks for an email and password."
                        : loginFields.identity === "username"
                          ? "The login form asks for a username and password."
                          : "The login form asks for an account and password."}{" "}
                      Credentials are stored encrypted and never sent to the model.
                    </p>
                    {loginFields.loginUrl ? (
                      <p className="mt-0.5 truncate font-mono text-[10.5px] text-faint">
                        {loginFields.loginUrl}
                      </p>
                    ) : null}
                    <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                      <TextInput
                        value={credIdentity}
                        onChange={(event) => setCredIdentity(event.target.value)}
                        type={loginFields.identity === "email" ? "email" : "text"}
                        autoComplete="username"
                        placeholder={
                          loginFields.identity === "email"
                            ? "Email"
                            : loginFields.identity === "username"
                              ? "Username"
                              : "Username or email"
                        }
                        disabled={credBusy}
                      />
                      <TextInput
                        value={credPassword}
                        onChange={(event) => setCredPassword(event.target.value)}
                        type="password"
                        autoComplete="current-password"
                        placeholder="Password"
                        disabled={credBusy}
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={
                          credBusy ||
                          !credIdentity.trim() ||
                          credPassword.length === 0
                        }
                      >
                        {credBusy ? "Saving…" : "Save & continue"}
                      </Button>
                    </div>
                    {credError ? (
                      <p className="mt-1.5 text-[11px] text-down">{credError}</p>
                    ) : null}
                  </form>
                ) : null}
                {finishedExecution ? (
                  <div className="rounded-xl border border-line bg-card px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center rounded-full",
                          counts.issues > 0
                            ? "bg-down/10 text-down"
                            : "bg-up/10 text-up",
                        )}
                      >
                        {counts.issues > 0 ? (
                          <Bug size={11} />
                        ) : (
                          <CheckCircle2 size={11} />
                        )}
                      </span>
                      <span className="text-[12.5px] font-semibold">
                        {counts.issues > 0
                          ? "Exploratory testing complete — issues found"
                          : "Exploratory testing complete"}
                      </span>
                      <span className="ml-auto font-mono text-[10.5px] text-faint">
                        {formatDuration(finishedExecution.durationMs ?? 0)}
                      </span>
                    </div>
                    <p className="mt-2 text-[12px] leading-[1.55] text-ink-2">
                      {counts.issues > 0
                        ? `Found ${counts.issues} case(s) with issues`
                        : "No issues found"}
                      {counts.verified > 0
                        ? `, ${counts.verified} verified`
                        : ""}
                      {counts.partial > 0
                        ? `, ${counts.partial} partially verified`
                        : ""}
                      {counts.blocked > 0
                        ? `, ${counts.blocked} blocked`
                        : ""}
                      {counts.notRun > 0
                        ? `, ${counts.notRun} not run`
                        : ""}
                      .
                    </p>
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      {(
                        [
                          { label: "Cases", value: counts.total },
                          { label: "Verified", value: counts.verified },
                          { label: "Issues", value: counts.issues },
                          { label: "Blocked", value: counts.blocked },
                        ] as const
                      ).map((item) => (
                        <div
                          key={item.label}
                          className="rounded-lg border border-line bg-soft/40 px-2.5 py-1.5"
                        >
                          <span className="block text-[10px] text-faint">
                            {item.label}
                          </span>
                          <span className="block text-[15px] font-semibold tabular-nums">
                            {item.value}
                          </span>
                        </div>
                      ))}
                    </div>
                    {defects.length > 0 ? (
                      <div className="mt-3 border-t border-line pt-2.5">
                        <span className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Bugs
                        </span>
                        <ul className="mt-1 flex flex-col gap-1">
                          {defects.slice(0, 6).map((defect) => (
                            <li
                              key={defect._id}
                              className="flex items-start gap-1.5 text-[11.5px] text-ink-2"
                            >
                              <span className="mt-[7px] size-1 shrink-0 rounded-full bg-down" />
                              <span className="min-w-0 flex-1 truncate">
                                {defect.title}
                              </span>
                              <span className="shrink-0 text-[10px] text-faint">
                                {defect.severity}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>

        <form
          onSubmit={sendMessage}
          className="shrink-0 border-t border-line bg-card px-5 py-4"
        >
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="mx-auto w-full max-w-[780px] rounded-xl border border-line-strong bg-card p-2 transition-[border-color,box-shadow] focus-within:border-brand focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_14%,transparent)]">
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={2}
              disabled={busy || waitingForReply}
              placeholder={
                !testId
                  ? "Ask anything, or paste the app URL to start…"
                  : test && !test.url
                    ? "Paste the app URL to start testing…"
                    : approvedGoals.length === 0
                      ? "Describe what to test — the agent plans and runs immediately…"
                      : "Message the QA agent to steer it…"
              }
              aria-label="Message"
              className="block max-h-[160px] min-h-12 w-full resize-none border-0 bg-transparent px-2 pt-1.5 pb-1 font-[inherit] text-[13px] leading-[1.55] text-ink outline-none placeholder:text-faint"
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey) return;
                if (event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
            />
            <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
              <ComposerModelPicker
                providerId={providerId}
                providers={providerOptions}
                model={activeModel}
                agent={activeAgent}
                detected={runner?.clis ?? null}
                runnerOnline={
                  runner ? Date.now() - runner.lastSeen < 30_000 : false
                }
                onDetectModels={runCustomDetection}
                disabled={!settings}
                onChange={(patch) => {
                  if (patch.model) {
                    void applyModel(patch.model);
                    return;
                  }
                  const next: {
                    defaultProvider?: string;
                    codexModel?: string;
                    opencodeModel?: string;
                    opencodeAgent?: string;
                  } = {
                    ...(patch.defaultProvider
                      ? { defaultProvider: patch.defaultProvider }
                      : {}),
                    ...(patch.opencodeAgent
                      ? { opencodeAgent: patch.opencodeAgent }
                      : {}),
                  };
                  if (patch.defaultProvider) {
                    const target = providerOptions.find(
                      (item) => item.id === patch.defaultProvider,
                    );
                    const cli = runner?.clis?.find(
                      (item) => item.id === target?.kind,
                    );
                    const detected = cli?.models?.[0]?.id;
                    if (detected && target?.kind === "codex") {
                      if (!settings?.codexModel) next.codexModel = detected;
                    } else if (detected && target?.kind === "opencode") {
                      if (!settings?.opencodeModel)
                        next.opencodeModel = detected;
                    }
                  }
                  void updateAgentSettings(next);
                }}
                onManage={openSettings}
              />
              <span className="hidden text-[10.5px] text-faint sm:inline">
                {activeRun
                  ? `${working} agent(s) working`
                  : "↵ to send · ⇧↵ for a new line"}
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                {approvedGoals.length > 0 && !activeRun ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void runNow()}
                    disabled={busy}
                  >
                    {busy ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    Run {approvedGoals.length}
                  </Button>
                ) : null}
                {activeRun ? (
                  <button
                    type="button"
                    onClick={() => void stopRun()}
                    disabled={busy}
                    title="Stop the agent"
                    aria-label="Stop the agent"
                    className="grid size-8 cursor-pointer place-items-center rounded-md border-0 bg-live text-[#0b0b0d] disabled:opacity-50"
                  >
                    <Square size={12} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={
                      busy || waitingForReply || message.trim().length === 0
                    }
                    title="Send message"
                    aria-label="Send message"
                    className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-brand text-on-brand disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </section>

      {showInspector ? (
        <aside
          id="inspector-panel"
          style={{ width: `${inspectorWidth}px` }}
          className={cn(
            "relative hidden shrink-0 flex-col border-l border-line bg-side lg:flex",
            resizingInspector && "select-none",
          )}
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize inspector"
            aria-controls="inspector-panel"
            aria-valuemin={INSPECTOR_MIN_WIDTH}
            aria-valuemax={inspectorMaxWidth()}
            aria-valuenow={inspectorWidth}
            title="Drag to resize the inspector"
            tabIndex={0}
            onPointerDown={startInspectorResize}
            onKeyDown={resizeInspectorWithKeyboard}
            className={cn(
              "absolute inset-y-0 left-0 z-10 w-2 -translate-x-1 cursor-col-resize touch-none outline-none",
              "hover:bg-brand/30 focus-visible:bg-brand/40",
              resizingInspector && "bg-brand/50",
            )}
          />
          <div className="flex h-[58px] shrink-0 items-center gap-0.5 border-b border-line px-2.5">
            {(
              [
                { id: "agents", label: "Agents", icon: Sparkles, count: total },
                {
                  id: "cases",
                  label: "Test cases",
                  icon: ClipboardList,
                  count: boardGoals.length,
                },
                { id: "bugs", label: "Bugs", icon: Bug, count: defects.length },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium whitespace-nowrap",
                    tab === item.id
                      ? "border-line bg-card text-ink"
                      : "border-transparent text-ink-2 hover:bg-soft",
                  )}
                >
                  <Icon size={13} className="text-faint" />
                  {item.label}
                  <span className="font-mono text-[10px] text-faint">
                    {item.count}
                  </span>
                </button>
              );
            })}
            <div className="ml-auto flex items-center gap-0.5">
              <button
                type="button"
                onClick={() =>
                  setInspectorWidth(
                    clampInspectorWidth(
                      inspectorWidth >= INSPECTOR_WIDE_WIDTH
                        ? INSPECTOR_DEFAULT_WIDTH
                        : INSPECTOR_WIDE_WIDTH,
                    ),
                  )
                }
                title={
                  inspectorWidth >= INSPECTOR_WIDE_WIDTH
                    ? "Narrow inspector"
                    : "Widen inspector"
                }
                aria-label={
                  inspectorWidth >= INSPECTOR_WIDE_WIDTH
                    ? "Narrow inspector"
                    : "Widen inspector"
                }
                className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
              >
                <Maximize2 size={12} />
              </button>
              <button
                type="button"
                onClick={() => setShowInspector(false)}
                title="Collapse inspector"
                aria-label="Collapse inspector"
                className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
              >
                <PanelRight size={13} />
              </button>
            </div>
          </div>

          {tab === "agents" ? (
            detailAgent ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-2">
                  <button
                    type="button"
                    onClick={() => setDetailAgentId(null)}
                    title="Back to all agents"
                    aria-label="Back to all agents"
                    className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span
                    className={cn(
                      "inline-flex h-5 items-center gap-1 rounded border px-1.5 text-[10.5px] font-medium",
                      detailPassed
                        ? "border-up/30 text-up"
                        : detailFailed
                          ? "border-down/30 text-down"
                          : "border-line text-ink-2",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        detailPassed
                          ? "bg-up"
                          : detailFailed
                            ? "bg-down"
                            : "bg-faint",
                      )}
                    />
                    {detailPassed
                      ? "Passed"
                      : detailFailed
                        ? "Failed"
                        : verdictText(detailVerdict)}
                  </span>
                  <div className="ml-auto flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const previous = agentEntries[detailIndex - 1];
                        if (previous) setDetailAgentId(previous.goal._id);
                      }}
                      disabled={detailIndex <= 0}
                      title="Previous agent"
                      aria-label="Previous agent"
                      className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft size={12} />
                    </button>
                    <span className="font-mono text-[10.5px] tabular-nums text-faint">
                      {detailIndex + 1} of {agentEntries.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = agentEntries[detailIndex + 1];
                        if (next) setDetailAgentId(next.goal._id);
                      }}
                      disabled={detailIndex >= agentEntries.length - 1}
                      title="Next agent"
                      aria-label="Next agent"
                      className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronRight size={12} />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailAgentId(null);
                      setShowInspector(false);
                    }}
                    title="Close agent detail"
                    aria-label="Close agent detail"
                    className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-faint hover:bg-soft hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="flex flex-col gap-5 p-4">
                    <header className="flex flex-col gap-1">
                      <span className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                        {agentName(detailAgent.goal)}
                      </span>
                      <h2 className="text-[16px] leading-[1.35] font-semibold text-ink">
                        {detailAgent.goal.title}
                      </h2>
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-faint">
                        <span>
                          {detailAgent.result?.durationMs
                            ? formatDuration(detailAgent.result.durationMs)
                            : detailAgent.state === "working"
                              ? "running"
                              : "not run"}
                        </span>
                        <span>·</span>
                        <span>{detailSteps.length} step(s)</span>
                        <span>·</span>
                        <span>
                          {detailAgent.result?.assertions.length ?? 0}{" "}
                          assertion(s)
                        </span>
                      </p>
                    </header>

                    <LiveBrowser
                      executionId={executionId}
                      goalId={detailAgent.goal._id}
                      active={detailAgent.state === "working"}
                    />

                    <section className="flex flex-col gap-1.5">
                      <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                        Summary
                      </h3>
                      <p className="text-[12.5px] leading-[1.6] text-ink-2">
                        {detailAgent.result?.reasoning?.trim() ||
                          (detailAgent.state === "working"
                            ? "This agent is still working."
                            : detailAgent.goal.description) ||
                          "No summary recorded for this agent."}
                      </p>
                    </section>

                    {(detailAgent.result?.verification.length ?? 0) > 0 ? (
                      <section className="flex flex-col gap-1.5">
                        <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Checks
                        </h3>
                        <div className="flex flex-col divide-y divide-line/70 overflow-hidden rounded-lg border border-line bg-card">
                          {detailAgent.result?.verification.map(
                            (item, index) => (
                              <div
                                key={`${detailAgent.goal._id}-check-${index}`}
                                className="flex items-start gap-2 px-2.5 py-2"
                              >
                                <span
                                  className={cn(
                                    "mt-[3px] grid size-3.5 shrink-0 place-items-center rounded-full",
                                    item.met
                                      ? "bg-up/15 text-up"
                                      : "bg-down/10 text-down",
                                  )}
                                >
                                  {item.met ? (
                                    <CheckCircle2 size={10} />
                                  ) : (
                                    <X size={10} />
                                  )}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11.5px] leading-[1.5] break-words text-ink-2">
                                    {item.requirement}
                                  </p>
                                  {item.detail ? (
                                    <p className="mt-0.5 text-[10.5px] leading-[1.45] text-faint">
                                      {item.detail}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            ),
                          )}
                        </div>
                      </section>
                    ) : null}

                    {detailDefects.length > 0 ? (
                      <section className="flex flex-col gap-1.5">
                        <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Bugs found
                        </h3>
                        <div className="flex flex-col gap-1.5">
                          {detailDefects.map((item) => (
                            <div
                              key={item._id}
                              className="rounded-lg border border-line bg-card px-2.5 py-2"
                            >
                              <p className="text-[12px] font-medium text-ink">
                                {item.title}
                              </p>
                              <p className="mt-0.5 font-mono text-[10px] text-faint">
                                {item.code} · {item.severity} · {item.status}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>
                    ) : null}

                    {detailEvidence.length > 0 ? (
                      <section className="flex flex-col gap-1.5">
                        <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Evidence
                        </h3>
                        {detailVideos.map((item) => {
                          const url = artifactUrl(item.path);
                          return url ? (
                            <figure key={item.path} className="m-0">
                              <video
                                controls
                                preload="metadata"
                                src={url}
                                className="w-full rounded-lg border border-line bg-black"
                              />
                              <figcaption className="mt-1 truncate text-[10px] text-faint">
                                {item.label}
                              </figcaption>
                            </figure>
                          ) : null;
                        })}
                        {detailShots.length > 0 ? (
                          <div className="grid grid-cols-2 gap-2">
                            {detailShots.map((item) => {
                              const url = artifactUrl(item.path);
                              return url ? (
                                <a
                                  key={item.path}
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="group block overflow-hidden rounded-lg border border-line bg-soft"
                                >
                                  <img
                                    src={url}
                                    alt={item.label}
                                    className="aspect-video w-full object-cover"
                                  />
                                  <span className="block truncate px-1.5 py-1 text-[10px] text-faint group-hover:text-ink">
                                    {item.label}
                                  </span>
                                </a>
                              ) : null;
                            })}
                          </div>
                        ) : null}
                      </section>
                    ) : null}

                    <section className="flex flex-col gap-1.5">
                      <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                        Expected vs actual
                      </h3>
                      <div className="rounded-lg border border-line bg-card px-2.5 py-2">
                        <p className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Expected
                        </p>
                        <p className="mt-0.5 text-[11.5px] leading-[1.55] text-ink-2">
                          {detailAgent.goal.expectedOutcome}
                        </p>
                        <p className="mt-2.5 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Actual
                        </p>
                        <p className="mt-0.5 text-[11.5px] leading-[1.55] text-ink-2">
                          {detailAgent.result?.actualOutcome ??
                            "Not run yet."}
                        </p>
                      </div>
                    </section>

                    {detailSteps.length > 0 ? (
                      <section className="flex flex-col gap-1.5">
                        <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
                          Browser steps ({detailSteps.length})
                        </h3>
                        <div className="flex flex-col">
                          {detailSteps.map((item) => (
                            <div
                              key={item._id}
                              className="flex items-start gap-2 border-t border-line/60 py-1.5 first:border-t-0"
                            >
                              <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-line-strong" />
                              <div className="min-w-0 flex-1">
                                <p className="text-[11.5px] leading-[1.45] break-words text-ink-2">
                                  {stepTitle(item.action, item.target, item.phase)}
                                </p>
                                <p className="truncate text-[10.5px] text-faint">
                                  {item.phase}
                                  {item.result ? ` · ${item.result}` : ""}
                                </p>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] text-faint">
                                {timeAgo(item.ts)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-col gap-1.5 border-b border-line px-3 py-2.5">
                <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-card px-2 text-faint focus-within:border-line-strong">
                  <Search size={13} className="shrink-0" />
                  <input
                    value={agentQuery}
                    onChange={(event) => setAgentQuery(event.target.value)}
                    placeholder="Search agents…"
                    aria-label="Search agents"
                    className="min-w-0 flex-1 border-0 bg-transparent font-[inherit] text-[12px] text-ink outline-none placeholder:text-faint"
                  />
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={agentKind}
                    onChange={(event) => setAgentKind(event.target.value)}
                    className={cn(smallSelectClassName, "min-w-0 flex-1")}
                    aria-label="Filter agent kind"
                  >
                    <option value="all">Kind: all types</option>
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                  <select
                    value={agentPhase}
                    onChange={(event) => setAgentPhase(event.target.value)}
                    className={cn(smallSelectClassName, "min-w-0 flex-1")}
                    aria-label="Filter agent phase"
                  >
                    <option value="all">Phase: all ({total})</option>
                    <option value="working">Working ({working})</option>
                    <option value="ready">Ready ({groups.ready.length})</option>
                    <option value="done">Done ({done})</option>
                  </select>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {executionId ? (
                  <LiveBrowser
                    executionId={executionId}
                    active={Boolean(activeRun)}
                    className="mb-2 rounded-lg border border-line bg-card p-2.5"
                  />
                ) : null}
                {agentItems.length === 0 ? (
                  <p className="px-2 py-3 text-[11.5px] text-faint">
                    No agents match this filter.
                  </p>
                ) : (
                  <div className="flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
                    {agentItems.map(({ goal, result, state, step }) => {
                      const duration =
                        state === "working"
                          ? result?.startedAt
                            ? Date.now() - result.startedAt
                            : null
                          : (result?.durationMs ?? null);
                      const summary =
                        state === "done"
                          ? result?.reasoning?.trim() ||
                            verdictText(result?.verdict)
                          : state === "working"
                            ? step
                              ? stepTitle(step.action, step.target, step.phase)
                              : "Running browser steps"
                            : goal.description?.trim() || "Waiting to run";
                      return (
                        <button
                          key={goal._id}
                          type="button"
                          onClick={() => setDetailAgentId(goal._id)}
                          className="flex w-full min-w-0 cursor-pointer items-start gap-2 border-0 bg-transparent px-3 py-2 text-left font-[inherit] hover:bg-soft/50"
                        >
                          <span
                            className="flex h-5 shrink-0 items-center"
                            title={
                              state === "working"
                                ? "Working"
                                : state === "done"
                                  ? "Finished"
                                  : "Idle"
                            }
                          >
                            {state === "working" ? (
                              <Loader2
                                size={15}
                                className="animate-spin text-brand"
                              />
                            ) : state === "done" ? (
                              <CheckCircle2
                                size={15}
                                className={cn(
                                  result?.verdict === "bugs_found"
                                    ? "text-down"
                                    : result?.verdict === "fully_verified"
                                      ? "text-up"
                                      : "text-faint",
                                )}
                              />
                            ) : (
                              <CirclePause size={15} className="text-faint" />
                            )}
                          </span>
                          <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="flex w-full items-start gap-2">
                              <span className="line-clamp-2 min-w-0 flex-1 text-[12.5px] font-medium break-words text-ink">
                                {goal.title}
                              </span>
                            </span>
                            <span className="line-clamp-2 text-[11.5px] leading-[1.5] break-words text-faint">
                              {summary}
                            </span>
                          </span>
                          <span className="flex h-5 shrink-0 items-center">
                            <span className="font-mono text-[10.5px] whitespace-nowrap text-faint">
                              {duration
                                ? formatDuration(duration)
                                : state === "working"
                                  ? "running"
                                  : "—"}
                            </span>
                          </span>
                          <ChevronRight
                            size={12}
                            className="mt-1 shrink-0 text-faint"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            )
          ) : null}

          {tab === "cases" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="border-b border-line px-3 py-2.5">
                <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-card px-2 text-faint focus-within:border-line-strong">
                  <Search size={13} className="shrink-0" />
                  <input
                    value={caseQuery}
                    onChange={(event) => setCaseQuery(event.target.value)}
                    placeholder="Search test cases…"
                    aria-label="Search test cases"
                    className="min-w-0 flex-1 border-0 bg-transparent font-[inherit] text-[12px] text-ink outline-none placeholder:text-faint"
                  />
                </label>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {filteredCases.length === 0 ? (
                  <p className="px-2 py-3 text-[11.5px] text-faint">
                    No test cases match.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {filteredCases.map(({ goal, result }, index) => {
                      const verdict = result?.verdict ?? null;
                      const label = result ? verdictText(verdict) : goal.status;
                      const tone = result
                        ? verdict === "fully_verified"
                          ? "border-up/25 bg-up/10 text-up"
                          : verdict === "bugs_found"
                            ? "border-down/25 bg-down/10 text-down"
                            : verdict === "partially_verified"
                              ? "border-warn/30 bg-warn/10 text-warn"
                              : verdict === "blocked"
                                ? "border-warn/30 bg-warn/10 text-warn"
                                : "border-line bg-soft text-faint"
                        : goal.status === "approved"
                          ? "border-up/25 bg-up/10 text-up"
                          : "border-warn/30 bg-warn/10 text-warn";
                      return (
                        <div
                          key={goal._id}
                          className="rounded-xl border border-line bg-card px-3 py-2.5"
                        >
                          <div className="flex items-start gap-2">
                            <span className="mt-px shrink-0 font-mono text-[10px] text-faint">
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <p className="min-w-0 flex-1 text-[12px] leading-[1.4] text-ink">
                              {goal.title}
                            </p>
                            <span
                              className={cn(
                                "inline-flex h-[20px] shrink-0 items-center rounded-full border px-2 text-[10.5px] font-medium whitespace-nowrap",
                                tone,
                              )}
                            >
                              {label}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-[10.5px] text-faint">
                            {goal.category.replace(/_/g, " ")} ·{" "}
                            {goal.priority} priority ·{" "}
                            {goal.verification.length} check(s)
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {tab === "bugs" ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="border-b border-line px-3 py-2.5">
                <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-card px-2 text-faint focus-within:border-line-strong">
                  <Search size={13} className="shrink-0" />
                  <input
                    value={bugQuery}
                    onChange={(event) => setBugQuery(event.target.value)}
                    placeholder="Search bugs…"
                    aria-label="Search bugs"
                    className="min-w-0 flex-1 border-0 bg-transparent font-[inherit] text-[12px] text-ink outline-none placeholder:text-faint"
                  />
                </label>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {filteredDefects.length === 0 ? (
                  <p className="px-2 py-3 text-[11.5px] text-faint">
                    No bugs recorded for this run.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {filteredDefects.map((item) => (
                      <div
                        key={item._id}
                        className="rounded-xl border border-line bg-card px-3 py-2.5"
                      >
                        <div className="flex items-start gap-2">
                          <Bug
                            size={13}
                            className="mt-0.5 shrink-0 text-down"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] font-medium text-ink">
                              {item.title}
                            </p>
                            <p className="mt-0.5 truncate text-[10.5px] text-faint">
                              {item.code} · {item.severity} ·{" "}
                              {timeAgo(item.createdAt)}
                            </p>
                          </div>
                          <StatusPill status={item.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
