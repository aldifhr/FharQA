# fharQA

A QA command center for AI-driven website testing: explore the app, generate test cases, run QA agents, and review findings — all in one real-time dashboard.

## Stack

| Layer | Tech |
| --- | --- |
| Frontend | React 19 + Vite + TanStack Router + zustand |
| Data & realtime | Convex (queries, mutations, live subscriptions) |
| Runner agent | Node + Effect (Playwright browser, typed errors) |
| Validation | zod (forms, env config, job payloads) |
| UI E2E + API | Playwright (TypeScript) |

## Architecture

```
React dashboard ── Convex (sessions, cases, runs, logs, live status)
       │                  ▲
       │ HTTP             │ mutations (heartbeat, claim, finish)
       ▼                  │
Artifact server ◀── Runner agent (Node + Effect)
 (port 4318)              ├─ Playwright exploration
                          └─ QA agent (browser + LLM)
```

- **Convex** is the control plane: it stores projects, website test sessions, cases, run results, defects, logs, and runner status.
- **Runner** is the local execution plane. Convex cannot spawn processes, so the runner runs on your machine, polls the queue every 2 seconds, and streams logs and results back to Convex.
- **Artifact server** serves screenshots, videos, and other evidence at `http://localhost:4318/artifacts/`.

## Project

All data is grouped by project. A project defines:

| Field | Purpose |
| --- | --- |
| `rootPath` | Absolute path to the project folder on the runner machine; empty = fharQA repo root |

Select a project from the switcher in the sidebar, or create one with **+ New project**. The add-project form uses a folder picker: choose the project folder and the runner detects the project name automatically.

The target website is set per web test / QA agent, not stored on the project. Sessions, runs, cases, and defects are isolated per project.

## Environments

The **Environments** page stores variables and secrets that can be reused across tests. Each project has its own environment list; one environment is marked **default**.

- Variables are sent as process environment variables and used for test credentials.
- Values marked **secret** are encrypted with AES-256-GCM before storage. Queries only return masked values; plaintext is included in the job payload only when the runner claims it.
- Stored secret values are no longer displayed. Leave the input empty while editing to keep the old value, or enter a new value to replace it.
- Keys must start with a letter or underscore and contain only letters, digits, and underscores.
- **Web test / QA agent credentials**: if a website test has no stored credentials yet, the project's default environment is used automatically for every website test in that project. Use `QA_USERNAME` and `QA_PASSWORD` (aliases: `TEST_USERNAME`/`TEST_PASSWORD`, `E2E_USERNAME`/`E2E_PASSWORD`, `QA_EMAIL`, `TEST_EMAIL`, `LOGIN_EMAIL`, `EMAIL`, and lowercase `email`/`password`). HTTP Basic uses `QA_BASIC_USERNAME`/`QA_BASIC_PASSWORD`; custom headers use `QA_AUTH_HEADERS` containing a JSON object, for example `{"Authorization":"Bearer …"}`.

The encryption key comes from `ENVIRONMENT_SECRET` in the Convex deployment, with `RUNNER_TOKEN` as a fallback for local development.

## Quick start

Prerequisites: Node 20.19+ (this repo is tested on Node 24), pnpm 10+.

```bash
pnpm install
pnpm exec playwright install chromium
pnpm setup:mcp   # optional: register the Playwright MCP with OpenCode
```

Then start everything:

```bash
pnpm dev
```

- Web: `http://127.0.0.1:5173`
- Convex: follows the deployment in `.env.local`
- Runner + artifact server: `http://localhost:4318`

Create a project, create a website session, then click **Explore** to map the pages.

## Website testing

1. Create a new session from **New session** or **+** in the sidebar.
2. Fill in the URL, scope, authentication, and testing types.
3. Click **Explore**; the runner opens a browser, maps the pages, and stores the graph.
4. Review the generated cases and approve the relevant ones.
5. Run test cases from the execution tab, or run a **QA agent** for goal-based verification.
6. Review evidence, defects, and reports in the related tabs.

Streaming logs appear while a job is running. Screenshots and videos are stored on the artifact server.

## Test cases

The **Test cases** page (`/test-cases`) collects every testing case from active sessions in the selected project.

- Search by title, expected outcome, page, or session name.
- Filter by session, approval status, category, priority, and last execution result.
- Approve, reject, or delete cases directly from the table; select multiple cases to approve/reject them in bulk.
- Open a case detail to see preconditions, verification, related pages, and the reasoning from the last execution result.
- Click a session name to open the workspace where that case originated.

## Test suites

The **Test suites** page (`/test-suites`) bundles approved test cases across sessions into one package that can be run together.

