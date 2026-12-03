import { artifactUrl, formatDate, formatDuration, runnerBaseUrl } from "./format";

export const WEB_TEST_TYPES = [
  "functional",
  "ui",
  "form_validation",
  "navigation",
  "authentication",
  "positive",
  "negative",
  "boundary",
  "error_handling",
] as const;

export type WebTestType = (typeof WEB_TEST_TYPES)[number];

export const WEB_TEST_TYPE_LABELS: Record<WebTestType, string> = {
  functional: "Functional",
  ui: "UI",
  form_validation: "Form validation",
  navigation: "Navigation",
  authentication: "Authentication",
  positive: "Positive",
  negative: "Negative",
  boundary: "Boundary",
  error_handling: "Error handling",
};

export const STEP_ACTIONS = [
  "goto",
  "fill",
  "click",
  "press",
  "select",
  "wait",
  "expect_visible",
  "expect_not_visible",
  "expect_text",
  "expect_url",
  "expect_title",
  "expect_attribute",
  "expect_status",
] as const;

export type StepAction = (typeof STEP_ACTIONS)[number];

export interface ReportEvidence {
  kind: "screenshot" | "video" | "artifact";
  path: string;
  label: string;
  caseCode?: string;
  scenario?: string;
}

export interface ReportResult {
  id: string;
  code: string;
  scenario: string;
  testType: string;
  priority: string;
  status: string;
  expectedResult: string;
  actualResult: string | null;
  durationMs: number | null;
  executedAt: string | null;
  verification: {
    performed: boolean;
    passed: boolean;
    detail: string;
  } | null;
  evidence: ReportEvidence[];
  consoleErrors: string[];
  networkFailures: string[];
  source: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  comments: Array<{ author: string; body: string; createdAt: number }>;
  needsReview: boolean;
}

export interface WebReport {
  generatedAt: number;
  test: {
    id: string;
    name: string;
    url: string;
    environment: string;
    description: string | null;
    authType: string;
    credentialsIncluded: false;
    testingTypes: string[];
    scope: {
      mode: string;
      maxPages: number;
      maxDepth: number;
      allowedDomain: string;
      exclusions: string[];
      sessionTimeoutSec: number;
      viewportWidth: number;
      viewportHeight: number;
      urls: string[];
      sitemapUrl?: string;
    };
  };
  website: {
    url: string;
    allowedDomain: string;
    environment: string;
    authentication: string;
  };
  exploration: {
    id: string;
    status: string;
    requestedAt: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    durationMs: number | null;
    pageCount: number;
    accessiblePages: number;
    excludedPages: number;
    pages: Array<{
      url: string;
      title: string;
      status: number;
      depth: number;
      accessible: boolean;
      note: string | null;
      forms: number;
      inputs: number;
      links: number;
      consoleErrors: number;
      networkFailures: number;
    }>;
    limitations: string[];
    authRequired: boolean;
    loginSucceeded: boolean | null;
    sitemapUsed: boolean;
    error: string | null;
  } | null;
  run: {
    id: string;
    status: string;
    requestedAt: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    durationMs: number | null;
    requestedBy: string | null;
    retryOf: string | null;
    cancelRequested: boolean;
    error: string | null;
  } | null;
  summary: {
    totals: {
      total: number;
      passed: number;
      failed: number;
      blocked: number;
      skipped: number;
      notRun: number;
      needsReview: number;
    };
    executed: number;
    passRate: number | null;
    executionProgress: number;
    totalCases: number;
    approvedCases: number;
    explorationCoverage: number;
  };
  results: ReportResult[];
  failedCases: Array<{
    code: string;
    scenario: string;
    expectedResult: string;
    actualResult: string | null;
    durationMs: number | null;
  }>;
  blockedCases: Array<{
    code: string;
    scenario: string;
    status: string;
    actualResult: string | null;
  }>;
  defects: Array<{
    code: string;
    title: string;
    description: string;
    status: string;
    severity: string;
    priority: string;
    environment: string;
    stepsToReproduce: string[];
    expectedResult: string;
    actualResult: string;
    evidence: ReportEvidence[];
    relatedCaseCode: string | null;
    reviewedBy: string | null;
  }>;
  evidence: ReportEvidence[];
  limitations: string[];
  manualReview: Array<{
    action: string;
    actor: string;
    note: string | null;
    at: string | null;
  }>;
  assessment: string;
}

export function passRateLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${Math.round(value * 100)}%`;
}

export function evidenceUrl(item: ReportEvidence): string | null {
  return artifactUrl(item.path);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return `"${text.replaceAll('"', '""').replaceAll("\r", "").replaceAll("\n", " ")}"`;
}

