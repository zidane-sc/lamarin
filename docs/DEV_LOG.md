# LamarIn — Development & Engineering Log

Catatan teknis proses pembangunan LamarIn per milestone (*Role Prompting*, iterasi build, keputusan arsitektur, kendala bug & solusinya, serta bukti pengujian) sebagai dokumentasi rekayasa dan bahan laporan pengembangan.

---

## Fase Pra-Build — Spesifikasi PRD & Sistem Desain (`2026-12-02`)
- **Artefak yang Diselesaikan:**
  - `docs/PRODUCT.md`, `docs/PRD.md` (9 tabel PostgreSQL + `pgvector` HNSW `768-dim`, arsitektur Free-Tier Opsi A, mekanisme anti-bypass verifikasi email, dan rencana `M0`–`M7`).
  - `docs/DESIGN.md`, `.impeccable/surfaces/docs-design-lamarin-figcraft.md`, `docs/design/lamarin.figcraft` (`3` page, `32` artboard, `3.535` node), dan `32` file preview PNG (`docs/design/previews/01`–`32`).
- **Keputusan Teknis Kunci:**
  - **Opsi A Hemat Token:** `gemini-2.5-flash` dikunci khusus untuk 2 fitur bernilai tinggi (`AI CV Review` + `Saran Taktis AI` ter-cache); scraper dan AI NL Search memakai parser deterministik + `gemini-embedding-001` (`768-dim`); Cover Letter memakai *Smart Template* deterministik (`ID`/`EN`, 3 tone + variasi kalimat).
  - **Anti-Bypass Verifikasi Email:** Penegakan 4 lapis (Supabase `Confirm email = ON`, server-side `verifyOtp` di `/auth/confirm`, `requireVerifiedUser()` pada `proxy.ts` & API, serta `public.is_verified_user()` pada kebijakan RLS & Storage).
  - **Arah Visual *Pacific Teal & Midnight Petrol*:** Font tunggal `Schibsted Grotesk` (`400`–`800`), aturan OpenType `tnum` khusus angka terisolasi tanpa koma/titik dua, dan pembersihan label berulang `(Contoh)`/`Data Contoh` di seluruh UI.
- **Verifikasi:**
  - Audit `document.json`: `Pages=3`, `Artboards=32`, `Nodes=3535`, `Text=1463`, `nonSG=0`, `tnumPunct=0`, `overflows=0`, `artboardOverlaps=0`.
  - Validasi `DESIGN.md` & staleness checks bersih.

---

## M0 — Bootstrap & Data Foundation *(Selesai — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + Sub-agents `packages-db-m0`, `apps-web-m0`, Review Loop `m0-review-*` & `m0-fix-*`)
- **Ringkasan Implementasi:**
  - **Root Workspace:** `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json` (v2.6.6), `.gitignore`, `.env.example`, dan `.github/workflows/ci.yml` (`typecheck`, `lint`, `test`, `NEXT_PUBLIC_` leak guard, `pnpm audit`, `gitleaks`).
  - **`@lamarin/db`:** Skema Drizzle 10 tabel (`profiles`, `jobs`, `scrape_runs`, `cv_profiles`, `job_match_reviews`, `cover_letters`, `saved_applications`, `ai_usage_logs`, `exhibition_feedback`, `rate_limit_buckets` dengan `lock_token`), dual lazy client (`pooler` `prepare: false` vs `direct` `statement_timeout: 8000`), SQL migrasi idempoten (`0000` + `0001`: extension `vector` & `pg_trgm`, 9 partial/HNSW/GIN indexes, `is_verified_user()`, `handle_auth_user_sync()`, `guard_profiles_sensitive_columns()`, RLS & private bucket `cv-files`), proyeksi eksplisit anti-`SELECT *`, keyset cursor `base64url`+Zod, dan atomic rate limiter / in-flight lock.
  - **`@lamarin/web`:** Next.js 16.5 (`src/proxy.ts`), Tailwind CSS v4 + token `DESIGN.md` (*Pacific Teal & Midnight Petrol*, `Schibsted Grotesk`, `.tnum-strict`), Masthead/MobileNav/Footer/Skeletons, security utils (`assertSameOrigin`, `getTrustedAppOrigin`, HMAC `clientIpHash`, `safeExternalUrl` anti-SSRF, `verifyHmacSignature` timing-safe), Supabase SSR (`browser`/`server`/`admin`), guard `requireVerifiedUser()` & `requireAdmin()`, halaman & route Auth (`/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/auth/confirm`, `/auth/callback`, `/api/auth/resend-verification`, `/api/health`, `/cv`, `/api/cv`).
- **Prompt / Pendekatan Kunci:** Eksekusi paralel per bounded slice + *two-axis engineering review loop* (Standards/Security vs Spec/UX) sebelum lanjut ke M1.
- **Kendala & Solusi:**
  1. *Next.js App Router `loading.tsx` + `proxy.ts` fail-open:* Saat env Supabase belum di-set lokal, `proxy.ts` sebelumnya meneruskan `/cv` sehingga `redirect()` di Server Component ter-flush setelah Suspense header (`200 OK`). Diperbaiki dengan menjadikan `proxy.ts` *fail-closed* pada prefix terlindungi (`/cv`, `/tracker`, `/ai-search`, `/admin`) sehingga langsung mengembalikan HTTP `307` ke `/login?next=...`.
  2. *Direct PostgREST RLS bypass & column escalation:* Review loop menemukan grant `authenticated` pada `cv_profiles`, `job_match_reviews`, `ai_usage_logs`, `exhibition_feedback`, serta `UPDATE` seluruh kolom `profiles` bisa mem-bypass share-lock/rate-limit jika dipanggil langsung via PostgREST. Diperbaiki dengan `REVOKE` write client & `SELECT` langsung pada `cv_profiles`, pembatasan `GRANT UPDATE` per kolom pada `profiles`, regex UUID pada `storage.objects` `cv-files`, dan `lock_token` pemilik pada `acquireInFlightLock` / `releaseInFlightLock`.
  3. *Tokens & UX Mobile:* Menyelaraskan token warna ink (`#111827`/`#334155`/`#5B6779`), memperbesar tap target mobile `>=44px`, men-deduplikasi `GoogleOAuthButton`, `SignOutButton`, `useCooldown`, & `isValidEmail`, serta memisahkan istilah skor CV Review vs skor Match `45/35/20`.
- **Hasil Uji & Verifikasi:**
  - `pnpm typecheck` (`tsc --noEmit` semua paket): **0 error**.
  - `pnpm lint` (`biome check .`, 77 file): **0 error**.
  - `pnpm test` (`vitest`): **`packages/db` 21 tests + `apps/web` 41 tests = 62 tests lulus**.
  - `pnpm build` (`next build` Next.js 16.5 Turbopack): **sukses**.
  - Live `pgvector/pgvector:pg17` (`0.8.7`, `supportsIterativeScan: true`): migrasi idempoten `0000`+`0001` sukses; uji trigger `auth.users` → `profiles`, blokir privilege escalation `role`/`email`, blokir `SELECT cv_profiles` oleh `authenticated`, dan ABA lock token lulus.
  - Smoke HTTP & Browser Headless (`1440x900` & `390x844`): `/api/health` `200`, `/api/cv` `401 UNAUTHENTICATED`, `/cv` `307 -> /login?next=%2Fcv`, `0` console error, `0` JS exception, `0` HTTP 5xx, dan `0` horizontal overflow pada `/`, `/login`, `/login?tab=register`, `/forgot-password`, `/reset-password`, `/verify-email`.
  - `gitleaks detect -s .` & audit `NEXT_PUBLIC_`: **0 temuan bocor**.

---

## M1 — Multi-Vendor Scraper & Embedding Pipeline *(Selesai — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + Sub-agents `packages/ai`, `packages/scraper`, Review Loop `m1-m2-review-*` & `m1-fix-scraper`)
- **Ringkasan Implementasi:**
  - **`@lamarin/ai`:** Provider Gemini (`gemini-embedding-001` `outputDimensionality: 768` + L2 normalization + `RETRIEVAL_DOCUMENT`/`RETRIEVAL_QUERY` + batch chunking, `gemini-2.5-flash` wrapper, retry/backoff 429) dan `buildJobEmbeddingText()` deterministik (`19` unit tests).
  - **`@lamarin/scraper`:** `polite-http.ts` (SSRF IPv4/IPv6/CGNAT block, DNS validation tiap redirect hop maks 5, 5 MB response byte cap, rate pacing), normalizer 0-LLM (`skills`, `classifier`, `salary`), 6 vendor adapters (`glints`, `karirhub`, `techinasia`, `kalibrr`, `dealls`, `remotive`), batch upsert 50-row, CLI (`--portal`, `--limit`, `--dry-run`, `--reembed`, `--housekeeping`), housekeeping cleanup, HMAC-signed revalidate trigger, dan `.github/workflows/scrape-jobs.yml` (`65` unit tests).
- **Kendala & Solusi (Review Loop):**
  1. *P0 Stale-embedding poisoning:* Upsert `COALESCE(EXCLUDED.embedding, public.jobs.embedding)` sebelumnya menyimpan vektor lama jika `content_hash` berubah namun embedding gagal. Diperbaiki dengan `CASE WHEN` agar `embedding` di-reset ke `NULL` bila hash/model berubah tanpa vektor baru sehingga `--reembed` otomatis memulihkannya.
  2. *P1 Archive guard & SSRF byte cap:* Archive threshold dipindah dari `0.25 * limit` ke basis `activeCount` DB sebenarnya (`>= max(5, ceil(min(limit, activeCount) * 0.3))`); ditambah stream byte cap `5 MB` + `ResponseTooLargeError`.
  3. *Glints company+location concatenation:* Selector Glints sebelumnya menggabungkan `location_raw` di belakang `company_name` (`PT Puriasri BhaktikaryaBandung, Jawa Barat`). Diperbaiki dengan urutan ekstraksi & `cleanGlintsCompanyName`, lalu diverifikasi lewat re-scrape live Glints (`30` rows bersih).
  4. *Tech in Asia adapter:* Mengubah catch exception dari `"partial"` ke `"failed"` serta membedakan HTTP 200 kosong vs HTTP 403/JS challenge.
