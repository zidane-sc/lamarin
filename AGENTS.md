# LamarIn — Repository Agent Guide

Panduan kerja ringkas untuk setiap coding agent yang melanjutkan build **LamarIn** di `/data/work/self-project/lamarin`.

## 1. Sumber Kebenaran Wajib Baca (Urutan Prioritas)
1. `docs/task-queue.md` — Status hidup `M0`–`M7`, antrean sub-task, dan catatan estafet antar-agent.
2. `docs/PRD.md` — Spesifikasi produk lengkap, 9 tabel PostgreSQL + `pgvector`, kontrak API, alur Auth/RLS, dan milestone `M0`–`M7`.
3. `docs/DESIGN.md` & `.impeccable/surfaces/docs-design-lamarin-figcraft.md` — Token warna, tipografi, komponen, aturan layout, dan peta 32 layar.
4. `docs/design/previews/` (`01`–`32` PNG) — Referensi visual final Desktop (`1440px`) dan Mobile (`390px`).
5. `docs/PRODUCT.md` — Positioning, prinsip produk, dan batasan tamu vs user terverifikasi.
6. `docs/DEV_LOG.md` — Log implementasi, kendala teknis, dan bukti pengujian per milestone (bahan laporan BAB II 2.3).

## 2. Arsitektur & Target Struktur Monorepo (`pnpm`)
```text
lamarin/
├── .github/workflows/scrape-jobs.yml   # Cron harian 19:00 UTC (02:00 WIB) + workflow_dispatch
├── apps/web/                           # Next.js App Router + Tailwind CSS + Supabase SSR + Route Handlers
├── packages/db/                        # Drizzle schema (9 tabel), SQL migrations, pgvector HNSW, RLS
├── packages/ai/                        # Gemini provider (Opsi A), Zod schemas, NL filter parser, 45/35/20 scoring, Smart Template Cover Letter
├── packages/scraper/                   # Adapter contract, multi-vendor adapters, polite delay, content_hash dedup, rule normalizer, CLI
├── docs/                               # PRD.md, PRODUCT.md, DESIGN.md, task-queue.md, DEV_LOG.md, design/
└── AGENTS.md                           # Dokumen ini
```

## 3. Aturan Keras yang Tidak Boleh Dilanggar

### A. Strict Opsi A — Batas Penggunaan LLM (Rp0 Free-Tier)
- **`gemini-2.5-flash` HANYA dipakai untuk 2 fitur user:**
  1. **1-call AI CV Review + Ekstraksi Profil Opsional** (`POST /api/cv/analyze` & `PATCH /api/cv/[id]`, kuota `10 req/hari`; unggah **file PDF-only**; multimodal PDF OCR hanya *fallback* bila ekstraksi teks PDF menghasilkan `< 120` karakter atau PDF scan Canva; **SHA-256 PDF cache hit** untuk file & target sama memakai **0 token LLM**).
  2. **On-demand `Saran Taktis AI`** (`POST /api/matches/[jobId]/deep-review`, kuota `5 req/hari`, disimpan permanen di `job_match_reviews.deep_advice_json`).
- **0 Flash LLM untuk fitur lainnya:**
  - **Scraper Ingestion (`packages/scraper`):** Ekstraksi skill memakai kamus & rule deterministik + `summary_short` 2 kalimat deterministik + embedding `gemini-embedding-001` (`768-dim`).
  - **AI Natural Language Search (`POST /api/search/ai`):** Parser filter deterministik (`Filter terdeteksi:`) + embedding `gemini-embedding-001` (`768-dim`) + `pgvector` HNSW + smart relaxation (`30 req/jam`).
  - **Job Matching (`GET /api/matches`):** Stage 1 `pgvector` HNSW + Stage 2 rumus deterministik `45% Semantic + 35% Skill Overlap + 20% Fit`.
  - **Cover Letter (`POST /api/cover-letters/generate`):** Mesin **Smart Template** deterministik (`Template Pintar · Instan`, bilingual `ID`/`EN`, 3 tone `formal`/`semi-formal`/`startup` + `Variasi Kalimat`).

