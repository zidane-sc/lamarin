# LamarIn — Task Queue & Milestone Tracker

Dokumen antrean kerja hidup untuk estafet antar-agent dari **M0** sampai **M7**.  
Acuan spesifikasi produk & skema: [`docs/PRD.md`](./PRD.md) | Acuan arsitektur & task teknis: [`docs/TECHNICAL_PLAN.md`](./TECHNICAL_PLAN.md) | Acuan visual: [`docs/DESIGN.md`](./DESIGN.md) & [`docs/design/previews/`](./design/previews/)

## Cara Pakai Untuk Agent
1. Cek bagian **Status Ringkas** untuk melihat milestone aktif saat ini.
2. Kerjakan checklist secara berurutan pada milestone aktif (ubah `[ ]` → `[~]` saat mulai, `[x]` setelah terverifikasi).
3. Setiap selesai 1 milestone, wajib jalankan **Gate Verifikasi**, perbarui tabel status di bawah, tambahkan catatan estafet di **Handoff Log**, dan isi log di [`docs/DEV_LOG.md`](./DEV_LOG.md).

---

## Status Ringkas (`M0`–`M7`)

| Milestone | Fokus | Urutan Strategi | Status | Gate Verifikasi Utama |
|---|---|---|---|---|
| **M0** | Bootstrap Monorepo, DB Schema (`pgvector` + RLS), Auth Anti-Bypass, & UI Design Tokens | Foundation (BE + App Shell) | `[x]` Done | `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, local pgvector RLS & Auth flow teruji |
| **M1** | Multi-Vendor Polite Scraper & `768-dim` Embedding Pipeline | Backend Data Pipeline | `[x]` Done | `153` lowongan nyata lintas 6 klaster masuk DB, `0 Flash LLM`, 65+19 unit tests |
| **M2** | Guest Catalog, Filter SQL, Detail Loker, & Status Portal | Vertical Slice (BE + FE) | `[x]` Done | `/`, `/jobs`, `/jobs/[id]`, `/status` responsif `1440px` & `390px`, `Index Scan 0.08ms` |
| **M3** | AI Natural Language & `pgvector` Hybrid Search | Vertical Slice (BE + FE) | `[x]` Done | `POST /api/search/ai` + chip `Filter terdeteksi:` + relaxation + HNSW `0.38ms` |
| **M4** | AI CV Review (PDF-Only), OCR Fallback, Share-to-Unlock, & `45/35/20` Match Copilot | Vertical Slice (BE + FE) | `[x]` Done | Upload PDF/Scan, server-side share-to-unlock (`/cv`, `/cv/share`), `deep-review` cached |
| **M5** | Smart Template Cover Letter (`0 LLM`) & Application Tracker | Vertical Slice (BE + FE) | `[x]` Done | Cover Letter `ID/EN` 3 tone + `/tracker` Kanban/List 1-query CTE persisten |
| **M6** | Admin Panel, Halaman Informasi, & Masukan | Vertical Slice (BE + FE) | `[x]` Done | `/admin/scraper`, `/admin/jobs`, `/admin/feedback`, `workflow_dispatch`, `/cara-kerja`, `/partner`, `/tim`, `/feedback` |
| **M7** | QA E2E (`1440px`/`390px`), Security Hardening, & Deploy Vercel | Final QA & Release | `[x]` Done | `352` unit test, full Playwright E2E live (`https://lamarin-drab.vercel.app`, `12/12` env, `workflow_dispatch`, Brevo SMTP & templates, admin login & QR) lulus |

---

## Checklist Detail per Milestone

### M0 — Bootstrap & Data Foundation *(Selesai & Terverifikasi Lokal)*

**1. Workspace & Tooling**
- [x] Inisialisasi `package.json` root + `pnpm-workspace.yaml` (`apps/*`, `packages/*`)
- [x] Setup `tsconfig.base.json` (strict TypeScript) & linter/formatter (`biome.json` v2.6.6)
- [x] Tambahkan scripts standar di root `package.json`: `dev`, `build`, `typecheck`, `lint`, `test`, `db:generate`, `db:migrate`, `scraper:run`, `scraper:reembed`
- [x] Buat `.gitignore`, `.env.example` (pisah tegas variabel publik vs secret server-only termasuk `RATE_LIMIT_SALT` & `REVALIDATE_WEBHOOK_SECRET`), dan `.github/workflows/ci.yml` (`typecheck`, `lint`, `test`, `pnpm audit --prod`, `gitleaks`)

**2. Package `packages/db` (Drizzle + PostgreSQL `pgvector` + RLS)**
- [x] Setup `packages/db` (`drizzle.config.ts`, dual `src/client.ts` Transaction Pooler `6543` `prepare: false` vs Direct `5432`, `src/schema/*.ts`, `src/projections/*.ts`, `src/pagination/cursor.ts`, `src/repositories/*.ts`, `src/index.ts`)
- [x] Definisi 9 tabel sesuai `docs/PRD.md` Section 6.1 + delta `docs/TECHNICAL_PLAN.md` Section 2.1 (termasuk tabel operasional server-only `rate_limit_buckets`):
  - `profiles` (termasuk `email_verified_at` & `role` `'user' | 'admin'`)
  - `jobs` (`vector(768)`, `embedding_model`, `UNIQUE (source_portal, external_id)`, `content_hash`, partial HNSW cosine index, partial composite active keyset index, partial GIN `required_skills`, partial GIN `pg_trgm` title+company)
  - `scrape_runs`
  - `cv_profiles` (`target_role`, `target_role_source`, `source_type`, `storage_path`, `file_sha256`, `share_unlocked_at`, `share_channel`, `raw_text`, `parsed_json`, `review_json`, `vector(768)`, `embedding_model`)
  - `job_match_reviews` (`UNIQUE (cv_profile_id, job_id)`, skor `overall/vector/skill/fit`, `deep_advice_json`)
  - `cover_letters` (`tone`, `language`, `content`)
  - `saved_applications` (`UNIQUE (user_id, job_id)`, `status`, `notes`, `applied_at`)
  - `ai_usage_logs` (`action_type`: `'cv_review' | 'nl_search' | 'deep_match'`)
  - `exhibition_feedback`
  - `rate_limit_buckets` (`bucket_key`, `hits`, `lock_token`, `expires_at` — atomic serverless rate limiter & ABA-safe in-flight lock, RLS terkunci)
