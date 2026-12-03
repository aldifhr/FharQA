import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes } from "react";
import { m } from "framer-motion";
import { cn } from "../lib/utils";

const BUTTON_VARIANTS = {
  default:
    "border-line-strong bg-card text-ink hover:bg-soft",
  primary:
    "border-brand bg-brand font-[550] text-on-brand hover:border-transparent hover:bg-[color-mix(in_srgb,var(--accent)_88%,black)]",
  ghost:
    "border-transparent bg-transparent text-faint hover:bg-soft hover:text-ink",
  danger:
    "border-down/30 bg-down/10 text-down hover:bg-down/15",
  success:
    "border-up/30 bg-up/10 text-up hover:bg-up/15",
} as const;

export function Button({
  variant = "default",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "ghost" | "danger" | "success";
  size?: "sm" | "md";
}) {
  return (
    <button
      {...props}
      className={cn(
        "inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" && "h-[27px] rounded-[7px] px-[9px] text-xs",
        BUTTON_VARIANTS[variant],
        className,
      )}
    />
  );
}

export function Card({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div
      {...props}
      className={cn(
        "rounded-2xl border border-line bg-card p-[18px] shadow-[var(--shadow-card)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = {
  passed: "passed",
  failed: "failed",
  blocked: "blocked",
  skipped: "skipped",
  untested: "untested",
  queued: "queued",
  running: "running",
  error: "error",
  canceled: "canceled",
  in_progress: "in progress",
  completed: "completed",
  partial: "partial",
  aborted: "aborted",
  not_run: "not run",
  pending: "pending",
  needs_review: "needs review",
  potential: "potential",
  confirmed: "confirmed",
  rejected: "rejected",
  draft: "draft",
  approved: "approved",
  active: "active",
  archived: "archived",
};

const STATUS_TONES: Record<string, string> = {
  passed: "border-up/25 bg-up/10 text-up",
  completed: "border-up/25 bg-up/10 text-up",
  failed: "border-down/25 bg-down/10 text-down",
  error: "border-down/25 bg-down/10 text-down",
  running: "border-brand/25 bg-brand/10 text-brand",
  in_progress: "border-brand/25 bg-brand/10 text-brand",
  queued: "border-warn/30 bg-warn/10 text-warn",
  blocked: "border-warn/30 bg-warn/10 text-warn",
  partial: "border-warn/30 bg-warn/10 text-warn",
  pending: "border-line bg-soft text-faint",
  not_run: "border-line bg-soft text-faint",
  skipped: "border-line bg-soft text-faint",
  needs_review: "border-warn/30 bg-warn/10 text-warn",
  potential: "border-warn/30 bg-warn/10 text-warn",
  confirmed: "border-down/25 bg-down/10 text-down",
  rejected: "border-line bg-soft text-faint",
  draft: "border-warn/30 bg-warn/10 text-warn",
  approved: "border-up/25 bg-up/10 text-up",
  active: "border-brand/25 bg-brand/10 text-brand",
  archived: "border-line bg-soft text-faint",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 rounded-full border border-line bg-soft px-2.5 text-[11.5px] font-medium whitespace-nowrap text-faint",
        STATUS_TONES[status],
      )}
    >
      <span className="size-[5px] rounded-full bg-current" />
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

const PRIORITY_TONES: Record<string, string> = {
  critical: "border-down/30 text-down",
  high: "border-warn/30 text-warn",
};

export function PriorityPill({ priority }: { priority: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-[5px] border border-line px-[7px] text-[10px] font-semibold tracking-[0.03em] uppercase text-faint",
        PRIORITY_TONES[priority],
      )}
    >
      {priority}
    </span>
  );
}

