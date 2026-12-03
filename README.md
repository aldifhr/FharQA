# fharQA

QA command center untuk website testing dengan AI: jelajahi aplikasi, generated test case, jalankan QA agent, dan tinjau temuan — semua dalam satu dashboard realtime.

## Stack

| Layer | Tech |
| --- | --- |
| Frontend | React 19 + Vite + TanStack Router + zustand |
| Data & realtime | Convex (queries, mutations, live subscriptions) |
| Runner agent | Node + Effect (Playwright browser, typed errors) |
| Validation | zod (forms, env config, job payloads) |
| UI E2E + API | Playwright (TypeScript) |

## Arsitektur

```
React dashboard ── Convex (sessions, cases, runs, logs, live status)
       │                  ▲
       │ HTTP             │ mutations (heartbeat, claim, finish)
       ▼                  │
Artifact server ◀── Runner agent (Node + Effect)
 (port 4318)              ├─ Playwright exploration
                          └─ QA agent (browser + LLM)
```

- **Convex** adalah control plane: menyimpan project, website test session, case, hasil run, defect, log, dan status runner.
- **Runner** adalah execution plane lokal. Convex tidak bisa spawn proses, jadi runner berjalan di mesin kamu, polling queue tiap 2 detik, lalu streaming log dan hasil kembali ke Convex.
- **Artifact server** menyajikan screenshot, video, dan evidence lain di `http://localhost:4318/artifacts/`.

## Project

Semua data dikelompokkan per project. Satu project menentukan:

| Field | Fungsi |
| --- | --- |
| `rootPath` | Folder absolut project di mesin runner; kosong = root repo fharQA |

Pilih project dari switcher di sidebar, atau buat baru lewat **+ New project**. Form tambah project memakai folder picker: pilih folder project, runner otomatis mendeteksi nama project.

Target website ditentukan per web test / QA agent, bukan disimpan di project. Sesi, run, case, dan defect terisolasi per project.

## Environments

Halaman **Environments** menyimpan variabel dan secret yang bisa dipakai ulang antar test. Setiap project punya daftar environment sendiri; satu environment ditandai **default**.

- Variabel dikirim sebagai process environment dan dipakai untuk kredensial test.
- Nilai yang ditandai **secret** dienkripsi AES-256-GCM sebelum disimpan. Query hanya mengembalikan nilai bertopeng; plaintext hanya ikut di payload job saat runner melakukan claim.
- Nilai secret yang sudah tersimpan tidak ditampilkan lagi. Biarkan input kosong saat edit untuk mempertahankan nilai lama, atau isi nilai baru untuk menggantinya.
- Key harus dimulai dengan huruf atau underscore dan hanya boleh berisi huruf, angka, dan underscore.
- **Kredensial web test/QA agent**: kalau sebuah website test belum punya kredensial tersimpan, environment default project dipakai otomatis untuk semua website test di project itu. Gunakan `QA_USERNAME` dan `QA_PASSWORD` (alias: `TEST_USERNAME`/`TEST_PASSWORD`, `E2E_USERNAME`/`E2E_PASSWORD`, `QA_EMAIL`, `TEST_EMAIL`, `LOGIN_EMAIL`, `EMAIL`, dan lowercase `email`/`password`). HTTP Basic memakai `QA_BASIC_USERNAME`/`QA_BASIC_PASSWORD`; custom header memakai `QA_AUTH_HEADERS` berisi JSON object, misalnya `{"Authorization":"Bearer …"}`.

Kunci enkripsi diambil dari `ENVIRONMENT_SECRET` di deployment Convex, dengan fallback `RUNNER_TOKEN` untuk development lokal.

## Quick start

Prasyarat: Node 20.19+ (repo ini dites di Node 24), pnpm 10+.

```bash
pnpm install
pnpm exec playwright install chromium
pnpm setup:mcp   # opsional: daftarkan MCP Playwright ke OpenCode
```

Lalu jalankan semuanya:

```bash
pnpm dev
```

- Web: `http://127.0.0.1:5173`
- Convex: mengikuti deployment di `.env.local`
- Runner + artifact server: `http://localhost:4318`

Buat project, buat session website, lalu **Explore** untuk memetakan halaman.

## Website testing

1. Buat session baru dari **New session** atau **+** di sidebar.
2. Isi URL, scope, autentikasi, dan tipe testing.
3. Klik **Explore**; runner membuka browser, memetakan halaman, dan menyimpan graph.
4. Tinjau generated case, setujui yang relevan.
5. Jalankan test case dari tab execution atau jalankan **QA agent** untuk goal-based verification.
6. Tinjau evidence, defect, dan report di tab terkait.

Log streaming muncul selama job berjalan. Screenshot dan video tersimpan di artifact server.

## Test cases

Halaman **Test cases** (`/test-cases`) mengumpulkan semua testing case dari session aktif di project terpilih.

- Cari berdasarkan judul, expected outcome, halaman, atau nama session.
- Filter per session, status approval, kategori, prioritas, dan hasil eksekusi terakhir.
- Setujui, tolak, atau hapus case langsung dari tabel; pilih beberapa case untuk approve/reject sekaligus.
- Buka detail case untuk melihat preconditions, verification, related pages, dan reasoning hasil eksekusi terakhir.
- Klik nama session untuk membuka workspace asal case tersebut.

## Test suites

Halaman **Test suites** (`/test-suites`) membungkus approved test case lintas session menjadi satu paket yang bisa dijalankan bersama.

