import { Fragment, useState } from "react";
import { useMutation } from "convex/react";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  EmptyState,
  StatusPill,
  cardHeadClassName,
  selectClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  textareaClassName,
  thClassName,
} from "../components/ui";
import { artifactUrl, formatDate } from "../lib/format";
import { requireReviewer } from "./useReviewer";

export function DefectsTab({
  defects,
  reviewer,
  onOpenRun,
}: {
  defects: Doc<"webDefects">[];
  reviewer: string;
  onOpenRun?: (runId: Id<"webRuns">) => void;
}) {
  const updateDefect = useMutation(api.webRuns.updateDefect);
  const [filter, setFilter] = useState<"all" | "potential" | "confirmed" | "rejected">(
    "all",
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const filtered =
    filter === "all"
      ? defects
      : defects.filter((defect) => defect.status === filter);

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

  return (
    <Card className="p-0">
      <div className={cardHeadClassName + " px-[18px] pt-[18px]"}>
        <div>
          <h2 className="text-[15px] font-semibold">Defects</h2>
          <p className="mt-0.5 max-w-[90ch] text-[12.5px] text-faint">
            Defects stay <strong>potential</strong> until a human confirms them.
            Rejecting a defect does not change the underlying test result.
          </p>
        </div>
        <select
          className={selectClassName + " w-auto"}
          value={filter}
          onChange={(event) =>
            setFilter(event.target.value as typeof filter)
          }
        >
          <option value="all">All ({defects.length})</option>
          <option value="potential">
            Potential ({defects.filter((item) => item.status === "potential").length})
          </option>
          <option value="confirmed">
            Confirmed ({defects.filter((item) => item.status === "confirmed").length})
          </option>
          <option value="rejected">
            Rejected ({defects.filter((item) => item.status === "rejected").length})
          </option>
        </select>
      </div>

      {error ? (
        <p className="mx-[18px] mb-2 rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
          {error}
        </p>
      ) : null}

      {defects.length === 0 ? (
        <div className="px-[18px] pb-[18px]">
          <EmptyState title="No defects recorded">
            Failed or blocked executions create potential defects automatically.
            You can also report one from a test result.
          </EmptyState>
        </div>
      ) : filtered.length === 0 ? (
        <p className="px-[18px] pb-[18px] text-[12.5px] text-faint">
          No defects with this status.
        </p>
      ) : (
        <div className={tableWrapClassName}>
          <table className={tableClassName}>
            <thead>
              <tr>
                <th className={thClassName}>Defect</th>
                <th className={thClassName}>Severity</th>
                <th className={thClassName}>Status</th>
                <th className={thClassName}>Related case</th>
                <th className={thClassName}>Updated</th>
                <th className={thClassName} />
              </tr>
            </thead>
            <tbody>
              {filtered.map((defect) => {
                const expanded = openId === defect._id;
                return (
                  <Fragment key={defect._id}>
                    <tr key={defect._id}>
                      <td className={tdClassName}>
                        <div className="font-medium">
                          <span className="mr-1.5 font-mono text-[11px] text-faint">
                            {defect.code}
                          </span>
                          {defect.title}
                        </div>
                        <div className="text-[11px] text-faint">
                          {defect.environment} · source {defect.source}
                        </div>
                      </td>
                      <td className={tdClassName}>
                        <select
                          className={selectClassName + " h-7 w-auto py-0 text-xs"}
                          value={defect.severity}
                          disabled={busy}
                          onChange={(event) =>
                            void act(() =>
                              updateDefect({
                                defectId: defect._id,
                                severity: event.target.value as
                                  | "critical"
                                  | "high"
                                  | "medium"
                                  | "low",
                                actor: requireReviewer(reviewer),
                              }),
                            )
                          }
                        >
                          {["critical", "high", "medium", "low"].map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={tdClassName}>
                        <StatusPill status={defect.status} />
                      </td>
                      <td className={tdClassName}>{defect.relatedCaseCode ?? "—"}</td>
                      <td className={tdClassName}>{formatDate(defect.updatedAt)}</td>
                      <td className={tdClassName + " text-right"}>
                        <Button
                          size="sm"
                          onClick={() => setOpenId(expanded ? null : defect._id)}
                        >
                          {expanded ? "Hide" : "Review"}
                        </Button>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr key={`${defect._id}-detail`}>
                        <td className={tdClassName} colSpan={6}>
                          <div className="flex flex-col gap-2 py-1">
                            <p className="text-[12.5px]">{defect.description}</p>
                            <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1 text-[12px]">
                              <div>
                                <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                                  Steps to reproduce
                                </div>
                                <ol className="list-decimal pl-4">
                                  {defect.stepsToReproduce.length > 0 ? (
                                    defect.stepsToReproduce.map((step, index) => (
                                      <li key={index}>{step}</li>
                                    ))
                                  ) : (
                                    <li>Not recorded.</li>
                                  )}
                                </ol>
                              </div>
                              <div>
                                <div className="text-[11px] uppercase tracking-[0.06em] text-faint">
                                  Expected
                                </div>
                                <p>{defect.expectedResult}</p>
                                <div className="mt-1.5 text-[11px] uppercase tracking-[0.06em] text-faint">
                                  Actual
                                </div>
                                <p>{defect.actualResult}</p>
                              </div>
                            </div>

                            {defect.evidence.length > 0 ? (
                              <div className="flex flex-wrap gap-2">
                                {defect.evidence.map((item) => {
                                  const url = artifactUrl(item.path);
                                  return url ? (
                                    <a
                                      key={item.path}
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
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
                                    </a>
                                  ) : null;
                                })}
                              </div>
                            ) : null}

                            <textarea
                              className={textareaClassName}
                              rows={2}
                              placeholder="Review note (required when confirming or rejecting)"
                              value={notes[defect._id] ?? ""}
                              onChange={(event) =>
                                setNotes({
                                  ...notes,
                                  [defect._id]: event.target.value,
                                })
                              }
                            />

                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busy}
                                onClick={() =>
                                  void act(() =>
                                    updateDefect({
                                      defectId: defect._id,
                                      status: "confirmed",
                                      description:
                                        notes[defect._id]?.trim() ||
                                        defect.description,
                                      actor: requireReviewer(reviewer),
                                    }),
                                  )
                                }
                              >
                                Confirm defect
                              </Button>
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() =>
                                  void act(() =>
                                    updateDefect({
                                      defectId: defect._id,
                                      status: "rejected",
                                      description:
                                        notes[defect._id]?.trim() ||
                                        defect.description,
                                      actor: requireReviewer(reviewer),
                                    }),
                                  )
                                }
                              >
                                Reject as not a defect
                              </Button>
                              {defect.status !== "potential" ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() =>
                                    void act(() =>
                                      updateDefect({
                                        defectId: defect._id,
                                        status: "potential",
                                        actor: requireReviewer(reviewer),
                                      }),
                                    )
                                  }
                                >
                                  Reopen as potential
                                </Button>
                              ) : null}
                              {onOpenRun && defect.runId ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => onOpenRun(defect.runId!)}
                                >
                                  Open run
                                </Button>
                              ) : null}
                            </div>
                            {defect.reviewedBy ? (
                              <p className="text-[11.5px] text-faint">
                                Last reviewed by {defect.reviewedBy} at{" "}
                                {formatDate(defect.reviewedAt)}.
                              </p>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
