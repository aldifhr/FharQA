import os from "node:os";
import path from "node:path";
import { Effect, Layer, Schedule } from "effect";
import { startArtifactServer } from "./artifacts";
import { detectClis } from "./clis";
import { AppConfig, loadConfig } from "./config";
import { ConvexService, ConvexServiceLive } from "./convex";
import { ProcessRunner, ProcessRunnerLive } from "./process";
import { formatBytes, pruneArtifacts } from "./retention";
import { executeWebCases } from "./web/execute";
import { runExploration } from "./web/explore";
import { runQaAgent } from "./qa/agent";
import { runExploreAgent } from "./qa/exploreAgent";
import { RunnerError } from "./types";
import type { ClaimedJob, LogLine } from "./types";

const ANSI = /\u001b\[[0-9;]*m/g;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function attempt<A>(message: string, run: () => Promise<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (error) =>
      new RunnerError({
        message: `${message}: ${error instanceof Error ? error.message : String(error)}`,
        cause: error,
      }),
  });
}

interface Sink {
  push: (stream: LogLine["stream"], line: string) => void;
  system: (line: string) => void;
  close: () => Promise<void>;
}

function createSink(
  append: (lines: LogLine[]) => Effect.Effect<void, RunnerError>,
): Sink {
  let buffer: LogLine[] = [];
  let chain: Promise<void> = Promise.resolve();
  let closed = false;

  const flush = () => {
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    chain = chain.then(() =>
      Effect.runPromise(
        append(batch).pipe(
          Effect.catchAll((error) =>
            Effect.sync(() => console.error("[runner] log flush failed:", error.message)),
          ),
        ),
      ),
    );
  };

  const timer = setInterval(flush, 400);

  return {
    push: (stream, line) => {
      if (closed) return;
      const cleaned = line.replace(ANSI, "").replace(/\r$/, "");
      if (!cleaned.trim()) return;
      buffer.push({ stream, line: cleaned, ts: Date.now() });
      if (buffer.length >= 120) flush();
    },
    system: (line) => {
      if (closed) return;
      buffer.push({ stream: "system", line, ts: Date.now() });
    },
    close: async () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      flush();
      await chain;
    },
  };
}

type ExecOutcome = {
  code: number | null;
  timedOut: boolean;
  error?: string;
};

const executeExploreWeb = (
  job: Extract<ClaimedJob, { kind: "exploreWeb" }>,
) =>
  Effect.gen(function* () {
    const config = yield* AppConfig;
    const convex = yield* ConvexService;
    const sink = createSink((lines) =>
      convex.appendLogs(job.explorationId, "website", lines),
    );
    const started = Date.now();
    sink.system(
      `[explorer] ${job.testName} · ${job.baseUrl} · max ${job.scope.maxPages} pages / depth ${job.scope.maxDepth}`,
    );
    sink.system(`[explorer] artifacts: ${job.artifactKey}`);

    const outcome = yield* Effect.tryPromise({
      try: () =>
        runExploration(job, {
          artifactsDir: config.artifactsDir,
          sink: {
            log: (line) => sink.system(`[explorer] ${line}`),
            progress: async (update) => {
              await Effect.runPromise(
                convex
                  .updateWebExploration({
                    explorationId: job.explorationId,
                    pages: update.pages,
                    progress: update.progress,
                    limitations: update.limitations,
                    authRequired: update.authRequired,
                    loginSucceeded: update.loginSucceeded,
                    sitemapUsed: update.sitemapUsed,
                  })
                  .pipe(
                    Effect.catchAll((error) =>
                      Effect.sync(() =>
                        console.error(
                          "[runner] exploration progress failed:",
                          error.message,
                        ),
                      ),
                    ),
                  ),
              );
            },
          },
        }),
      catch: (error) =>
        new RunnerError({
          message: `Exploration failed: ${messageOf(error)}`,
        }),
    }).pipe(
      Effect.map((value) => ({ ok: true as const, value })),
      Effect.catchAll((error) =>
        Effect.succeed({ ok: false as const, error: error.message }),
      ),
    );

    const durationMs = Date.now() - started;
    if (outcome.ok) {
      sink.system(
        `[explorer] finished · ${outcome.value.pages.length} page(s) · ${(
          durationMs / 1000
        ).toFixed(1)}s`,
      );
    } else {
      sink.system(`[explorer] ${outcome.error}`);
    }
    yield* Effect.promise(() => sink.close());

    yield* convex
      .finishWebExploration({
        explorationId: job.explorationId,
        status: outcome.ok ? "completed" : "error",
        durationMs,
        artifactDir: job.artifactKey,
        error: outcome.ok ? undefined : outcome.error,
      })
      .pipe(Effect.catchAll(() => Effect.void));
  });

