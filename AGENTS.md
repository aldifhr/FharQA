# AGENTS.md — fharQA

## Wajib: cek skill sebelum eksekusi

Setiap menerima prompt atau tugas:

1. Baca `skills/README.md` dan lihat isi folder `skills/`.
2. Cocokkan tugas dengan kolom **Dipakai saat** dan frontmatter `description` di tiap `skills/<id>/SKILL.md`.
3. Baca penuh `SKILL.md` untuk skill yang relevan sebelum menulis kode atau menjalankan perintah.
4. Ikuti workflow skill tersebut, lalu sebutkan skill yang dipakai di ringkasan akhir.
5. Kalau tidak ada skill yang cocok, baru kerjakan tugas langsung.

Jangan menambah, menghapus, atau mengganti isi skill tanpa diminta. Skill adalah panduan; kode dan config repo tetap sumber kebenaran.

## Skill yang tersedia

| Skill | Dipakai saat |
| --- | --- |
| `playwright-e2e` | Menulis atau memperbaiki spec E2E, POM, fixture, trace |
| `playwright-api` | Menguji endpoint Convex HTTP dan artifact server dengan `APIRequestContext` |
| `k6-performance` | Menulis skenario k6, threshold, custom metric |
| `race-condition-finder` | Menelusuri race condition runner claim/heartbeat, double submit, update realtime |
| `retry-resilience-testing` | Menguji retry, timeout, circuit breaker, kegagalan proses/upload |
| `websocket-bug-finder` | Menguji koneksi realtime Convex: reconnect, urutan pesan, heartbeat |
| `console-error-hunter` | Menangkap error dan warning console saat E2E |
| `loading-state-tester` | Memverifikasi skeleton, spinner, dan status parsial |
| `accessibility-auditor` | Audit WCAG 2.1 AA, axe-core, keyboard, focus |
| `spec-first-testing` | Menulis spec gagal dulu, buktikan expected failure, implementasi, verifikasi |
| `qa-session-brief` | Brief sesi eksplorasi: target, scope, do-not, pass criteria, effort |
| `flaky-test-doctor` | Mendiagnosis flaky test dari report, trace, dan rerun |
| `flaky-test-quarantine` | Karantina flaky, flakiness rate, retry backoff |
| `bug-fix-verification` | Verifikasi fix terhadap langkah reproduksi asli, pisahkan fixed vs verified |
| `pr-test-impact-analyzer` | Memilih spec terdampak dari git diff dan coverage gap PR |
| `production-smoke-suite` | Smoke pasca-deploy, health endpoint, critical path |
| `prompt-testing` | Regression prompt QA agent, structured output, hallucination |
| `ai-agent-eval` | Eval dataset, LLM-as-judge, multi-turn QA agent |
| `test-reporting-dashboards` | Merancang metrik, tren, dan deteksi flaky di dashboard |

## Perintah proyek

```bash
pnpm test:e2e          # Playwright E2E + API
pnpm test:perf         # k6 smoke
pnpm test:perf:load    # k6 load
pnpm typecheck
pnpm build
```
