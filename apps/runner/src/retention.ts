import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

/** Artifact folders created by the runner. Anything else is left untouched. */
const ARTIFACT_DIR = /^(website)-[A-Za-z0-9_-]+$/;

/** Never prune a folder that was written this recently; it may be the active run. */
const DEFAULT_MIN_AGE_MS = 30 * 60 * 1000;

export interface RetentionOptions {
  dir: string;
  keepDays: number;
  keepDirs: number;
  minAgeMs?: number;
  now?: number;
}

export interface RetentionResult {
  dir: string;
  scanned: number;
  removed: string[];
  failed: string[];
  freedBytes: number;
  remaining: number;
}

interface Candidate {
  name: string;
  path: string;
  mtimeMs: number;
}

async function directorySize(target: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await readdir(target, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      total += await directorySize(full);
    } else if (entry.isFile()) {
      total += await stat(full)
        .then((info) => info.size)
        .catch(() => 0);
    }
  }
  return total;
}

/**
 * Delete old runner artifact folders while keeping the newest `keepDirs` and
 * anything younger than `keepDays`. Only directories that match the runner's
 * own artifact naming are considered, so unrelated folders in the artifacts
 * root survive.
 */
export async function pruneArtifacts(
  options: RetentionOptions,
): Promise<RetentionResult> {
  const now = options.now ?? Date.now();
  const minAgeMs = options.minAgeMs ?? DEFAULT_MIN_AGE_MS;
  const cutoff = now - options.keepDays * 86_400_000;

  let entries;
  try {
    entries = await readdir(options.dir, { withFileTypes: true });
  } catch {
    return {
      dir: options.dir,
      scanned: 0,
      removed: [],
      failed: [],
      freedBytes: 0,
      remaining: 0,
    };
  }

  const candidates = (
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && ARTIFACT_DIR.test(entry.name))
        .map(async (entry): Promise<Candidate | null> => {
          const target = path.join(options.dir, entry.name);
          const info = await stat(target).catch(() => null);
          if (!info) return null;
          return { name: entry.name, path: target, mtimeMs: info.mtimeMs };
        }),
    )
  )
    .filter((entry): entry is Candidate => entry !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const doomed: Candidate[] = [];
  candidates.forEach((candidate, index) => {
    const age = now - candidate.mtimeMs;
    if (age < minAgeMs) return;
    const pastCount = index >= options.keepDirs;
    const pastAge = candidate.mtimeMs < cutoff;
    if (pastCount || pastAge) doomed.push(candidate);
  });

  const removed: string[] = [];
  const failed: string[] = [];
  let freedBytes = 0;
  for (const candidate of doomed) {
    const size = await directorySize(candidate.path);
    try {
      await rm(candidate.path, { recursive: true, force: true });
      removed.push(candidate.name);
      freedBytes += size;
    } catch {
      failed.push(candidate.name);
    }
  }

  return {
    dir: options.dir,
    scanned: candidates.length,
    removed,
    failed,
    freedBytes,
    remaining: candidates.length - removed.length,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