- Create a suite per project, then use **Manage cases** to pick cases from any session.
- Only **approved** cases can be run. Sessions without approved cases are not scheduled.
- **Run suite** creates one `webRuns` per session; the runner processes each job like a regular run, so evidence, defects, and reports stay attached to the originating session.
- The run summary shows combined status, pass rate, failed/blocked cases, and the reason a session was skipped (for example, exploration is not finished or a run is already active).
- **Stop** requests cancellation for every queued or running job.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Convex + web + runner |
| `pnpm dev:convex` | Convex dev (watch + push functions) |
| `pnpm dev:web` | Vite dashboard |
| `pnpm dev:runner` | Runner agent |
| `pnpm typecheck` | tsc for convex, web, runner |
| `pnpm build` | Build web + typecheck runner |
| `pnpm seed` | Seed 2 demo projects |
| `pnpm artifacts:prune` | Delete old artifacts according to retention |
| `pnpm setup:mcp` | Register the Playwright MCP with OpenCode (idempotent) |
| `pnpm test:e2e` | Playwright for all projects (requires web + runner running) |
| `pnpm test:e2e:ui` | Playwright UI mode |

## Environment

Copy `.env.example` to `.env` only if you need overrides. Everything is optional except the Convex URL (written by the CLI).

| Variable | Default | Purpose |
| --- | --- | --- |
| `CONVEX_URL` / `VITE_CONVEX_URL` | — | Convex deployment URL |
| `RUNNER_PORT` | `4318` | Artifact server + health port |
| `RUNNER_TOKEN` | empty | Shared secret for runner mutations |
| `RUNNER_ARTIFACTS_DIR` | `artifacts` | Evidence & report folder |
| `RUNNER_ARTIFACTS_KEEP_DIRS` | `50` | Number of most recent artifact folders to keep |
| `RUNNER_ARTIFACTS_KEEP_DAYS` | `14` | Delete artifacts older than N days |
| `RUNNER_PUBLIC_URL` | `http://localhost:$PORT` | Artifact URL used by the UI |
| `VITE_RUNNER_URL` | `http://localhost:4318` | Artifact URL from the browser |
| `QA_BASE_URL` | `http://localhost:5173` | Fallback target when the project has no base URL |
| `QA_GOAL_CONCURRENCY` | `2` | Number of QA agent goals running in parallel (1–4) |
| `QA_RECORD_VIDEO` | `true` | Record a WebM video per agent into the artifact folder (`false` to disable) |
| `AI_API_KEY` | empty | Fallback QA agent API key — set via **Settings** or the Convex env |
| `AI_MODEL` | `gpt-4o-mini` | Fallback QA agent model |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Fallback OpenAI-compatible chat completions endpoint |

## Artifact retention

The runner prunes the `artifacts/` folder at startup and after every job: `website-*` folders older than `RUNNER_ARTIFACTS_KEEP_DAYS` or outside the most recent `RUNNER_ARTIFACTS_KEEP_DIRS` are deleted. Folders written in the last 30 minutes are left alone so active runs are safe. Run history stays in Convex; only evidence links to pruned files will 404. Run it manually any time:

```bash
pnpm artifacts:prune
```

## Plugins

Open **Plugins** in the left rail to enable QA agent extensions per project. Each plugin has its own status, permissions, version, and configuration; configuration is stored in Convex and applies only to the selected project.

Fallback env is still supported:

```bash
npx convex env set AI_API_KEY sk-...
# optional
npx convex env set AI_MODEL gpt-4o-mini
npx convex env set AI_BASE_URL https://api.openai.com/v1
```

## Security

- The artifact server binds to `127.0.0.1` only.
- Set `RUNNER_TOKEN` in `.env` and in the Convex deployment (`npx convex env set RUNNER_TOKEN ...`) to reject runner mutations from other parties. Without a token, mutations accept any caller — local development only.
- Path traversal is blocked in the artifact server.
- Live browser frames are kept in runner memory only, never written to disk or Convex, and discarded when the goal finishes (5-minute TTL). The live endpoint is reachable only over loopback.
- Do not expose port `4318` to the internet.

## Structure

```
convex/                 schema + functions (projects, website tests, QA, runner)
apps/web/               React dashboard (pages, zustand store, zod schemas)
apps/runner/            Effect-based agent (browser, QA agent, artifacts)
tests/e2e/              Playwright config + specs (UI & API)
artifacts/              generated evidence (gitignored)
```

## Troubleshooting

- **Runner offline in the dashboard** — check `pnpm dev:runner`; it heartbeats every 10 seconds and is considered online if the last beat was < 30 seconds ago.
- **Playwright fails with `Executable doesn't exist`** — run `pnpm exec playwright install chromium`.
- **`connection refused` from the browser** — make sure the web app binds to `127.0.0.1` (already set in `vite.config.ts`). `localhost` may resolve to IPv6.
- **Port conflict** — change `RUNNER_PORT` and `VITE_RUNNER_URL`, or `server.port` in `apps/web/vite.config.ts`.
- **Local data disappears** — the anonymous deployment is stored in `.convex/`; use Convex cloud for permanent data.
