import path from "node:path";
import { Context } from "effect";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const SOURCE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(SOURCE_DIR, "../../..");

function loadEnvFiles() {
  for (const file of [".env", ".env.local"]) {
    try {
      process.loadEnvFile(path.join(REPO_ROOT, file));
    } catch {
      // Missing or unreadable env files are fine.
    }
  }
}

const envSchema = z.object({
  CONVEX_URL: z.url().optional(),
  VITE_CONVEX_URL: z.url().optional(),
  RUNNER_PORT: z.coerce.number().int().min(1).max(65535).default(4318),
  RUNNER_TOKEN: z.string().min(1).optional(),
  RUNNER_PUBLIC_URL: z.url().optional(),
  RUNNER_ARTIFACTS_DIR: z.string().min(1).default("artifacts"),
  RUNNER_ARTIFACTS_KEEP_DAYS: z.coerce.number().min(1).default(14),
  RUNNER_ARTIFACTS_KEEP_DIRS: z.coerce.number().int().min(1).default(50),
  QA_BASE_URL: z.url().optional(),
  PLAYWRIGHT_BASE_URL: z.url().optional(),
  QA_GOAL_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(2),
  QA_RECORD_VIDEO: z
    .string()
    .optional()
    .transform((value) => value !== "false" && value !== "0"),
});

type Env = z.infer<typeof envSchema>;

export interface AppConfigShape {
  root: string;
  convexUrl: string;
  token: string | undefined;
  port: number;
  artifactsDir: string;
  artifactsUrl: string;
  artifactsKeepDays: number;
  artifactsKeepDirs: number;
  qaBaseUrl: string;
  qaGoalConcurrency: number;
  qaRecordVideo: boolean;
  version: string;
}

export class AppConfig extends Context.Tag("AppConfig")<
  AppConfig,
  AppConfigShape
>() {}

function parseEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `Invalid runner environment:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

export function loadConfig(): AppConfigShape {
  loadEnvFiles();
  const env = parseEnv();

  const convexUrl = env.CONVEX_URL ?? env.VITE_CONVEX_URL;
  if (!convexUrl) {
    throw new Error(
      "Missing CONVEX_URL / VITE_CONVEX_URL. Run `npx convex dev` once so the CLI writes it to .env.local, or set it in .env.",
    );
  }

  return {
    root: REPO_ROOT,
    convexUrl,
    token: env.RUNNER_TOKEN,
    port: env.RUNNER_PORT,
    artifactsDir: path.resolve(REPO_ROOT, env.RUNNER_ARTIFACTS_DIR),
    artifactsUrl:
      env.RUNNER_PUBLIC_URL?.replace(/\/$/, "") ??
      `http://localhost:${env.RUNNER_PORT}`,
    artifactsKeepDays: env.RUNNER_ARTIFACTS_KEEP_DAYS,
    artifactsKeepDirs: env.RUNNER_ARTIFACTS_KEEP_DIRS,
    qaBaseUrl:
      env.QA_BASE_URL ??
      env.PLAYWRIGHT_BASE_URL ??
      "http://localhost:5173",
    qaGoalConcurrency: env.QA_GOAL_CONCURRENCY,
    qaRecordVideo: env.QA_RECORD_VIDEO,
    version: "0.1.0",
  };
}
