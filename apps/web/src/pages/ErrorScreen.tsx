import { useState } from "react";
import { Button, Card } from "../components/ui";

function describe(error: unknown): { message: string; stack: string | null } {
  if (error instanceof Error) {
    return {
      message: error.message || error.name || "Unknown error",
      stack: error.stack ?? null,
    };
  }
  if (typeof error === "string") {
    return { message: error, stack: null };
  }
  try {
    return { message: JSON.stringify(error), stack: null };
  } catch {
    return { message: String(error), stack: null };
  }
}

export function ErrorScreen({
  error,
  reset,
}: {
  error: unknown;
  reset: () => void;
}) {
  const { message, stack } = describe(error);
  const [copied, setCopied] = useState(false);
  const isDev = import.meta.env.DEV;

  async function copyDetails() {
    const payload = [
      `message: ${message}`,
      `url: ${window.location.href}`,
      stack ? `\n${stack}` : "",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10 max-[480px]:px-3">
      <div className="flex w-full max-w-[620px] flex-col gap-4">
        <div className="flex items-center gap-2 text-[11px] tracking-[0.08em] uppercase text-faint">
          <span className="size-[6px] rounded-full bg-down" aria-hidden="true" />
          Runtime error
          {isDev ? (
            <span className="rounded-full border border-line bg-soft px-2 py-[1px] text-[10px] normal-case tracking-normal">
              development
            </span>
          ) : null}
        </div>

        <Card className="flex flex-col gap-3">
          <h1
            className="text-[22px] font-semibold tracking-[-0.02em]"
            role="alert"
          >
            This screen hit a runtime error
          </h1>
          <p className="text-[13px] text-faint">
            The app caught the exception before it blanked the page. Nothing was
            submitted. Retry the render, or reload if the error keeps coming
            back.
          </p>

          <pre
            className="max-h-[220px] overflow-auto rounded-[10px] border border-down/25 bg-down/10 px-3 py-2.5 font-mono text-[12.5px] leading-[1.6] whitespace-pre-wrap break-words text-down"
            aria-live="polite"
          >
            <code>{message}</code>
          </pre>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={reset}>
              Try again
            </Button>
            <Button variant="ghost" onClick={() => window.location.reload()}>
              Reload app
            </Button>
            <Button variant="ghost" onClick={() => void copyDetails()}>
              {copied ? "Copied" : "Copy details"}
            </Button>
            <code className="ml-auto max-w-[230px] overflow-hidden text-[11px] text-ellipsis whitespace-nowrap text-faint">
              {window.location.pathname}
            </code>
          </div>

          {stack ? (
            <details className="mt-1 rounded-[10px] border border-line bg-soft/40 px-3 py-2">
              <summary className="cursor-pointer text-[11.5px] text-faint select-none">
                Technical details
              </summary>
              <pre className="mt-2 max-h-[280px] overflow-auto font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap break-words text-ink-2">
                <code>{stack}</code>
              </pre>
            </details>
          ) : null}

          <p className="border-t border-line pt-3 text-[11.5px] text-faint">
            {isDev
              ? "Check the terminal and browser console for the original stack. Fixing the code and saving the file hot-reloads this screen."
              : "If this keeps happening, reload the page. If it persists, report the path and message shown above."}
          </p>
        </Card>
      </div>
    </div>
  );
}