- Buat suite per project, lalu **Manage cases** untuk memilih case dari session mana pun.
- Hanya case berstatus **approved** yang bisa dijalankan. Session tanpa approved case tidak akan dijadwalkan.
- **Run suite** membuat satu `webRuns` per session; runner memproses tiap job seperti run biasa, sehingga evidence, defect, dan report tetap tersimpan di session asal.
- Ringkasan run menampilkan status gabungan, pass rate, case yang gagal/blocked, dan alasan session yang di-skip (misalnya exploration belum selesai atau sedang ada run aktif).
- **Stop** meminta pembatalan untuk semua job yang masih queued atau running.

## Commands

| Command | Fungsi |
| --- | --- |
| `pnpm dev` | Convex + web + runner |
| `pnpm dev:convex` | Convex dev (watch + push functions) |
| `pnpm dev:web` | Vite dashboard |
| `pnpm dev:runner` | Runner agent |
| `pnpm typecheck` | tsc untuk convex, web, runner |
| `pnpm build` | Build web + typecheck runner |
| `pnpm seed` | Isi 2 demo project |
| `pnpm artifacts:prune` | Hapus artifact lama sesuai retensi |
| `pnpm setup:mcp` | Daftarkan MCP Playwright ke OpenCode (idempotent) |
| `pnpm test:e2e` | Playwright semua project (butuh web + runner hidup) |
| `pnpm test:e2e:ui` | Playwright UI mode |

## Environment

Salin `.env.example` ke `.env` hanya jika perlu override. Semua opsional kecuali Convex URL (yang ditulis CLI).

| Variable | Default | Fungsi |
| --- | --- | --- |
| `CONVEX_URL` / `VITE_CONVEX_URL` | — | URL deployment Convex |
| `RUNNER_PORT` | `4318` | Port artifact server + health |
| `RUNNER_TOKEN` | kosong | Shared secret untuk mutation runner |
| `RUNNER_ARTIFACTS_DIR` | `artifacts` | Folder evidence & report |
| `RUNNER_ARTIFACTS_KEEP_DIRS` | `50` | Jumlah folder artifact terbaru yang disimpan |
| `RUNNER_ARTIFACTS_KEEP_DAYS` | `14` | Hapus artifact yang lebih tua dari N hari |
| `RUNNER_PUBLIC_URL` | `http://localhost:$PORT` | URL artifact yang dipakai UI |
| `VITE_RUNNER_URL` | `http://localhost:4318` | URL artifact dari browser |
| `QA_BASE_URL` | `http://localhost:5173` | Fallback target jika project tidak punya base URL |
| `QA_GOAL_CONCURRENCY` | `2` | Jumlah goal QA agent yang jalan paralel (1–4) |
| `QA_RECORD_VIDEO` | `true` | Rekam video WebM per agent ke folder artifact (`false` untuk mematikan) |
| `AI_API_KEY` | kosong | Fallback API key QA agent — set lewat **Settings** atau env Convex |
| `AI_MODEL` | `gpt-4o-mini` | Fallback model QA agent |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Fallback endpoint chat completions kompatibel OpenAI |

## Retensi artifact

Runner merapikan folder `artifacts/` saat start dan setelah setiap job: folder `website-*` yang lebih tua dari `RUNNER_ARTIFACTS_KEEP_DAYS` atau di luar `RUNNER_ARTIFACTS_KEEP_DIRS` terbaru akan dihapus. Folder yang baru ditulis dalam 30 menit terakhir tidak disentuh supaya run aktif aman. Riwayat run tetap tersimpan di Convex; hanya link evidence yang sudah dipangkas yang akan 404. Jalankan manual kapan saja:

```bash
pnpm artifacts:prune
```

## Plugins

Buka **Plugins** di rail kiri untuk mengaktifkan extension QA agent per project. Setiap plugin punya status, izin, versi, dan konfigurasi sendiri; konfigurasi disimpan di Convex dan hanya berlaku untuk project yang sedang dipilih.

Fallback env tetap didukung:

```bash
npx convex env set AI_API_KEY sk-...
# opsional
npx convex env set AI_MODEL gpt-4o-mini
npx convex env set AI_BASE_URL https://api.openai.com/v1
```

## Keamanan

- Artifact server bind ke `127.0.0.1` saja.
- Set `RUNNER_TOKEN` di `.env` dan deployment Convex (`npx convex env set RUNNER_TOKEN ...`) untuk menolak mutation runner dari pihak lain. Tanpa token, mutation menerima caller mana pun — hanya untuk development lokal.
- Path traversal diblokir di artifact server.
- Frame live browser hanya disimpan di memori runner, tidak ditulis ke disk atau Convex, dan dibuang saat goal selesai (TTL 5 menit). Endpoint live hanya bisa diakses lewat loopback.
- Jangan expose port `4318` ke internet.

## Struktur

```
convex/                 schema + functions (projects, website tests, QA, runner)
apps/web/               React dashboard (pages, zustand store, zod schemas)
apps/runner/            Effect-based agent (browser, QA agent, artifacts)
tests/e2e/              Playwright config + specs (UI & API)
artifacts/              generated evidence (gitignored)
```

## Troubleshooting

- **Runner offline di dashboard** — cek `pnpm dev:runner`; heartbeat tiap 10 detik, dianggap online jika < 30 detik.
- **Playwright gagal `Executable doesn't exist`** — `pnpm exec playwright install chromium`.
- **`connection refused` dari browser** — pastikan web bind ke `127.0.0.1` (sudah di-set di `vite.config.ts`). `localhost` bisa resolve ke IPv6.
- **Port bentrok** — ubah `RUNNER_PORT` dan `VITE_RUNNER_URL`, atau `server.port` di `apps/web/vite.config.ts`.
- **Data lokal hilang** — deployment anonim disimpan di `.convex/`; untuk data permanen pakai Convex cloud.