const executeWebRun = (job: Extract<ClaimedJob, { kind: "executeWeb" }>) =>
  Effect.gen(function* () {
    const config = yield* AppConfig;
    const convex = yield* ConvexService;
    const sink = createSink((lines) =>
      convex.appendLogs(job.runId, "website", lines),
    );
    const started = Date.now();
    sink.system(
      `[executor] ${job.testName} · ${job.cases.length} case(s) · ${job.baseUrl}`,
    );

    const outcome = yield* Effect.tryPromise({
      try: () =>
        executeWebCases(job, {
          artifactsDir: config.artifactsDir,
          sink: {
            log: (line) => sink.system(`[executor] ${line}`),
            markRunning: async (resultId) => {
              await Effect.runPromise(
                convex.markWebResultRunning(resultId).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() =>
                      console.error(
                        "[runner] mark result running failed:",
                        error.message,
                      ),
                    ),
                  ),
                ),
              );
            },
            saveResult: async (resultId, payload) => {
              await Effect.runPromise(
                convex.saveWebResult(resultId, payload).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() =>
                      console.error(
                        "[runner] save result failed:",
                        error.message,
                      ),
                    ),
                  ),
                ),
              );
            },
            isCanceled: async () =>
              await Effect.runPromise(
                convex.isWebRunCanceled(job.runId).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() => {
                      console.error(
                        "[runner] cancel check failed:",
                        error.message,
                      );
                      return false;
                    }),
                  ),
                ),
              ),
          },
        }),
      catch: (error) =>
        new RunnerError({
          message: `Browser execution failed: ${messageOf(error)}`,
        }),
    }).pipe(
      Effect.map((value) => ({ ok: true as const, value })),
      Effect.catchAll((error) =>
        Effect.succeed({ ok: false as const, error: error.message }),
      ),
    );

    const durationMs = Date.now() - started;
    if (outcome.ok) {
      const passed = outcome.value.results.filter(
        (item) => item.status === "passed",
      ).length;
      sink.system(
        `[executor] finished · ${passed}/${outcome.value.results.length} passed · ${
          outcome.value.canceled ? "canceled · " : ""
        }${(durationMs / 1000).toFixed(1)}s`,
      );
    } else {
      sink.system(`[executor] ${outcome.error}`);
      for (const testCase of job.cases) {
        yield* convex
          .saveWebResult(testCase.resultId, {
            status: "blocked",
            actualResult: `Execution engine could not start: ${outcome.error}`,
            durationMs: 0,
            evidence: [],
            consoleErrors: [],
            networkFailures: [],
            logs: [outcome.error],
            verification: {
              performed: false,
              passed: false,
              detail: "Execution engine setup failed.",
            },
          })
          .pipe(Effect.catchAll(() => Effect.void));
      }
    }
    yield* Effect.promise(() => sink.close());

    yield* convex
      .finishWebRun({
        runId: job.runId,
        status: outcome.ok
          ? outcome.value.canceled
            ? "aborted"
            : "completed"
          : "error",
        durationMs,
        error: outcome.ok ? undefined : outcome.error,
      })
      .pipe(Effect.catchAll(() => Effect.void));
  });

