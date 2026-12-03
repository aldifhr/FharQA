#!/usr/bin/env node
// Daftarkan MCP server Playwright ke config OpenCode kalau belum ada.
// Idempotent: aman dijalankan berulang, tidak menimpa config yang sudah ada.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const NAME = "playwright";
const COMMAND = ["npx", "@playwright/mcp@latest", "--caps=testing,storage,network,devtools"];

function log(message) {
  console.log(`[setup:mcp] ${message}`);
}

function hasOpencode() {
  const result = spawnSync("opencode", ["--version"], { stdio: "ignore" });
  return !result.error && result.status === 0;
}

function isRegistered() {
  const result = spawnSync("opencode", ["mcp", "list"], { encoding: "utf8" });
  if (!result.error && result.status === 0) {
    const listed = result.stdout
      .split("\n")
      .some((line) => new RegExp(`\\b${NAME}\\b`).test(line));
    if (listed) return true;
  }

  // `opencode mcp list` tidak membaca blok `mcp.servers` di config JSON,
  // jadi cek file config langsung sebelum menambah entri duplikat.
  try {
    const config = JSON.parse(readFileSync(configPath(), "utf8"));
    return Boolean(config?.mcp?.servers?.[NAME]);
  } catch {
    return false;
  }
}

function configPath() {
  const base = process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config");
  return path.join(base, "opencode", "opencode.json");
}

function writeConfigFallback() {
  const file = configPath();
  let config = { $schema: "https://opencode.ai/config.json" };

  if (existsSync(file)) {
    try {
      config = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      log(`Gagal parse ${file} (mungkin JSONC). Tambahkan manual:`);
      log(`"mcp": { "servers": { "${NAME}": { "type": "local", "command": ["${COMMAND.join('", "')}"] } } }`);
      return false;
    }
  }

  config.mcp ??= {};
  config.mcp.servers ??= {};
  if (config.mcp.servers[NAME]) {
    log(`MCP ${NAME} sudah terdaftar di ${file}.`);
    return true;
  }

  config.mcp.servers[NAME] = { type: "local", command: COMMAND };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  log(`MCP ${NAME} ditulis ke ${file}.`);
  return true;
}

if (!hasOpencode()) {
  log("CLI `opencode` tidak ditemukan. Install OpenCode dulu: https://opencode.ai/docs/");
  process.exit(1);
}

if (isRegistered()) {
  log(`MCP ${NAME} sudah terdaftar. Tidak ada perubahan.`);
  process.exit(0);
}

try {
  execFileSync("opencode", ["mcp", "add", NAME, "--global", "--", ...COMMAND], {
    stdio: "inherit",
  });
  log(`MCP ${NAME} ditambahkan lewat CLI OpenCode.`);
} catch {
  log("`opencode mcp add` gagal, mencoba tulis config langsung.");
  if (!writeConfigFallback()) process.exit(1);
}

log(`Selesai. Cek dengan: opencode mcp list`);
