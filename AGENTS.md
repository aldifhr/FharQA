# AGENTS.md — fharQA

## Required: check skills before executing

Every time you receive a prompt or task:

1. Read `skills/README.md` and inspect the contents of the `skills/` folder.
2. Match the task against the **Use when** column and the `description` frontmatter in each `skills/<id>/SKILL.md`.
3. Read the relevant `SKILL.md` in full before writing code or running commands.
4. Follow that skill's workflow, then state which skill you used in the final summary.
5. If no skill matches, do the task directly.

Do not add, remove, or replace skill content unless asked. Skills are guidance; the repo code and config remain the source of truth.

## Available skills

| Skill | Use when |
| --- | --- |
| `playwright-e2e` | Writing or fixing E2E specs, POMs, fixtures, traces |
| `playwright-api` | Testing Convex HTTP and artifact server endpoints with `APIRequestContext` |
| `k6-performance` | Writing k6 scenarios, thresholds, custom metrics |
| `race-condition-finder` | Tracing runner claim/heartbeat races, double submits, realtime updates |
| `retry-resilience-testing` | Testing retries, timeouts, circuit breakers, process/upload failures |
| `websocket-bug-finder` | Testing Convex realtime connections: reconnect, message ordering, heartbeat |
| `console-error-hunter` | Catching console errors and warnings during E2E |
| `loading-state-tester` | Verifying skeletons, spinners, and partial states |
| `accessibility-auditor` | Auditing WCAG 2.1 AA, axe-core, keyboard, focus |
| `spec-first-testing` | Writing a failing spec first, proving the expected failure, implementing, verifying |
| `qa-session-brief` | Briefing an exploratory session: target, scope, do-not, pass criteria, effort |
| `flaky-test-doctor` | Diagnosing flaky tests from reports, traces, and reruns |
| `flaky-test-quarantine` | Quarantining flaky tests, flakiness rate, retry backoff |
| `bug-fix-verification` | Verifying a fix against the original reproduction steps, separating fixed vs verified |
| `pr-test-impact-analyzer` | Selecting affected specs from a git diff and finding PR coverage gaps |
| `production-smoke-suite` | Post-deploy smoke checks, health endpoints, critical paths |
| `prompt-testing` | QA agent prompt regression, structured output, hallucination |
| `ai-agent-eval` | Eval datasets, LLM-as-judge, multi-turn QA agents |
| `test-reporting-dashboards` | Designing metrics, trends, and flaky detection in dashboards |

## Project commands

```bash
pnpm dev               # convex + web + runner + artifact server
pnpm test:e2e          # Playwright E2E + API (tests/e2e/playwright.config.ts)
pnpm test:e2e:ui
pnpm test:e2e:report
pnpm typecheck
pnpm build
pnpm seed              # convex run seed:seedDemo
```

There is no k6 script/config in the repo yet; the `k6-performance` skill is still guidance, not a wired runner.
