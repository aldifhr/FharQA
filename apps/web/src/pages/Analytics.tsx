import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
  cardHeadClassName,
  loadingClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  thClassName,
} from "../components/ui";
import { formatDuration, formatNumber, plural, timeAgo } from "../lib/format";
import { cn } from "../lib/utils";
import { useUiStore } from "../stores/ui";

type AnalyticsData = NonNullable<
  FunctionReturnType<typeof api.analytics.summary>
>;
type TrendPoint = AnalyticsData["trend"][number];

const RANGES = [7, 30, 90] as const;

const VERDICT_LABELS: Record<string, string> = {
  fully_verified: "Fully verified",
  partially_verified: "Partially verified",
  bugs_found: "Bugs found",
  blocked: "Blocked",
  cannot_verify: "Cannot verify",
  not_run: "Not run",
};

function shortDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function TrendChart({ points }: { points: TrendPoint[] }) {
  const width = 760;
  const height = 220;
  const paddingX = 20;
  const paddingTop = 14;
  const paddingBottom = 26;
  const chartHeight = height - paddingTop - paddingBottom;
  const max = Math.max(
    1,
    ...points.map((point) => point.passed + point.failed),
  );
  const step = (width - paddingX * 2) / Math.max(points.length, 1);
  const barWidth = Math.max(2, Math.min(18, step * 0.62));
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));

  return (
    <div className="flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Daily passed and failed test results"
      >
        {[0, 0.5, 1].map((fraction) => {
          const y = paddingTop + chartHeight * fraction;
          return (
            <line
              key={fraction}
              x1={paddingX}
              x2={width - paddingX}
              y1={y}
              y2={y}
              style={{ stroke: "var(--line)" }}
              strokeWidth={1}
            />
          );
        })}
        {points.map((point, index) => {
          const total = point.passed + point.failed;
          const fullHeight = (total / max) * chartHeight;
          const passedHeight = total > 0 ? (point.passed / total) * fullHeight : 0;
          const failedHeight = total > 0 ? (point.failed / total) * fullHeight : 0;
          const x = paddingX + index * step + (step - barWidth) / 2;
          const baseline = paddingTop + chartHeight;
          return (
            <g key={point.date}>
              {passedHeight > 0 ? (
                <rect
                  x={x}
                  y={baseline - passedHeight}
                  width={barWidth}
                  height={passedHeight}
                  rx={1.5}
                  style={{ fill: "var(--up)" }}
                >
                  <title>
                    {shortDate(point.date)}: {point.passed} passed
                  </title>
                </rect>
              ) : null}
              {failedHeight > 0 ? (
                <rect
                  x={x}
                  y={baseline - passedHeight - failedHeight}
                  width={barWidth}
                  height={failedHeight}
                  rx={1.5}
                  style={{ fill: "var(--down)" }}
                >
                  <title>
                    {shortDate(point.date)}: {point.failed} failed
                  </title>
                </rect>
              ) : null}
            </g>
          );
        })}
        {points.map((point, index) => {
          const show = index === 0 || index === points.length - 1 || index % labelEvery === 0;
          if (!show) return null;
          return (
            <text
              key={`label-${point.date}`}
              x={paddingX + index * step + step / 2}
              y={height - 8}
              textAnchor="middle"
              fontSize={10}
              style={{ fill: "var(--muted)" }}
            >
              {shortDate(point.date)}
            </text>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-faint">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[3px] bg-up" /> passed
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[3px] bg-down" /> failed
        </span>
        <span className="ml-auto">peak {max} case result(s) in a day</span>
      </div>
    </div>
  );
}

function Breakdown({
  items,
}: {
  items: Array<{
    label: string;
    value: number;
    tone: "up" | "down" | "warn" | "brand" | "muted";
  }>;
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const tones = {
    up: "bg-up",
    down: "bg-down",
    warn: "bg-warn",
    brand: "bg-brand",
    muted: "bg-line-strong",
  } as const;

  if (total === 0) {
    return <p className="text-[12.5px] text-faint">No data in this range.</p>;
  }

  return (
    <div className="flex flex-col gap-2.5">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-3 text-[12px]">
            <span className="text-ink-2">{item.label}</span>
            <span className="tabular-nums text-faint">
              {formatNumber(item.value)} ·{" "}
              {total > 0 ? Math.round((item.value / total) * 100) : 0}%
            </span>
          </div>
          <div className="h-[6px] overflow-hidden rounded-full bg-soft">
            <div
              className={cn("h-full rounded-[inherit]", tones[item.tone])}
              style={{ width: `${total > 0 ? (item.value / total) * 100 : 0}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function RangeToggle({
  value,
  onChange,
}: {
  value: number;
  onChange: (days: number) => void;
}) {
  return (
    <div
      className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-card p-0.5"
      role="group"
      aria-label="Date range"
    >
      {RANGES.map((days) => (
        <button
          key={days}
          type="button"
          onClick={() => onChange(days)}
          aria-pressed={value === days}
          className={cn(
            "cursor-pointer rounded-[6px] border-0 px-2.5 py-1 text-[12px] font-medium text-faint transition-colors hover:text-ink",
            value === days && "bg-soft text-ink",
          )}
        >
          {days}d
        </button>
      ))}
    </div>
  );
}

export function Analytics() {
  const { selectedProjectId, openProjectModal } = useUiStore();
  const [days, setDays] = useState(30);
  const data = useQuery(
    api.analytics.summary,
    selectedProjectId ? { projectId: selectedProjectId, days } : "skip",
  );

  if (!selectedProjectId) {
    return (
      <div data-testid="page-analytics" className="mx-auto w-full max-w-[1180px] px-8 pt-7">
        <EmptyState
          title="No project selected"
          action={
            <Button variant="primary" onClick={openProjectModal}>
              Create a project
            </Button>
          }
        >
          Analytics are grouped by project. Pick or create one from the sidebar.
        </EmptyState>
      </div>
    );
  }

  if (data === undefined) {
    return (
      <div data-testid="page-analytics" className="mx-auto w-full max-w-[1180px] px-8 pt-7">
        <p className={loadingClassName}>Loading analytics…</p>
      </div>
    );
  }

  const { kpis } = data;
  const bugRuns =
    data.verdicts.find((item) => item.verdict === "bugs_found")?.count ?? 0;
  const hasOutcomes = data.trend.some(
    (point) => point.passed + point.failed > 0,
  );

  return (
    <div
      data-testid="page-analytics"
      className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-8 pt-7 pb-[72px] max-lg:px-4 max-lg:pt-[18px] max-lg:pb-14 max-[480px]:px-3 max-[480px]:pt-3.5 max-[480px]:pb-12"
    >
      <PageHeader
        title="Analytics"
        subtitle={`${data.project.name} · quality trends across website runs and QA agent executions.`}
        actions={<RangeToggle value={days} onChange={setDays} />}
      />

      <div className="mb-3.5 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-[var(--shadow-card)] lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Runs"
          value={formatNumber(kpis.totalRuns)}
          hint={`${formatNumber(kpis.webRuns)} web · ${formatNumber(kpis.qaExecutions)} QA`}
        />
        <StatCard
          label="Pass rate"
          value={kpis.passRate === null ? "—" : `${kpis.passRate}%`}
          hint={`${plural(kpis.casesExecuted, "case result")} in range`}
          tone={
            kpis.passRate !== null && kpis.passRate < 80 ? "danger" : undefined
          }
        />
        <StatCard
          label="Open defects"
          value={formatNumber(kpis.openDefects)}
          hint={`${formatNumber(kpis.confirmedDefects)} confirmed`}
          tone={kpis.openDefects > 0 ? "danger" : undefined}
        />
        <StatCard
          label="QA bugs found"
          value={formatNumber(bugRuns)}
          hint={`${plural(kpis.qaExecutions, "execution")} analyzed`}
          tone={bugRuns > 0 ? "danger" : undefined}
        />
        <StatCard
          label="Flaky sessions"
          value={formatNumber(kpis.flakySessions)}
          hint="inconsistent pass rate across runs"
          tone={kpis.flakySessions > 0 ? "danger" : undefined}
        />
        <StatCard
          label="Avg run time"
          value={
            kpis.averageRunMs === null
              ? "—"
              : formatDuration(kpis.averageRunMs)
          }
          hint={`${plural(kpis.sessions, "active session")}`}
        />
      </div>

      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">Daily outcomes</h2>
            <p className="mt-0.5 text-[12px] text-faint">
              Passed and failed case results from completed website runs.
            </p>
          </div>
          <span className="text-[11.5px] text-faint">
            last {data.rangeDays} days
          </span>
        </div>
        <TrendChart points={data.trend} />
        {hasOutcomes ? null : (
          <p className="mt-2 text-[12.5px] text-faint">
            No completed website runs in this range. QA executions are counted
            in the verdicts card below.
          </p>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        <Card>
          <div className={cardHeadClassName}>
            <h2 className="text-[15px] font-semibold">Defects by severity</h2>
            <span className="text-[11.5px] text-faint">
              {plural(kpis.openDefects, "open defect")}
            </span>
          </div>
          <Breakdown
            items={data.defectsBySeverity.map((item) => ({
              label: item.severity,
              value: item.count,
              tone:
                item.severity === "critical" || item.severity === "high"
                  ? "down"
                  : item.severity === "medium"
                    ? "warn"
                    : "muted",
            }))}
          />
        </Card>

        <Card>
          <div className={cardHeadClassName}>
            <h2 className="text-[15px] font-semibold">Web case outcomes</h2>
            <span className="text-[11.5px] text-faint">
              {plural(kpis.casesExecuted, "result")}
            </span>
          </div>
          <Breakdown
            items={[
              { label: "Passed", value: data.outcomes.passed, tone: "up" },
              { label: "Failed", value: data.outcomes.failed, tone: "down" },
              { label: "Blocked", value: data.outcomes.blocked, tone: "warn" },
              { label: "Skipped", value: data.outcomes.skipped, tone: "muted" },
              {
                label: "Needs review",
                value: data.outcomes.needsReview,
                tone: "brand",
              },
            ]}
          />
        </Card>

        <Card>
          <div className={cardHeadClassName}>
            <h2 className="text-[15px] font-semibold">QA verdicts</h2>
            <span className="text-[11.5px] text-faint">
              {plural(kpis.qaExecutions, "execution")}
            </span>
          </div>
          <Breakdown
            items={data.verdicts.map((item) => ({
              label: VERDICT_LABELS[item.verdict] ?? item.verdict,
              value: item.count,
              tone:
                item.verdict === "bugs_found"
                  ? "down"
                  : item.verdict === "fully_verified"
                    ? "up"
                    : item.verdict === "partially_verified"
                      ? "warn"
                      : "muted",
            }))}
          />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
        <Card className="p-0">
          <div className={cardHeadClassName + " px-[18px] pt-[18px]"}>
            <div>
              <h2 className="text-[15px] font-semibold">Flaky sessions</h2>
              <p className="mt-0.5 text-[12px] text-faint">
                Sessions whose last 3–10 completed runs disagree.
              </p>
            </div>
          </div>
          {data.flakySessions.length === 0 ? (
            <div className="px-[18px] pb-[18px]">
              <p className="text-[12.5px] text-faint">
                No flaky sessions in this range.
              </p>
            </div>
          ) : (
            <div className={tableWrapClassName}>
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={thClassName}>Session</th>
                    <th className={thClassName}>Pass rate</th>
                    <th className={thClassName}>Flaky score</th>
                    <th className={thClassName}>Runs</th>
                    <th className={thClassName}>Last run</th>
                  </tr>
                </thead>
                <tbody>
                  {data.flakySessions.map((session) => (
                    <tr key={session.testId}>
                      <td className={tdClassName}>
                        <Link
                          to="/session/$testId"
                          params={{ testId: session.testId }}
                          className="font-medium"
                        >
                          {session.name}
                        </Link>
                      </td>
                      <td className={tdClassName}>{session.passRate}%</td>
                      <td className={tdClassName}>
                        <span className="inline-flex items-center gap-2">
                          <span className="h-[5px] w-16 overflow-hidden rounded-full bg-soft">
                            <span
                              className="block h-full rounded-[inherit] bg-down"
                              style={{ width: `${session.flakyScore * 100}%` }}
                            />
                          </span>
                          {session.flakyScore.toFixed(2)}
                        </span>
                      </td>
                      <td className={tdClassName}>{session.runs}</td>
                      <td className={tdClassName}>
                        {timeAgo(session.lastRunAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="p-0">
          <div className={cardHeadClassName + " px-[18px] pt-[18px]"}>
            <div>
              <h2 className="text-[15px] font-semibold">Slowest sessions</h2>
              <p className="mt-0.5 text-[12px] text-faint">
                Average duration of completed website runs.
              </p>
            </div>
          </div>
          {data.slowestSessions.length === 0 ? (
            <div className="px-[18px] pb-[18px]">
              <p className="text-[12.5px] text-faint">
                No completed runs in this range.
              </p>
            </div>
          ) : (
            <div className={tableWrapClassName}>
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={thClassName}>Session</th>
                    <th className={thClassName}>Avg duration</th>
                    <th className={thClassName}>Runs</th>
                  </tr>
                </thead>
                <tbody>
                  {data.slowestSessions.map((session) => (
                    <tr key={session.testId}>
                      <td className={tdClassName}>
                        <Link
                          to="/session/$testId"
                          params={{ testId: session.testId }}
                          className="font-medium"
                        >
                          {session.name}
                        </Link>
                      </td>
                      <td className={tdClassName}>
                        {formatDuration(session.averageMs)}
                      </td>
                      <td className={tdClassName}>{session.runs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card className="p-0">
        <div className={cardHeadClassName + " px-[18px] pt-[18px]"}>
          <div>
            <h2 className="text-[15px] font-semibold">Recent activity</h2>
            <p className="mt-0.5 text-[12px] text-faint">
              Latest website runs and QA executions in this range.
            </p>
          </div>
        </div>
        {data.recent.length === 0 ? (
          <div className="px-[18px] pb-[18px]">
            <p className="text-[12.5px] text-faint">No runs yet.</p>
          </div>
        ) : (
          <div className="flex flex-col px-[18px] pb-[10px]">
            {data.recent.map((item) => (
              <Link
                key={`${item.kind}-${item.id}`}
                to="/session/$testId"
                params={{ testId: item.testId }}
                className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-line py-1.5 text-ink first:border-t-0 hover:rounded-lg hover:bg-soft hover:no-underline max-[700px]:grid-cols-[minmax(0,1fr)_auto]"
              >
                <span className="flex min-w-0 flex-col gap-px">
                  <strong className="truncate text-[13px] font-[550]">
                    {item.name}
                  </strong>
                  <span className="text-[11px] text-faint">
                    {item.kind === "web" ? "Website run" : "QA execution"}
                    {item.durationMs !== null
                      ? ` · ${formatDuration(item.durationMs)}`
                      : ""}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <StatusPill status={item.status} />
                  {item.verdict ? (
                    <span className="text-[11.5px] text-faint">
                      {VERDICT_LABELS[item.verdict] ?? item.verdict}
                    </span>
                  ) : item.passRate !== null ? (
                    <span className="text-[11.5px] text-faint">
                      {item.passRate}% passed
                    </span>
                  ) : null}
                </span>
                <span className="w-[72px] text-right text-[11.5px] whitespace-nowrap text-faint max-[700px]:hidden">
                  {timeAgo(item.at)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <p className="text-[11.5px] text-faint">
        Pass rate excludes blocked, skipped and not-run results. Flaky sessions
        are detected from the last 3–10 completed website runs; QA executions do
        not affect flakiness.
      </p>
    </div>
  );
}