- [x] Migrasi SQL (`drizzle/` + custom SQL):
  - `CREATE EXTENSION IF NOT EXISTS vector;` & `CREATE EXTENSION IF NOT EXISTS pg_trgm;`
  - Partial indexes & integrity constraints sesuai `docs/TECHNICAL_PLAN.md` Section 2.2 (termasuk `uq_cv_profiles_one_active_per_user`, `idx_jobs_active_keyset`, `idx_ai_usage_quota_lookup`, `idx_saved_apps_user_board`)
  - Trigger sinkron `auth.users` → `public.profiles` (pada `INSERT` dan `UPDATE` kolom `email_confirmed_at`) + **trigger pengunci kolom `profiles.role` & `email_verified_at` anti privilege-escalation** + `GRANT UPDATE` per-kolom
  - Fungsi database `public.is_verified_user()` (`SECURITY DEFINER SET search_path = public, auth`)
  - Kebijakan RLS ketat untuk semua tabel (`docs/PRD.md` Section 6.2 + lock `rate_limit_buckets` + blokir bypass client PostgREST pada `cv_profiles`, `job_match_reviews`, `ai_usage_logs`, `exhibition_feedback`)
  - Konfigurasi Private Storage Bucket `cv-files` + RLS objek `{auth.uid()}/{uuid}.pdf` dengan `public.is_verified_user()`
- [x] Utilitas inti & security: proyeksi eksplisit (zero `SELECT *` / zero ORM eager-loading), keyset cursor helper (`base64url` + Zod), atomic Postgres rate limiter (`checkRateLimit()` + `X-RateLimit-*`/`Retry-After` + `lockToken`), `assertSameOrigin()` + `getTrustedAppOrigin()` CSRF guard, `clientIpHash()` HMAC, `safeExternalUrl()` SSRF guard, & standard API error envelope *(catatan: 3 Preset CV & tab Tempel Teks dihapus mengikuti desain final PDF-only)*

**3. Package `apps/web` Skeleton, Security Headers, Design Tokens & Anti-Bypass Auth**
- [x] Bootstrap Next.js App Router (`apps/web`, Next.js 16.5) dengan Tailwind CSS v4, Google Font **`Schibsted Grotesk`** (`400`, `500`, `600`, `700`, `800`), serta **HTTP Security Headers & CSP di `next.config.ts`** (HSTS kondisional HTTPS prod, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, CSP pinned ke Supabase origin)
- [x] Setup CSS variables & Tailwind theme tokens sesuai `docs/DESIGN.md` (*Pacific Teal & Midnight Petrol*, shadows, border radii, helper `.tnum-strict` khusus angka terisolasi)
- [x] Bangun shared UI primitives awal + App Shell (`Masthead`, `MobileNav`, `Footer`, `Button`, `Chip`, `Monogram`, `Skeleton`, `SignOutButton`) mengacu `docs/DESIGN.md`
- [x] Setup Supabase SSR clients (`browser.ts`, `server.ts`, `admin.ts`) + `src/proxy.ts` fail-closed + guard `requireVerifiedUser()` & `requireAdmin()`
- [x] Implementasi endpoint & halaman Auth sesuai `D8`/`D12`/`D13`/`D17` & `M6`/`M9`/`M10`/`M14`:
  - `/login` (tab Masuk + Google OAuth + link Lupa Sandi)
  - `/register` atau `/login?tab=register` (`Daftar Gratis`, notifikasi wajib verifikasi email)
  - `/forgot-password` & `/reset-password`
  - `/verify-email` (`Kirim Ulang` dengan cooldown `60s`, ganti email dengan signOut, kembali ke masuk)
  - `GET /auth/confirm` (`verifyOtp` PKCE + validasi `signup|recovery|email` + anti open-redirect)
  - `GET /auth/callback` (Google OAuth `exchangeCodeForSession`)
  - `POST /api/auth/resend-verification` (rate-limited cooldown 60s + IP limit)
  - `GET /api/health` (cek koneksi web + DB + `pgvector` siap, tanpa kebocoran pesan DB mentah di prod)

**4. Gate Verifikasi M0**
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` (`62` unit test), dan `pnpm build` lulus 0 error
- [x] Migrasi SQL teruji idempoten pada `pgvector/pgvector:pg17` lokal (`0.8.7`, `iterative_scan` siap), trigger & RLS anti-privilege-escalation & blokir bypass `cv_profiles` terverifikasi *(catatan: push ke project Supabase remote dilakukan saat setup env deploy di M7)*
- [x] Uji otomatis & HTTP/Browser: unauthenticated ke `/api/cv` mengembalikan `401 UNAUTHENTICATED`, `/cv` mengembalikan HTTP `307 -> /login?next=%2Fcv`, seluruh halaman Auth + Landing lulus render Desktop (`1440x900`) & Mobile (`390x844`) dengan `0` console error, `0` JS exception, `0` HTTP 5xx, dan `0` horizontal overflow *(catatan: live email OTP confirmation dengan inbox Supabase remote diuji ketika kredensial Supabase aktif)*
- [x] Catat proses, temuan review loop, & solusinya di `docs/DEV_LOG.md`

---

### M1 — Multi-Vendor Scraper & Embedding Pipeline *(Selesai & Terverifikasi Lokal)*
- [x] Setup `packages/ai`: Gemini provider abstraction (`gemini-embedding-001` `outputDimensionality: 768` + **L2 normalization** + asymmetric `taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'` + batch array `contents`, plus `gemini-2.5-flash`), canonical `buildJobEmbeddingText()`, rate limiter, retry/backoff `429` (`19` unit tests)
- [x] Setup `packages/scraper`:
  - `JobScraperAdapter` interface, polite delay (`1–2s`), User-Agent transparan, timeout keras, **5 MB response byte cap**, **SSRF private-IP block + DNS check per redirect hop + domain allowlist 8 portal + `https://` URL validator**
  - Adapters: Glints, Karirhub, Tech in Asia (fail-isolated status `failed`/`partial`), Kalibrr, Dealls, Foundit, Pintarnya, KitaLulus (`0 Flash LLM`)
  - Normalizer deterministik (`work_mode`, `employment_type`, `category_cluster`, `experience_level`, salary parser, `required_skills` / `preferred_skills` dari kamus skill, `summary_short` 2 kalimat deterministik — **0 Flash LLM**)
  - `content_hash` deduplication + stale-embedding-safe upsert (`CASE WHEN`) + auto-archive lowongan tidak terlihat `> 30` hari + Snapshot Guard berbasis `active_count` DB + CLI `--reembed` & `--housekeeping` + **HMAC-signed `POST /api/internal/revalidate`** (`65` unit tests)
  - Audit & catat `scrape_runs` per vendor
