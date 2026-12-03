# QA Skills — fharQA

QA skills are stored inside the repo, not in a global provider config. Agents must check this folder before executing (see `AGENTS.md`).

Source: [qaskills.sh](https://qaskills.sh/skills). `spec-first-testing`, `qa-session-brief`, and `bug-fix-verification` are adapted from concepts in [momentic-ai/skills](https://github.com/momentic-ai/skills) (method, not CLI/MCP).

| Skill | Category | Use when |
| --- | --- | --- |
| [playwright-e2e](./playwright-e2e/SKILL.md) | E2E | Writing or fixing Playwright specs, POMs, fixtures, traces |
| [playwright-api](./playwright-api/SKILL.md) | API | Testing Convex HTTP and artifact server endpoints with `APIRequestContext` |
| [k6-performance](./k6-performance/SKILL.md) | Performance | Writing k6 scenarios, thresholds, custom metrics |
| [race-condition-finder](./race-condition-finder/SKILL.md) | Reliability | Runner claim/heartbeat, double submit, realtime updates |
| [retry-resilience-testing](./retry-resilience-testing/SKILL.md) | Reliability | Retries, timeouts, circuit breakers, process/upload failures |
| [websocket-bug-finder](./websocket-bug-finder/SKILL.md) | Realtime | Convex realtime connections: reconnect, message ordering, heartbeat |
| [console-error-hunter](./console-error-hunter/SKILL.md) | UI quality | Console errors and warnings during E2E |
| [loading-state-tester](./loading-state-tester/SKILL.md) | UI quality | Skeletons, spinners, partial states |
| [accessibility-auditor](./accessibility-auditor/SKILL.md) | Accessibility | Auditing WCAG 2.1 AA, axe-core, keyboard, focus |
| [spec-first-testing](./spec-first-testing/SKILL.md) | Test design | Writing a failing spec first, proving the expected failure, implementing, verifying |
| [qa-session-brief](./qa-session-brief/SKILL.md) | Test design | Briefing an exploratory session: target, scope, do-not, pass criteria, effort |
| [flaky-test-doctor](./flaky-test-doctor/SKILL.md) | Test health | Diagnosing flaky tests from reports, traces, reruns |
| [flaky-test-quarantine](./flaky-test-quarantine/SKILL.md) | Test health | Quarantining flaky tests, flakiness rate, retry backoff |
| [bug-fix-verification](./bug-fix-verification/SKILL.md) | Test health | Verifying a fix against the original reproduction steps, separating fixed vs verified |
| [pr-test-impact-analyzer](./pr-test-impact-analyzer/SKILL.md) | Test selection | Git diff → affected specs, risk score, coverage gaps |
| [production-smoke-suite](./production-smoke-suite/SKILL.md) | E2E | Post-deploy smoke checks, health endpoints, critical paths |
| [prompt-testing](./prompt-testing/SKILL.md) | AI quality | QA agent prompt regression, structured output, hallucination |
| [ai-agent-eval](./ai-agent-eval/SKILL.md) | AI quality | Eval datasets, LLM-as-judge, multi-turn QA agents |
| [test-reporting-dashboards](./test-reporting-dashboards/SKILL.md) | Reporting | Metrics, trends, flaky detection in dashboards |

## Adding or updating skills

```bash
npx @qaskills/cli add <slug> -d skills -y
npx @qaskills/cli update
```

Do not install into `.opencode`, `.claude`, `.agents`, or any global config folder.
