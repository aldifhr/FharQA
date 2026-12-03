import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DetectedCli } from "./types";

const CACHE_MS = 60 * 1000;
const TIMEOUT_MS = 5_000;
const ANSI = /\u001b\[[0-9;]*m/g;

function strip(value: string) {
  return value.replace(ANSI, "").trim();
}

let cache: { at: number; clis: DetectedCli[] } | null = null;

function run(
  command: string,
  args: string[],
): Promise<{ ok: boolean; output: string; error: string | null }> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const stderrText = (stderr || "").trim();
          const code = (error as NodeJS.ErrnoException).code;
          const message =
            code === "ENOENT" ? "not found" : stderrText || error.message;
          resolve({ ok: false, output: stdout ?? "", error: message });
          return;
        }
        resolve({ ok: true, output: stdout ?? "", error: null });
      },
    );
  });
}

async function locate(bin: string) {
  const found = await run("which", [bin]);
  const binaryPath = found.ok ? found.output.trim().split("\n")[0] : "";
  return binaryPath || null;
}

function parseOpencodeModels(output: string) {
  const models: Array<{ id: string; label?: string }> = [];
  const seen = new Set<string>();
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const token = line.split(/\s+/)[0];
    if (!/^[\w.-]+\/[\w.:-]+$/.test(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    models.push({ id: token, label: "detected" });
  }
  return models;
}

function parseCodexModels() {
  const models: Array<{ id: string; label?: string }> = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    const value = id.trim();
    if (!value || seen.has(value)) return;
    seen.add(value);
    models.push({ id: value, label: "config" });
  };

  if (process.env.CODEX_MODEL) add(process.env.CODEX_MODEL);
  if (process.env.OPENAI_MODEL) add(process.env.OPENAI_MODEL);

  try {
    const configPath = path.join(os.homedir(), ".codex", "config.toml");
    const text = readFileSync(configPath, "utf8");
    for (const match of text.matchAll(/^\s*model\s*=\s*["']([^"']+)["']/gm)) {
      add(match[1]);
    }
  } catch {
    // No Codex config file, or it is unreadable.
  }

  return models;
}

async function detect(
  id: "codex" | "opencode",
  label: string,
): Promise<DetectedCli> {
  const checkedAt = Date.now();
  const binaryPath = await locate(id);
  if (!binaryPath) {
    return {
      id,
      label,
      installed: false,
      path: null,
      version: null,
      models: [],
      error: null,
      checkedAt,
    };
  }

  const version = await run(binaryPath, ["--version"]);
  const versionText = version.ok
    ? strip(version.output).split("\n")[0].trim() || null
    : null;

  let models: DetectedCli["models"] = [];
  let error: string | null = version.ok ? null : version.error;

  if (id === "opencode") {
    const listed = await run(binaryPath, ["models"]);
    if (listed.ok) {
      models = parseOpencodeModels(listed.output);
    } else if (!error) {
      error = listed.error;
    }
  } else {
    models = parseCodexModels();
  }

  return {
    id,
    label,
    installed: true,
    path: binaryPath,
    version: versionText,
    models,
    error,
    checkedAt,
  };
}

export async function detectClis(force = false): Promise<DetectedCli[]> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) {
    return cache.clis;
  }
  const clis = await Promise.all([
    detect("codex", "Codex"),
    detect("opencode", "OpenCode"),
  ]);
  cache = { at: Date.now(), clis };
  return clis;
}