- **Hasil Uji & Verifikasi:**
  - Scrape live terhadap 6 portal menghasilkan **`153` lowongan aktif nyata lintas seluruh 6 klaster** (`kalibrr` 37, `dealls` 35, `karirhub` 35, `glints` 30, `remotive` 16; `techinasia` fail-isolated).
  - `@lamarin/ai` (`19` tests) + `@lamarin/scraper` (`65` tests) + `cli.ts --housekeeping --dry-run`: seluruhnya lulus.

---

## M2 — Guest Catalog & DB Filter *(Selesai — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + Sub-agents `m2-db`, `m2-web`, Review Loop `m1-m2-review-*`, `m2-fix-db`, `m2-fix-web`)
- **Ringkasan Implementasi:**
  - **`@lamarin/db`:** `listActiveJobs` (keyset cursor presisi mikrodetik, proyeksi ringan tanpa `embedding`/`description_raw`, GIN `required_skills && ARRAY[...]`, join `cv_profiles.share_unlocked_at IS NOT NULL`), `getCatalogFacets` (single-pass `COUNT FILTER`), `getJobDetailById` (1 query `LEFT JOIN` gabungan), dan `getPortalStatusSummary` (1 scan CTE `public.jobs` + `DISTINCT ON` `scrape_runs`).
  - **`@lamarin/web`:** API `GET /api/jobs`, `GET /api/jobs/facets`, `GET /api/jobs/[id]`, `GET /api/status`, `POST /api/internal/revalidate` (HMAC-SHA256 + replay window + IP rate-limit) lengkap dengan `Server-Timing` & `Cache-Control`; UI `/`, `/jobs`, `/jobs/[id]`, `/status` dengan `MonogramJobCard` (maks 2 skill pill + `Perlu:`), sidebar filter `272px` + portal pills, streaming Copilot via `<Suspense>`, serta `loading.tsx`/`error.tsx` per rute.
- **Kendala & Solusi (Review Loop):**
  1. *P0 Keyset pagination microsecond truncation:* `last_seen_at = now()` pada batch upsert membuat 50 baris berbagi timestamp mikrodetik identik; `Date.toISOString()` memotong mikrodetik menjadi milidetik sehingga halaman 2+ bisa melompati baris. Diperbaiki dengan `to_char(last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` dan binding `::timestamptz` langsung. Terverifikasi lewat walk penuh `7` halaman = `153/153` job (0 drop, 0 duplikat).
  2. *P1 Query efficiency & UI parity:* Menghapus `unnest(required_skills) ILIKE`, menggabungkan 3 query user detail ke 1 query `LEFT JOIN`, membatasi `MonogramJobCard` maks 2 pill agar identik dengan skeleton, serta deduplikasi `lib/catalog/query.ts` -> `format.ts`.
- **Hasil Uji & Verifikasi:**
  - `pnpm typecheck`, `pnpm lint` (`145` file), `pnpm test` (`174` tests: `db` 33, `web` 57, `ai` 19, `scraper` 65), dan `pnpm build`: **semua lulus 0 error**.
  - `EXPLAIN ANALYZE` `idx_jobs_active_keyset`: `Index Scan` **`0.081 ms`**; payload `GET /api/jobs?limit=24` **`20.5 KB`** (0 kolom berat bocor).
  - Headless Chromium QA Desktop (`1440x900`) & Mobile (`390x844`) pada `/`, `/jobs`, `/jobs/[id]`, `/status`: **`0` console error, `0` JS exception, `0` HTTP 5xx, `0` horizontal overflow, `0` dev jargon**.

---

## M3 — AI Natural Language & Vector Search *(Selesai & Terverifikasi Lokal — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + `review-m3-ai-search` + `fix-m3-ai-search`)
- **Ringkasan Implementasi:**
  - **`@lamarin/ai`:** `parseNaturalLanguageQuery` deterministik (`0 Flash LLM`) untuk query `ID`/`EN` (`role`, `skills`, `workMode`, `employmentType`, `experienceLevel`, `city`, `salaryMin`, `cluster`, plus alias skill & sub-kota) serta `QueryEmbeddingCache` + `embedSearchQueryWithCache` (TTL cache key ternormalisasi & terisolasi `embeddingModel`).
  - **`@lamarin/db` & `@lamarin/web`:** `hybridSearchJobs` di dalam `db.transaction()` dengan `SET LOCAL hnsw.iterative_scan = relaxed_order`, `max_scan_tuples = 20000`, `ef_search = 100` (fallback `ef_search = 200` pada `pgvector < 0.8.0`), `MATERIALIZED CTE`, kaskade *Smart Relaxation* 4 tingkat (`city+salary` → `workMode+exp` → `employmentType` → `cluster`), `POST /api/search/ai` (`requireVerifiedUser`, rate-limit `30 req/jam` khusus uncached embedding call, `Server-Timing`), serta `/ai-search` & `SearchCapsule` (`Filter terdeteksi:` chip removal, relaxation banner, indikator kuota).
- **Kendala & Solusi (Review Loop):**
  1. *Model cache & city sub-region mismatch:* Query embedding cache key & filter vector sebelumnya tidak menyertakan `embeddingModel`, dan query `"Jakarta Selatan"`/`"Jabodetabek"` bisa 0 hasil jika scraper menormalisasi `city = 'Jakarta'`. Diperbaiki dengan filter `embedding_model`, scoping key cache per model, ekspansi `buildCityFilterSql` + `buildCityMatchBoostSql`, serta kaskade relaksasi 4 tahap.
  2. *Edge case parser & quota burn:* Menambahkan stopword Indonesia, pemisahan span `next js`/`node js`/`express js` agar tidak salah memicu `JavaScript`, deteksi batas atas `"maksimal 5 juta"` + `"bukan wfh"`, serta memastikan cache hit tidak membakar kuota 30/jam.
- **Hasil Uji & Verifikasi:** Unit tests `nl-parser.test.ts` (30+ prompt), `ai-search.test.ts` (`21` tests), & `ai-search-route.test.ts` (`18` tests) lulus; live E2E `/ai-search` Desktop & Mobile + `EXPLAIN ANALYZE` HNSW (`0.380 ms`) lulus.

---

## M4 — AI CV Review, PDF OCR Fallback, Share-to-Unlock, & Match Ranking *(Selesai & Terverifikasi Lokal — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + `review-m4-cv-matching` + `fix-m4-cv-matching`)
- **Ringkasan Implementasi:**
  - **`@lamarin/ai`:** `extractPdfText` (validasi magic bytes `%PDF-`, batas `3 MB` & `15` halaman, `unpdf`, fallback OCR `gemini-2.5-flash` hanya saat teks `< 120` char), `analyzeCvWithGemini` (`1` call + `1x` JSON repair retry + XML delimiter `<untrusted_cv_document>`), `buildCvEmbeddingText` (**0 PII**), `computeJobMatchScore` (`45% Semantic + 35% Skill Overlap + 20% Fit` dengan kamus sinonim `ID`/`EN`), serta `generateDeepMatchAdvice`.
  - **`@lamarin/db` & `@lamarin/web`:** `POST /api/cv/analyze` (multipart langsung, in-flight mutex `409`, cache `file_sha256` dengan reaktivasi transaksi, kuota `10/24j` hanya saat sukses), `GET/PATCH/DELETE /api/cv/[id]`, `POST /api/cv/[id]/unlock-share`, `DELETE /api/account/cv-data` (hapus Storage `cv-files` sebelum DB), `GET /api/matches` (Top-60 HNSW + batch upsert + blokir `403 SHARE_LOCKED`), `POST /api/matches/[jobId]/deep-review` (`5/24j`, cache permanen `job_match_reviews`), `/cv`, `/cv/share` (Canvas PNG `1:1` & `9:16` + privacy toggle default ON + `document.fonts.ready` + transparansi Tahap 1–2), & Copilot `/jobs/[id]`.
- **Kendala & Solusi (Review Loop):**
  1. *P0 Client-server envelope mismatch (`json?.ok`):* Komponen M4 sebelumnya memeriksa `json?.ok` sementara `apiSuccess()` mengembalikan `{ data }`. Diselaraskan di `CvReviewStudio`, `ShareScoreStudio`, dan `DeepAdviceClientCard`.
  2. *P1 Vector taskType, re-embedding PATCH, & fallback cache poisoning:* Mengubah embedding CV ke `RETRIEVAL_QUERY`, memaksa re-embedding saat `targetRole` berubah di `PATCH /api/cv/[id]`, menghitung `vectorSimilarity` nyata dari PG untuk `deep-review`, menahan `503` tanpa meracuni cache saat Gemini gagal, serta menghapus objek Storage sebelum baris DB.
- **Hasil Uji & Verifikasi:** Unit tests `cv-engine.test.ts` (`16`), `matching-scorer.test.ts` (`9`), `cv-matches.test.ts` (`16`), & `cv-matches-routes.test.ts` (`22`) lulus; live anti-bypass Share-to-Unlock + Playwright `/cv` → `/cv/share` → `/cv` unlocked & `/api/matches 200` lulus.

---

## M5 — Smart Template Cover Letter & Application Tracker *(Selesai & Terverifikasi Lokal — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + `review-m5-cover-tracker` + `fix-m5-cover-tracker`)
- **Ringkasan Implementasi:**
  - **`@lamarin/ai`:** `generateSmartCoverLetter` (`0 Flash LLM`, bilingual `ID`/`EN` × 3 tone `formal`/`semi-formal`/`startup` × 3 variasi kalimat, tanpa residu `undefined`/spasi ganda saat profil CV opsional kosong).
  - **`@lamarin/db` & `@lamarin/web`:** `listSavedApplicationsForUser` (strictly **1 query SQL** CTE `user_apps` + `counts` + `paged` join `jobs` / `cv_profiles` / `job_match_reviews` / `cover_letters`), API `/api/cover-letters/generate` & `/api/applications*` (rate-limit `60/menit`, IDOR guard `user_id`), `CoverLetterCard` di `/jobs/[id]`, `SaveJobButton` (konfirmasi hapus 2 langkah), & `/tracker` (Kanban 5 kolom / List, filter portal & draf surat, optimistic move + rollback, debounced note autosave + flush unmount, tap target mobile `>= 44px`).