const executeQaAgent = (job: Extract<ClaimedJob, { kind: "runQaAgent" }>) =>
  Effect.gen(function* () {
    const config = yield* AppConfig;
    const convex = yield* ConvexService;
    const sink = createSink((lines) =>
      convex.appendLogs(job.executionId, "website", lines),
    );
    const started = Date.now();
    sink.system(
      `[qa] ${job.testName} · ${job.goals.length} goal(s) · mode ${job.agentMode} · ${job.baseUrl}`,
    );
    sink.system(`[qa] artifacts: ${job.artifactKey}`);

    const outcome = yield* Effect.tryPromise({
      try: () =>
        runQaAgent(job, {
          artifactsDir: config.artifactsDir,
          concurrency: config.qaGoalConcurrency,
          recordVideo: config.qaRecordVideo,
          sink: {
            log: (line) => sink.system(`[qa] ${line}`),
            markRunning: async (goalId) => {
              await Effect.runPromise(
                convex.markQaGoalRunning(job.executionId, goalId).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() =>
                      console.error("[runner] mark goal running failed:", error.message),
                    ),
                  ),
                ),
              );
            },
            recordStep: async (step) => {
              await Effect.runPromise(
                convex.recordQaStep(job.executionId, step).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() =>
                      console.error("[runner] record step failed:", error.message),
                    ),
                  ),
                ),
              );
            },
            saveResult: async (payload) => {
              await Effect.runPromise(
                convex.saveQaGoalResult(job.executionId, payload).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() =>
                      console.error("[runner] save goal result failed:", error.message),
                    ),
                  ),
                ),
              );
            },
            isCanceled: async () =>
              await Effect.runPromise(
                convex.isQaCanceled(job.executionId).pipe(
                  Effect.catchAll((error) =>
                    Effect.sync(() => {
                      console.error("[runner] cancel check failed:", error.message);
                      return false;
                    }),
                  ),
                ),
              ),
          },
        }),
      catch: (error) =>
        new RunnerError({
          message: `QA agent failed: ${messageOf(error)}`,
        }),
    }).pipe(
      Effect.map((value) => ({ ok: true as const, value })),
      Effect.catchAll((error) =>
        Effect.succeed({ ok: false as const, error: error.message }),
      ),
    );

    const durationMs = Date.now() - started;
    let status: "completed" | "aborted" | "error" = "completed";
    let summary = "";
    if (outcome.ok) {
      const results = outcome.value.results;
      const counts = results.reduce<Record<string, number>>((acc, item) => {
        acc[item.verdict] = (acc[item.verdict] ?? 0) + 1;
        return acc;
      }, {});
      summary = results
        .map((item) => `${item.verdict} (${item.assertions.length} assertion(s))`)
        .join(", ");
      if (outcome.value.canceled) status = "aborted";
      sink.system(
        `[qa] finished · ${Object.entries(counts)
          .map(([verdict, count]) => `${count} ${verdict}`)
          .join(" · ")} · ${(durationMs / 1000).toFixed(1)}s`,
      );
    } else {
      status = "error";
      summary = outcome.error;
      sink.system(`[qa] ${outcome.error}`);
    }
    yield* Effect.promise(() => sink.close());

    yield* convex
      .finishQaExecution({
        executionId: job.executionId,
        status,
        durationMs,
        summary: summary || "Execution finished.",
        error: outcome.ok ? undefined : outcome.error,
        artifactDir: job.artifactKey,
      })
      .pipe(Effect.catchAll(() => Effect.void));
  });

