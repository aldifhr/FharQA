import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  StatusPill,
  cardHeadClassName,
  loadingClassName,
  tableClassName,
  tableWrapClassName,
  tdClassName,
  thClassName,
} from "../components/ui";
import {
  artifactUrl,
  formatDate,
  formatDuration,
  plural,
} from "../lib/format";
import {
  downloadPdfReport,
  downloadText,
  passRateLabel,
  reportToCsv,
  reportToHtml,
  type WebReport,
} from "../lib/web";

type Report = NonNullable<FunctionReturnType<typeof api.webReport.getReport>>;

export function ReportTab({
  testId,
  runId,
}: {
  testId: Id<"webTests">;
  runId: Id<"webRuns"> | null;
}) {
  const report = useQuery(api.webReport.getReport, {
    testId,
    ...(runId ? { runId } : {}),
  });
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  if (!report) {
    return (
      <Card>
        <p className={loadingClassName}>Building the QA report from recorded data…</p>
      </Card>
    );
  }

  const data = report as unknown as WebReport;
  const totals = data.summary.totals;
  const slug = data.test.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

  async function exportPdf() {
    setPdfBusy(true);
    setError(null);
    try {
      await downloadPdfReport(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">QA report</h2>
            <p className="mt-0.5 text-[12.5px] text-faint">
              Generated {formatDate(report.generatedAt)} from actual exploration
              and execution records. Credentials are excluded.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              onClick={() =>
                downloadText(
                  `${slug}-qa-report.csv`,
                  reportToCsv(data),
                  "text/csv;charset=utf-8",
                )
              }
            >
              Export CSV
            </Button>
            <Button
              onClick={() =>
                downloadText(
                  `${slug}-qa-report.json`,
                  JSON.stringify(data, null, 2),
                  "application/json",
                )
              }
            >
              Export JSON
            </Button>
            <Button variant="primary" disabled={pdfBusy} onClick={() => void exportPdf()}>
              {pdfBusy ? "Rendering PDF…" : "Export PDF"}
            </Button>
            <Button
              onClick={() =>
                downloadText(
                  `${slug}-qa-report.html`,
                  reportToHtml(data),
                  "text/html;charset=utf-8",
                )
              }
            >
              Export HTML
            </Button>
          </div>
        </div>
        {error ? (
          <p className="rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
            {error}
          </p>
        ) : null}
        <p className="rounded-xl border border-line-strong bg-soft px-3.5 py-3 text-[13px] font-medium">
          {data.assessment}
        </p>
        <div className="mt-3 grid grid-cols-6 gap-2 max-[900px]:grid-cols-3 max-[520px]:grid-cols-2">
          {[
            ["Executed", `${data.summary.executed}/${totals.total}`],
            ["Pass rate", passRateLabel(data.summary.passRate)],
            ["Failed", String(totals.failed)],
            ["Blocked", String(totals.blocked)],
            ["Needs review", String(totals.needsReview)],
            ["Pages", String(data.exploration?.accessiblePages ?? 0)],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-line bg-soft px-2.5 py-1.5">
              <div className="text-[10.5px] uppercase tracking-[0.05em] text-faint">
                {label}
              </div>
              <div className="text-[15px] font-semibold tabular-nums">{value}</div>
            </div>
          ))}
        </div>
      </Card>

      <Section n={1} title="Testing overview">
        <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-faint">Test</dt>
          <dd>{data.test.name}</dd>
          <dt className="text-faint">Environment</dt>
          <dd>{data.test.environment}</dd>
          <dt className="text-faint">Testing types</dt>
          <dd>{data.test.testingTypes.join(", ")}</dd>
          <dt className="text-faint">Run status</dt>
          <dd>{data.run?.status ?? "not executed"}</dd>
          <dt className="text-faint">Requested by</dt>
          <dd>{data.run?.requestedBy ?? "—"}</dd>
          <dt className="text-faint">Run duration</dt>
          <dd>{formatDuration(data.run?.durationMs)}</dd>
        </dl>
      </Section>

      <Section n={2} title="Website information">
        <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-faint">URL</dt>
          <dd className="break-all">{data.website.url}</dd>
          <dt className="text-faint">Allowed domain</dt>
          <dd>{data.website.allowedDomain}</dd>
          <dt className="text-faint">Authentication</dt>
          <dd>{data.website.authentication} (credentials excluded)</dd>
        </dl>
      </Section>

      <Section n={3} title="Testing scope">
        <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-faint">Mode</dt>
          <dd>{data.test.scope.mode}</dd>
          <dt className="text-faint">Limits</dt>
          <dd>
            {plural(data.test.scope.maxPages, "page")} · depth{" "}
            {data.test.scope.maxDepth}
          </dd>
          <dt className="text-faint">Viewport</dt>
          <dd>
            {data.test.scope.viewportWidth} × {data.test.scope.viewportHeight}
          </dd>
          <dt className="text-faint">Exclusions</dt>
          <dd>{data.test.scope.exclusions.join(", ") || "none"}</dd>
        </dl>
      </Section>

      <Section n={4} title="Exploration summary">
        {data.exploration ? (
          <>
            <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
              <dt className="text-faint">Status</dt>
              <dd>
                <StatusPill status={data.exploration.status} />
              </dd>
              <dt className="text-faint">Pages discovered</dt>
              <dd>{plural(data.exploration.pageCount, "page")}</dd>
              <dt className="text-faint">Accessible</dt>
              <dd>{data.exploration.accessiblePages}</dd>
              <dt className="text-faint">Inaccessible</dt>
              <dd>{data.exploration.excludedPages}</dd>
              <dt className="text-faint">Login</dt>
              <dd>
                {data.exploration.loginSucceeded === null
                  ? "not applicable"
                  : data.exploration.loginSucceeded
                    ? "succeeded"
                    : "failed"}
              </dd>
            </dl>
            <div className={tableWrapClassName + " mt-2"}>
              <table className={tableClassName}>
                <thead>
                  <tr>
                    <th className={thClassName}>Page</th>
                    <th className={thClassName}>HTTP</th>
                    <th className={thClassName}>Depth</th>
                    <th className={thClassName}>State</th>
                  </tr>
                </thead>
                <tbody>
                  {data.exploration.pages.map((page, index) => (
                    <tr key={`${page.url}-${index}`}>
                      <td className={tdClassName}>
                        <div className="break-all">{page.url}</div>
                        {page.note ? (
                          <div className="text-[11px] text-warn">{page.note}</div>
                        ) : null}
                      </td>
                      <td className={tdClassName}>{page.status || "—"}</td>
                      <td className={tdClassName}>{page.depth}</td>
                      <td className={tdClassName}>
                        {page.accessible ? "accessible" : "inaccessible"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="text-[12.5px] text-faint">Not explored.</p>
        )}
      </Section>

      <Section n={5} title="Test execution summary">
        <p className="text-[12.5px]">
          Total {totals.total} · passed {totals.passed} · failed {totals.failed} ·{" "}
          blocked {totals.blocked} · needs review {totals.needsReview} · skipped{" "}
          {totals.skipped} · not run {totals.notRun}
        </p>
      </Section>

      <Section n={6} title="Test case results">
        <div className={tableWrapClassName}>
          <table className={tableClassName}>
            <thead>
              <tr>
                <th className={thClassName}>ID</th>
                <th className={thClassName}>Scenario</th>
                <th className={thClassName}>Status</th>
                <th className={thClassName}>Verification</th>
                <th className={thClassName}>Actual result</th>
                <th className={thClassName}>Duration</th>
              </tr>
            </thead>
            <tbody>
              {data.results.length === 0 ? (
                <tr>
                  <td className={tdClassName} colSpan={6}>
                    No executed cases.
                  </td>
                </tr>
              ) : (
                data.results.map((result) => (
                  <tr key={result.id}>
                    <td className={tdClassName}>{result.code}</td>
                    <td className={tdClassName}>{result.scenario}</td>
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
                    <td className={tdClassName}>{result.actualResult ?? "—"}</td>
                    <td className={tdClassName}>
                      {formatDuration(result.durationMs)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section n={7} title="Failed test cases">
        {data.failedCases.length === 0 ? (
          <p className="text-[12.5px] text-faint">No failed cases.</p>
        ) : (
          <ul className="list-disc pl-4 text-[12.5px]">
            {data.failedCases.map((item) => (
              <li key={item.code}>
                <strong>{item.code}</strong> — {item.scenario}:{" "}
                {item.actualResult ?? "no observed result"}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section n={8} title="Blocked test cases">
        {data.blockedCases.length === 0 ? (
          <p className="text-[12.5px] text-faint">No blocked or inconclusive cases.</p>
        ) : (
          <ul className="list-disc pl-4 text-[12.5px]">
            {data.blockedCases.map((item) => (
              <li key={item.code}>
                <strong>{item.code}</strong> — {item.scenario} ({item.status}):{" "}
                {item.actualResult ?? "inconclusive"}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section n={9} title="Bugs and issues">
        {data.defects.length === 0 ? (
          <p className="text-[12.5px] text-faint">No defects recorded.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {data.defects.map((defect) => (
              <div key={defect.code} className="rounded-lg border border-line p-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                  <span className="font-mono text-[11px] text-faint">{defect.code}</span>
                  <strong>{defect.title}</strong>
                  <StatusPill status={defect.status} />
                  <span className="text-faint">
                    {defect.severity} · {defect.priority} · related{" "}
                    {defect.relatedCaseCode ?? "—"}
                  </span>
                </div>
                <p className="mt-1 text-[12px]">{defect.description}</p>
                <p className="text-[11.5px] text-faint">
                  Expected: {defect.expectedResult}
                </p>
                <p className="text-[11.5px] text-faint">
                  Actual: {defect.actualResult}
                </p>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section n={10} title="Screenshots and evidence">
        {data.evidence.length === 0 ? (
          <p className="text-[12.5px] text-faint">No screenshots were captured.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 max-[900px]:grid-cols-2 max-[520px]:grid-cols-1">
            {data.evidence.map((item) => {
              const url = artifactUrl(item.path);
              return (
                <figure key={`${item.caseCode}-${item.path}`} className="m-0">
                  {url ? (
                    item.kind === "video" ? (
                      <video
                        controls
                        preload="metadata"
                        src={url}
                        className="w-full rounded border border-line bg-black"
                      />
                    ) : (
                      <a href={url} target="_blank" rel="noreferrer">
                        <img
                          src={url}
                          alt={item.label}
                          className="w-full rounded border border-line object-cover"
                          loading="lazy"
                        />
                      </a>
                    )
                  ) : null}
                  <figcaption className="mt-1 text-[11px] text-faint">
                    {item.caseCode} · {item.label}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
      </Section>

      <Section n={11} title="Testing limitations">
        <ul className="list-disc pl-4 text-[12.5px]">
          {data.limitations.map((item, index) => (
            <li key={`${index}-${item}`}>{item}</li>
          ))}
        </ul>
      </Section>

      <Section n={12} title="Final QA assessment">
        <p className="rounded-lg border border-line-strong bg-soft px-3 py-2 text-[12.5px] font-medium">
          {data.assessment}
        </p>
        <p className="mt-1.5 text-[11.5px] text-faint">
          Manual review actions: {data.manualReview.length}. Defects remain
          potential until a human confirms them.
        </p>
      </Section>
    </div>
  );
}

function Section({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <h2 className="mb-2 text-[14px] font-semibold">
        <span className="mr-1.5 font-mono text-[11.5px] text-faint">{n}</span>
        {title}
      </h2>
      {children}
    </Card>
  );
}
