import { useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  ProgressBar,
  StatusPill,
  cardHeadClassName,
  formGridClassName,
  loadingClassName,
  selectClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  textareaClassName,
  thClassName,
  TextInput,
  Field,
} from "../components/ui";
import { cn } from "../lib/utils";
import { artifactUrl, formatDate, formatDuration, timeAgo } from "../lib/format";
import { requireReviewer } from "./useReviewer";

type RunData = NonNullable<FunctionReturnType<typeof api.webRuns.getRun>>;
type WebResult = RunData["results"][number];
type WebDefect = Doc<"webDefects">;

const OVERRIDE_STATUSES = [
  "passed",
  "failed",
  "blocked",
  "needs_review",
  "skipped",
] as const;

export function ExecutionTab({
  testId,
  runId,
  data,
  reviewer,
  onSelectRun,
}: {
  testId: Id<"webTests">;
  runId: Id<"webRuns"> | null;
  data: RunData | null;
  reviewer: string;
  onSelectRun: (runId: Id<"webRuns">) => void;
}) {
  const startRun = useMutation(api.webRuns.startRun);
  const cancelRun = useMutation(api.webRuns.cancelRun);
  const retryFailed = useMutation(api.webRuns.retryFailed);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = data?.run;
  const active = run?.status === "queued" || run?.status === "running";

  async function act(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    await act(async () => {
      const id = (await startRun({
        testId,
        requestedBy: reviewer.trim() || undefined,
      })) as Id<"webRuns">;
      onSelectRun(id);
    });
  }

  async function retry() {
    if (!runId) return;
    await act(async () => {
      const id = (await retryFailed({
        runId,
        requestedBy: reviewer.trim() || undefined,
      })) as Id<"webRuns">;
      onSelectRun(id);
    });
  }

  return (
    <div className="flex flex-col gap-3.5">
      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">Browser execution</h2>
            <p className="mt-0.5 text-[12.5px] text-faint">
              The runner executes approved cases in Playwright. Results are only
              recorded from real browser actions and explicit verification.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="primary"
              disabled={busy || active}
              onClick={() => void start()}
            >
              {active ? "Run in progress…" : "Start run with approved cases"}
            </Button>
            {active ? (
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => runId && void act(() => cancelRun({ runId, actor: reviewer.trim() || "human" }))}
              >
                Stop execution
              </Button>
            ) : null}
            {run && !active ? (
              <Button disabled={busy} onClick={() => void retry()}>
                Retry failed
              </Button>
            ) : null}
          </div>
        </div>

        {error ? (
          <p className="mb-2 rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
            {error}
          </p>
        ) : null}

        {!data ? (
          <p className={loadingClassName}>
            No run selected. Start a run to execute the approved cases.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusPill status={data.run.status} />
              <span className="text-[12px] text-faint">
                requested {timeAgo(data.run.requestedAt)}
              </span>
              {data.run.durationMs ? (
                <span className="text-[12px] text-faint">
                  · {formatDuration(data.run.durationMs)}
                </span>
              ) : null}
              {data.run.requestedBy ? (
                <span className="text-[12px] text-faint">
                  · by {data.run.requestedBy}
                </span>
              ) : null}
              {data.run.retryOf ? (
                <span className="text-[12px] text-faint">· retry</span>
              ) : null}
            </div>
            <div className="mt-2.5 grid grid-cols-7 gap-2 max-[840px]:grid-cols-4 max-[520px]:grid-cols-2">
              {[
                ["Total", data.run.totals.total],
                ["Passed", data.run.totals.passed],
                ["Failed", data.run.totals.failed],
                ["Blocked", data.run.totals.blocked],
                ["Needs review", data.run.totals.needsReview],
                ["Skipped", data.run.totals.skipped],
                ["Not run", data.run.totals.notRun],
              ].map(([label, value]) => (
                <div
                  key={String(label)}
                  className="rounded-lg border border-line bg-soft px-2.5 py-1.5"
                >
                  <div className="text-[10.5px] uppercase tracking-[0.05em] text-faint">
                    {label}
                  </div>
                  <div className="text-[15px] font-semibold tabular-nums">
                    {value}
                  </div>
                </div>
              ))}
            </div>
            <ProgressBar
              value={data.run.totals.total - data.run.totals.notRun}
              total={data.run.totals.total}
              tone="accent"
            />
            {data.run.cancelRequested ? (
              <p className="mt-1.5 text-[12px] text-warn">
                Cancellation requested. The runner stops after the current
                browser step.
              </p>
            ) : null}
            {data.run.error ? (
              <p className="mt-1.5 rounded-lg border border-down/25 bg-down/5 px-2.5 py-1.5 text-[12px] text-down">
                {data.run.error}
              </p>
            ) : null}
          </>
        )}
      </Card>

      {data && data.results.length > 0 ? (
        <Card className="p-0">
          <div className={tableWrapClassName}>
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={thClassName}>Case</th>
                  <th className={thClassName}>Status</th>
                  <th className={thClassName}>Verified</th>
                  <th className={thClassName}>Duration</th>
                  <th className={thClassName}>Source</th>
                  <th className={thClassName}>Detail</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((result) => (
                  <ResultRow
                    key={result._id}
                    result={result}
                    defects={data.defects}
                    reviewer={reviewer}
                    runActive={active}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : data ? (
        <Card>
          <p className={loadingClassName}>
            This run has no cases. Approve at least one case before starting.
          </p>
        </Card>
      ) : null}

      {data && data.audits.length > 0 ? (
        <Card>
          <h2 className="mb-2 text-[15px] font-semibold">Audit trail</h2>
          <ul className="flex max-h-[220px] flex-col gap-1.5 overflow-y-auto text-[12px]">
            {data.audits.map((entry) => (
              <li key={entry._id} className="flex flex-wrap gap-2">
                <span className="font-mono text-[11px] text-faint">
                  {formatDate(entry.createdAt)}
                </span>
                <span className="font-medium">{entry.action}</span>
                <span className="text-faint">by {entry.actor}</span>
                {entry.fromStatus || entry.toStatus ? (
                  <span className="text-faint">
                    {entry.fromStatus ?? "—"} → {entry.toStatus ?? "—"}
                  </span>
                ) : null}
                {entry.note ? <span className="text-faint">· {entry.note}</span> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

function ResultRow({
  result,
  defects,
  reviewer,
  runActive,
}: {
  result: WebResult;
  defects: WebDefect[];
  reviewer: string;
  runActive: boolean;
}) {
  const overrideResult = useMutation(api.webRuns.overrideResult);
  const addComment = useMutation(api.webRuns.addComment);
  const markNeedsReview = useMutation(api.webRuns.markNeedsReview);
  const addEvidence = useMutation(api.webRuns.addEvidence);
  const createDefect = useMutation(api.webRuns.createDefect);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState("");
  const [evidencePath, setEvidencePath] = useState("");
  const [defectOpen, setDefectOpen] = useState(false);
  const [defectTitle, setDefectTitle] = useState(
    `${result.caseCode}: ${result.scenario}`,
  );
  const [defectDescription, setDefectDescription] = useState(
    result.actualResult ?? "",
  );
  const [defectSeverity, setDefectSeverity] = useState("medium");

  const linkedDefects = defects.filter((defect) => defect.resultId === result._id);

  async function act(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function override(status: string) {
    await act(() =>
      overrideResult({
        resultId: result._id,
        status: status as (typeof OVERRIDE_STATUSES)[number],
        actor: requireReviewer(reviewer),
      }),
    );
  }

  return (
    <>
      <tr>
        <td className={tdClassName}>
          <span className="mr-1.5 font-mono text-[11px] text-faint">
            {result.caseCode}
          </span>
          {result.scenario}
        </td>
        <td className={tdClassName}>
          <StatusPill status={result.status} />
        </td>
        <td className={tdClassName}>
          {result.verification
            ? result.verification.performed
              ? result.verification.passed
                ? "passed"
                : "failed"
              : "not performed"
            : "—"}
        </td>
        <td className={tdClassName}>
          {result.durationMs === undefined
            ? "—"
            : formatDuration(result.durationMs)}
        </td>
        <td className={tdClassName}>
          {result.source}
          {result.confirmedBy ? (
            <div className="text-[11px] text-faint">by {result.confirmedBy}</div>
          ) : null}
        </td>
        <td className={tdClassName + " text-right"}>
          <Button size="sm" onClick={() => setOpen((value) => !value)}>
            {open ? "Hide" : "Review"}
          </Button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td className={tdClassName} colSpan={6}>
            <div className="flex flex-col gap-3 py-1">
              {error ? (
                <p className="rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
                  {error}
                </p>
              ) : null}
              <div className={formGridClassName}>
                <div>
                  <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                    Expected
                  </div>
                  <p className="text-[12.5px]">{result.expectedResult}</p>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                    Actual
                  </div>
                  <p className="text-[12.5px]">
                    {result.actualResult || "No browser observation recorded."}
                  </p>
                </div>
              </div>

              {result.verification ? (
                <p
                  className={cn(
                    "rounded-lg border px-3 py-2 text-[12px]",
                    result.verification.passed
                      ? "border-up/25 bg-up/5"
                      : "border-warn/30 bg-warn/5",
                  )}
                >
                  Verification {result.verification.performed ? "performed" : "not performed"} ·{" "}
                  {result.verification.passed ? "passed" : "not passed"} —{" "}
                  {result.verification.detail}
                </p>
              ) : null}

              {result.evidence.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {result.evidence.map((item) => {
                    const url = artifactUrl(item.path);
                    return url ? (
                      <a
                        key={item.path}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block"
                      >
                        {item.kind === "video" ? (
                          <video
                            src={url}
                            className="h-[92px] w-[150px] rounded border border-line bg-black object-cover"
                            muted
                            preload="metadata"
                          />
                        ) : (
                          <img
                            src={url}
                            alt={item.label}
                            className="h-[92px] w-[150px] rounded border border-line object-cover"
                            loading="lazy"
                          />
                        )}
                        <span className="text-[10.5px] text-faint">{item.label}</span>
                      </a>
                    ) : (
                      <span key={item.path} className="text-[11px] text-faint">
                        {item.path}
                      </span>
                    );
                  })}
                </div>
              ) : null}

              {result.consoleErrors.length > 0 || result.networkFailures.length > 0 ? (
                <div className={formGridClassName}>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                      Console errors
                    </div>
                    <ul className="max-h-[120px] list-disc overflow-y-auto pl-4 text-[11.5px] text-warn">
                      {result.consoleErrors.map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                      Network failures
                    </div>
                    <ul className="max-h-[120px] list-disc overflow-y-auto pl-4 text-[11.5px] text-warn">
                      {result.networkFailures.map((item, index) => (
                        <li key={index}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}

              {result.logs.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-[12px] text-faint">
                    Execution log ({result.logs.length} lines)
                  </summary>
                  <pre className="mt-1.5 max-h-[200px] overflow-auto rounded-lg bg-[#0e1116] p-2.5 font-mono text-[11px] leading-[1.6] text-[#c3d1de]">
                    {result.logs.join("\n")}
                  </pre>
                </details>
              ) : null}

              <div>
                <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                  Human review
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {OVERRIDE_STATUSES.map((status) => (
                    <Button
                      key={status}
                      size="sm"
                      variant={
                        status === "passed"
                          ? "success"
                          : status === "failed"
                            ? "danger"
                            : "default"
                      }
                      disabled={busy || runActive}
                      title={
                        runActive
                          ? "Wait for the run to finish before overriding."
                          : undefined
                      }
                      onClick={() => void override(status)}
                    >
                      Mark {status.replace("_", " ")}
                    </Button>
                  ))}
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void act(() =>
                        markNeedsReview({
                          resultId: result._id,
                          actor: requireReviewer(reviewer),
                        }),
                      )
                    }
                  >
                    Needs review
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <Field label="Add evidence by artifact path">
                  <TextInput
                    value={evidencePath}
                    onChange={(event) => setEvidencePath(event.target.value)}
                    placeholder="website-…/screenshots/TC-001.png"
                  />
                </Field>
                <Button
                  size="sm"
                  disabled={busy || !evidencePath.trim()}
                  onClick={() =>
                    void act(async () => {
                      await addEvidence({
                        resultId: result._id,
                        kind: "screenshot",
                        path: evidencePath.trim(),
                        label: "Human evidence",
                        actor: requireReviewer(reviewer),
                      });
                      setEvidencePath("");
                    })
                  }
                >
                  Attach
                </Button>
              </div>

              {result.comments.length > 0 ? (
                <ul className="flex flex-col gap-1 text-[12px]">
                  {result.comments.map((entry) => (
                    <li key={entry.createdAt + entry.author}>
                      <span className="font-medium">{entry.author}</span>{" "}
                      <span className="text-faint">
                        {formatDate(entry.createdAt)}
                      </span>{" "}
                      — {entry.body}
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                <Field label="Comment">
                  <textarea
                    className={textareaClassName}
                    rows={2}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="Add review context or evidence notes"
                  />
                </Field>
                <Button
                  size="sm"
                  disabled={busy || !comment.trim()}
                  onClick={() =>
                    void act(async () => {
                      await addComment({
                        resultId: result._id,
                        author: requireReviewer(reviewer),
                        body: comment,
                      });
                      setComment("");
                    })
                  }
                >
                  Comment
                </Button>
              </div>

              {linkedDefects.length > 0 ? (
                <div>
                  <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                    Defects
                  </div>
                  <ul className="text-[12px]">
                    {linkedDefects.map((defect) => (
                      <li key={defect._id}>
                        {defect.code} · {defect.title}{" "}
                        <StatusPill status={defect.status} />{" "}
                        <span className="text-faint">{defect.severity}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy}
                  onClick={() => setDefectOpen((value) => !value)}
                >
                  Report potential defect
                </Button>
                {result.status === "blocked" || result.status === "needs_review" ? (
                  <span className="text-[11.5px] text-warn">
                    This result is inconclusive and needs human confirmation.
                  </span>
                ) : null}
              </div>

              {defectOpen ? (
                <div className="rounded-xl border border-line p-3">
                  <div className={formGridClassName}>
                    <Field label="Title">
                      <TextInput
                        value={defectTitle}
                        onChange={(event) => setDefectTitle(event.target.value)}
                      />
                    </Field>
                    <Field label="Severity">
                      <select
                        className={selectClassName}
                        value={defectSeverity}
                        onChange={(event) => setDefectSeverity(event.target.value)}
                      >
                        {["critical", "high", "medium", "low"].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <Field label="Description">
                    <textarea
                      className={textareaClassName}
                      rows={2}
                      value={defectDescription}
                      onChange={(event) =>
                        setDefectDescription(event.target.value)
                      }
                    />
                  </Field>
                  <div className="mt-2 flex justify-end">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busy || !defectTitle.trim()}
                      onClick={() =>
                        void act(async () => {
                          await createDefect({
                            resultId: result._id,
                            title: defectTitle,
                            description: defectDescription,
                            severity: defectSeverity as
                              | "critical"
                              | "high"
                              | "medium"
                              | "low",
                            actor: requireReviewer(reviewer),
                          });
                          setDefectOpen(false);
                        })
                      }
                    >
                      Create potential defect
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