- [x] Buat `.github/workflows/scrape-jobs.yml` (`schedule` `0 19 * * *` / `02:00 WIB` + `workflow_dispatch`)
- [x] Gate M1: Scraper nyata dijalankan ke PostgreSQL lokal → `153` lowongan nyata lintas **6 klaster** (`product-ops` 71, `finance-admin` 31, `digital-marketing` 28, `software-it` 15, `data-analytics` 4, `uiux-design` 4) dari 5 portal aktif (`kalibrr` 37, `dealls` 35, `karirhub` 35, `glints` 30, `remotive` 16; `techinasia` fail-isolated). *(Catatan: pengisian vektor `embedding` live mengeksekusi `--reembed` saat `GEMINI_API_KEY` disetel di env/CI; kontrak 768-dim L2-norm + batching + recovery teruji penuh lewat 19+14 unit tests.)*

---

### M2 — Guest Catalog, Filter DB, Detail Loker, & Status Portal *(Selesai & Terverifikasi Lokal)*
- [x] API Guest (`0 LLM`, Zod validated, zero N+1, explicit projection tanpa `embedding`/`description_raw`): `GET /api/jobs` (microsecond-exact keyset cursor pagination + `LIMIT n+1`, ~20 KB/24 item), `GET /api/jobs/facets` (single-pass `COUNT FILTER` + `unstable_cache` tag `jobs-catalog`), `GET /api/jobs/[id]` (1 query gabungan `LEFT JOIN`), `GET /api/status` (CTE `DISTINCT ON` + 1 scan `jobs`), & `POST /api/internal/revalidate` (HMAC-SHA256 + replay window + IP rate-limit)
- [x] UI Desktop (`1440px`) & Mobile (`390px`) sesuai `D1`, `D3`, `D7`, `M1`, `M2`, `M4`, `M5`:
  - `/` & `/jobs`: Hero + dual-mode Search Capsule (`Cari Katalog · Gratis`, debounce `300ms` + `AbortController`), Cluster Tabs dengan counts, Filter sidebar `272px` / mobile drawer + portal pills, Monogram Job Cards (5-line budget, maks 2 skill pill + `Perlu:`), Keyset Pagination, Empty State (`D16`/`M13`), plus `<Suspense>`, `loading.tsx`, & `error.tsx`
  - `/jobs/[id]`: Detail lowongan, Quick Fact tiles, `Ringkasan Peran`, tombol `"Lamar di Portal ..."`, streaming Copilot sidebar via `<Suspense>` dengan teaser `"Saran Taktis AI"` & `"Template Pintar · Instan"`, `loading.tsx`, `error.tsx`, & `not-found.tsx`
  - `/status`: Statistik agregat `scrape_runs`, status 8 portal, distribusi 6 klaster + `loading.tsx` & `error.tsx`
- [x] Gate M2: `EXPLAIN ANALYZE` `idx_jobs_active_keyset` `Index Scan 0.081ms`, keyset walk penuh `153/153` job (7 halaman, 0 drop/duplikat), `174` unit tests lulus, `pnpm build` sukses, & Headless Chromium QA Desktop (`1440x900`) + Mobile (`390x844`) lulus (`0` console errors, `0` JS exceptions, `0` HTTP 5xx, `0` horizontal overflow, `0` dev jargon)

---

### M3 — AI Natural Language & Vector Search *(Selesai & Terverifikasi Lokal)*
- [x] Implementasi parser filter deterministik bahasa alami Indonesia (`role`, `skills`, `work_mode`, `employment_type`, `city`, `cluster`) di `packages/ai` (**0 Flash LLM**) + TTL cache embedding terisolasi `embeddingModel` untuk query ternormalisasi
- [x] Endpoint `POST /api/search/ai` (`requireVerifiedUser`, rate-limit `30 req/jam` via `ai_usage_logs` hanya untuk uncached call, `gemini-embedding-001` `768-dim` `RETRIEVAL_QUERY` L2-normalized, hybrid SQL + `pgvector` HNSW `SET LOCAL hnsw.iterative_scan = relaxed_order` + `max_scan_tuples = 20000` + `ef_search = 100`/`200` + `MATERIALIZED CTE` di dalam `db.transaction()` + hybrid score fusion + smart filter relaxation 4 tahap)
- [x] UI tab `Pencarian Pintar AI` di Search Capsule + chip `Filter terdeteksi:` + banner relaxation transparan + tampilan kuota `Sisa kuota: X / 30 pencarian per jam` + skeleton hasil AI
- [x] Gate M3: Unit test parser filter deterministik (`30+` prompt) + route tests (`401`/`403`/`429`/`409`) + `EXPLAIN ANALYZE` HNSW (`0.380 ms`) + Playwright `/ai-search` Desktop & Mobile lulus

---

### M4 — AI CV Review (PDF-Only), PDF OCR Fallback, Share-to-Unlock, & Match Ranking (`45/35/20`) *(Selesai & Terverifikasi Lokal)*
- [x] Implementasi di `packages/ai`:
  - Ekstraksi teks PDF (`unpdf` + validasi magic bytes `%PDF-` + batas `3 MB` & `15` halaman + `file_sha256` dedup cache) + fallback multimodal `gemini-2.5-flash` hanya jika `< 120` char / PDF scan Canva
  - 1-call `gemini-2.5-flash` (Zod-validated + JSON schema + `1x` JSON repair retry + XML delimiter `<untrusted_cv_document>` prompt-injection hardening + input trimming `≤12k char`) → `parsed_json` (semua field opsional) + `target_role` auto-detect fallback + `review_json` (total 0–100, 4 section scores, review general, per-section `✓`/`⚠`, before/after rewrites)
  - Builder `buildCvEmbeddingText(parsedJson, targetRole)` (**0 PII**, `RETRIEVAL_QUERY`, L2-normalized) & mesin skor deterministik `45% Semantic + 35% Skill Overlap + 20% Fit` (`1 - distance`, kamus sinonim `ID`/`EN`, kalibrasi benchmark, `matched_skills`, `missing_skills`)
  - `deep_advice_json` prompt untuk `Saran Taktis AI` (`5 req/hari`, kirim `parsed_json` ringkas bukan `raw_text`, cached permanen di `job_match_reviews`)
