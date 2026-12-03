import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { Context, Duration, Effect, Layer, Stream } from "effect";
import { ProcessError } from "./types";
import type { LogLine, LogStream } from "./types";

export interface ProcessSpec {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  onLine: (line: LogLine) => void;
}

export interface ProcessResult {
  code: number | null;
  timedOut: boolean;
}

export interface ProcessRunnerShape {
  run(spec: ProcessSpec): Effect.Effect<ProcessResult, ProcessError>;
}

export class ProcessRunner extends Context.Tag("ProcessRunner")<
  ProcessRunner,
  ProcessRunnerShape
>() {}

function drain(
  readable: Readable,
  stream: LogStream,
  onLine: (line: LogLine) => void,
) {
  const lines = createInterface({ input: readable, crlfDelay: Infinity });
  return Stream.fromAsyncIterable<string, ProcessError>(lines, (error) =>
    new ProcessError({
      message: `Failed to read ${stream}: ${String(error)}`,
      cause: error,
    }),
  ).pipe(
    Stream.runForEach((line) =>
      Effect.sync(() => {
        onLine({ stream, line, ts: Date.now() });
      }),
    ),
  );
}

function waitForExit(child: ChildProcess) {
  return Effect.async<number | null, ProcessError>((resume) => {
    const onExit = (code: number | null) => resume(Effect.succeed(code));
    const onError = (error: Error) =>
      resume(Effect.fail(new ProcessError({ message: error.message, cause: error })));
    child.once("exit", onExit);
    child.once("error", onError);
    return Effect.sync(() => {
      child.off("exit", onExit);
      child.off("error", onError);
    });
  });
}

function release(child: ChildProcess) {
  return Effect.sync(() => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill("SIGTERM");
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }, 3000);
    timer.unref();
  });
}

const run = (spec: ProcessSpec) => {
  const body = Effect.gen(function* () {
    const child = yield* Effect.acquireRelease(
      Effect.try({
        try: () =>
          spawn(spec.command, spec.args, {
            cwd: spec.cwd,
            env: { ...process.env, ...spec.env },
            stdio: ["ignore", "pipe", "pipe"],
          }),
        catch: (error) =>
          new ProcessError({
            message: `Failed to start ${spec.command}: ${String(error)}`,
            cause: error,
          }),
      }),
      release,
    );

    const stdout = child.stdout;
    const stderr = child.stderr;
    if (!stdout || !stderr) {
      return yield* Effect.fail(
        new ProcessError({ message: "Process did not expose stdout/stderr" }),
      );
    }

    const results = yield* Effect.all(
      [
        drain(stdout, "stdout", spec.onLine),
        drain(stderr, "stderr", spec.onLine),
        waitForExit(child),
      ],
      { concurrency: "unbounded" },
    );
    const exitCode = results[2];

    return { code: exitCode, timedOut: false } satisfies ProcessResult;
  }).pipe(Effect.scoped);

  return body.pipe(
    Effect.timeoutFail({
      duration: Duration.millis(spec.timeoutMs ?? 30 * 60 * 1000),
      onTimeout: () =>
        new ProcessError({
          message: `${spec.command} timed out after ${Math.round(
            (spec.timeoutMs ?? 30 * 60 * 1000) / 1000,
          )}s`,
        }),
    }),
  );
};

export const ProcessRunnerLive = Layer.succeed(ProcessRunner, { run });
