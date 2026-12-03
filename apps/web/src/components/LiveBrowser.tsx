import { useEffect, useState } from "react";
import { ExternalLink, Loader2, MonitorPlay } from "lucide-react";
import { runnerBaseUrl } from "../lib/format";
import { cn } from "../lib/utils";

interface LiveSession {
  goalId: string;
  title: string;
  url: string;
  status: "live" | "finished";
  frameAt: number | null;
  frameCount: number;
}

function frameUrl(executionId: string, goalId: string, tick: number) {
  return `${runnerBaseUrl}/api/live/${encodeURIComponent(executionId)}/${encodeURIComponent(goalId)}/frame?t=${tick}`;
}

function livePageUrl(executionId: string, goalId: string) {
  return `${runnerBaseUrl}/live/${encodeURIComponent(executionId)}/${encodeURIComponent(goalId)}`;
}

function pathOf(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

/**
 * Live JPEG screencast of the QA agent browser, served by the runner.
 *
 * The runner keeps the latest frame in memory, so polling a cached URL is
 * enough and no WebSocket is needed. Frames are intentionally low-rate.
 */
export function LiveBrowser({
  executionId,
  goalId,
  active,
  className,
}: {
  executionId: string | null;
  goalId?: string | null;
  active: boolean;
  className?: string;
}) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [tick, setTick] = useState(0);
  const [unreachable, setUnreachable] = useState(false);

  useEffect(() => {
    if (!executionId) {
      setSessions([]);
      return;
    }
    let stopped = false;
    const load = async () => {
      try {
        const response = await fetch(
          `${runnerBaseUrl}/api/live/${encodeURIComponent(executionId)}`,
          { cache: "no-store" },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = (await response.json()) as {
          sessions?: LiveSession[];
        };
        if (!stopped) {
          setSessions(payload.sessions ?? []);
          setUnreachable(false);
        }
      } catch {
        if (!stopped) {
          setSessions([]);
          setUnreachable(true);
        }
      }
    };
    void load();
    const timer = setInterval(load, 1500);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [executionId]);

  const visible = sessions.filter(
    (session) =>
      session.frameAt !== null && (!goalId || session.goalId === goalId),
  );

  useEffect(() => {
    if (visible.length === 0) return;
    const timer = setInterval(() => setTick((value) => value + 1), 900);
    return () => clearInterval(timer);
  }, [visible.length]);

  if (!active && visible.length === 0) return null;
  if (unreachable && !active) return null;

  return (
    <section
      data-testid="qa-live-browser"
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex items-center gap-1.5">
        <MonitorPlay size={13} className="text-brand" />
        <h3 className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">
          Live browser
        </h3>
        {active ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-live/40 px-1.5 py-px text-[9.5px] font-medium tracking-[0.04em] text-live uppercase">
            <span className="size-1.5 animate-pulse rounded-full bg-live" />
            Live
          </span>
        ) : null}
        <span className="ml-auto font-mono text-[10px] text-faint">
          {visible.length > 0 ? `${visible.length} view` : "waiting"}
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-line bg-soft/40">
          <span className="flex items-center gap-1.5 text-[11.5px] text-faint">
            {unreachable ? (
              "Runner is not reachable."
            ) : (
              <>
                <Loader2 size={12} className="animate-spin" />
                Waiting for the first frame…
              </>
            )}
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {visible.map((session) => (
            <figure key={session.goalId} className="m-0">
              <div className="group relative overflow-hidden rounded-lg border border-line bg-black">
                <img
                  src={frameUrl(executionId!, session.goalId, tick)}
                  alt={`Live browser for ${session.title}`}
                  className="aspect-video w-full object-contain"
                />
                <a
                  href={livePageUrl(executionId!, session.goalId)}
                  target="_blank"
                  rel="noreferrer"
                  title="Open the live browser in a new tab"
                  aria-label="Open the live browser in a new tab"
                  className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md bg-black/60 text-white/80 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <ExternalLink size={12} />
                </a>
                <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[9.5px] text-white/80">
                  {session.frameCount} frame
                  {session.frameCount === 1 ? "" : "s"}
                </span>
              </div>
              <figcaption className="mt-1 flex min-w-0 items-center gap-1.5 text-[10px] text-faint">
                <span className="truncate">{session.title}</span>
                <span className="shrink-0 font-mono">
                  {pathOf(session.url)}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