- [x] API Endpoints (`requireVerifiedUser` + in-flight mutex `409` + quota-on-success):
  - `POST /api/cv/analyze` (direct multipart PDF-only upload + magic bytes + Storage upload + SHA-256 cache hit reaktivasi + server-side lock projection; menggantikan kebutuhan `upload-url` terpisah), `GET /api/cv`, `PATCH /api/cv/[id]` (re-embed `RETRIEVAL_QUERY`), `POST /api/cv/[id]/unlock-share` (set `share_unlocked_at` & `share_channel`), `DELETE /api/cv/[id]`, `DELETE /api/account/cv-data` (hapus Storage `cv-files` sebelum DB)
  - `GET /api/matches` (1 query HNSW Top-60 + batch multi-row upsert + server-side `403 SHARE_LOCKED` sebelum share), `POST /api/matches/[jobId]/deep-review` (pakai `vectorSimilarity` nyata dari DB)
- [x] UI Desktop & Mobile sesuai `D2`, `D3`, `D11`, `D14`, `D15`, `M3`, `M4`, `M8`, `M11`, `M12`:
  - `/cv`: **PDF-only** upload dropzone + opsional `target_role` (tanpa tab Tempel Teks & tanpa Preset CV), multi-phase processing progress (`D14`/`M11`), error fallback (`D15`/`M12`), radial gauge, 4 section meters, lock overlay pada 3 bagian review & saran kalimat sebelum share dengan CTA `"Bagikan ke Sosmed"`, profil opsional editable, Lihat Teks PDF, & Hapus Data 1-klik
  - `/cv/share`: rasio `1:1` & `9:16`, toggle `Sembunyikan Nama & Kontak` default ON, export PNG client-side (`Unduh PNG`, `LinkedIn`, `X / Twitter`, `Salin Teks`) dengan `document.fonts.ready` yang memicu `unlock-share`, + transparansi Tahap 1 & 2
  - `/jobs/[id]` Copilot: Midnight Petrol `45/35/20` Proof Card + `Saran Taktis AI` (`Tersimpan · Cache AI` + skeleton)
- [x] Gate M4: Unit test rumus `45/35/20` + anti-bypass share lock di DB/API/RSC + Playwright `/cv` locked → `/cv/share` unlock → `/cv` unlocked & `/api/matches 200`

---

### M5 — Smart Template Cover Letter (`0 LLM`) & Application Tracker *(Selesai & Terverifikasi Lokal)*
- [x] Mesin Smart Template Cover Letter di `packages/ai` (**0 LLM**, bilingual `ID`/`EN`, 3 tone `formal`/`semi-formal`/`startup`, `Variasi Kalimat` instan)
- [x] API `POST /api/cover-letters/generate` & `GET/POST/PATCH/DELETE /api/applications` (`requireVerifiedUser`, rate-limit `60/menit`, **1 query SQL gabungan** CTE tanpa N+1 + `statusCounts` + non-downgrade conflict guard + cursor pagination)
- [x] UI Drawer Surat Lamaran (`Template Pintar · Instan`) di `/jobs/[id]` (`D3`/`M4`) + Halaman `/tracker` Kanban/List 5 kolom dengan optimistic move + rollback, debounced note autosave + flush unmount, tap target mobile `>= 44px`, & `<TrackerBoardSkeleton />` (`D4`/`M5`)
- [x] Gate M5: Unit test generator template `ID/EN` + 1-query CTE check (`0.149 ms`) + Playwright E2E simpan, ubah status & reload persist, serta generate/variasi/salin cover letter

---

### M6 — Admin Panel, Halaman Informasi, & Masukan *(Selesai & Terverifikasi Lokal)*
- [x] API: `POST /api/feedback` (public + IP rate-limited), `GET /api/admin/scraper` (CTE health + cursor `scrape_runs`), `POST /api/admin/scraper/trigger` (`requireAdmin()` DB role + `workflow_dispatch` cooldown `300s` + rollback bucket on error + `recordManualQueuedScrapeRun`), `PATCH /api/admin/jobs/[id]` (`revalidateTag(..., { expire: 0 })`), `GET /api/admin/feedback` (`?format=csv` pre-stream batch-1 check + cursor + CSV formula-injection guard)
- [x] UI sesuai `D5`, `D6`, `D9`, `D10`, `M7`:
  - `/admin/scraper` (`role = 'admin'` only): health 8 portal, tabel `scrape_runs` ber-pagination, tombol sync manual, & skeletons *(kurasi loker ditangani di `/admin/jobs` & rekap/ekspor CSV masukan di `/admin/feedback`)*
  - `/cara-kerja` (termasuk *Human-in-the-Loop* disclaimer), `/partner`, `/tim` (profil kreator solo **Muhammad Zidane Sc** & kredit tim UBSI), `/feedback`
- [x] Gate M6: Role guard check (`403` non-admin), feedback submit + CSV formula-injection neutralization (`'=SUM(1+1)`) & Playwright `/admin/scraper` + halaman info teruji

---

