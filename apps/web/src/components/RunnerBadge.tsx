import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { m, useReducedMotion } from "framer-motion";
import { api } from "@convex/_generated/api";
import { timeAgo } from "../lib/format";

export function useTick(intervalMs = 5000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
}

export function RunnerBadge({ compact = false }: { compact?: boolean }) {
  const runner = useQuery(api.runner.status, {});
  useTick(5000);
  const reduce = useReducedMotion();
  const online = runner ? Date.now() - runner.lastSeen < 30_000 : false;
  const pulse = online && !reduce;

  return (
    <div
      className={`flex items-start gap-[9px] rounded-[11px] border border-line bg-card ${
        compact ? "px-[9px] py-1.5" : "px-[11px] py-2.5"
      }`}
    >
      <m.span
        className={`mt-[5px] size-[7px] shrink-0 rounded-full ${
          online
            ? "bg-live shadow-[0_0_0_3px_color-mix(in_srgb,var(--live)_16%,transparent)]"
            : "bg-faint"
        }`}
        animate={pulse ? { opacity: [1, 0.5, 1], scale: [1, 1.2, 1] } : undefined}
        transition={
          pulse
            ? { duration: 2.4, repeat: Infinity, ease: "easeInOut" }
            : undefined
        }
      />
      <div>
        <strong className="block text-xs font-semibold max-lg:text-[11.5px]">
          {online ? "Runner online" : "Runner offline"}
        </strong>
        <span className="block text-[11px] text-faint max-lg:hidden">
          {runner ? `last seen ${timeAgo(runner.lastSeen)}` : "never connected"}
        </span>
      </div>
    </div>
  );
}
