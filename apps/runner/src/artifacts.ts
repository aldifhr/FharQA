import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { liveHub } from "./qa/live";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".eot": "application/vnd.ms-fontobject",
  ".map": "application/json; charset=utf-8",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
  ".zip": "application/zip",
  ".txt": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function listing(dir: string, requestPath: string) {
  const entries = await readdir(dir, { withFileTypes: true });
  const rows = entries
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    })
    .map((entry) => {
      const name = entry.isDirectory() ? `${entry.name}/` : entry.name;
      const href = `${requestPath.replace(/\/$/, "")}/${encodeURIComponent(entry.name)}${entry.isDirectory() ? "/" : ""}`;
      return `<tr><td>${entry.isDirectory() ? "📁" : "📄"}</td><td><a href="${href}">${escapeHtml(name)}</a></td></tr>`;
    })
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>fharQA artifacts</title>
<style>
body{font-family:ui-sans-serif,system-ui;background:#0a0e13;color:#e7eef5;padding:32px}
h1{font-size:18px;margin:0 0 16px}
table{border-collapse:collapse;min-width:420px}
td{padding:7px 12px;border-bottom:1px solid #1f2c39}
a{color:#5eead4;text-decoration:none}a:hover{text-decoration:underline}
code{color:#8b9bab}
</style></head>
<body><h1>fharQA artifacts</h1><p><code>${escapeHtml(requestPath)}</code></p>
<table>${rows || "<tr><td>Empty folder</td></tr>"}</table></body></html>`;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

async function detectProject(root: string) {
  const packageJson = await readFile(path.join(root, "package.json"), "utf8")
    .then((raw) => JSON.parse(raw) as { name?: string })
    .catch(() => null);

  const baseName =
    packageJson?.name?.replace(/^@[^/]+\//, "").trim() ||
    path.basename(root) ||
    "project";

  return {
    rootPath: root,
    name: baseName,
    slug: baseName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48),
    hasPackageJson: Boolean(packageJson),
    hasGit: await pathExists(path.join(root, ".git")),
  };
}

function sendJson(
  res: import("node:http").ServerResponse,
  status: number,
  payload: unknown,
) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function livePageHtml(options: {
  executionId: string;
  goalId: string;
  title: string;
  url: string;
}) {
  const ids = JSON.stringify({
    executionId: options.executionId,
    goalId: options.goalId,
  });
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>fharQA live · ${escapeHtml(options.title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:#080b0f;color:#e7eef5;font-family:ui-sans-serif,system-ui}
header{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid #1c2836;background:#0c1117}
.dot{width:8px;height:8px;border-radius:999px;background:#f87171;box-shadow:0 0 0 3px rgba(248,113,113,.18)}
h1{margin:0;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#where{font-family:ui-monospace,SFMono-Regular,monospace;font-size:11px;color:#8094a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#status{margin-left:auto;font-size:11px;color:#8094a8;white-space:nowrap}
main{display:grid;place-items:center;min-height:calc(100vh - 42px);padding:14px}
img{max-width:100%;max-height:calc(100vh - 70px);border-radius:8px;border:1px solid #1c2836;background:#000}
</style></head>
<body>
<header><span class="dot"></span><h1>${escapeHtml(options.title)}</h1><span id="where">${escapeHtml(options.url)}</span><span id="status">Connecting…</span></header>
<main><img id="frame" alt="Live browser frame"></main>
<script>
const ids = ${ids};
const img = document.getElementById("frame");
const status = document.getElementById("status");
const where = document.getElementById("where");
let failures = 0;
async function tick() {
  try {
    const res = await fetch("/api/live/" + encodeURIComponent(ids.executionId) + "/" + encodeURIComponent(ids.goalId) + "/frame?t=" + Date.now(), { cache: "no-store" });
    if (res.status === 204) {
      status.textContent = "Waiting for frames…";
    } else if (res.ok) {
      const blob = await res.blob();
      const next = URL.createObjectURL(blob);
      const previous = img.src;
      img.src = next;
      if (previous.indexOf("blob:") === 0) URL.revokeObjectURL(previous);
      failures = 0;
      status.textContent = "Live";
      const metaUrl = res.headers.get("x-live-url");
      if (metaUrl && metaUrl !== where.textContent) {
        try { where.textContent = decodeURI(metaUrl); } catch { where.textContent = metaUrl; }
      }
    }
  } catch {
    failures += 1;
    status.textContent = failures > 2 ? "Runner offline" : "Reconnecting…";
  }
  setTimeout(tick, 800);
}
tick();
</script>
</body></html>`;
}

async function browseDir(target: string) {
  const resolved = path.resolve(target);
  if (!(await isDirectory(resolved))) {
    throw new Error(`Not a directory: ${resolved}`);
  }

  const entries = await readdir(resolved, { withFileTypes: true });
  const dirs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map(async (entry) => {
        const full = path.join(resolved, entry.name);
        return {
          name: entry.name,
          path: full,
          isDir: true,
          isProject: await pathExists(path.join(full, "package.json")),
        };
      }),
  );

  dirs.sort((a, b) => a.name.localeCompare(b.name));

  const parent = path.dirname(resolved);
  return {
    path: resolved,
    parent: parent === resolved ? null : parent,
    entries: dirs,
  };
}

export function startArtifactServer(options: {
  dir: string;
  port: number;
  version: string;
  repoRoot: string;
}): Promise<Server> {
  const rootDir = path.resolve(options.dir);
  const repoRoot = path.resolve(options.repoRoot);
  const homeDir = os.homedir();
  const startedAt = Date.now();

  const server = createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      const url = new URL(
        req.url ?? "/",
        `http://${req.headers.host ?? "localhost"}`,
      );

      if (url.pathname === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            service: "fharqa-runner",
            version: options.version,
            uptimeMs: Date.now() - startedAt,
          }),
        );
        return;
      }

      if (url.pathname === "/api/reports/pdf") {
        if (req.method !== "POST") {
          sendJson(res, 405, { error: "POST required" });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buffer.length;
          if (size > 8 * 1024 * 1024) {
            sendJson(res, 413, { error: "Report HTML is too large" });
            return;
          }
          chunks.push(buffer);
        }
        let html = "";
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
            html?: string;
          };
          html = payload.html ?? "";
        } catch {
          sendJson(res, 400, { error: "Invalid JSON body" });
          return;
        }
        if (!html.trim()) {
          sendJson(res, 400, { error: "Missing report HTML" });
          return;
        }
        const browser = await chromium.launch({ headless: true });
        try {
          const page = await browser.newPage();
          await page.setContent(html, { waitUntil: "load" });
          const pdf = await page.pdf({
            format: "A4",
            printBackground: true,
            margin: {
              top: "16mm",
              right: "12mm",
              bottom: "16mm",
              left: "12mm",
            },
          });
          res.writeHead(200, {
            "content-type": "application/pdf",
            "content-disposition": 'attachment; filename="fharqa-report.pdf"',
            "content-length": pdf.length,
          });
          res.end(pdf);
        } finally {
          await browser.close().catch(() => undefined);
        }
        return;
      }

      if (url.pathname === "/api/fs/roots") {
        sendJson(res, 200, {
          home: homeDir,
          repo: repoRoot,
          roots: [
            { label: "Home", path: homeDir },
            { label: "fharQA repo", path: repoRoot },
          ],
        });
        return;
      }

      if (url.pathname === "/api/fs/browse") {
        const target = url.searchParams.get("path") || homeDir;
        try {
          const listing = await browseDir(target);
          sendJson(res, 200, {
            ...listing,
            home: homeDir,
            repo: repoRoot,
            roots: [
              { label: "Home", path: homeDir },
              { label: "fharQA repo", path: repoRoot },
            ],
          });
        } catch (error) {
          sendJson(res, 400, {
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }

      if (url.pathname === "/api/fs/detect") {
        const target = url.searchParams.get("path");
        if (!target) {
          sendJson(res, 400, { error: "Missing path" });
          return;
        }
        try {
          const detected = await detectProject(path.resolve(target));
          sendJson(res, 200, detected);
        } catch (error) {
          sendJson(res, 400, {
            error: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }

      if (url.pathname === "/api/live" || url.pathname.startsWith("/api/live/")) {
        const match = /^\/api\/live\/([^/]+)(?:\/([^/]+)\/frame)?\/?$/.exec(
          url.pathname,
        );
        if (!match) {
          sendJson(res, 400, { error: "Expected /api/live/:executionId" });
          return;
        }
        const executionId = decodeURIComponent(match[1]);
        const goalId = match[2] ? decodeURIComponent(match[2]) : null;
        if (!goalId) {
          sendJson(res, 200, { sessions: liveHub.list(executionId) });
          return;
        }
        res.setHeader("cache-control", "no-store, no-cache, must-revalidate");
        const latest = liveHub.getFrame(executionId, goalId);
        if (!latest) {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(200, {
          "content-type": "image/jpeg",
          "content-length": latest.frame.length,
          "x-live-updated": String(latest.meta.frameAt ?? 0),
          "x-live-url": encodeURI(latest.meta.url),
        });
        res.end(latest.frame);
        return;
      }

      if (url.pathname.startsWith("/live/")) {
        const match = /^\/live\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
        if (!match) {
          sendJson(res, 400, { error: "Expected /live/:executionId/:goalId" });
          return;
        }
        const executionId = decodeURIComponent(match[1]);
        const goalId = decodeURIComponent(match[2]);
        const meta = liveHub
          .list(executionId)
          .find((session) => session.goalId === goalId);
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        });
        res.end(
          livePageHtml({
            executionId,
            goalId,
            title: meta?.title ?? "Live browser",
            url: meta?.url ?? "",
          }),
        );
        return;
      }

      if (url.pathname === "/" || url.pathname === "/artifacts") {
        res.writeHead(302, { location: "/artifacts/" });
        res.end();
        return;
      }

      if (!url.pathname.startsWith("/artifacts/")) {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("Not found");
        return;
      }

      const requestPath = url.pathname;
      const relative = decodeURIComponent(
        requestPath.slice("/artifacts/".length),
      );
      const target = path.resolve(rootDir, relative);

      if (target !== rootDir && !target.startsWith(rootDir + path.sep)) {
        res.writeHead(403, { "content-type": "text/plain" });
        res.end("Forbidden");
        return;
      }

      let info;
      try {
        info = await stat(target);
      } catch {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("Artifact not found");
        return;
      }

      if (info.isDirectory()) {
        if (!requestPath.endsWith("/")) {
          res.writeHead(308, {
            location: `${requestPath}/${url.search}`,
          });
          res.end();
          return;
        }
        const indexTarget = path.join(target, "index.html");
        try {
          const indexInfo = await stat(indexTarget);
          if (indexInfo.isFile()) {
            res.writeHead(200, {
              "content-type": "text/html; charset=utf-8",
              "content-length": indexInfo.size,
            });
            createReadStream(indexTarget).pipe(res);
            return;
          }
        } catch {
          // No static report in this folder; fall back to the directory listing.
        }
        const html = await listing(target, requestPath);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      const type =
        CONTENT_TYPES[path.extname(target).toLowerCase()] ??
        "application/octet-stream";
      const range = req.headers.range;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (match) {
          const size = info.size;
          let start = match[1] ? Number(match[1]) : 0;
          let end = match[2] ? Number(match[2]) : size - 1;
          if (!match[1] && match[2]) {
            start = Math.max(0, size - Number(match[2]));
            end = size - 1;
          }
          if (Number.isFinite(start) && Number.isFinite(end)) {
            end = Math.min(end, size - 1);
            if (start <= end && start < size) {
              res.writeHead(206, {
                "content-type": type,
                "content-length": end - start + 1,
                "content-range": `bytes ${start}-${end}/${size}`,
                "accept-ranges": "bytes",
              });
              createReadStream(target, { start, end }).pipe(res);
              return;
            }
            res.writeHead(416, {
              "content-range": `bytes */${size}`,
              "accept-ranges": "bytes",
            });
            res.end();
            return;
          }
        }
      }
      res.writeHead(200, {
        "content-type": type,
        "content-length": info.size,
        "accept-ranges": "bytes",
      });
      createReadStream(target).pipe(res);
    } catch (error) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(`Artifact server error: ${String(error)}`);
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => resolve(server));
  });
}