### M7 — QA, Security Hardening, & Public Deploy *(Selesai & Terverifikasi Live Produksi)*
- [x] Jalankan full unit test (`344/344`), `pnpm typecheck` (`0` error), `pnpm lint` (`219` file, `0` error), dan `pnpm build` (Next.js `16.5.0`, `0` error)
- [x] Audit performa & query: `EXPLAIN ANALYZE` 5 hot queries (`0.041 ms` keyset unfiltered / `0.093 ms` cluster, `0.100 ms` facets, `0.221 ms` status CTE, `0.380 ms` HNSW `iterative_scan`, `0.149 ms` tracker 1-query CTE), `Server-Timing` aktif, `Max CLS = 0.0000` (`< 0.05`)
- [x] Jalankan Playwright E2E Desktop (`1440x900`) & Mobile (`390x844`) melintasi seluruh flow Guest, Unverified, Verified (termasuk Share-to-Unlock), & Admin (`40` viewport checks: `0` console errors, `0` uncaught exceptions, `0` HTTP 5xx, `0` horizontal overflow, `0` dev jargon)
- [x] Audit keamanan (`solo-security`): `gitleaks` (`0` leak), `pnpm audit --prod --audit-level=high` (`0` vulnerability, `zod ^4.6.7`), `0` secret `NEXT_PUBLIC_*`, HTTP security headers/CSP terverifikasi, RLS PostgreSQL langsung teruji (`SET LOCAL ROLE authenticated`: blokir unverified, cross-user IDOR, akses `cv_profiles`/`rate_limit_buckets`, klien `INSERT` `ai_usage_logs`/`exhibition_feedback`, & eskalasi `profiles.role`/`email_verified_at`), CSRF `403`, rate-limit `429` & concurrent lock `409`, anti-bypass share lock `403 SHARE_LOCKED`, PDF magic bytes & XML delimiter `<untrusted_cv_document>`, & HMAC replay window `/api/internal/revalidate`
- [x] Deploy ke Vercel + konfigurasi env produksi + uji URL publik & QR code (lihat panduan di [`docs/DEPLOYMENT.md`](./DEPLOYMENT.md)) — *`https://lamarin-drab.vercel.app` (`sin1`, `dpl_q9xcB9sz3aLhag6ehSR1WDDPSL2D`), `12/12` env (`GITHUB_DISPATCH_TOKEN` terpasang), Supabase (`136` loker + vektor), live `workflow_dispatch` (`202` → run `47176627993` `success`), Brevo Custom SMTP & template brand LamarIn (`{{ .TokenHash }}`) terverifikasi live (`200` di `/recover` & `/signup`), akun admin pemilik terverifikasi reset & login admin, full E2E live & QR `docs/design/lamarin-demo-qr.png` lulus*
- [x] Finalisasi [`docs/DEV_LOG.md`](./DEV_LOG.md)

---

## Handoff Log Antar-Agent
- **2026-12-11 (Optimasi Performa Job Seeker, Cache Publik, Indeks Filter DB, & SEO):**
  - Menghilangkan double `supabase.auth.getUser()` untuk `/api/*` di `proxy.ts`, menambah `getCachedPublicCatalogJobs` (`unstable_cache` 30 dtk tag `jobs-catalog`) + `CDN-Cache-Control` pada `/api/status` & `/api/jobs/facets`, mematikan prefetch agresif (`prefetch={false}`) pada kartu/chip/tautan privat, menerapkan migrasi `0013_job_seeker_filter_indexes.sql` (`idx_jobs_active_work_mode_keyset`, `idx_jobs_active_employment_type_keyset`, `idx_jobs_active_experience_level_keyset` — `EXPLAIN ANALYZE` query `remote` turun `664.6 ms` → `5.8 ms`), serta menambah `robots.ts`, `sitemap.ts`, dan atribut `id`/`name` form di `/`, `/jobs`, & `/tracker`.
  - **Verifikasi:** `pnpm lint` (`403` file), `pnpm typecheck` (`4/4` paket), `pnpm test` (`60` file, `687` tests), `pnpm build`, & `pnpm --filter @lamarin/db db:migrate` lulus 0 error. *(Belum dideploy ke Vercel — push/deploy saat siap untuk mengaktifkan perubahan di `https://lamarin-drab.vercel.app`.)*
- **2026-12-09 (Pemisahan Fokus `/admin/scraper` & Penyelarasan Istilah "Masukan"):**
  - Menghapus tab **Kurasi Lowongan** dan **Masukan Pameran** dari `/admin/scraper` (`AdminScraperWorkspace.tsx`, `app/(admin)/admin/scraper/page.tsx`, `GET /api/admin/scraper`), menambahkan redirect `?tab=curation` → `/admin/jobs` dan `?tab=feedback` → `/admin/feedback`, serta menyederhanakan label `AdminSubnav` menjadi **Scraper**.
  - Mengubah seluruh penyebutan UI, error message, metadata, audit summary, dan dokumentasi terkait dari **"Masukan Pameran"** menjadi **"Masukan"** di `/admin/feedback`, `/admin`, `/feedback`, `/tim`, `docs/PRD.md`, `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/TECHNICAL_PLAN.md`, `docs/DEPLOYMENT.md`, `docs/DEV_LOG.md`, dan `.impeccable/surfaces/docs-design-lamarin-figcraft.md`.
- **2026-12-08 (Penyelarasan Copywriting Umum Lintas Jenjang Karier):**
  - Mengubah seluruh copywriting UI, metadata SEO/OpenGraph/`site.webmanifest`, email templates (`docs/email-templates/*`), serta panduan produk (`AGENTS.md`, `docs/PRODUCT.md`, `docs/DESIGN.md`) dari framing khusus mahasiswa/*fresh graduate*/kerja pemula menjadi posisi umum untuk **pencari kerja Indonesia lintas jenjang** (magang, *fresh graduate*, junior, menengah, hingga profesional berpengalaman), termasuk menambah peran `"profesional"` (`Pencari Kerja / Profesional`) di `/feedback` & `/api/feedback` dan membersihkan label `"Fresh Graduate / Belum terdeteksi"` ketika lama pengalaman tidak terdeteksi di `/cv` dan `/cv/share`.
  - **Verifikasi:** `pnpm lint` (`365` file), `pnpm typecheck` (`4/4` paket), `pnpm test` (`48` file, `584` tests), dan `pnpm build` (Next.js `16.5.0`) lulus 0 error.