### B. Anti-Bypass Verifikasi Email & Security
- **Guest (tanpa login):** Bebas akses `/`, `/jobs`, `/jobs/[id]`, `/status`, `/cara-kerja`, `/partner`, `/tim`, `/feedback` (katalog DB murni, **0 panggilan Gemini**).
- **Verified User Only:** `/ai-search`, `/cv`, `/cv/share`, `/tracker`, dan seluruh endpoint privat (`/api/search/ai`, `/api/cv/*`, `/api/matches*`, `/api/cover-letters/*`, `/api/applications*`, `/api/admin/*`) wajib memanggil `requireVerifiedUser()` (`Boolean(user?.email_confirmed_at)` dari `supabase.auth.getUser()`). Kembalikan `401` jika belum login, dan `403 { error: { code: "EMAIL_NOT_VERIFIED" } }` jika `email_confirmed_at` kosong.
- **Auth Flow:** Supabase **Confirm email = ON**. Daftar Email + Kata Sandi mengarahkan ke `/verify-email` tanpa sesi aktif. Verifikasi lewat `GET /auth/confirm` (`verifyOtp` + validasi path relatif `next` anti open-redirect). Google OAuth lewat `GET /auth/callback` (`exchangeCodeForSession`).
- **RLS & Storage:** Gunakan `public.is_verified_user()` di policy RLS tabel privat (`cv_profiles`, `job_match_reviews`, `cover_letters`, `saved_applications`, `ai_usage_logs`) dan bucket privat `cv-files` (signed URL preview maks. 5 menit).
- **Secrets:** `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, dan `GITHUB_DISPATCH_TOKEN` **hanya** di server/GitHub Secrets — **dilarang** memakai prefix `NEXT_PUBLIC_`.
- **Prompt Injection:** Bungkus teks CV dan deskripsi loker dengan `<candidate_cv>...</candidate_cv>` & `<job_posting>...</job_posting>`, validasi semua output LLM dengan **Zod**, dan sanitasi teks sebelum render.

### C. UI, Visual & Copywriting (`docs/DESIGN.md`)
- **Palette:** *Pacific Teal & Midnight Petrol* (`#F5F7FA` Mist Ground, `#FFFFFF` Card Sheet, `#0F766E` Pacific Teal, `#042F2E → #134E4A` Midnight Petrol, `#15803D`/`#DCFCE7` Match Green khusus kecocokan/status sehat, `#F59E0B`/`#FFFBEB` Amber skill perlu/unggulan, `#BE123C`/`#FFF1F2` Rose hapus data/before-rewrite).
- **Font:** Tunggal **`Schibsted Grotesk`** (`400`–`800`).
- **Aturan `tnum`:** Pasang `tabular-nums` **hanya** pada angka/persentase/rasio terisolasi (`91%`, `84`, `92 / 100`, `428`, `28/30`). **Jangan** pasang `tnum` pada string yang memuat koma `,` atau titik dua `:` (`Rp 4,0–5,5 jt/bln`, `4,7 / 5`, `Sisa kuota: 28 / 30`).
- **Copywriting UI:** 100% Bahasa Indonesia natural yang inklusif untuk pencari kerja Indonesia lintas jenjang (magang, *fresh graduate*, hingga profesional berpengalaman). **Dilarang** menampilkan jargon internal (`M0`–`M7`, `pgvector`, `kanonis`, `scrape_runs`, `0689`, `magic-link`, panah ASCII `->`) atau akhiran `(Contoh)` / `Data Contoh` berulang pada kartu/heading UI.

## 4. Urutan Eksekusi & Protokol Estafet
- Jalankan milestone berurutan: **`M0` (Foundation) → `M1` (Scraper & Embedding BE) → `M2`–`M6` (Vertical Slice BE + FE per fitur) → `M7` (QA, Security, Deploy)**.
- Jangan mencampur scope milestone berikutnya ke milestone aktif kecuali sudah tertulis di `docs/task-queue.md`.
- Setelah selesai mengerjakan sub-task/milestone:
  1. Jalankan verifikasi (`pnpm typecheck`, `pnpm lint`, unit/integration test relevan, dan Playwright check untuk perubahan UI — 0 error console/5xx).
  2. Perbarui status checklist di `docs/task-queue.md` dan catat progres/kendala/hasil uji ke `docs/DEV_LOG.md`.
