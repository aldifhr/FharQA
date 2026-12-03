import type { CDPSession, Frame, Page } from "playwright";

export interface LiveSessionMeta {
  executionId: string;
  goalId: string;
  title: string;
  url: string;
  status: "live" | "finished";
  startedAt: number;
  updatedAt: number;
  frameAt: number | null;
  frameCount: number;
}

interface LiveSession extends LiveSessionMeta {
  frame: Buffer | null;
}

const FINISHED_TTL_MS = 5 * 60 * 1000;
const MIN_FRAME_INTERVAL_MS = 250;

function keyOf(executionId: string, goalId: string): string {
  return `${executionId}:${goalId}`;
}

/**
 * In-memory registry of live browser frames for the dashboard.
 *
 * Frames never touch Convex or the artifact directory: the runner keeps only the
 * latest JPEG per goal and serves it from the artifact server. The registry is
 * process-local, so a runner restart drops live views, which is expected.
 */
class LiveHub {
  private sessions = new Map<string, LiveSession>();

  start(meta: { executionId: string; goalId: string; title: string; url?: string }) {
    const now = Date.now();
    const key = keyOf(meta.executionId, meta.goalId);
    this.sessions.set(key, {
      executionId: meta.executionId,
      goalId: meta.goalId,
      title: meta.title,
      url: meta.url ?? "",
      status: "live",
      startedAt: now,
      updatedAt: now,
      frameAt: null,
      frameCount: 0,
      frame: null,
    });
  }

  navigate(executionId: string, goalId: string, url: string) {
    const session = this.sessions.get(keyOf(executionId, goalId));
    if (!session) return;
    session.url = url;
    session.updatedAt = Date.now();
  }

  pushFrame(executionId: string, goalId: string, frame: Buffer) {
    const session = this.sessions.get(keyOf(executionId, goalId));
    if (!session || session.status !== "live") return;
    const now = Date.now();
    session.frame = frame;
    session.frameAt = now;
    session.updatedAt = now;
    session.frameCount += 1;
  }

  finish(executionId: string, goalId: string) {
    const session = this.sessions.get(keyOf(executionId, goalId));
    if (!session) return;
    session.status = "finished";
    session.updatedAt = Date.now();
  }

  list(executionId: string): LiveSessionMeta[] {
    this.prune();
    return [...this.sessions.values()]
      .filter((session) => session.executionId === executionId)
      .sort((a, b) => a.startedAt - b.startedAt)
      .map(({ frame: _frame, ...meta }) => meta);
  }

  getFrame(
    executionId: string,
    goalId: string,
  ): { frame: Buffer; meta: LiveSessionMeta } | null {
    this.prune();
    const session = this.sessions.get(keyOf(executionId, goalId));
    if (!session?.frame) return null;
    const { frame, ...meta } = session;
    return { frame, meta };
  }

  private prune() {
    const now = Date.now();
    for (const [key, session] of this.sessions) {
      if (
        session.status === "finished" &&
        now - session.updatedAt > FINISHED_TTL_MS
      ) {
        this.sessions.delete(key);
      }
    }
  }
}

export const liveHub = new LiveHub();

export interface LiveViewHandle {
  stop: () => Promise<void>;
}

const NOOP_HANDLE: LiveViewHandle = {
  stop: async () => undefined,
};

/**
 * Streams the goal's page as a low-rate JPEG screencast over CDP.
 *
 * Every failure is non-fatal: the QA run keeps working without a live view.
 * Password inputs are always masked by the browser, and the agent never types
 * configured credentials (the harness does), so no secret should be painted.
 */
export async function startLiveView(
  page: Page,
  meta: { executionId: string; goalId: string; title: string },
): Promise<LiveViewHandle> {
  liveHub.start({ ...meta, url: page.url() });

  const onNavigated = (frame: Frame) => {
    try {
      if (frame.page() === page) {
        liveHub.navigate(meta.executionId, meta.goalId, frame.url());
      }
    } catch {
      // Ignore frames that closed while the event was delivered.
    }
  };
  page.on("framenavigated", onNavigated);

  let session: CDPSession | null = null;
  try {
    session = await page.context().newCDPSession(page);
    let lastFrameAt = 0;

    session.on("Page.screencastFrame", (event: { data: string; sessionId: number }) => {
      const now = Date.now();
      if (now - lastFrameAt >= MIN_FRAME_INTERVAL_MS) {
        lastFrameAt = now;
        try {
          liveHub.navigate(meta.executionId, meta.goalId, page.url());
          liveHub.pushFrame(
            meta.executionId,
            meta.goalId,
            Buffer.from(event.data, "base64"),
          );
        } catch {
          // Drop malformed frames.
        }
      }
      void session
        ?.send("Page.screencastFrameAck", { sessionId: event.sessionId })
        .catch(() => undefined);
    });

    await session.send("Page.startScreencast", {
      format: "jpeg",
      quality: 45,
      maxWidth: 1280,
      maxHeight: 720,
      everyNthFrame: 1,
    });

    return {
      stop: async () => {
        page.off("framenavigated", onNavigated);
        await session?.send("Page.stopScreencast").catch(() => undefined);
        await session?.detach().catch(() => undefined);
        liveHub.finish(meta.executionId, meta.goalId);
      },
    };
  } catch {
    page.off("framenavigated", onNavigated);
    liveHub.finish(meta.executionId, meta.goalId);
    return NOOP_HANDLE;
  }
}