const executeExploreQa = (job: Extract<ClaimedJob, { kind: "exploreQa" }>) =>
  Effect.gen(function* () {
    const config = yield* AppConfig;
    const convex = yield* ConvexService;
    const started = Date.now();

    const call = async (effect: Effect.Effect<void, RunnerError>) => {
      await Effect.runPromise(
        effect.pipe(
          Effect.catchAll((error) =>
            Effect.sync(() =>
              console.error("[runner] exploratory run update failed:", error.message),
            ),
          ),
        ),
      );
    };

    const outcome = yield* Effect.tryPromise({
      try: () =>
        runExploreAgent(job, {
          artifactsDir: config.artifactsDir,
          sink: {
            log: (line) => console.log(`[explore] ${line}`),
            agent: (agent) =>
              call(
                convex.reportExploreAgent({
                  runId: job.runId,
                  key: agent.key,
                  name: agent.name,
                  area: agent.area,
                  focus: agent.focus,
                  status: agent.status,
                  summary: agent.summary,
                  error: agent.error,
                  steps: agent.steps,
                  cases: agent.cases,
                  issues: agent.issues,
                  bugs: agent.bugs,
                  startedAt: agent.startedAt,
                  finishedAt: agent.finishedAt,
                  durationMs: agent.durationMs,
                }),
              ),
            event: (event) =>
              call(
                convex.appendExploreEvents(job.runId, [
                  {
                    agentKey: event.agentKey,
                    kind: event.kind,
                    message: event.message,
                    detail: event.detail,
                    createdAt: event.createdAt,
                  },
                ]),
              ),
            finding: (finding) =>
              call(convex.saveExploreFinding(job.runId, finding)),
          },
        }),
      catch: (error) =>
        new RunnerError({
          message: `Exploratory agent failed: ${messageOf(error)}`,
        }),
    }).pipe(
      Effect.map((value) => ({ ok: true as const, value })),
      Effect.catchAll((error) =>
        Effect.succeed({ ok: false as const, error: error.message }),
      ),
    );

    const durationMs = Date.now() - started;
    const summary = outcome.ok
      ? outcome.value.summary
      : outcome.error;
    yield* convex
      .finishExploreRun({
        runId: job.runId,
        status: outcome.ok && !outcome.value.error ? "completed" : "error",
        durationMs,
        summary,
        error: outcome.ok ? outcome.value.error : outcome.error,
      })
      .pipe(Effect.catchAll(() => Effect.void));
  });

const executeJob = (job: ClaimedJob) => {
  if (job.kind === "exploreWeb") return executeExploreWeb(job);
  if (job.kind === "executeWeb") return executeWebRun(job);
  if (job.kind === "runQaAgent") return executeQaAgent(job);
  if (job.kind === "exploreQa") return executeExploreQa(job);
  return Effect.void;
};

const markFailed = (job: ClaimedJob, message: string) =>
  Effect.gen(function* () {
    const convex = yield* ConvexService;
    if (job.kind === "exploreWeb") {
      yield* convex
        .finishWebExploration({
          explorationId: job.explorationId,
          status: "error",
          durationMs: 0,
          error: message,
        })
        .pipe(Effect.catchAll(() => Effect.void));
      return;
    }
    if (job.kind === "executeWeb") {
      for (const testCase of job.cases) {
        yield* convex
          .saveWebResult(testCase.resultId, {
            status: "blocked",
            actualResult: message,
            durationMs: 0,
            evidence: [],
            consoleErrors: [],
            networkFailures: [],
            logs: [message],
            verification: {
              performed: false,
              passed: false,
              detail: "Runner job failed before verification.",
            },
          })
          .pipe(Effect.catchAll(() => Effect.void));
      }
      yield* convex
        .finishWebRun({
          runId: job.runId,
          status: "error",
          durationMs: 0,
          error: message,
        })
        .pipe(Effect.catchAll(() => Effect.void));
      return;
    }
    if (job.kind === "runQaAgent") {
      yield* convex
        .finishQaExecution({
          executionId: job.executionId,
          status: "error",
          durationMs: 0,
          summary: message,
          error: message,
        })
        .pipe(Effect.catchAll(() => Effect.void));
      return;
    }
    if (job.kind === "exploreQa") {
      yield* convex
        .finishExploreRun({
          runId: job.runId,
          status: "error",
          durationMs: 0,
          summary: message,
          error: message,
        })
        .pipe(Effect.catchAll(() => Effect.void));
      return;
    }
  });

const heartbeat = Effect.gen(function* () {
  const config = yield* AppConfig;
  const convex = yield* ConvexService;
  const clis = yield* attempt("Detect local CLIs", () => detectClis());
  yield* convex.heartbeat({
    version: config.version,
    artifactsUrl: config.artifactsUrl,
    host: os.hostname(),
    pid: process.pid,
    clis,
  });
});