- **Kendala & Solusi (Review Loop):** Memperbaiki regresi status `saved` saat simpan ulang lamaran berstatus lanjut (`applied`/`interview`/`offer`), sinkronisasi `applied_at` pada transisi status lanjut, akurasi KPI lintas status di 1 query CTE, dan tab tunggal di mobile Kanban agar tidak menumpuk 5 kolom vertikal.
- **Hasil Uji & Verifikasi:** Unit tests `cover-letter.test.ts` (`7`), `tracker-admin.test.ts` (`7`), & `tracker-cover-letter-routes.test.ts` (`14`) lulus; `EXPLAIN ANALYZE` 1-query tracker (`0.149 ms`) & Playwright E2E `/jobs/[id]` + `/tracker` (simpan, generate variasi surat, salin, pindah status & reload persist) lulus.

---

## M6 — Admin Scraper Dashboard, Halaman Informasi, & Exhibition Feedback *(Selesai & Terverifikasi Lokal — `2026-12-03`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator + `review-m6-admin-info-feedback` + `fix-m6-admin-info-feedback`)
- **Ringkasan Implementasi:**
  - **API & Worker:** `POST /api/feedback` (IP rate-limit), `GET /api/admin/scraper`, `POST /api/admin/scraper/trigger` (`requireAdmin()` DB role + `workflow_dispatch` cooldown `300s` + rollback bucket saat gagal + `recordManualQueuedScrapeRun`), `PATCH /api/admin/jobs/[id]` (`revalidateTag(..., { expire: 0 })`), `GET /api/admin/feedback?format=csv` (streaming cursor + RFC 4180 + formula-injection neutralization `'=+-@`), serta dukungan `--portal=all` & `--triggered-by=` di `scrape-jobs.yml` & CLI scraper.
  - **UI:** `/admin/scraper` (3 tab + `AbortController` filter + optimistic toggle + `Server-Timing`), `/cara-kerja` (dislaimer *Human-in-the-Loop*), `/partner`, `/tim` (profil kreator solo **Muhammad Zidane Sc** & kredit tim mahasiswa UBSI), & `/feedback` (form 3 rating + komentar).
- **Kendala & Solusi (Review Loop):** Memperbaiki crash workflow saat input portal default `"all"`, memindahkan validasi env GitHub sebelum konsumsi cooldown, mem-fetch batch 1 CSV sebelum membentuk `ReadableStream` agar error DB mengembalikan JSON `500` alih-alih file CSV korup, serta menambah indeks `idx_exhibition_feedback_created` & `idx_saved_apps_user_updated_id`.
- **Hasil Uji & Verifikasi:** Unit tests `admin-routes.test.ts` (`22`), `feedback-route.test.ts` (`6`), & `cli.test.ts` (`7`) lulus; Playwright `/cara-kerja`, `/partner`, `/tim`, `/feedback`, `/admin/scraper` + CSV `'=SUM(1+1)` check lulus.

---

## M7 — QA, Security Hardening, & Public Deploy *(Selesai & Terverifikasi Live — `2026-12-03` – `2026-12-04`)*
- **Tanggal / Agent:** `2026-12-03` (Orchestrator QA & Security Sweep)
- **Ringkasan Verifikasi & Perbaikan:**
  - **Dependency Hardening:** Upgrade `zod` ke `^4.6.7` di seluruh workspace sehingga `pnpm audit --prod --audit-level=high` bersih (`0` kerentanan).
  - **Quality Gate Akhir:** `pnpm typecheck` (`4/5` workspace packages, `0` error), `pnpm lint` (`biome check .`, `219` file, `0` error), `pnpm test` (`31` file test, **`344/344`** tests lulus: `db` 77, `ai` 61, `scraper` 67, `web` 139), & `pnpm build` (Next.js 16.5.0 Turbopack, `0` error).
  - **Audit SQL & Performa (`lamarin-pg-test` / `pgvector 0.8.7`):**
    1. Catalog keyset unfiltered (`idx_jobs_active_keyset`): `Index Scan` **`0.041 ms`** (cluster-filtered `idx_jobs_active_cluster_filters`: **`0.093 ms`**)
    2. Single-pass catalog facets (`COUNT FILTER`): **`0.100 ms`**
    3. Portal status 1-scan CTE + `DISTINCT ON`: **`0.221 ms`**
    4. Hybrid AI Search HNSW (`SET LOCAL hnsw.iterative_scan = relaxed_order`, `max_scan_tuples = 20000`, `ef_search = 100`, `idx_jobs_active_embedding_hnsw`): **`0.380 ms`**
    5. Tracker 1-query CTE + status counts (`listSavedApplicationsForUser`): **`0.149 ms`**
  - **Audit Keamanan & RLS Langsung:** `gitleaks detect` (`0` leak), `pnpm audit --prod` (`0` vulnerability), `0` secret di `NEXT_PUBLIC_*`, `Server-Timing` aktif di API publik & terproteksi, header CSP/`X-Frame-Options: DENY`/`nosniff`/`Permissions-Policy`/`Referrer-Policy` aktif, CSRF origin mismatch `403`, HMAC replay window `403`/`200`, open redirect diblokir, Share-to-Unlock `403 SHARE_LOCKED` anti-bypass, dan 10 uji `SET LOCAL ROLE authenticated` langsung di PostgreSQL (blokir unverified `INSERT`, cross-user IDOR, akses langsung `cv_profiles`/`rate_limit_buckets`, `INSERT` klien `ai_usage_logs`/`exhibition_feedback`, dan eskalasi `profiles.role`/`email_verified_at`).
  - **Playwright E2E (`1440x900` & `390x844`):** **40 viewport** lintas persona Guest, Unverified, Verified (locked CV → Share-to-Unlock → unlocked CV + `/api/matches` → `/ai-search` → `/jobs/[id]` + Cover Letter → `/tracker`), & Admin (`/admin/scraper` + CSV injection): **`0` console error, `0` page error, `0` HTTP 5xx, `0` horizontal overflow, `0` dev jargon, `0` pelanggaran `.tnum-strict`, `Max CLS: 0.0000`**.
- **Sisa Langkah Eksternal:** Provisioning project Supabase + Vercel produksi, set env server (`DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SALT`, `REVALIDATE_WEBHOOK_SECRET`, `GITHUB_DISPATCH_*`), eksekusi `db:migrate` + `scraper:reembed` ke DB produksi, dan uji URL publik + QR code pameran.

---

