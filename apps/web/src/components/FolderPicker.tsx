import { useCallback, useEffect, useState } from "react";
import { Button, ErrorNote, inputClassName } from "./ui";
import { cn } from "../lib/utils";
import {
  browseFolders,
  pathSegments,
  type BrowseResult,
} from "../lib/fs";

export function FolderPicker({
  initialPath,
  onSelect,
  onClose,
}: {
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}) {
  const [result, setResult] = useState<BrowseResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [manualPath, setManualPath] = useState("");

  const load = useCallback(async (target?: string) => {
    setLoading(true);
    setError(null);
    try {
      const next = await browseFolders(target);
      setResult(next);
      setManualPath(next.path);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(initialPath);
  }, [initialPath, load]);

  const current = result?.path;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Choose project folder</span>
        <Button size="sm" onClick={() => load(current)} disabled={!current}>
          Refresh
        </Button>
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="flex flex-wrap gap-1.5">
        {result?.roots.map((root) => (
          <button
            key={root.path}
            type="button"
            className={
              current === root.path
                ? "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-brand bg-card px-2.5 py-1 font-[inherit] text-xs text-brand"
                : "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 font-[inherit] text-xs text-ink-2 hover:border-line-strong"
            }
            onClick={() => load(root.path)}
          >
            <span aria-hidden="true">◆</span>
            {root.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-0.5 rounded-[10px] border border-line bg-soft px-2 py-1.5 font-mono text-xs text-faint">
        {pathSegments(current ?? "").map((segment, index) => (
          <button
            key={segment.path}
            type="button"
            className="inline-flex cursor-pointer gap-0.5 rounded border-0 bg-none px-0.5 py-0 font-[inherit] text-inherit hover:text-brand disabled:cursor-default"
            onClick={() => load(segment.path)}
            disabled={loading}
          >
            {segment.label}
            {index === 0 && segment.label === "/" ? null : (
              <span aria-hidden="true">/</span>
            )}
          </button>
        ))}
      </div>

      <div className="max-h-[300px] overflow-auto rounded-xl border border-line bg-card">
        {loading ? (
          <div className="px-3 py-[22px] text-center text-faint">Loading folders…</div>
        ) : !result || result.entries.length === 0 ? (
          <div className="px-3 py-[22px] text-center text-faint">No subfolders here.</div>
        ) : (
          result.entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 border-0 border-b border-line bg-none px-3 py-2 text-left font-[inherit] text-ink last:border-b-0 hover:bg-soft"
              onClick={() => load(entry.path)}
              title={entry.path}
            >
              <span className="text-xs text-faint" aria-hidden="true">
                ▸
              </span>
              <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap">{entry.name}</span>
              {entry.isProject ? <span className="rounded-full bg-brand/15 px-[7px] py-px text-[10.5px] tracking-[0.05em] uppercase text-brand">project</span> : null}
            </button>
          ))
        )}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (manualPath.trim()) void load(manualPath.trim());
        }}
      >
        <input
          className={cn(inputClassName, "h-7 flex-1 font-mono text-xs")}
          value={manualPath}
          onChange={(event) => setManualPath(event.target.value)}
          placeholder="/absolute/path/to/project"
          aria-label="Folder path"
        />
        <Button size="sm" type="submit" disabled={loading}>
          Go
        </Button>
      </form>

      <div className="flex justify-end gap-2 pt-1">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          disabled={!current || loading}
          onClick={() => current && onSelect(current)}
        >
          Use this folder
        </Button>
      </div>
    </div>
  );
}