const retention = Effect.gen(function* () {
  const config = yield* AppConfig;
  const result = yield* Effect.tryPromise({
    try: () =>
      pruneArtifacts({
        dir: config.artifactsDir,
        keepDays: config.artifactsKeepDays,
        keepDirs: config.artifactsKeepDirs,
      }),
    catch: (error) =>
      new RunnerError({
        message: `Cannot prune artifact directory: ${messageOf(error)}`,
        cause: error,
      }),
  });

  if (result.failed.length > 0) {
    console.error(
      `[runner] artifacts: failed to remove ${result.failed.length} folder(s): ${result.failed.join(", ")}`,
    );
  }
  if (result.removed.length > 0) {
    console.log(
      `[runner] artifacts: removed ${result.removed.length}, freed ${formatBytes(result.freedBytes)}, ${result.remaining} kept`,
    );
  }
});

const pruneArtifactsSafely = retention.pipe(
  Effect.catchAll((error) =>
    Effect.sync(() =>
      console.error("[runner] artifact retention failed:", messageOf(error)),
    ),
  ),
);

const loop = Effect.gen(function* () {
  const convex = yield* ConvexService;
  let idleLogged = false;

  while (true) {
    const job = yield* convex.claimNext().pipe(
      Effect.catchAll((error) =>
        Effect.sync(() => {
          console.error("[runner] claim failed:", error.message);
          return null as ClaimedJob | null;
        }),
      ),
    );

    if (!job) {
      if (!idleLogged) {
        console.log("[runner] idle, waiting for jobs…");
        idleLogged = true;
      }
      yield* Effect.sleep("2 seconds");
      continue;
    }

    idleLogged = false;
    const jobId =
      job.kind === "exploreWeb"
        ? job.explorationId
        : job.kind === "runQaAgent"
          ? job.executionId
          : job.runId;
    const jobName = job.testName;
    console.log(
      `[runner] picked ${job.kind} job ${jobId} (${jobName})`,
    );

    yield* executeJob(job).pipe(
      Effect.catchAll((error: unknown) =>
        Effect.gen(function* () {
          const message =
            error instanceof Error ? error.message : String(error);
          console.error(
            `[runner] job ${jobId} failed:`,
            message,
          );
          yield* markFailed(job, message);
        }),
      ),
    );
    console.log(`[runner] job ${jobId} finished`);
    yield* pruneArtifactsSafely;
  }
});

const program = Effect.gen(function* () {
  const config = yield* AppConfig;
  const convex = yield* ConvexService;

  const server = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        startArtifactServer({
          dir: config.artifactsDir,
          port: config.port,
          version: config.version,
          repoRoot: config.root,
        }),
      catch: (error) =>
        new RunnerError({
          message: `Cannot start artifact server on port ${config.port}: ${String(error)}`,
          cause: error,
        }),
    }),
    (instance) => Effect.sync(() => instance.close()),
  );

  console.log(
    `[runner] fharQA runner v${config.version} · artifacts ${config.artifactsUrl} · target ${config.qaBaseUrl}`,
  );
  console.log(`[runner] convex ${config.convexUrl}`);
  void server;

  yield* Effect.fork(
    Effect.repeat(
      heartbeat.pipe(
        Effect.catchAll((error) =>
          Effect.sync(() =>
            console.error("[runner] heartbeat failed:", messageOf(error)),
          ),
        ),
      ),
      Schedule.spaced("10 seconds"),
    ),
  );

  yield* pruneArtifactsSafely;
  yield* loop;
});

function main() {
  const config = (() => {
    try {
      return loadConfig();
    } catch (error) {
      console.error(
        `[runner] ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exit(1);
    }
  })();

  process.on("SIGINT", () => {
    console.log("\n[runner] shutting down");
    process.exit(0);
  });
  process.on("SIGTERM", () => process.exit(0));

  const MainLayer = Layer.mergeAll(
    ConvexServiceLive,
    ProcessRunnerLive,
  ).pipe(Layer.provideMerge(Layer.succeed(AppConfig, config)));

  Effect.runPromise(
    program.pipe(Effect.scoped, Effect.provide(MainLayer)),
  ).catch((error) => {
    console.error("[runner] fatal:", error);
    process.exit(1);
  });
}

main();
