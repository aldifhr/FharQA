import { useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  StatusPill,
  cardHeadClassName,
  tableClassName,
  tableWrapClassName,
  tagClassName,
  tagsClassName,
  tdClassName,
  thClassName,
} from "../components/ui";
import { artifactUrl, formatDate, formatDuration, plural } from "../lib/format";

type WorkspaceData = NonNullable<FunctionReturnType<typeof api.webTests.getTest>>;

export function OverviewTab({
  data,
  reviewer,
  onEdit,
}: {
  data: WorkspaceData;
  reviewer: string;
  onEdit: () => void;
}) {
  const { test, latestExploration, explorations } = data;
  const startExploration = useMutation(api.webRuns.startExploration);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const explorationActive =
    latestExploration?.status === "queued" ||
    latestExploration?.status === "running";

  async function explore() {
    setBusy(true);
    setError(null);
    try {
      await startExploration({
        testId: test._id,
        requestedBy: reviewer.trim() || undefined,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start gap-3.5 max-lg:grid-cols-1">
        <Card>
          <div className={cardHeadClassName}>
            <h2 className="text-[15px] font-semibold">Test configuration</h2>
            <Button size="sm" onClick={onEdit}>
              Edit configuration
            </Button>
          </div>
          <dl className="grid grid-cols-[132px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[12.5px]">
            <dt className="text-faint">Website</dt>
            <dd className="break-all">{test.url}</dd>
            <dt className="text-faint">Environment</dt>
            <dd>{test.environment}</dd>
            <dt className="text-faint">Scope</dt>
            <dd>
              {test.scope.mode} · max {plural(test.scope.maxPages, "page")} · depth{" "}
              {test.scope.maxDepth}
            </dd>
            <dt className="text-faint">Allowed domain</dt>
            <dd className="break-all">{test.scope.allowedDomain}</dd>
            <dt className="text-faint">Viewport</dt>
            <dd>
              {test.scope.viewportWidth} × {test.scope.viewportHeight}
            </dd>
            <dt className="text-faint">Timeout</dt>
            <dd>{test.scope.sessionTimeoutSec}s per navigation</dd>
            <dt className="text-faint">Exclusions</dt>
            <dd>{test.scope.exclusions.join(", ") || "none"}</dd>
            <dt className="text-faint">Authentication</dt>
            <dd>
              {test.effectiveAuthType ?? test.authType}
              {test.credentialSource === "environment"
                ? " · project environment"
                : test.hasCredentials
                  ? ` · ${test.authUsernameMask ?? "stored secret"}`
                  : " · no credentials stored"}
            </dd>
            <dt className="text-faint">Test types</dt>
            <dd>
              <div className={tagsClassName}>
                {test.testingTypes.map((type) => (
                  <span key={type} className={tagClassName}>
                    {type}
                  </span>
                ))}
              </div>
            </dd>
            <dt className="text-faint">Created</dt>
            <dd>{formatDate(test.createdAt)}</dd>
          </dl>
          <p className="mt-3 border-t border-line pt-2.5 text-[11.5px] text-faint">
            Credentials are encrypted at rest. The AI only receives the
            observation map, never usernames, passwords or headers.
          </p>
        </Card>

        <Card>
          <div className={cardHeadClassName}>
            <div>
              <h2 className="text-[15px] font-semibold">Exploration</h2>
              <p className="mt-0.5 text-[12px] text-faint">
                Playwright opens the real website and records pages, forms and
                controls.
              </p>
            </div>
            {latestExploration ? (
              <StatusPill status={latestExploration.status} />
            ) : null}
          </div>

          {error ? (
            <p className="mb-2 rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={busy || explorationActive}
              onClick={() => void explore()}
            >
              {explorationActive
                ? "Exploration in progress…"
                : latestExploration
                  ? "Re-run exploration"
                  : "Start exploration"}
            </Button>
            {explorations.length > 1 ? (
              <span className="self-center text-[11.5px] text-faint">
                {explorations.length} exploration(s) recorded
              </span>
            ) : null}
          </div>

          {!latestExploration ? (
            <p className="mt-3 text-[12.5px] text-faint">
              No exploration yet. Start one to discover accessible pages before
              generating test cases.
            </p>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              <div className="text-[12px] text-faint">
                {latestExploration.pages.length} page(s) ·{" "}
                {latestExploration.pages.filter((page) => page.accessible).length}{" "}
                accessible ·{" "}
                {latestExploration.durationMs
                  ? formatDuration(latestExploration.durationMs)
                  : "running"}
              </div>
              {latestExploration.progress ? (
                <div className="text-[12px] text-faint">
                  {latestExploration.progress.explored} explored ·{" "}
                  {latestExploration.progress.queued} queued
                </div>
              ) : null}
              {latestExploration.authRequired ? (
                <p className="text-[12px]">
                  Login:{" "}
                  {latestExploration.loginSucceeded === true
                    ? "succeeded"
                    : latestExploration.loginSucceeded === false
                      ? "failed — authenticated pages are limited"
                      : "not attempted"}
                </p>
              ) : null}
              {latestExploration.error ? (
                <p className="rounded-lg border border-down/25 bg-down/5 px-2.5 py-1.5 text-[12px] text-down">
                  {latestExploration.error}
                </p>
              ) : null}
              {latestExploration.limitations.length > 0 ? (
                <ul className="max-h-[130px] list-disc overflow-y-auto pl-4 text-[11.5px] text-faint">
                  {latestExploration.limitations.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </Card>
      </div>

      {latestExploration && latestExploration.pages.length > 0 ? (
        <Card className="p-0">
          <div className={cardHeadClassName + " px-[18px] pt-[18px]"}>
            <h2 className="text-[15px] font-semibold">Discovered pages</h2>
            <span className="text-[11.5px] text-faint">
              Observations are the only source for generated cases.
            </span>
          </div>
          <div className={tableWrapClassName}>
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={thClassName}>Page</th>
                  <th className={thClassName}>HTTP</th>
                  <th className={thClassName}>Depth</th>
                  <th className={thClassName}>Forms / inputs</th>
                  <th className={thClassName}>Console / network</th>
                  <th className={thClassName}>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {latestExploration.pages.map((page, index) => {
                  const shot = artifactUrl(page.screenshot);
                  return (
                    <tr key={`${page.url}-${index}`}>
                      <td className={tdClassName}>
                        <div className="font-medium">{page.title || "(untitled)"}</div>
                        <div className="break-all text-[11px] text-faint">
                          {page.url}
                        </div>
                        {page.note ? (
                          <div className="text-[11px] text-warn">{page.note}</div>
                        ) : null}
                      </td>
                      <td className={tdClassName}>
                        {page.status || "—"}
                        <div>
                          <StatusPill
                            status={page.accessible ? "passed" : "blocked"}
                          />
                        </div>
                      </td>
                      <td className={tdClassName}>{page.depth}</td>
                      <td className={tdClassName}>
                        {page.forms.length} / {page.inputs.length}
                      </td>
                      <td className={tdClassName}>
                        {page.consoleErrors} / {page.networkFailures}
                      </td>
                      <td className={tdClassName}>
                        {shot ? (
                          <a href={shot} target="_blank" rel="noreferrer">
                            <img
                              src={shot}
                              alt={`${page.title} screenshot`}
                              className="h-[52px] w-[84px] rounded border border-line object-cover"
                              loading="lazy"
                            />
                          </a>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      <p className="text-[11.5px] text-faint">
        Exploration never submits forms, clicks destructive controls, or bypasses
        CAPTCHA, MFA or access controls. Reviewer: {reviewer.trim() || "not set"}
      </p>
    </div>
  );
}