export function reportToCsv(report: WebReport): string {
  const rows: string[][] = [];
  rows.push(["record_type", "id", "scenario", "test_type", "priority", "status", "expected", "actual", "duration_ms", "verification", "evidence", "console_errors", "network_failures", "source", "confirmed_by"]);
  for (const result of report.results) {
    rows.push([
      "test_case",
      result.code,
      result.scenario,
      result.testType,
      result.priority,
      result.status,
      result.expectedResult,
      result.actualResult ?? "",
      result.durationMs === null ? "" : String(result.durationMs),
      result.verification
        ? `${result.verification.performed ? "performed" : "not performed"} / ${
            result.verification.passed ? "passed" : "not passed"
          } / ${result.verification.detail}`
        : "",
      result.evidence.map((item) => item.path).join(" | "),
      result.consoleErrors.join(" | "),
      result.networkFailures.join(" | "),
      result.source,
      result.confirmedBy ?? "",
    ]);
  }
  for (const defect of report.defects) {
    rows.push([
      "defect",
      defect.code,
      defect.title,
      "",
      defect.priority,
      defect.status,
      defect.expectedResult,
      defect.actualResult,
      "",
      `${defect.severity} severity / related ${defect.relatedCaseCode ?? "—"}`,
      defect.evidence.map((item) => item.path).join(" | "),
      "",
      "",
      "potential defect",
      defect.reviewedBy ?? "",
    ]);
  }
  const metadata = [
    ["report", "test", report.test.name, report.test.url, report.test.environment, "", "", "", "", report.assessment, "", "", "", "", ""],
    ["report", "generated", new Date(report.generatedAt).toISOString(), "", "", "", "", "", "", "", "", "", "", "", ""],
    ["report", "pass_rate", passRateLabel(report.summary.passRate), "", "", "", "", "", "", "", "", "", "", "", ""],
  ];
  return [...metadata, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function downloadText(
  filename: string,
  content: string,
  type: string,
): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function list(items: string[]): string {
  if (items.length === 0) return "<p class=\"muted\">None.</p>";
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

export function reportToHtml(report: WebReport): string {
  const resultRows = report.results
    .map(
      (result) => `<tr>
<td><code>${escapeHtml(result.code)}</code></td>
<td>${escapeHtml(result.scenario)}<br><span class="muted">${escapeHtml(
        result.testType,
      )} · ${escapeHtml(result.priority)}</span></td>
<td>${escapeHtml(result.status)}</td>
<td>${escapeHtml(result.actualResult ?? "—")}</td>
<td>${escapeHtml(result.durationMs === null ? "—" : formatDuration(result.durationMs))}</td>
</tr>`,
    )
    .join("");

  const defectRows = report.defects
    .map(
      (defect) => `<tr>
<td><code>${escapeHtml(defect.code)}</code></td>
<td>${escapeHtml(defect.title)}<br><span class="muted">${escapeHtml(
        defect.severity,
      )} · ${escapeHtml(defect.status)} · ${escapeHtml(defect.relatedCaseCode ?? "—")}</span></td>
<td>${escapeHtml(defect.actualResult)}</td>
</tr>`,
    )
    .join("");

  const evidence = report.evidence
    .map((item) => {
      const url = evidenceUrl(item);
      return `<figure><img src="${escapeHtml(url ?? "")}" alt="${escapeHtml(
        item.label,
      )}"><figcaption>${escapeHtml(item.caseCode ?? "")} · ${escapeHtml(
        item.label,
      )}</figcaption></figure>`;
    })
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(report.test.name)} — QA report</title>
<style>
@page { size: A4; margin: 14mm; }
body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 11px; color: #1b1b1f; line-height: 1.5; }
h1 { font-size: 22px; margin: 0 0 4px; }
h2 { font-size: 14px; margin: 24px 0 8px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
h3 { font-size: 12px; margin: 14px 0 6px; }
.muted { color: #666; }
.badge { display: inline-block; border: 1px solid #ccc; border-radius: 99px; padding: 2px 8px; margin-right: 6px; font-size: 10px; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; }
th, td { border-bottom: 1px solid #e4e4e4; text-align: left; padding: 6px 5px; vertical-align: top; }
th { font-size: 10px; text-transform: uppercase; letter-spacing: .03em; color: #666; }
.assessment { border: 1px solid #bbb; border-radius: 8px; padding: 10px 12px; background: #f7f7f5; font-weight: 600; }
.kv { display: grid; grid-template-columns: 150px 1fr; gap: 3px 12px; }
.kv dt { color: #666; } .kv dd { margin: 0; }
figure { margin: 0; break-inside: avoid; }
figure img { width: 100%; max-height: 360px; object-fit: contain; border: 1px solid #ddd; border-radius: 4px; }
figcaption { color: #666; font-size: 9px; margin-top: 2px; }
code { font-family: ui-monospace, Menlo, monospace; font-size: 10px; }
</style></head>
<body>
<h1>QA testing report — ${escapeHtml(report.test.name)}</h1>
<p class="muted">${escapeHtml(report.test.url)} · ${escapeHtml(
    report.test.environment,
  )} · generated ${escapeHtml(formatDate(report.generatedAt))}</p>
<p class="assessment">${escapeHtml(report.assessment)}</p>

<h2>1. Testing overview</h2>
<dl class="kv">
<dt>Test</dt><dd>${escapeHtml(report.test.name)}</dd>
<dt>Environment</dt><dd>${escapeHtml(report.test.environment)}</dd>
<dt>Testing types</dt><dd>${escapeHtml(report.test.testingTypes.join(", "))}</dd>
<dt>Run status</dt><dd>${escapeHtml(report.run?.status ?? "not executed")}</dd>
<dt>Pass rate</dt><dd>${escapeHtml(passRateLabel(report.summary.passRate))}</dd>
<dt>Executed</dt><dd>${report.summary.executed} / ${report.summary.totals.total}</dd>
</dl>

<h2>2. Website information</h2>
<dl class="kv">
<dt>URL</dt><dd>${escapeHtml(report.website.url)}</dd>
<dt>Allowed domain</dt><dd>${escapeHtml(report.website.allowedDomain)}</dd>
<dt>Authentication</dt><dd>${escapeHtml(report.website.authentication)} (credentials excluded)</dd>
</dl>

<h2>3. Testing scope</h2>
<dl class="kv">
<dt>Mode</dt><dd>${escapeHtml(report.test.scope.mode)}</dd>
<dt>Max pages</dt><dd>${report.test.scope.maxPages}</dd>
<dt>Max depth</dt><dd>${report.test.scope.maxDepth}</dd>
<dt>Viewport</dt><dd>${report.test.scope.viewportWidth} × ${report.test.scope.viewportHeight}</dd>
<dt>Exclusions</dt><dd>${escapeHtml(report.test.scope.exclusions.join(", ") || "none")}</dd>
</dl>

<h2>4. Exploration summary</h2>
<dl class="kv">
<dt>Status</dt><dd>${escapeHtml(report.exploration?.status ?? "not explored")}</dd>
<dt>Pages discovered</dt><dd>${report.exploration?.pageCount ?? 0}</dd>
<dt>Accessible pages</dt><dd>${report.exploration?.accessiblePages ?? 0}</dd>
<dt>Excluded / inaccessible</dt><dd>${report.exploration?.excludedPages ?? 0}</dd>
<dt>Login</dt><dd>${report.exploration ? (report.exploration.loginSucceeded === null ? "n/a" : report.exploration.loginSucceeded ? "succeeded" : "failed") : "n/a"}</dd>
</dl>

<h2>5. Test execution summary</h2>
<p>Total ${report.summary.totals.total} · passed ${report.summary.totals.passed} · failed ${report.summary.totals.failed} · blocked ${report.summary.totals.blocked} · needs review ${report.summary.totals.needsReview} · skipped ${report.summary.totals.skipped} · not run ${report.summary.totals.notRun}</p>

<h2>6. Test case results</h2>
<table><thead><tr><th>ID</th><th>Scenario</th><th>Status</th><th>Actual result</th><th>Duration</th></tr></thead><tbody>${resultRows || '<tr><td colspan="5" class="muted">No executed cases.</td></tr>'}</tbody></table>

<h2>7. Failed test cases</h2>
${list(report.failedCases.map((item) => `${item.code} — ${item.scenario}: ${item.actualResult ?? "no observed result"}`))}

<h2>8. Blocked test cases</h2>
${list(report.blockedCases.map((item) => `${item.code} — ${item.scenario}: ${item.actualResult ?? "inconclusive"}`))}

<h2>9. Bugs and issues</h2>
<table><thead><tr><th>ID</th><th>Defect</th><th>Actual result</th></tr></thead><tbody>${defectRows || '<tr><td colspan="3" class="muted">No defects recorded.</td></tr>'}</tbody></table>

<h2>10. Screenshots and evidence</h2>
${evidence || '<p class="muted">No screenshots were captured.</p>'}

<h2>11. Testing limitations</h2>
${list(report.limitations)}

<h2>12. Final QA assessment</h2>
<p class="assessment">${escapeHtml(report.assessment)}</p>
<p class="muted">Generated by fharQA from actual Playwright execution data. Credentials and authentication secrets are excluded.</p>
</body></html>`;
}

export async function downloadPdfReport(report: WebReport): Promise<void> {
  const html = reportToHtml(report);
  const response = await fetch(`${runnerBaseUrl}/api/reports/pdf`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ html }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `PDF export failed (${response.status})${body ? `: ${body.slice(0, 200)}` : ""}. Start the runner to enable PDF export.`,
    );
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.test.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-qa-report.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
