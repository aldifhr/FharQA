import { runnerBaseUrl } from "./format";

export interface BrowseEntry {
  name: string;
  path: string;
  isDir: boolean;
  isProject: boolean;
}

export interface BrowseRoot {
  label: string;
  path: string;
}

export interface BrowseResult {
  path: string;
  parent: string | null;
  entries: BrowseEntry[];
  home: string;
  repo: string;
  roots: BrowseRoot[];
}

export interface DetectedProject {
  rootPath: string;
  name: string;
  slug: string;
  hasPackageJson: boolean;
  hasGit: boolean;
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${runnerBaseUrl}${path}`);
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? `Runner responded ${response.status}`);
  }
  return payload as T;
}

export function browseFolders(path?: string): Promise<BrowseResult> {
  const suffix = path ? `?path=${encodeURIComponent(path)}` : "";
  return request<BrowseResult>(`/api/fs/browse${suffix}`);
}

export function detectProject(path: string): Promise<DetectedProject> {
  return request<DetectedProject>(
    `/api/fs/detect?path=${encodeURIComponent(path)}`,
  );
}

export function pathSegments(path: string): Array<{ label: string; path: string }> {
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/").filter(Boolean);
  const segments = [{ label: "/", path: "/" }];
  let current = "";
  for (const part of parts) {
    current = `${current}/${part}`;
    segments.push({ label: part, path: current });
  }
  return segments;
}