export function Modal({
  title,
  children,
  onClose,
  footer,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <m.div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgb(20_20_24/0.36)] px-5 pt-[8vh] pb-5 backdrop-blur-[3px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      onMouseDown={onClose}
    >
      <m.div
        className={cn(
          "w-[min(520px,100%)] rounded-2xl border border-line bg-card shadow-[var(--shadow-pop)]",
          wide && "w-[min(700px,100%)]",
        )}
        initial={{ opacity: 0, y: -8, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="flex items-center justify-between border-b border-line px-[18px] py-[15px]">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <button
            type="button"
            className="cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-1 text-[13px] text-faint hover:bg-soft hover:text-ink"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </header>
        <div className="p-[18px]">{children}</div>
        {footer ? (
          <footer className="border-t border-line px-[18px] py-[13px]">
            {footer}
          </footer>
        ) : null}
      </m.div>
    </m.div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-[5px]">
      <span className="text-xs font-medium text-ink-2">{label}</span>
      {children}
      {hint ? <span className="text-[11px] text-faint">{hint}</span> : null}
    </label>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{title}</h1>
        {subtitle ? (
          <p className="mt-1 max-w-[80ch] text-[13px] text-faint">{subtitle}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-5 py-[22px] text-center text-faint">
      <div className="mb-0.5 grid size-[34px] place-items-center rounded-full border border-line">
        ◎
      </div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {children ? <p className="max-w-[52ch] text-[12.5px]">{children}</p> : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  );
}

const PROGRESS_TONES = {
  accent: "bg-brand",
  success: "bg-up",
  danger: "bg-down",
} as const;

export function ProgressBar({
  value,
  total,
  tone = "accent",
}: {
  value: number;
  total: number;
  tone?: "accent" | "success" | "danger";
}) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div
      className="my-2.5 h-[7px] overflow-hidden rounded-full bg-soft"
      role="progressbar"
      aria-valuenow={percent}
    >
      <div
        className={cn(
          "h-full rounded-[inherit] transition-[width] duration-300",
          PROGRESS_TONES[tone],
        )}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "success" | "danger" | "accent";
}) {
  return (
    <div className="flex min-w-0 flex-col gap-[3px] bg-card px-[18px] pt-[15px] pb-4 max-[700px]:px-3.5 max-[700px]:py-3">
      <span className="flex items-center gap-1.5 text-[12.5px] font-[450] text-ink-2">
        {label}
      </span>
      <span
        className={cn(
          "text-[30px] leading-[1.15] font-semibold tracking-[-0.03em] tabular-nums text-ink max-[700px]:text-[25px]",
          tone === "danger" && "text-down",
        )}
      >
        {value}
      </span>
      {hint ? (
        <span className="overflow-hidden text-[11.5px] text-ellipsis whitespace-nowrap text-faint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="mb-3.5 rounded-[10px] border border-down/25 bg-down/10 px-[13px] py-2.5 text-[12.5px] text-down">
      {children}
    </div>
  );
}

export const inputClassName =
  "h-9 w-full rounded-lg border border-line-strong bg-card px-[11px] text-[13px] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-faint focus:border-brand focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_14%,transparent)]";

/* Shared Tailwind recipes for the repeated dashboard patterns. */

export const formClassName = "flex flex-col gap-[13px]";

export const formGridClassName =
  "grid grid-cols-2 gap-3 max-[700px]:grid-cols-1";

export const modalActionsClassName =
  "-mx-[18px] -mb-[18px] mt-[18px] flex justify-end gap-2 border-t border-line px-[18px] py-[13px]";

export const splitClassName =
  "grid grid-cols-[292px_minmax(0,1fr)] items-start gap-3.5 max-lg:grid-cols-1";

export const listPanelClassName = "sticky top-5 p-3.5 max-lg:static";

export const listClassName = "flex flex-col gap-0.5";

export const listItemClassName =
  "flex cursor-pointer items-center justify-between gap-2.5 rounded-[9px] border px-2.5 py-[9px] text-left font-[inherit] text-ink";

export const listItemActiveClassName = "border-brand/20 bg-brand/10";

export const cardHeadClassName =
  "mb-3.5 flex items-start justify-between gap-3";

export const tagClassName =
  "inline-flex h-5 items-center rounded-md border border-line bg-soft px-[7px] font-mono text-[10.5px] whitespace-nowrap text-faint";

export const tagsClassName = "mt-1 flex flex-wrap gap-[5px]";

export const tableWrapClassName = "-mx-[18px] -mb-[18px] overflow-x-auto";

export const tableClassName =
  "w-full border-collapse text-[12.5px] tabular-nums [&_tbody_tr:hover]:bg-soft/60 [&_tbody_tr:last-child_td]:border-b-0";

export const thClassName =
  "border-b border-line px-3.5 py-2 text-left text-[11px] font-medium whitespace-nowrap text-faint";

export const tdClassName = "border-b border-line px-3.5 py-[11px] align-middle";

export const cellActionsClassName = "text-right whitespace-nowrap";

export const loadingClassName = "py-8 text-[13px] text-faint";

export const textareaClassName = cn(
  inputClassName,
  "h-auto resize-y py-[9px] leading-normal",
);

export const selectClassName = cn(inputClassName, "cursor-pointer");

export const smallSelectClassName = cn(
  selectClassName,
  "h-7 w-auto rounded-[7px] py-0 pl-[9px] text-xs",
);

export function TextInput({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputClassName, className)} />;
}

const LOG_TONES: Record<string, string> = {
  stderr: "text-[#ff9b9f]",
  system: "text-[#8ea6ff]",
};

export function LogPane({
  lines,
  empty = "No output yet.",
}: {
  lines: Array<{ _id?: string; line: string; stream: string; ts: number }>;
  empty?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [lines.length]);

  if (lines.length === 0) {
    return (
      <div className="grid h-[380px] place-items-center rounded-[10px] border border-line bg-[#0e1116] px-3 py-2.5 font-mono text-[12.5px] text-[#6b7a8a]">
        {empty}
      </div>
    );
  }

  return (
    <div
      className="h-[380px] overflow-y-auto rounded-[10px] border border-line bg-[#0e1116] px-3 py-2.5 font-mono text-[11.5px] leading-[1.65] text-[#c3d1de]"
      ref={ref}
    >
      {lines.map((entry, index) => (
        <div
          key={entry._id ?? `${entry.ts}-${index}`}
          className="grid grid-cols-[72px_minmax(0,1fr)] gap-2.5 whitespace-pre-wrap break-words"
        >
          <span className="text-[#54636f] select-none">
            {new Date(entry.ts).toLocaleTimeString([], { hour12: false })}
          </span>
          <span className={cn("text-[#c3d1de]", LOG_TONES[entry.stream])}>
            {entry.line}
          </span>
        </div>
      ))}
    </div>
  );
}
