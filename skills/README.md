# QA Skills — fharQA

Skill QA disimpan di dalam repo, bukan di config global provider. Agen wajib mengecek folder ini sebelum eksekusi (lihat `AGENTS.md`).

Sumber: [qaskills.sh](https://qaskills.sh/skills). `spec-first-testing`, `qa-session-brief`, dan `bug-fix-verification` diadaptasi dari konsep [momentic-ai/skills](https://github.com/momentic-ai/skills) (metode, bukan CLI/MCP).

| Skill | Kategori | Dipakai saat |
| --- | --- | --- |
| [playwright-e2e](./playwright-e2e/SKILL.md) | E2E | Menulis atau memperbaiki spec Playwright, POM, fixture, trace |
| [playwright-api](./playwright-api/SKILL.md) | API | Menguji Convex HTTP dan artifact server dengan `APIRequestContext` |
| [k6-performance](./k6-performance/SKILL.md) | Performance | Menulis skenario k6, threshold, custom metric |
| [race-condition-finder](./race-condition-finder/SKILL.md) | Reliability | Runner claim/heartbeat, double submit, update realtime |
| [retry-resilience-testing](./retry-resilience-testing/SKILL.md) | Reliability | Retry, timeout, circuit breaker, kegagalan proses/upload |
| [websocket-bug-finder](./websocket-bug-finder/SKILL.md) | Realtime | Koneksi realtime Convex: reconnect, urutan pesan, heartbeat |
| [console-error-hunter](./console-error-hunter/SKILL.md) | UI quality | Error dan warning console saat E2E |
| [loading-state-tester](./loading-state-tester/SKILL.md) | UI quality | Skeleton, spinner, status parsial |
| [accessibility-auditor](./accessibility-auditor/SKILL.md) | Accessibility | Audit WCAG 2.1 AA, axe-core, keyboard, focus |
| [spec-first-testing](./spec-first-testing/SKILL.md) | Test design | Menulis spec gagal dulu, membuktikan expected failure, implementasi, verifikasi |
| [qa-session-brief](./qa-session-brief/SKILL.md) | Test design | Brief sesi eksplorasi: target, scope, do-not, pass criteria, effort |
| [flaky-test-doctor](./flaky-test-doctor/SKILL.md) | Test health | Diagnosis flaky test dari report, trace, rerun |
| [flaky-test-quarantine](./flaky-test-quarantine/SKILL.md) | Test health | Karantina flaky, flakiness rate, retry backoff |
| [bug-fix-verification](./bug-fix-verification/SKILL.md) | Test health | Verifikasi fix terhadap langkah reproduksi asli, pisahkan fixed vs verified |
| [pr-test-impact-analyzer](./pr-test-impact-analyzer/SKILL.md) | Test selection | Git diff → spec terdampak, risk score, coverage gap |
| [production-smoke-suite](./production-smoke-suite/SKILL.md) | E2E | Smoke pasca-deploy, health endpoint, critical path |
| [prompt-testing](./prompt-testing/SKILL.md) | AI quality | Regression prompt QA agent, structured output, hallucination |
| [ai-agent-eval](./ai-agent-eval/SKILL.md) | AI quality | Eval dataset, LLM-as-judge, multi-turn QA agent |
| [test-reporting-dashboards](./test-reporting-dashboards/SKILL.md) | Reporting | Metrik, tren, deteksi flaky di dashboard |

## Menambah atau update skill

```bash
npx @qaskills/cli add <slug> -d skills -y
npx @qaskills/cli update
```

Jangan install ke `.opencode`, `.claude`, `.agents`, atau folder config global.
