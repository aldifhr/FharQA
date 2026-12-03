import { useEffect, useRef, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { AnimatePresence, m } from "framer-motion";
import { ChevronDown, Trash2 } from "lucide-react";
import { cn } from "../lib/utils";

type Project = {
  _id: Id<"projects">;
  name: string;
};

function initials(name: string): string {
  return name
    .split(/[\s-_]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export function ProjectSwitcher({
  projects,
  selectedProjectId,
  onSelect,
  onNew,
  onDelete,
  variant = "card",
}: {
  projects: Project[] | undefined;
  selectedProjectId: Id<"projects"> | null;
  onSelect: (projectId: Id<"projects">) => void;
  onNew: () => void;
  onDelete?: (projectId: Id<"projects">, name: string) => void;
  variant?: "card" | "compact";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = projects?.find((item) => item._id === selectedProjectId);
  const compact = variant === "compact";
  const triggerLabel = selected
    ? `Switch project, current ${selected.name}`
    : "Switch project";

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>(
      "[data-project-option], [data-project-menu-empty]",
    );
    first?.setAttribute("tabindex", "-1");
    first?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      className={compact ? "relative min-w-0 flex-1" : "relative max-lg:w-full"}
      ref={rootRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setOpen(false);
        }
      }}
    >
      {compact ? (
        <button
          ref={triggerRef}
          type="button"
          className="flex h-9 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-transparent bg-none px-1.5 text-left font-[inherit] text-ink transition-colors enabled:hover:bg-soft aria-expanded:bg-soft disabled:cursor-default disabled:opacity-60"
          aria-haspopup="true"
          aria-expanded={open}
          aria-controls="project-switcher"
          aria-label={triggerLabel}
          disabled={projects === undefined}
          onClick={() => setOpen((value) => !value)}
        >
          <span
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand text-[11px] font-bold text-on-brand"
            aria-hidden="true"
          >
            {selected ? initials(selected.name) : "—"}
          </span>
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">
            {selected?.name ?? "No project selected"}
          </span>
          <ChevronDown
            size={13}
            className={cn(
              "shrink-0 text-faint transition-transform",
              open ? "rotate-180" : "rotate-0",
            )}
            aria-hidden="true"
          />
        </button>
      ) : (
        <div className="flex items-stretch gap-1.5">
          <button
            ref={triggerRef}
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-card px-2 py-1.5 text-left font-[inherit] text-ink transition-colors enabled:hover:border-line-strong aria-expanded:border-brand/45 aria-expanded:bg-brand/5 disabled:cursor-default disabled:opacity-60"
            aria-haspopup="true"
            aria-expanded={open}
            aria-controls="project-switcher"
            aria-label={triggerLabel}
            disabled={projects === undefined}
            onClick={() => setOpen((value) => !value)}
          >
            <span
              className="grid size-[26px] shrink-0 place-items-center rounded-[8px] border border-brand/20 bg-brand/10 text-[10px] font-bold tracking-[0.01em] text-brand"
              aria-hidden="true"
            >
              {selected ? initials(selected.name) : "—"}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-px leading-[1.25]">
              <span className="text-[10px] font-medium tracking-[0.02em] text-faint">
                Project
              </span>
              <strong className="overflow-hidden text-[12.5px] font-semibold text-ellipsis whitespace-nowrap text-ink">
                {selected?.name ?? "No project selected"}
              </strong>
            </span>
            <span
              className="shrink-0 text-xs leading-none text-faint"
              aria-hidden="true"
            >
              ⌄
            </span>
          </button>
          <button
            type="button"
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center self-center rounded-[9px] border border-dashed border-line-strong bg-transparent text-[15px] leading-none text-faint transition-colors hover:border-solid hover:bg-card hover:text-ink"
            title="New project"
            aria-label="New project"
            onClick={onNew}
          >
            +
          </button>
        </div>
      )}

      <AnimatePresence>
        {open ? (
          <m.div
            className={cn(
              "absolute top-[calc(100%+6px)] z-40 max-h-[min(60vh,420px)] overflow-y-auto rounded-xl border border-line-strong bg-card p-1.5 shadow-[var(--shadow-pop)]",
              compact
                ? "left-0 w-[300px] max-w-[calc(100vw-24px)]"
                : "inset-x-0 max-lg:right-auto max-lg:w-[min(320px,calc(100vw-28px))]",
            )}
            initial={{ opacity: 0, y: -4, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.985 }}
            transition={{ duration: 0.14, ease: "easeOut" }}
            style={{ transformOrigin: "top" }}
            id="project-switcher"
            role="group"
            aria-label="Projects"
            ref={menuRef}
          >
            <span className="block px-2 pt-[5px] pb-1.5 text-[10.5px] font-medium tracking-[0.02em] text-faint">
              Switch project
            </span>
            {projects === undefined ? (
              <span className="block p-2 text-xs text-faint" data-project-menu-empty>
                Loading projects…
              </span>
            ) : projects.length === 0 ? (
              <span className="block p-2 text-xs text-faint" data-project-menu-empty>
                No projects yet. Use + to create one.
              </span>
            ) : (
              projects.map((project) => {
                const active = project._id === selectedProjectId;
                return (
                  <div
                    key={project._id}
                    className={cn(
                      "group flex w-full items-stretch gap-0.5 rounded-lg border pr-1",
                      active
                        ? "border-brand/20 bg-brand/10"
                        : "border-transparent hover:bg-soft",
                    )}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-[9px] rounded-lg border-0 bg-none px-2 py-[7px] text-left font-[inherit] text-ink"
                      aria-label={project.name}
                      aria-current={active ? "true" : undefined}
                      data-project-option
                      onClick={() => {
                        onSelect(project._id);
                        setOpen(false);
                        triggerRef.current?.focus();
                      }}
                    >
                      <span
                        className="grid size-[30px] shrink-0 place-items-center rounded-[9px] border border-brand/20 bg-brand/10 text-[11px] font-bold tracking-[0.01em] text-brand"
                        aria-hidden="true"
                      >
                        {initials(project.name)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">
                        {project.name}
                      </span>
                      {active ? (
                        <span
                          className="shrink-0 text-xs text-brand"
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                      ) : null}
                    </button>
                    {onDelete ? (
                      <button
                        type="button"
                        className="my-1 grid size-6 shrink-0 cursor-pointer place-items-center self-center rounded-md border-0 bg-transparent text-faint opacity-0 hover:bg-soft hover:text-down focus-visible:opacity-100 group-hover:opacity-100"
                        title="Delete project"
                        aria-label={`Delete ${project.name}`}
                        onClick={() => onDelete(project._id, project.name)}
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
            {compact ? (
              <>
                <span className="my-1 block h-px bg-line" aria-hidden="true" />
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-transparent bg-none px-2 py-[7px] text-left font-[inherit] text-[12px] font-medium text-ink-2 hover:bg-soft hover:text-ink"
                  aria-label="New project"
                  onClick={() => {
                    setOpen(false);
                    onNew();
                  }}
                >
                  <span aria-hidden="true">+</span>
                  New project
                </button>
              </>
            ) : null}
          </m.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