## Deploy Produksi & Verifikasi Live End-to-End (`2026-12-03` – `2026-12-04`)
- **URL Publik Produksi:** `https://lamarin-drab.vercel.app` (Vercel `lamar-in/lamarin`, function region dikunci ke **`sin1` / Singapore** via `apps/web/vercel.json` dan project `resourceConfig`)
- **Provisioning & Pipeline Data Cloud:**
  - **Supabase (`omnalbrijqfhxxftsvqz`, `ap-southeast-1`):** migrasi `0000` + `0001` terpasang (`pgvector 0.8.2`, `supportsIterativeScan: true`), seluruh 10 tabel ber-RLS aktif, private bucket `cv-files` + 4 policy `storage.objects` aktif, dan **`136/136`** lowongan aktif nyata (`glints` 30, `dealls` 30, `kalibrr` 30, `karirhub` 30, `remotive` 16) ter-embed `gemini-embedding-001:768:v1`.
  - **GitHub Actions (`zidane-sc/lamarin`):** `6/6` repository secrets (`DIRECT_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `GEMINI_API_KEY`, `APP_REVALIDATE_URL`, `REVALIDATE_WEBHOOK_SECRET`) terpasang dan uji manual `scrape-jobs.yml` lulus `success` (`revalidated: true`).
  - **Vercel Environment:** `12/12` env var terpasang (`NEXT_PUBLIC_APP_URL=https://lamarin-drab.vercel.app`, termasuk `GITHUB_DISPATCH_TOKEN` secret pada Production & Preview; deployment aktif `dpl_q9xcB9sz3aLhag6ehSR1WDDPSL2D`); setelah migrasi region dari `iad1` ke `sin1`, latensi `db_health` turun dari `1542 ms` ke **`5–6 ms`**.
- **Kendala Produksi yang Ditemukan & Diselesaikan Saat Uji Live:**
  1. *Timeout `300s` pipelining Supavisor `:6543` (`ec79ce8`):* `postgres@3.4.10` menumpuk extended-query `Parse+Describe+Flush` tanpa `Sync` di belakang query paralel (`Promise.all`) pada pooler mode transaksi. Diperbaiki dengan `max_pipeline: 0` pada klien pooler dan menaikkan batas pool serverless Fluid Compute `poolerSql` dari `1` ke `3`.
  2. *`UNSAFE_TRANSACTION` pada `db.transaction()` (`711075d`, `71a6451`):* Saat `max_pipeline: 0` dan `max > 1`, `postgres@3.4.10` men-short-circuit callback `onexecute` di `sql.begin()`, memicu `500 UNSAFE_TRANSACTION` saat `POST /api/cv/analyze` diuji live. Diperbaiki di `packages/db/src/client.ts` (`attachSafePoolerBegin`) dengan mendelegasikan `begin()` secara *lazy* ke koneksi transaksi `max: 1` yang diserialisasi lewat *in-process mutex* (`runWithTxMutex`) beserta parser/serializer Drizzle; lulus `352/352` unit tests dan stress test transaksi paralel `:6543` (`6/6` iterasi, `132–191 ms`).
- **Hasil Verifikasi Live End-to-End (`https://lamarin-drab.vercel.app`):**
  - **Guest & Mobile (`1440x900` & `390x844`):** `16` viewport checks lintas `/`, `/jobs`, `/jobs/[id]`, `/status`, `/cara-kerja`, `/partner`, `/tim`, `/feedback` lulus (`200 OK`, `0` console error, `0` JS error, `0` HTTP 5xx, `0` horizontal overflow, `0` dev jargon, security headers CSP/`DENY`/`nosniff` aktif, `/cv` guest redirect ke `/login`, `/feedback` submit `201`).
  - **Verified User & AI Pipeline:** Login unverified terblokir ke `/verify-email` (`/api/cv` `401`), verifikasi link `/auth/confirm?token_hash=...&type=signup&next=/cv` masuk ke `/cv`, upload file non-PDF ditolak, upload PDF CV nyata menghasilkan skor Gemini live (`88`, `Siap Melamar`, `usedFallback: false`), `/api/matches` terkunci `403 SHARE_LOCKED` sebelum share → unduh PNG `lamarin-skor-cv-1x1.png` di `/cv/share` membuka `30` rekomendasi lowongan (`200`), `/ai-search` (`200`, kuota `29/30`), `/jobs/[id]` `Saran Taktis AI` + cache reload + Smart Template Cover Letter (`ID`/`EN` + variasi), serta `/tracker` (simpan, pindah status, & autosave catatan persist lintas reload pada `1440x900` & `390x844`).
  - **Admin, Live Dispatch, & Cleanup:** Role guard non-admin (`403`), `/admin/scraper` (`200` desktop & mobile), trigger manual `POST /api/admin/scraper/trigger` (`portal: "remotive"`) setelah `GITHUB_DISPATCH_TOKEN` terpasang mengembalikan **`202 Accepted`** dan memicu GitHub Actions run **`47176627993`** hingga **`success`** (`39s`, `revalidated: true`), toggle `Unggulan` + restore `200`, ekspor CSV menetralkan payload `'=SUM(1+1)` & `'=cmd|`, serta penghapusan penuh `DELETE /api/account/cv-data` (`storage` bucket `cv-files` kembali `0` file dan DB kembali bersih ke `136` lowongan aktif & `0` profil uji).
  - **Custom SMTP & Email Templates (Brevo):** Custom SMTP Brevo (`smtp-relay.brevo.com:587`) beserta template HTML brand LamarIn (`Confirm sign up` & `Reset password` berbasis `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}...`) terpasang di Supabase Auth. Setelah menonaktifkan pembatasan IP dinamis SMTP key di Brevo, uji kirim live dari `/forgot-password` (`POST /auth/v1/recover` → `200 OK`) dan `/register` ke alamat non-org (`POST /auth/v1/signup` → `200 OK`, redirect ke `/verify-email`, user uji dibersihkan kembali) berhasil mulus.
  - **Aset QR Code Pameran:** `docs/design/lamarin-demo-qr.png` (`1024×1024`) dan `docs/design/lamarin-demo-qr.svg` dibuat & terverifikasi *decode* ke `https://lamarin-drab.vercel.app`.
- **Status Rilis Akhir (`M7` Tuntas):**
  - Seluruh prasyarat produksi selesai dan terverifikasi: `12/12` env var Vercel (`sin1`), GitHub Actions cron + manual dispatch (`47176627993`), Brevo Custom SMTP + brand email templates (`{{ .TokenHash }}`), akun admin pemilik terkonfirmasi + reset kata sandi & login admin `/admin/scraper` terverifikasi pemilik, serta aset QR code pameran (`docs/design/lamarin-demo-qr.png`/`.svg`). *(Opsional di kemudian hari: aktifkan Google OAuth di Supabase Providers bila ingin login 1-klik Google.)*

---

## Pembaruan Pasca-M7 — Profil, Preferensi Loker Diperluas, & Konsistensi Filter Magang (`2026-12-05` – `2026-12-07`)
- **Keputusan Desain Filter & Preferensi (`4bd79cf` + Sinkronisasi `/profile`):**
  - Opsi **`Magang / Intern`** dikonsolidasikan **hanya di bawah `Tipe Pekerjaan`** (`employment_type = 'internship'`), **tidak** diduplikasi di **`Level Pengalaman`** (hanya `Fresh Graduate`, `Junior 1–2 thn`, `Menengah 3–5 thn`, `Senior 5+ thn` via `SELECTABLE_EXPERIENCE_LEVELS`).
  - Memperbaiki inkonsistensi di `/profile?tab=preferensi` (`ProfileWorkspace.tsx`), validasi `PATCH /api/profile` (`PROFILE_EXPERIENCE_LEVELS`), dan normalisasi baca/tulis `profiles.preferred_experience_levels` agar opsi `Mahasiswa / Magang` (`intern`) tidak lagi muncul/tersimpan sebagai duplikat di *Level Pengalaman* (sementara DB check constraint `0004` dan URL `?level=intern` tetap kompatibel ke belakang).
  - Menambahkan jembatan deterministik di `listActiveJobs` (`packages/db`) dan `computeJobMatchScore` (`packages/ai`): saat pengguna memilih `Magang / Intern` di **Tipe Pekerjaan** bersama `Fresh Graduate` (atau level lain) di **Level Pengalaman**, lowongan `internship` (yang di DB berlevel `intern`) tetap ikut tampil di `/jobs` dan tidak terkena penalti level di skor kecocokan CV.
- **Migrasi `0004_profile_job_preferences.sql` & Verifikasi Live:**
  - Terpasang di Supabase produksi (`preferred_roles`, `preferred_employment_types`, `preferred_experience_levels`, `preferred_salary_min`, `prefer_salary_disclosed`), teruji lewat unit test workspace dan verifikasi browser langsung di `https://lamarin-drab.vercel.app/jobs`.
- **Perbaikan Filter Preferensi `roles` & Pencocokan Judul Posisi:**
  - Menambahkan parameter multi-role `roles` di `/jobs`, `GET /api/jobs`, `CatalogSectionServer`, `CatalogExplorer`, dan `ProfileWorkspace` (`buildPreferenceCatalogQuery`) agar **`Terapkan Preferensi`** maupun **`Lihat Lowongan Sesuai Preferensi`** benar-benar memfilter lowongan berdasarkan semua *Target Posisi* pilihan user (`OR` antar posisi, multi-toggle chip `Posisi incaran:`, dan removable chip `Posisi: ...`), bukan lagi mengabaikan `preferredRoles` saat preferensi terstruktur atau `>1` posisi aktif.
  - Memperbarui `listActiveJobs` (`packages/db`) dengan pencocokan judul berbasis keluarga posisi (`Backend Engineer` ↔ `Backend/Back-End/Back End Developer`, `Fullstack Developer` ↔ `Full Stack/Full-Stack`, `Frontend` ↔ `Front End/Front-End`, `UI/UX Designer` ↔ `Desainer UI/UX`, `QA Engineer` ↔ `Quality Assurance/SDET`, `Mobile Developer` ↔ `Android/iOS/Flutter`, plus fallback multi-token untuk posisi kustom) hanya pada `jobs.title` tanpa false positive `required_skills` (mis. `QA Engineer` tidak lagi menarik `Remote Office Assistant`, `UI/UX Designer` tidak lagi menarik `Business Analyst`/`Product Manager`).
  - Menyelaraskan `computeRoleTitleAdjustment` di `packages/ai/src/matching/scorer.ts` terhadap sinonim keluarga posisi (`developer`/`engineer`, `desainer`/`designer`, `android`/`ios`/`flutter` ↔ `mobile`, `akuntansi` ↔ `accounting`).
- **Ekspansi Opsi Urutkan (`/jobs` Catalog Sort Options):**
  - Menambah pilihan pengurutan katalog `/jobs` & `GET /api/jobs` dari sebelumnya 2 opsi tamu (+1 `match_desc`) menjadi **11 opsi tamu (+1 `match_desc` = 12 total)** yang terstruktur dalam 3 kelompok `<optgroup>` di `CatalogExplorer.tsx` (`SORT_OPTION_GROUPS` & `SORT_LABELS` di `apps/web/src/lib/catalog/format.ts`):
    1. *Rekomendasi & Waktu:* `featured_recent` (*Unggulan & Terbaru*), `newest` (*Terbaru Tayang*), `oldest` (*Terlama Tayang*), dan `match_desc` (*Skor Cocok Tertinggi* saat CV aktif).
    2. *Gaji & Transparansi:* `salary_desc` (*Gaji Tertinggi*, dengan penyetaraan mata uang ke IDR serta filter kebocoran PHP Kalibrr / IDR `< 100 rb`), `salary_asc` (*Gaji Terendah*, gaji terbuka lebih dulu), `salary_disclosed_recent` (*Gaji Terbuka & Terbaru*).
    3. *Kelengkapan & Abjad:* `info_richest` (*Info Paling Lengkap*), `skills_most` (*Skill Terbanyak*), `title_asc` (*Nama Posisi (A–Z)*), `company_asc` (*Nama Perusahaan (A–Z)*), dan `city_asc` (*Kota / Lokasi (A–Z)*).
  - Seluruh 12 mode pengurutan menggunakan *keyset cursor pagination* (`jobsKeysetCursorSchema` di `packages/db/src/pagination/cursor.ts` & `listActiveJobs` di `packages/db/src/repositories/jobs.ts`) dalam 1 query SQL tanpa `OFFSET`, mempertahankan presisi mikrodetik (`to_char(... 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`), dan lolos verifikasi unit test, DB nyata, serta Playwright Desktop `1440px` & Mobile `390px`.

---

## Pembaruan — Sistem Kredit AI, Misi Gratis, Referral, Verifikasi YouTube Admin, & Top-Up Midtrans (`2026-12-07`)
- **Skema Database & Repository (`@lamarin/db`, Migrasi `0005_credit_system.sql`):**
  - Menambahkan 6 tabel baru (`credit_wallets`, `credit_transactions`, `mission_claims`, `mission_submissions`, `credit_referrals`, `credit_orders`) serta kolom referral pada `profiles`, bucket Storage privat **`mission-proofs`** (hanya `service_role` yang dapat mengakses), trigger guard anti-eskalasi (`guard_profiles_sensitive_columns`), dan RLS + `REVOKE` dari `PUBLIC`/`anon`/`authenticated`.
  - Menambahkan helper atomik pada `packages/db/src/repositories/credits.ts`: `getCreditBalanceForUser` (`+20` bonus awal idempoten saat terverifikasi), `reserveCreditsForAiAction`, `refundCreditsForAiAction`, `claimDailyCheckinForUser` (`+2/hari` WIB + `+6` bonus streak 7 hari), `claimAutoMissionForUser` (`complete_profile +10`, `share_cv_score +5`), `submitManualMissionProof`, `listAdminMissionSubmissions`, `reviewMissionSubmissionByAdmin` (`+15` saat disetujui admin), `applyReferralCodeForUser`, `tryCompleteReferralAfterCvReview` (`+15` pengundang / `+5` diundang, batas 10 referral/akun, kanonisasi Gmail/Googlemail), `createCreditOrder`, dan `settleCreditOrderFromMidtrans`.
- **Tarif Pemakaian & Perlindungan Pengguna (`25 / 5 / 3 / 0`):**
  - **100% Gratis (`0` Kredit):** Penjelajahan katalog (`/`, `/jobs`, `/jobs/[id]`), Application Tracker (`/tracker`), Smart Cover Letter (`POST /api/cover-letters/generate`), edit profil CV re-embed (`PATCH /api/cv/[id]`), membuka ulang cache `job_match_reviews`, re-aktivasi CV SHA-256 duplikat (`POST /api/cv/activate`), serta pagination (`Muat Lebih Banyak`) & ubah chip filter AI Search dalam sesi `2` jam (`paid:ai-search` bucket).
  - **Fitur AI Berbasis Kredit:** `AI CV Review = 25` (`POST /api/cv/analyze`), `Pencarian Pintar AI = 5` (`POST /api/search/ai`), dan `Saran Taktis AI = 3` (`POST /api/matches/[jobId]/deep-review`), semuanya dengan **pengembalian kredit otomatis (auto-refund)** jika terjadi kegagalan PDF/OCR/Gemini/Embedding/DB.
- **API & UI Dompet Kredit, Admin Queue, & Midtrans Production (`@lamarin/web`):**
  - Endpoint user & webhook: `/api/credits*` (summary, check-in, auto-claim, upload screenshot YouTube PNG/JPG/WEBP dengan validasi magic bytes, referral apply, create order Snap, sync status Core API Midtrans), `/api/cv/check-duplicate`, `/api/cv/activate`, dan `/api/webhooks/midtrans` (`z.looseObject` + verifikasi tanda tangan SHA-512 `timingSafeEqual` + kecocokan nominal).
  - Admin Verifikasi: `/admin/credits` (`AdminCreditsWorkspace`) & `/api/admin/credits/missions*` (antrean bukti screenshot YouTube stream privat `nosniff`, tombol Terima `+15` / Tolak, serta ringkasan transaksi top-up).
  - UI Pelamar: Badge saldo reaktif di `Masthead` & `MobileNav`, dialog konfirmasi pra-eksekusi (`CreditConfirmDialog`, termasuk opsi skip sesi untuk AI Search) dan modal pilihan CV duplikat di `CvReviewStudio`, banner auto-bonus misi di `ShareScoreStudio` & `ProfileWorkspace`, halaman `/credits` dengan 4 paket Midtrans (`Mini`, `Starter`, `Pejuang`, `All-Out`) + Snap checkout (`production`), dukungan tautan `?ref=LMR-*` di `/register` & `/login`, serta sinkronisasi copywriting publik, email templates, & dokumentasi produk.

---

## Pembaruan — Admin Suite Lengkap: Executive Analytics, Manage Jobs CRUD, Manage Users 360°, Credits Ops, Feedback Moderation, & Audit Logs (`2026-12-08`)
- **Database & Migrasi (`@lamarin/db`, Migrasi `0006_admin_suite.sql`):**
  - Menambahkan tabel `admin_audit_logs` (RLS aktif, `REVOKE ALL` dari `PUBLIC`/`anon`/`authenticated`, akses eksklusif `service_role`) beserta indeks performa admin (`idx_profiles_created_at_id`, `idx_profiles_role`, `idx_jobs_admin_last_seen_id`, `idx_credit_transactions_created_id`, `idx_credit_transactions_type_created`).
  - Menambahkan modul repositori baru: `admin-analytics.ts` (`getAdminAnalyticsDashboard` untuk `7`/`30` hari via CTE query terparameter), `admin-users.ts` (`listAdminUsers` dengan `CASE WHEN` statis, `getAdminUserDetail`, `adjustUserCreditsByAdmin`, `updateUserRoleByAdmin` dengan proteksi self-demotion & last-admin, serta `syncUserEmailVerifiedByAdmin`/`revokeUserAuthSessionsByAdmin`), `admin-credits.ts` (`listAdminCreditOrders`, `listAdminCreditTransactions`, `listAdminCreditReferrals`), dan perluasan `admin.ts` (CRUD manual/partner jobs, bulk update/delete, batch re-embed, hapus feedback, dan pencatatan/pembacaan `admin_audit_logs` dengan fallback graceful `42P01`).
- **API Endpoints Admin (`@lamarin/web`, `/api/admin/*`):**
  - Seluruh endpoint dilindungi `requireAdmin`, `assertSameOrigin` (mutasi), `checkRateLimit`, validasi Zod ketat, `Cache-Control: private, no-store`, `Server-Timing`, audit log best-effort, serta guard CSV formula injection + BOM UTF-8:
    - `/api/admin/analytics` (`GET`)
    - `/api/admin/jobs` (`GET` JSON/CSV stream, `POST` lowongan manual/partner + embedding Gemini), `/api/admin/jobs/[id]` (`GET`/`PATCH`/`DELETE`), `/api/admin/jobs/bulk` (`POST`), `/api/admin/jobs/[id]/reembed` (`POST`), `/api/admin/jobs/reembed-missing` (`POST`)
    - `/api/admin/users` (`GET` JSON/CSV stream), `/api/admin/users/[id]` (`GET` detail + status Supabase Auth), `/api/admin/users/[id]/credits` (`POST`), `/api/admin/users/[id]/role` (`PATCH`), `/api/admin/users/[id]/auth` (`POST` verify/ban/unban/revoke sessions)
    - `/api/admin/credits/{orders,transactions,referrals}` (`GET`, termasuk CSV order), `/api/admin/feedback/[id]` (`DELETE`), dan `/api/admin/audit-logs` (`GET` keyset cursor).
  - Menambahkan label portal `manual` (`Kurasi LamarIn`) & `partner` (`Partner LamarIn`) di `catalog/format.ts`, fallback instruksi lamaran internal di `/jobs/[id]`, dan pemeriksaan `banned_until` pada `getAuthSessionContext`.
- **UI Panel Admin 8 Modul (`AdminSubnav` Top Horizontal):**
  - `/admin` (`AdminOverviewWorkspace`): Executive KPI strip, grafik tren harian SVG interaktif (`7`/`30` hari tanpa library eksternal), funnel adopsi, distribusi portal/klaster/mode/level, paket & status order, performa AI, dan rekap masukan.
  - `/admin/jobs` (`AdminJobsWorkspace`, `AdminJobFormModal`, `AdminJobDetailDrawer`): Filter multi-dimensi (mendukung deep-link query URL seperti `?vectorStatus=missing` & `?status=active`), aksi massal, buat/edit lowongan manual & partner, inspeksi detail + re-index vektor AI, dan ekspor CSV.
  - `/admin/users` (`AdminUsersWorkspace`, `AdminUserDetailDrawer`): Direktori pengguna (mendukung `?verified=unverified`) + inspeksi 360° (profil, CV, tracker, ledger/order, form ubah kredit wajib alasan, ubah peran, dan moderasi akun Supabase Auth).
  - `/admin/credits` (`AdminCreditsWorkspace`): Ditingkatkan menjadi 4 tab (*Antrean Bukti Misi*, *Order Top-Up Midtrans + CSV*, *Ledger Mutasi Kredit*, *Program Referral*).
  - `/admin/scraper` (`AdminScraperWorkspace`) & `/admin/feedback` (`AdminFeedbackWorkspace`): Pemisahan fokus `/admin/scraper` untuk kesehatan & sinkronisasi portal, serta `/admin/feedback` untuk rekap penilaian & moderasi hapus masukan 2-langkah.
  - `/admin/audit-logs` (`AdminAuditLogsWorkspace`): Riwayat tindakan admin ber-filter, inspeksi `metadataJson`, dan banner informasi jika migrasi `0006_admin_suite.sql` belum terpasang di DB aktif.
- **Ekspansi AI Control Center (`/admin/ai-usage`, Migrasi `0007_ai_control_center.sql`):**
  - **Database & Repositori (`@lamarin/db`):** Menambahkan tabel `ai_feature_configs` (RLS eksklusif `service_role`, seeded default untuk `cv_review`, `deep_match`, `nl_search`), memperluas constraint `admin_audit_logs` untuk `ai.*` actions/target types, indeks operasional admin AI, dan modul `admin-ai.ts` (`listAiFeatureConfigs`, `getAiFeatureRuntimeConfig` dengan cache 10s + fallback `42P01`, `getEffectiveAiCreditCosts`, `updateAiFeatureConfig`, `listAdminCvReviews`, `getAdminCvReviewDetail`, `unlockAdminCvShare`, `updateAdminCvEmbedding`, `deleteAdminCvProfile`, `listAdminDeepMatchReviews`, `getAdminDeepMatchDetail`, `resetAdminDeepMatchAdvice`, `listAdminQueryEmbeddingCache`, `deleteAdminQueryCacheEntry`, `purgeAdminQueryCache`, `listAdminAiUsageLogs`).
  - **AI Engine & Runtime Enforcement (`@lamarin/ai` & `@lamarin/web`):** Dukungan override `model`, `temperature`, `maxOutputTokens`, dan `customGuidance` (disanitasi pasca-aturan anti-injection) di `analyzeCvWithGemini` dan `generateDeepMatchAdvice`, helper `lib/ai/runtime-config.ts`, serta penegakan status maintenance (`503 AI_UNAVAILABLE`), tarif dinamis, batas burst/harian di `/api/cv/analyze`, `/api/cv/check-duplicate`, `/api/matches/[jobId]/deep-review`, `/api/search/ai`, `/api/credits`, dan sinkronisasi UI user (`/cv`, `/credits`, `/jobs`, `SearchCapsule`, `DeepAdviceClientCard`, `CatalogExplorer`, `useAiJobSearch`).
  - **API & UI Admin 6-Tab (`AdminAiUsageWorkspace`):** Menambahkan `/api/admin/ai-usage/{configs,cv-reviews,cv-reviews/[id],deep-reviews,deep-reviews/[id],search-cache,search-playground,logs}` beserta 5 panel baru (`AdminAiCvReviewsPanel` + detail/re-embed/unlock share/hapus PDF Storage, `AdminAiDeepReviewsPanel` + reset cache per item/loker/massal, `AdminAiSearchPanel` dengan *AI Search Playground 0 Kredit* & *Cache L2 Explorer*, `AdminAiLogsPanel`, dan `AdminAiConfigsPanel`).
- **Verifikasi:** `pnpm lint` (`362` file), `pnpm typecheck` (`4/4` paket), `pnpm test` (`574` tests: `139` db, `85` ai, `99` scraper, `251` web — termasuk `admin-ai.test.ts`, `admin-suite.test.ts`, `admin-suite-routes.test.ts`, `admin-suite-ui.test.ts`, & `ai-search-route.test.ts`), `pnpm build` (Next.js `16.5.0` Turbopack), dan `gitleaks` pada `apps/web/src` & `packages` lulus bersih (`0` error, `0` leak).

---

## Pembaruan — Hardening Paket 1–3, Migrasi `0006`–`0008`, & Live Browser QA (`2026-12-08`)
- **Paket 1–3 Hardening (`0008_admin_polish_ops.sql`):**
  - Menambahkan `topup_refund` ke `credit_transactions` + clawback kredit aman saat webhook Midtrans `refund`/`partial_refund`/`chargeback`, memperluas `admin_audit_logs` (`credit.order_sync`, `admin.csv_export`, `ai.logs_cleanup`), serta memigrasikan ekspor CSV `jobs`, `users`, dan `credits/orders` ke keyset cursor pagination + header `X-Export-Truncated`.
  - Menyinkronkan tarif AI dinamis pada `CreditsWorkspace` (kartu & pill), `/cara-kerja`, `CvReviewStudio` (`check-duplicate` + `reembedStatus` warning di `PATCH /api/cv/[id]`), serta `ProfileWorkspace` + `(verified)/profile/page.tsx`.
  - Memperbaiki revalidasi `jobs-catalog` + batch update di `/api/admin/jobs/reembed-missing`, kode error `INTERNAL_ERROR` + revalidasi `portal-status` di `/api/admin/scraper/trigger`, route sinkronisasi order admin `/api/admin/credits/orders/[orderId]/sync`, housekeeping orphan `mission-proofs`, URL filter sync admin, root `app/global-error.tsx`, serta OG/canonical & `robots` `noindex`.
- **Migrasi DB & Temuan Live Browser QA (`1440x900` & `390x844`):**
  - `pnpm db:migrate` terhadap Supabase target menerapkan `0006_admin_suite.sql`, `0007_ai_control_center.sql`, dan `0008_admin_polish_ops.sql` (`9/9` migrasi terpasang, `ai_feature_configs` aktif dengan 3 fitur ter-seed, RLS `admin_audit_logs` & `ai_feature_configs` aktif).
  - Live Browser QA menangkap dan memperbaiki 3 bug nyata:
    1. Kartu *Dompet Kredit AI* di `ProfileWorkspace.tsx` + `(verified)/profile/page.tsx` sebelumnya masih memakai konstanta statis `CREDIT_COSTS` — diperbarui memakai `resolveEffectiveAiCreditCosts()`.
    2. `LoginForm.tsx` & `RegisterForm.tsx` sebelumnya memakai `router.replace(safeNext); router.refresh();` yang tertahan oleh cache prefetch guest Next.js saat login menuju `/cv` — diganti menjadi `window.location.assign(safeNext)`.
    3. Supabase `getUser()` & `signInWithPassword()` mengembalikan `code: "user_banned"` dengan `data.user = null` untuk akun yang diban — diperbaiki di `proxy.ts` (deteksi `user_banned` & `banned_until`, `signOut({ scope: "local" })`, redirect `/login?error=account_suspended`) serta `authErrors.ts` (`isBannedAuthError`).
- **Verifikasi Akhir:** `pnpm lint` (`365` file, `0` error), `pnpm typecheck` (`4/4` paket), `pnpm test` (`48` file, `583` tests: `142` db, `85` ai, `100` scraper, `256` web), `pnpm build` (`16.5.0` Turbopack), `gitleaks` (`0` leak), dan Live Browser QA Desktop + Mobile (publik, SEO, verified, 8 modul admin, dynamic cost propagation, CSV BOM, dan edge ban redirect) seluruhnya lulus bersih.
- **Verifikasi Live Produksi via Orca Embedded Browser (`https://lamarin-drab.vercel.app`, `2026-12-08`):**
  - Uji interaktif seluruh 8 modul admin (`/admin`, `/admin/jobs`, `/admin/users`, `/admin/credits`, `/admin/ai-usage`, `/admin/scraper`, `/admin/feedback`, `/admin/audit-logs`) menemukan 1 bug runtime produksi pada `unlockAdminCvShare` (`packages/db/src/repositories/admin-ai.ts`): interpolasi `Date` JS di dalam template Drizzle `sql\`COALESCE(${cvProfiles.shareUnlockedAt}, ${now})\`` memicu `TypeError [ERR_INVALID_ARG_TYPE]` di `postgres@3.4.10` (`500` pada `PATCH /api/admin/ai-usage/cv-reviews/[id]` dengan `action: "unlock_share"`). Diperbaiki menjadi `sql\`COALESCE(${cvProfiles.shareUnlockedAt}, now())\`` beserta uji regresi di `admin-ai.test.ts`.

---

## Pembaruan — Penyelarasan Copywriting Umum Lintas Jenjang Karier (`2026-12-08`)
- **Latar Belakang:** Katalog, scraper, filter `/jobs`, dan preferensi `/profile` telah mendukung seluruh jenjang karier (`Magang / Intern`, `Fresh Graduate`, `Junior 1–2 thn`, `Menengah 3–5 thn`, `Senior 5+ thn`), sehingga copywriting produk perlu diselaraskan dari framing khusus mahasiswa/*fresh graduate* menjadi platform karier umum lintas jenjang.
- **Perubahan Copywriting & UI:**
  - **Metadata, Landing, Katalog, & Footer:** Memperbarui `layout.tsx`, `site.webmanifest`, `Footer.tsx`, `app/(public)/page.tsx`, `HomeHeroSearch.tsx`, `app/(public)/jobs/page.tsx`, `SearchCapsule.tsx`, dan `useAiJobSearch.ts` agar mencerminkan katalog kerja lintas jenjang serta contoh pencarian/preset umum.
  - **Auth, CV Review, Kartu Bagikan, & Kredit:** Memperbarui `app/(auth)/register/page.tsx`, `AuthPanel.tsx`, placeholder email di `LoginForm.tsx` / `RegisterForm.tsx` / `ForgotPasswordForm.tsx`, copy & fallback pengalaman (`"Belum terdeteksi"`) di `CvReviewStudio.tsx` & `ShareScoreStudio.tsx`, subjudul paket & teks ajakan referral di `CreditsWorkspace.tsx`, serta placeholder `AdminUserDetailDrawer.tsx`.
  - **Halaman Info, Feedback, Email Templates, & Dokumentasi:** Memperbarui `cara-kerja/page.tsx`, `partner/page.tsx`, `tim/page.tsx` (menjaga profil pembuat mahasiswa UBSI tetap faktual sembari menggeneralisasi misi produk), `feedback/page.tsx` + `feedback-constants.ts` + `FeedbackForm.tsx` + `/api/feedback` (penambahan peran `"profesional"` sebagai default), `docs/email-templates/*.html`, `AGENTS.md`, `docs/PRODUCT.md`, dan `docs/DESIGN.md`.
- **Verifikasi:** `pnpm lint` (`365` file), `pnpm typecheck` (`4/4` paket), `pnpm test` (`48` file, `584` tests: `142` db, `85` ai, `100` scraper, `257` web — termasuk uji baru `profesional` di `feedback-route.test.ts`), dan `pnpm build` lulus 0 error.

---

## Pembaruan — Pemisahan Fokus `/admin/scraper` & Penyelarasan Istilah "Masukan" (`2026-12-09`)
- **Penyederhanaan `/admin/scraper`:**
  - Menghapus tab **Kurasi Lowongan** (sudah ditangani lengkap di `/admin/jobs`) dan tab **Masukan Pameran** (sudah memiliki halaman mandiri di `/admin/feedback`) dari `AdminScraperWorkspace.tsx`, `app/(admin)/admin/scraper/page.tsx`, dan `GET /api/admin/scraper`, sekaligus menambahkan redirect aman untuk query lawas `?tab=curation` → `/admin/jobs` dan `?tab=feedback` → `/admin/feedback` serta mengganti label navigasi `AdminSubnav` menjadi **Scraper**.
- **Penyelarasan Istilah `"Masukan Pameran"` → `"Masukan"`:**
  - Memperbarui label, judul metadata, pesan error, dan ringkasan audit log di `/admin/feedback` (`AdminFeedbackWorkspace.tsx`, `page.tsx`, `error.tsx`, `/api/admin/feedback*`), `/admin` (`AdminOverviewWorkspace.tsx`), `/feedback`, `/tim`, serta dokumentasi terkait (`docs/PRD.md`, `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/TECHNICAL_PLAN.md`, `docs/DEPLOYMENT.md`, `docs/task-queue.md`, dan `.impeccable/surfaces/docs-design-lamarin-figcraft.md`).

---

## Pembaruan — Default-On Preferensi Loker & Peningkatan UI `/jobs` (`2026-12-11`)
- **Preferensi Otomatis Aktif by Default (`CatalogSectionServer.tsx` & `query.ts`):**
  - Saat pengguna terverifikasi membuka `/jobs` tanpa filter URL eksplisit (`hasExplicitCatalogFilterParams` = `false`) dan tanpa `?prefs=off`, SSR langsung menerapkan `buildPreferenceCatalogQuery(userJobPreferences)` pada `listActiveJobs`.
  - Tautan ber-parameter eksplisit (`/jobs?cluster=...`, `/jobs?q=...`, dst.) tetap dihormati tanpa ditimpa preferensi, sedangkan `?prefs=off` menjaga katalog tetap non-tersaring lintas reload maupun navigasi kembali.
- **Switch Interaktif ON/OFF & Penanganan State Tanpa Preferensi (`CatalogExplorer.tsx`, `format.ts`, `SearchCapsule.tsx`, `CatalogEmptyState.tsx`, `jobs/page.tsx`):**
  - Mengganti tombol statis `Terapkan Preferensi` / badge `Preferensi Aktif` menjadi kontrol `role="switch"` (`aria-checked`) agar pengguna dapat langsung menyalakan atau mematikan filter preferensi dalam 1 klik, serta menampilkan indikator `Disesuaikan` ketika filter manual dimodifikasi.
  - Menangani pengguna terverifikasi yang belum memiliki preferensi melalui banner onboarding ringkas yang dapat ditutup (`localStorage`): 1 kartu terpadu (`Atur Preferensi` + `Unggah CV`) jika belum memiliki CV maupun preferensi, strip `Belum ada preferensi kerja` jika sudah memiliki CV, dan strip info target gaji jika hanya `preferredSalaryMin` yang terisi.
  - Merapikan padding header `/jobs`, menyembunyikan baris `Populer:` di `SearchCapsule` saat preferensi atau filter sedang aktif (`hideQuickPresets`), serta menambahkan CTA utama `Matikan Preferensi & Lihat Semua Loker` di `CatalogEmptyState` ketika preferensi menghasilkan 0 hasil.
- **Verifikasi & Uji Coba:**
  - `pnpm lint` (`biome check .`, `381` file): **0 error**.
  - `pnpm typecheck` (`packages/db`, `packages/ai`, `packages/scraper`, `apps/web`): **lulus tanpa error**.
  - `pnpm test` (`55` file, `640` tests: `151` db, `86` ai, `103` scraper, `300` web — termasuk `catalog-preferences-default.test.ts` serta kasus uji baru di `catalog-query.test.ts` dan `profile-preferences-ui.test.ts`): **seluruhnya lulus**.
  - `pnpm build` (`Next.js 16.5.0` Turbopack): **sukses**.
  - **Uji Browser Playwright Lokal (`http://127.0.0.1:3100/jobs`, `/api/health` DB `200 OK` `47ms`):**
    - **Desktop (`1440×900`):** status `200`, `12` kartu tampil, `scrollWidth <= innerWidth` (`overflow_x: false`), klik tab klaster `Software & IT` (`/api/jobs` `200 OK`, menyembunyikan `Populer:`), pencarian `xyznonexistentjob999` menampilkan `CatalogEmptyState` (`/api/jobs` `200 OK`), tombol `Atur Ulang Semua Filter` memulihkan `12` kartu & `Populer:` (`/api/jobs` `200 OK`), perpindahan tab `Pencarian Pintar AI` ↔ `Cari Katalog · Gratis` berjalan mulus, `0` page error, `0` response `5xx`. *(Catatan lokal: prefetch `<Link href="/cv">` di `127.0.0.1:3100` memicu 1 log CSP `connect-src` dari redirect origin produksi karena build tidak memakai `.env.production.local` saat kompilasi).*
    - **Mobile (`390×844`):** status `200`, `12` kartu tampil, `overflow_x: false`, drawer filter mobile (`role="dialog"`) terbuka dan tertutup bersih, `0` page error, `0` response `5xx`.
  - **Uji Browser Playwright Terverifikasi E2E (`http://127.0.0.1:3100`, akun QA sementara dengan izin pengguna lalu dihapus bersih `DELETE /auth/v1/admin/users/{id}` → `200 OK`):**
    - Login via `/login?next=/jobs` → sebelum preferensi diatur tampil 1 strip onboarding terpadu (`Personalisasi katalogmu:` + `Atur Preferensi` + `Unggah CV`).
    - Simpan preferensi di `/profile?tab=preferensi` (`PATCH /api/profile` `200 OK`: `Backend Engineer`, `Remote`, `Software & IT`) → buka `/jobs` dari navigasi atas: URL bersih `/jobs`, switch `Preferensi Aktif` (`aria-checked="true"`) aktif otomatis by default, `Populer:` tersembunyi, menampilkan `7` kartu lowongan sesuai preferensi.
    - Klik switch menjadi `Terapkan Preferensi` (`aria-checked="false"`) → URL berubah ke `/jobs?prefs=off`, `Populer:` kembali tampil, reload halaman tetap mempertahankan status nonaktif (`aria-checked="false"`).
    - Klik tab `Data & Analytics` → badge `Disesuaikan` tampil, klik ulang switch mengembalikan seluruh filter preferensi (`aria-checked="true"`). Hasil akhir: `0` console error, `0` page error, `0` response `5xx`.

---

## Pembaruan — Penghapusan Portal Remotive (`2026-12-11`)
- **Ringkasan Perubahan:**
  - **Scraper & CI (`@lamarin/scraper`, `.github/workflows/scrape-jobs.yml`):** Menghapus `packages/scraper/src/adapters/remotive.ts`, menghapus `remotive` dari `PortalKey`/`PORTAL_KEYS`, `ADAPTERS`, `PORTAL_HOST_ALLOWLIST`, `pipeline.ts`, `classifier.ts`, `index.ts`, serta workflow input `scrape-jobs.yml`, dan memperbarui seluruh unit test (`adapters.test.ts`, `polite-http.test.ts`, `normalizer.test.ts`, `cli.test.ts`, `pipeline.test.ts`).
  - **Database Repository (`@lamarin/db`):** Menghapus `remotive` dari `CANONICAL_PORTALS` (`status.ts`), `getCatalogFacets()` (`jobs.ts`), dan `jobs-status.test.ts`.
  - **Web UI & API (`apps/web`):** Menghapus `remotive` dari `PORTAL_KEYS`/`PORTAL_LABELS` (`format.ts`), `ADMIN_PORTAL_VALUES`/`ADMIN_JOB_PORTAL_VALUES` (`lib/admin/types.ts`), `PATCH /api/admin/jobs/[id]`, `AdminScraperWorkspace.tsx`, `CatalogSectionServer.tsx`, halaman publik (`/`, `/jobs`, `/cara-kerja`, `/status`, `/tim`, `/feedback`, `/partner`), `/admin/scraper`, dan menyelaraskan copy jumlah portal dari `6` menjadi `5` (`Glints`, `Karirhub`, `Tech in Asia`, `Kalibrr`, `Dealls`), serta memperbarui `catalog-query.test.ts` & `unified-jobs-ai-nav.test.ts`.
  - **Dokumentasi:** Memperbarui `docs/PRD.md`, `docs/TECHNICAL_PLAN.md`, `docs/DESIGN.md`, dan `docs/task-queue.md` ke 5 portal aktif.
- **Verifikasi:** `pnpm lint` (`392` file), `pnpm typecheck` (`4/4` paket), dan `pnpm test` (`58` file, `661` tests: `169` db, `86` ai, `102` scraper, `304` web) lulus 0 error.



---

## Pembaruan — Penambahan 3 Portal Sumber Indonesia: Foundit, Pintarnya, dan KitaLulus (`2026-12-11`)
- **Ringkasan Perubahan:**
  - **Scraper & CI (`@lamarin/scraper`, `.github/workflows/scrape-jobs.yml`):** Menambahkan adapter `founditAdapter` (`packages/scraper/src/adapters/foundit.ts`, API `/middleware/jobsearch` + `/middleware/jobdetail/{id}` dengan filter lokasi asing/non-Indonesia & out-of-scope), `pintarnyaAdapter` (`packages/scraper/src/adapters/pintarnya.ts`, API `api.pintarnya.com/api/pk/job` lintas kategori kerah putih `14, 15, 17, 20, 22` + keyword + ekstraksi `__NEXT_DATA__` / `JobPosting`), dan `kitalulusAdapter` (`packages/scraper/src/adapters/kitalulus.ts`, multi-keyword `/lowongan?keyword=...` + JSON-LD `JobPosting` + filter promo misi/blue-collar & placeholder banner logo). Mendaftarkan ketiganya di `PortalKey`/`PORTAL_KEYS`, `ADAPTERS`, `PORTAL_HOST_ALLOWLIST`, `index.ts`, dan workflow `scrape-jobs.yml`.
  - **Database Repository (`@lamarin/db`):** Menambahkan `foundit`, `pintarnya`, dan `kitalulus` ke `CANONICAL_PORTALS` (`status.ts`) dan `getCatalogFacets()` (`jobs.ts`).
  - **Web UI & API (`apps/web`):** Memperbarui `PORTAL_KEYS`/`PORTAL_LABELS` (`format.ts`), `ADMIN_PORTAL_VALUES`/`ADMIN_JOB_PORTAL_VALUES` (`lib/admin/types.ts`), `PATCH /api/admin/jobs/[id]`, `CatalogSectionServer.tsx`, `AdminScraperWorkspace.tsx`, `cara-kerja/page.tsx`, serta menyelaraskan copy jumlah portal dari `5` menjadi `8` di halaman publik (`/`, `/jobs`, `/cara-kerja`, `/status`, `/tim`, `/partner`, `/feedback`) dan `/admin/scraper`.
- **Verifikasi:**
  - `pnpm lint` (`biome check .`, `398` file): **0 error**.
  - `pnpm typecheck` (`4/4` paket): **lulus tanpa error**.
  - `pnpm test` (`59` file, `676` tests: `172` db, `86` ai, `113` scraper, `305` web — termasuk unit test baru untuk `founditAdapter`, `pintarnyaAdapter`, `kitalulusAdapter` di `adapters.test.ts`): **seluruhnya lulus**.
  - `pnpm build` (`Next.js 16.5.0` Turbopack): **sukses**.
  - Live dry-run CLI (`pnpm --filter @lamarin/scraper scrape --portal=foundit,pintarnya,kitalulus --limit=5 --dry-run --skip-embedding`): `foundit` `5` (`success`), `pintarnya` `5` (`success`), `kitalulus` `5` (`success`).
  - Live ingest produksi (`--portal=foundit,pintarnya,kitalulus --limit=150 --concurrency=3 --triggered-by=manual`) + `reembed` (`--limit=50`): `450` lowongan masuk ke DB produksi (`foundit` `150`, `pintarnya` `150`, `kitalulus` `150`), seluruh `450/450` ter-vectorize (`150/150` per portal).

---

## Pembaruan — Optimasi Performa Job Seeker, Cache Publik, Indeks Filter DB, & SEO (`2026-12-11`)
- **Ringkasan Perubahan:**
  - **Proxy Auth (`/api/*`) (`apps/web/src/proxy.ts`):** Melewatkan pemanggilan ulang `supabase.auth.getUser()` pada rute `/api/*` di `proxy.ts` (tetap mempertahankan `Content-Security-Policy` + nonce), karena Route Handler sudah memanggil `getAuthSessionContext()` / `requireVerifiedUser()` langsung—menghilangkan network round-trip ganda ke Supabase Auth pada setiap request API terautentikasi.
  - **Cache Katalog Tamu & CDN Headers (`apps/web/src/lib/catalog/query.ts`, `app/api/jobs/route.ts`, `components/catalog/CatalogSectionServer.tsx`, `app/api/status/route.ts`, `app/api/jobs/facets/route.ts`):** Menambahkan `getCachedPublicCatalogJobs` (`unstable_cache` 30 dtk ber-tag `jobs-catalog` dengan fallback aman di luar Next runtime) untuk query katalog tamu pada SSR `/jobs` maupun `GET /api/jobs` (tanpa mengubah `Vary: Cookie` / `Cache-Control: private, no-store` untuk sesi terautentikasi), serta menyertakan `CDN-Cache-Control` pada `/api/status` dan `/api/jobs/facets`.
  - **Prefetch `_rsc` Terkendali (`(public)/page.tsx`, `HomeHeroSearch.tsx`, `HomeFeaturedCatalogSection.tsx`, `MonogramJobCard.tsx`, `JobBookmarkButton.tsx`, `SearchCapsule.tsx`, `CatalogExplorer.tsx`, `JobCopilotSidebar.tsx`):** Memasang `prefetch={false}` pada tautan kartu lowongan, tombol bookmark login, chip klaster/filter, dan tautan `/cv` untuk mencegah puluhan request `_rsc` latar belakang (termasuk `307` redirect `/cv` pada tamu).
  - **Indeks Keyset Filter Tunggal (`packages/db/drizzle/0013_job_seeker_filter_indexes.sql`):** Menambahkan 3 partial B-tree index (`idx_jobs_active_work_mode_keyset`, `idx_jobs_active_employment_type_keyset`, `idx_jobs_active_experience_level_keyset` `WHERE status = 'active'`) dan menerapkannya ke DB produksi via `pnpm db:migrate` (`applied=1`). Uji `EXPLAIN (ANALYZE, BUFFERS)` query `work_mode = 'remote'` turun dari `664.617 ms` (`Sort` + skip-scan `1.093` buffer) menjadi **`5.792 ms`** (`Index Scan using idx_jobs_active_work_mode_keyset`, `214` buffer).
  - **SEO & Aksesibilitas Form (`apps/web/src/app/robots.ts`, `sitemap.ts`, `HomeHeroSearch.tsx`, `CatalogExplorer.tsx`, `TrackerWorkspace.tsx`, `TrackerCard.tsx`):** Menambahkan `robots.txt` dan `sitemap.xml` dinamis (memakai `resolvePublicAppOrigin` + fallback aman saat DB offline), serta melengkapi atribut `id` dan `name` pada input pencarian & filter di `/`, `/jobs`, dan `/tracker`.
- **Verifikasi:**
  - `pnpm lint` (`biome check .`, `403` file): **0 error**.
  - `pnpm typecheck` (`4/4` paket): **lulus tanpa error**.
  - `pnpm test` (`60` file, `687` tests: `174` db termasuk `migration-security.test.ts`, `86` ai, `117` scraper, `310` web termasuk `perf-seo-routes.test.ts`): **seluruhnya lulus**.
  - `pnpm build` (`Next.js 16.5.0` Turbopack): **sukses** (`/robots.txt` static, `/sitemap.xml` dynamic).

---

## Pembaruan — Optimasi Concurrency, Non-Blocking Pooler, Auth JWKS, & Scaling Indeks (`2026-12-11`)
- **Ringkasan Perubahan:**
  - **Pooler & Transaksi Non-Blocking (`packages/db/src/client.ts`):** Menghapus mutex serial `txMutexTail` / `runWithTxMutex`, menaikkan `max` pooler baca menjadi `5` (`max_pipeline: 0`), dan membuka pooler transaksi terpisah `max: 5` dengan `prepare: false, max_pipeline: 1` agar hingga 5 transaksi per instance Fluid Compute berjalan paralel di Supavisor `:6543` tanpa deadlock pipelining ataupun `UNSAFE_TRANSACTION`. Uji konkurensi langsung `6` transaksi paralel (`SELECT set_config(...)` + `pg_sleep(0.05)`) ke DB produksi selesai dalam `582 ms` (`0` error).
  - **Single-Round-Trip GUC & Indeks Scaling (`packages/db/src/repositories/ai-search.ts`, `packages/db/drizzle/0014_concurrency_and_scaling_indexes.sql`, `packages/db/src/schema/index.ts`, `packages/db/src/repositories/profiles.ts`):** Mengkonsolidasikan `3` panggilan `SET LOCAL` per pass vector search menjadi `1` `SELECT set_config(..., true)`, menambah `profiles.banned_until` + trigger sinkronisasi `auth.users`, serta menerapkan 5 indeks scaling ke DB produksi (`idx_jobs_active_cluster_work_mode_keyset`, `idx_jobs_active_work_mode_vector`, `idx_cv_profiles_user_unlocked`, `idx_credit_referrals_invitee`, `idx_mission_submissions_user_mission_created`). `EXPLAIN (ANALYZE, BUFFERS)` query `category_cluster = 'software-it' AND work_mode = 'remote'` turun dari **`332.566 ms` → `11.957 ms`**.
  - **Auth Fast Path Lokal JWKS (`apps/web/src/lib/auth/index.ts`):** Menggunakan `supabase.auth.getClaims()` (`ES256` JWKS lokal tanpa HTTP round-trip ke Supabase Auth) dengan fallback otomatis ke `supabase.auth.getUser()`, sambil tetap memverifikasi `profile.bannedUntil` dan `profile.emailVerifiedAt` dari PostgreSQL.
  - **Collapse Query Kredit & Paralelisasi `/api/search/ai` (`packages/db/src/repositories/credits.ts`, `apps/web/src/app/api/search/ai/route.ts`):** Menambah fast path baca-saja tanpa `FOR UPDATE` di `getCreditOverviewForUser` dan menggabung 4 lookup profil/CV/referral menjadi 1 query (`7` query paralel vs `1 + 9` sebelumnya), serta memparalelkan langkah `[auth, runtimeConfig, supportsIterativeScan]`, `[burstRate, activeCvRef, isFreeSessionAction]`, dan post-search `[refund/setSessionBucket, recordAiUsageLog]` di `POST /api/search/ai`.
- **Verifikasi:**
  - `pnpm lint` (`biome check .`, `404` file): **0 error**.
  - `pnpm typecheck` (`4/4` paket): **lulus tanpa error**.
  - `pnpm test` (`61` file, `691` tests: `175` db termasuk `client.test.ts`, `ai-search.test.ts`, `migration-security.test.ts`; `86` ai; `117` scraper; `313` web termasuk `auth-session.test.ts` & `perf-seo-routes.test.ts`): **seluruhnya lulus**.
  - `pnpm --filter @lamarin/db db:migrate`: **`0014_concurrency_and_scaling_indexes.sql` diterapkan (`applied=1, warnings=0`)**.

---

## Pembaruan — Optimasi Cold-Load Auth JWKS Data Cache, Proxy `getClaims()`, & Cache Analitik Admin (`2026-12-11`)
- **Ringkasan Perubahan:**
  - **Shared Data Cache JWKS (`apps/web/src/lib/auth/jwks.ts`, `apps/web/src/lib/auth/index.ts`):** Menambahkan `getCachedSupabaseJwks()` (in-memory 1 jam + Next.js Data Cache `unstable_cache` 3600 dtk + dukungan opsional `SUPABASE_JWKS_JSON` & fallback otomatis bila `kid` key dirotasi) lalu meneruskannya ke `supabase.auth.getClaims(undefined, { jwks })` secara paralel dengan pembuatan Supabase client agar cold Lambda tidak perlu lagi menembak HTTP `/.well-known/jwks.json`.
  - **Proxy Navigasi Non-Blocking (`apps/web/src/proxy.ts`):** Mengalihkan verifikasi sesi navigasi halaman HTML di `proxy.ts` ke `getClaims()` dengan fallback aman ke `getUser()`. Saat memakai `getClaims()`, pengecekan verifikasi email tidak lagi mengandalkan claim JWT yang berpotensi basi melainkan didelegasikan langsung ke `getAuthSessionContext()` berbasis PostgreSQL (`profiles.email_verified_at`), sekaligus tetap mempertahankan blokir `banned_until` / `user_banned` pada fallback dan seluruh endpoint privat.
  - **Cache Analitik Admin + Bypass Refresh (`apps/web/src/lib/admin/analytics-cache.ts`, `apps/web/src/app/(admin)/admin/page.tsx`, `apps/web/src/app/api/admin/analytics/route.ts`, `apps/web/src/components/admin/AdminOverviewWorkspace.tsx`):** Memasang `getCachedAdminAnalyticsDashboard()` (TTL 30 dtk, tag `admin-analytics`) untuk SSR awal `/admin` dan pembacaan default `/api/admin/analytics`, sambil menyediakan `?fresh=1` (terhubung ke tombol Refresh di `AdminOverviewWorkspace`) untuk bypass cache & memanggil `revalidateTag("admin-analytics", { expire: 0 })` saat admin membutuhkan data *real-time* detik ini.
  - **Polish Browser Audit & Aksesibilitas Form (`(public)/jobs/page.tsx`, `(public)/cara-kerja/page.tsx`, `AdminJobsWorkspace.tsx`, `AdminUsersWorkspace.tsx`, `AdminAuditLogsWorkspace.tsx`):** Menambahkan `prefetch={false}` pada seluruh tautan CTA `/cv` di halaman publik (mencegah background `307 /cv?_rsc` pada tamu) serta melengkapi atribut `id` dan `name` pada seluruh filter/input di `/admin/jobs`, `/admin/users`, dan `/admin/audit-logs`.
  - **Hybrid External Trigger `scrape-jobs.yml` & `backup-db.yml` (`.github/workflows/scrape-jobs.yml`, `.github/workflows/backup-db.yml`, `docs/DEPLOYMENT.md`):** Menambahkan input `workflow_dispatch` `triggered_by` (`manual` | `cron`) untuk mendukung pemanggilan terjadwal dari `schomeserver` (mengaktifkan `--triggered-by=cron` & `--shuffle-portals`), menyederhanakan cron `on.schedule` scraper menjadi fallback malam `~23:13 WIB` (`--slots=16`), serta menambahkan *gate* anti-duplikasi harian (WIB) + cron fallback `04:23 WIB` (`21:23 UTC`) pada `backup-db.yml` untuk dipicu pukul `03:47 WIB` dari `schomeserver`.
- **Verifikasi:**
  - `pnpm lint` (`biome check .`, `406` file): **0 error**.
  - `pnpm typecheck` (`4/4` paket): **lulus tanpa error**.
  - `pnpm test` (`61` file, `694` tests: `175` db, `86` ai, `117` scraper, `316` web termasuk test `proxy` `getClaims()`, `getCachedSupabaseJwks`, dan `getCachedAdminAnalyticsDashboard`): **seluruhnya lulus**.
  - `pnpm build` (`Next.js 16.5.0` Turbopack): **sukses**.