- **2026-12-08 (Hardening Paket 1–3, `pnpm db:migrate`, & Live Browser QA + Auth/Proxy Fixes):**
  - **DB & Migrasi (`0008_admin_polish_ops.sql`):** Seluruh migrasi `0006_admin_suite.sql`, `0007_ai_control_center.sql`, dan `0008_admin_polish_ops.sql` (`topup_refund` clawback Midtrans + perluasan aksi `admin_audit_logs`) telah diterapkan ke Supabase target (`9/9` migrasi aktif).
  - **Paket 1–3 & Temuan Live Browser QA:** Sinkronisasi tarif dinamis di `CreditsWorkspace`, `/cara-kerja`, `CvReviewStudio`, & `ProfileWorkspace`, perbaikan `PATCH /api/cv/[id]` (`reembedStatus` + `ai_feature_configs`), clawback refund Midtrans, keyset CSV + `X-Export-Truncated` + audit log ekspor, route `/api/admin/credits/orders/[orderId]/sync`, pruning `ai_usage_logs` & orphan `mission-proofs`, URL sync admin, `global-error.tsx`, OG/canonical/`noindex`, perbaikan navigasi post-login (`window.location.assign(safeNext)` di `LoginForm` & `RegisterForm` anti-stale prefetch cache `/cv`), dan penanganan `user_banned` di `proxy.ts` + `authErrors.ts`.
  - **Verifikasi Akhir:** `pnpm lint` (`365` file), `pnpm typecheck` (`4/4` paket), `pnpm test` (`583` tests: `142` db, `85` ai, `100` scraper, `256` web), `pnpm build`, `gitleaks` (`0` leak), serta Live Browser QA Desktop (`1440x900`) & Mobile (`390x844`) lulus bersih (`0` console/5xx/overflow, `0` akun uji tersisa).
- **2026-12-08 (Ekspansi AI Control Center `/admin/ai-usage` Level 1 + Level 2 — AI CV Review, AI Deep Review, AI Search Playground & Cache L2, Log Explorer, & Runtime Feature Config):**
  - **DB & Migrasi (`packages/db`):** Migrasi `0007_ai_control_center.sql` (`ai_feature_configs` ber-RLS eksklusif `service_role` + seeded default `cv_review`/`deep_match`/`nl_search`, perluasan check constraint `admin_audit_logs` untuk aksi `ai.*`, dan 5 indeks operasional admin AI) + repositori `admin-ai.ts` dengan graceful fallback `42P01` (`139/139` tests di `@lamarin/db` lulus, termasuk `admin-ai.test.ts` & `migration-security.test.ts`).
  - **AI Engine & User Flow (`packages/ai` & `apps/web`):** Dukungan runtime `model`/`temperature`/`maxOutputTokens`/`customGuidance` pada `analyzeCvWithGemini` & `generateDeepMatchAdvice` (`85/85` tests di `@lamarin/ai`), helper `lib/ai/runtime-config.ts`, serta enforcement maintenance/tarif/rate-limit dinamis pada `/api/cv/analyze`, `/api/cv/check-duplicate`, `/api/matches/[jobId]/deep-review`, `/api/search/ai`, `/api/credits`, dan sinkronisasi UI user (`/cv`, `/credits`, `/jobs`).
  - **API & UI Admin (`apps/web`):** 8 modul endpoint `/api/admin/ai-usage/{configs,cv-reviews,cv-reviews/[id],deep-reviews,deep-reviews/[id],search-cache,search-playground,logs}` beserta 6-tab `AdminAiUsageWorkspace` (*Overview & Key Pool*, *AI CV Review*, *AI Deep Review*, *AI Search & Cache + Playground 0 Kredit*, *Log Eksekusi*, *Pengaturan & Tarif*). Seluruh gate `pnpm lint` (`362` files), `pnpm typecheck`, `pnpm test` (`574` tests: `251/251` di `@lamarin/web`), `pnpm build`, dan `gitleaks` lulus bersih; jalankan `pnpm db:migrate` saat deploy agar `0006_admin_suite.sql` & `0007_ai_control_center.sql` aktif di DB target.
- **2026-12-08 (Ekspansi Admin Suite 8 Modul — Analytics, Manage Jobs CRUD, Manage Users 360°, Credits Ops, Feedback Moderation, & Audit Logs):**
  - **DB & Migrasi (`packages/db`):** Migrasi `0006_admin_suite.sql` (`admin_audit_logs` ber-RLS eksklusif `service_role` + 5 indeks admin), repositori `admin-analytics.ts`, `admin-users.ts`, `admin-credits.ts`, serta perluasan `admin.ts` (`132/132` tests di `@lamarin/db` lulus, termasuk `admin-suite.test.ts` & `migration-security.test.ts`).
  - **Backend API & Auth (`apps/web`):** 17 rute admin (`/api/admin/analytics`, `jobs/{bulk,reembed-missing,[id],[id]/reembed}`, `users/{[id],[id]/credits,[id]/role,[id]/auth}`, `credits/{orders,transactions,referrals}`, `feedback/[id]`, `audit-logs`), enforcement `banned_until` di `getAuthSessionContext`, streaming CSV aman (`jobs`, `users`, `orders`), dan `admin-suite-routes.test.ts` + `admin-suite-ui.test.ts` (`246/246` tests di `@lamarin/web` lulus).
  - **UI Admin (`AdminSubnav` 8 Tab Horizontal):** `/admin` (Overview Analytics + native SVG chart), `/admin/jobs` (CRUD manual/partner + bulk + drawer + re-embed + URL filter hydration), `/admin/users` (direktori + drawer 360° + ubah kredit/peran/moderasi Auth + URL filter hydration), `/admin/credits` (4 tab: Misi, Order + CSV, Ledger, Referral), `/admin/scraper` (moderasi hapus feedback + shortcut `/admin/jobs`), `/admin/feedback` (halaman moderasi masukan mandiri), dan `/admin/audit-logs`. Seluruh gate `pnpm lint`, `pnpm typecheck`, `pnpm test` (`560` tests), dan `pnpm build` lulus bersih; tinggal jalankan `pnpm db:migrate` saat deploy agar tabel `admin_audit_logs` aktif di DB target.
- **2026-12-07 (Implementasi End-to-End Sistem Kredit AI, Misi, Referral, Admin Review YouTube, & Midtrans Snap Production):**
  - **DB & Migrasi (`packages/db`):** Migrasi `0005_credit_system.sql` (6 tabel kredit/misi/referral/order + bucket privat `mission-proofs` + RLS + guard kolom sensitif) dan repositori `packages/db/src/repositories/credits.ts` (`122/122` unit tests di `@lamarin/db` lulus).
  - **Backend API & Billing (`apps/web`):** Tarif kredit atomik (`25` AI CV Review, `5` Pencarian Pintar AI dengan gratis pagination/chip edit 2 jam, `3` Saran Taktis AI, `0` Katalog/Tracker/Cover Letter/re-aktivasi CV/re-embed) dengan **auto-refund** saat error; endpoints `/api/credits/*`, `/api/cv/{check-duplicate,activate}`, `/api/webhooks/midtrans` (SHA-512), serta `/api/admin/credits/missions*` untuk verifikasi manual screenshot YouTube (`+15`).
  - **Frontend, Copywriting, & Docs:** Wallet badge reaktif di Navbar, dialog konfirmasi biaya & pilihan CV duplikat (`CvReviewStudio`, `SearchCapsule`, `DeepAdviceClientCard`), halaman `/credits` (`Misi`, `Check-In Harian`, `Upload Screenshot YouTube`, `Referral ?ref=LMR-*`, `Midtrans Snap Production`), tab admin `/admin/credits`, serta pembaruan copywriting publik/auth/email templates dan `PRD.md` / `PRODUCT.md` / `DEV_LOG.md`.
- **2026-12-07 (Ekspansi Opsi Sort Katalog Lowongan `/jobs`):** Menambah opsi pengurutan `/jobs` dan `GET /api/jobs` dari 2 opsi reguler (+`match_desc`) menjadi **11 opsi reguler + `match_desc` (12 total)** dalam 3 `<optgroup>` di `CatalogExplorer` (`featured_recent`, `newest`, `oldest`, `match_desc`, `salary_desc`, `salary_asc`, `salary_disclosed_recent`, `info_richest`, `skills_most`, `title_asc`, `company_asc`, `city_asc`) lengkap dengan keyset cursor Zod tervalidasi (`jobsKeysetCursorSchema`), penyetaraan mata uang & proteksi gaji tak wajar pada sort kompensasi, unit tests (`db` & `web`), serta verifikasi Playwright `1440px` & `390px` (`0` error).
- **2026-12-07 (Perbaikan Filter Multi-Role Preferensi & Pencocokan Judul Posisi):** Menambahkan parameter `roles` di `/jobs` & `/api/jobs` serta `buildPreferenceCatalogQuery` agar `Terapkan Preferensi` dan `/profile` menerapkan seluruh `preferredRoles` user (tidak lagi diabaikan ketika filter lain atau `>1` posisi aktif) dengan chip `Posisi incaran:` multi-toggle; meningkatkan presisi & recall `listActiveJobs` (pencocokan keluarga judul posisi pada `jobs.title` tanpa false positive `required_skills`) serta menyelaraskan `computeRoleTitleAdjustment` (`@lamarin/ai`).
- **2026-12-07 (Sinkronisasi Preferensi Profil & Aturan `Level Pengalaman` Tanpa Duplikat `Magang`):** Menyelaraskan `/profile?tab=preferensi` (`ProfileWorkspace`), `PATCH /api/profile`, dan `packages/db` (`normalizePreferredExperienceLevels`) dengan keputusan `4bd79cf` (`CatalogExplorer`): **`Magang / Intern` hanya berada di `Tipe Pekerjaan`**, tidak ditampilkan sebagai opsi `intern` di `Level Pengalaman` (`SELECTABLE_EXPERIENCE_LEVELS = fresh_grad | junior | mid | senior`). Menambahkan jembatan di `listActiveJobs` dan `computeJobMatchScore` agar kombinasi `internship` + `fresh_grad` tetap menyertakan lowongan magang tanpa penalti, serta memperbarui `PRD.md`, `TECHNICAL_PLAN.md`, `DEV_LOG.md`, dan unit test terkait.
- **2026-12-04 (Final Release Sign-Off — M7 Done):** Pemilik mengonfirmasi email reset kata sandi Brevo masuk ke inbox, berhasil mengatur kata sandi baru lewat `/auth/confirm?type=recovery&next=/reset-password`, dan berhasil login admin ke `/admin/scraper`. Status produksi bersih (`auth_users: 1`, `verified_admins: 1`, `active_jobs: 136`, `embedded_jobs: 136`, `storage_files: 0`, `/api/health` `200 OK` `pgvector 0.8.2`). Seluruh milestone `M0`–`M7` kini berstatus **`[x] Done`** dan siap untuk pembuatan Flyer, Video, serta Pameran `0689`.
- **2026-12-04 (Custom SMTP Brevo & Brand Email Templates):** Mengaktifkan Custom SMTP Brevo (`smtp-relay.brevo.com:587`) dan memasang template HTML brand LamarIn (`Confirm sign up` & `Reset password` memakai `{{ .TokenHash }}` untuk verifikasi lintas perangkat) di Supabase Auth. Setelah pembatasan IP dinamis pada SMTP key Brevo dimatikan (mengatasi `525 5.7.1 Unauthorized IP address`), uji live `/forgot-password` (`POST /auth/v1/recover` → `200 OK`) dan `/register` ke email non-org (`POST /auth/v1/signup` → `200 OK`, redirect `/verify-email`, user uji dihapus kembali) lulus penuh. Sisa dari pemilik: klik tautan reset sandi yang sudah masuk di inbox & uji login `/admin/scraper`.
- **2026-12-04 (Pembuatan & Promosi Akun Admin Pemilik):** Membuat akun admin pemilik terkonfirmasi (`email_confirm: true`) di Supabase Auth dan mempromosikan `public.profiles.role = 'admin'` (`verified: true`). Verifikasi rute `/forgot-password` & `/reset-password` (`200`, `0` console/5xx error) dan redirect allowlist `https://lamarin-drab.vercel.app/auth/confirm?type=recovery&next=/reset-password` berhasil. Sisa dari pemilik: atur kata sandi pribadi lewat `/forgot-password` → `/reset-password` dan uji akses `/admin/scraper`.
- **2026-12-04 (Aktivasi `GITHUB_DISPATCH_TOKEN` & Verifikasi Live Dispatch):** Menambahkan secret `GITHUB_DISPATCH_TOKEN` (fine-grained PAT `zidane-sc/lamarin`) ke Vercel (`Production, Preview` → `12/12` env), redeploy produksi `dpl_q9xcB9sz3aLhag6ehSR1WDDPSL2D` (`https://lamarin-drab.vercel.app`), memverifikasi tombol *Jalankan Sinkronisasi* di `/admin/scraper` (`POST /api/admin/scraper/trigger` `202 Accepted` → GitHub Actions run `47176627993` `success` + `revalidated: true`), membersihkan akun/baris uji sementara (`136/136` loker aktif & `0` profil uji), dan smoke-check halaman publik (`200`, `0` error). Sisa dari user: buat & promosikan akun admin pemilik di Supabase (+ opsional Google OAuth / Custom SMTP).
- **2026-12-04 (Deploy Cloud & Live Production E2E):** Supabase (`omnalbrijqfhxxftsvqz`), GitHub Actions (`6/6` secrets + workflow test), dan Vercel (`https://lamarin-drab.vercel.app`, dikunci ke `sin1` + `11/12` env) selesai ditayangkan. Menemukan & memperbaiki 2 bug runtime produksi pada `packages/db/src/client.ts` (`max_pipeline: 0` untuk deadlock Supavisor `:6543` & `attachSafePoolerBegin` mutex-serialized `max: 1` untuk `UNSAFE_TRANSACTION`), lulus `352/352` unit test, full Playwright E2E live lintas Guest/Unverified/Verified/Admin (`0` console/5xx/overflow), menghasilkan & memverifikasi QR Code `docs/design/lamarin-demo-qr.png`/`.svg`. Sisa dari user: pasang `GITHUB_DISPATCH_TOKEN` di Vercel + redeploy, buat & promosikan akun admin pemilik (+ opsional Google OAuth/Custom SMTP).
- **2026-12-02 (Sesi Produk & Desain):** `docs/PRD.md`, `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/design/lamarin.figcraft` (32 artboard bersih tanpa label `(Contoh)` berulang), dan 32 preview PNG (`01`–`32`) selesai dan tervalidasi (`nonSG=0`, `tnumPunct=0`, `overflows=0`, `artboardOverlaps=0`).
- **2026-12-02 (Sesi Technical Planning):** Menyusun blueprint teknis lengkap di [`docs/TECHNICAL_PLAN.md`](./TECHNICAL_PLAN.md) (arsitektur monorepo, partial indexes, keyset cursor pagination, zero N+1/explicit projection, Suspense + layout-matched skeletons, Strict Opsi A LLM caching/resilience, & task granular `T0.1`–`T7.5`) serta menyelaraskan `docs/task-queue.md` terhadap delta desain final (**PDF-only intake** tanpa Tempel Teks/Preset CV + **Share-to-Unlock** server-side gate via `share_unlocked_at`/`share_channel` & `POST /api/cv/[id]/unlock-share`). Siap masuk **M0 — Bootstrap & Data Foundation**.
- **2026-12-03 (Sesi M0 — Bootstrap & Data Foundation):** Bootstrap monorepo `pnpm`, paket `@lamarin/db` (10 tabel + SQL migrasi `0000`/`0001` + RLS/storage/triggers + proyeksi eksplisit + keyset cursor + atomic rate limiter dengan `lock_token`), dan fondasi `@lamarin/web` (Next.js 16.5 `src/proxy.ts`, Tailwind v4 tokens `DESIGN.md`, `Schibsted Grotesk`, Masthead/MobileNav/Footer/Skeleton, Auth flow lengkap + `/api/health` + `/api/cv`). Melalui 2 putaran engineering review loop (P0 RLS bypass hardening, fail-closed `proxy.ts`, SSRF IP guard, deduplikasi auth UI, & mobile `>=44px` tap targets). Seluruh gate M0 lulus (`62` unit tests, `pnpm build`, live PostgreSQL `pgvector 0.8.7` tests, & headless browser `1440x900`/`390x844` QA). Siap lanjut **M1 — Multi-Vendor Scraper & Embedding Pipeline**.
- **2026-12-03 (Sesi M1 & M2 — Scraper Pipeline, Guest Catalog, Detail Loker, & Status Portal):** Membangun `@lamarin/ai` (Gemini `768-dim` L2-norm + batching + `RETRIEVAL_DOCUMENT`/`QUERY`), `@lamarin/scraper` (6 adapter + normalizer 0-LLM + SSRF/5 MB cap + `--reembed`/`--housekeeping` + `.github/workflows/scrape-jobs.yml`), repositori `@lamarin/db` (microsecond keyset cursor, single-pass facets, 1-query verified detail, 1-scan status CTE), dan halaman/API M2 (`/`, `/jobs`, `/jobs/[id]`, `/status`, `/api/jobs*`, `/api/status`, `/api/internal/revalidate`). Review loop menangkap & memperbaiki 2 P0 (stale-embedding poisoning & microsecond keyset truncation) serta P1/P2 (active-count archive guard, 5 MB byte cap, Glints company name clean, max 2 skill pills + `Perlu:`, `272px` sidebar, streaming Copilot). Seluruh gate lulus (`153` real jobs across 6 clusters, `174` unit tests, `pnpm build`, `Index Scan 0.081ms`, full 153-job pagination walk, Headless Chromium `1440x900`/`390x844` 0 errors). Siap lanjut **M3 — AI Natural Language & Hybrid Search**.
- **2026-12-03 (Sesi M3–M7 — AI Search, CV Review + Share-to-Unlock, Cover Letter + Tracker, Admin/Info/Feedback, & QA/Security Hardening):** Seluruh kode & review loop M3–M6 beserta verifikasi M7 lokal selesai. Temuan P0/P1 dari 4 subagent review (`json?.ok` envelope mismatch di komponen M4, `portal = all` di workflow scraper, `RETRIEVAL_QUERY` + re-embed PATCH CV, SHA-256 cache reactivation, anti-fallback cache poison, `VectorSimilarity` nyata pada `deep-review`, Storage delete ordering, non-downgrade status Tracker & 1-query KPI `statusCounts`, `5m` cooldown GitHub dispatch & CSV pre-stream error handling, serta upgrade `zod ^4.6.7`) seluruhnya diperbaiki. Verifikasi akhir lokal lulus 100%: `pnpm typecheck`, `biome check` (`219` files), `pnpm test` (`344/344`), `pnpm build`, `gitleaks` (`0` leaks), `pnpm audit --prod` (`0` vulnerabilities), `EXPLAIN ANALYZE` 5 hot queries (`<= 0.380 ms`), 10 uji RLS PostgreSQL langsung, dan `40` viewport Playwright E2E (`1440x900` & `390x844`, `0` console/5xx/overflow, `Max CLS: 0.0000`). **Hanya deployment Vercel + provisioning env Supabase/Gemini produksi yang tersisa sebagai langkah eksternal.**
