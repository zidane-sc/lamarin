# LamarIn — Technical Architecture & Task Implementation Plan

> **Versi:** 1.0  
> **Tanggal:** 2 Desember 2026  
> **Status Repo:** Pre-implementation (`main`, 0 commits — belum ada kode aplikasi; dokumen ini menjadi blueprint teknis eksekusi `M0`–`M7`)  
> **Acuan Utama:** [`docs/PRD.md`](./PRD.md) (v1.0) · [`docs/DESIGN.md`](./DESIGN.md) · [`docs/task-queue.md`](./task-queue.md) · `docs/design/previews/` (`01`–`32`)  
> **Prinsip Eksekusi:** Solo-founder lean monorepo, zero N+1 & zero ORM eager-loading bloat, cursor/keyset pagination, layout-matched skeleton UX, Strict Opsi A LLM Rp0 Free-Tier, dan anti-bypass Auth/RLS.

---

## 0. Rekonsiliasi Spec (`PRD.md` vs Desain Final `previews/`)

Sebelum menulis kode `M0`, terdapat **4 selisih penting** antara `docs/PRD.md` v1.0 dan aset desain final (`docs/design/previews/` & keputusan desain terakhir) yang **wajib diselaraskan sejak migrasi awal** agar tidak terjadi rework di tengah jalan:

| # | Area | Tertulis di `PRD.md` / `task-queue.md` Awal | Final di Desain (`previews/` & Keputusan Akhir) | Dampak Teknis Wajib di Implementasi |
|---|---|---|---|---|
| **1** | **CV Intake Mode** | Draft awal sempat merencanakan Upload PDF, Tempel Teks, dan 3 Preset CV | **PDF-only upload** (+ input opsional `target_role`). Tab *Tempel Teks* dan kartu *Preset CV* dihapus | - UI `/cv` hanya menyediakan dropzone file PDF + input `target_role` opsional.<br>- API `/api/cv/analyze` memvalidasi file PDF (`multipart/form-data`, magic bytes `%PDF-`, maks 3 MB) dan menyimpannya ke bucket privat `cv-files`. |
| **2** | **Viral Growth Gate (Share-to-Unlock)** | Belum ada kolom unlock maupun endpoint unlock di `cv_profiles` | Terlihat di `03` & `19-desktop-cv-review-share.png`: *"Bagikan kartu skor ke media sosial untuk membuka review lengkap tiap bagian & 30 loker cocok"* (`Unduh PNG`, `LinkedIn`, `X / Twitter`, `Salin Teks`) | - Tambah kolom `share_unlocked_at timestamptz` & `share_channel text` di `cv_profiles` pada **M0**.<br>- Tambah endpoint `POST /api/cv/[id]/unlock-share` di **M4**.<br>- **Server-side gating:** detail 3 bagian terkunci, `rewrite_suggestions`, dan daftar 30 rekomendasi loker di `/api/matches` tidak dikirim penuh ke client sebelum `share_unlocked_at IS NOT NULL` (anti bypass via DevTools). |
| **3** | **Palette & Copywriting** | Draft awal sempat menguji Indigo (mirip Dealls) & label panjang `"AI CV Review & skor per bagian"` | Final terkunci di `DESIGN.md` & `02`–`19`: **Pacific Teal & Midnight Petrol** (`#0F766E`, `#042F2E → #134E4A`), font tunggal `Schibsted Grotesk`, heading ringkas `"AI CV Review"`, tombol `"Bagikan ke Sosmed"` / `"Bagikan Skor"` | - Implementasikan design tokens persis mengikuti `docs/DESIGN.md`.<br>- Pasang `.tnum-strict` (`font-variant-numeric: tabular-nums`) **hanya** pada angka/persentase murni tanpa koma `,` atau titik dua `:`. |
| **4** | **Realitas Tim (Solo Execution)** | Daftar 5 anggota kelompok mata kuliah `0689` | Implementasi teknis dikerjakan **solo oleh Zidane**; anggota lain tetap dicantumkan proporsional di `/tim` & laporan akademik | - Arsitektur dijaga **sangat ramping (low-ops)**: tanpa microservice terpisah, tanpa Redis/broker tambahan (cukup Postgres + Next.js cache + GitHub Actions cron), sehingga mudah dipelihara 1 engineer. |

---

## 1. Target Arsitektur Monorepo & Batas Modul

Gunakan `pnpm` workspace dengan arah dependensi satu arah (*acyclic dependency graph*):

```text
apps/web  ──▶  packages/ai  ──▶  packages/db
   │                                  ▲
   └──────────────────────────────────┘
packages/scraper ──▶ packages/ai ──▶ packages/db
```

### Struktur Direktori Target

```text
lamarin/
├── .github/workflows/
│   ├── ci.yml                              # typecheck, lint, unit test
│   └── scrape-jobs.yml                     # Cron 19:00 UTC (02:00 WIB) + workflow_dispatch
├── packages/
│   ├── db/
│   │   ├── drizzle.config.ts
│   │   ├── drizzle/                        # Generated + custom SQL migrations (pgvector, RLS, triggers, partial indexes)
│   │   └── src/
│   │       ├── client.ts                   # Pooler-safe Drizzle client (prepare: false untuk Vercel) + Direct client untuk CLI/migrate
│   │       ├── schema/                     # 9 tabel (profiles, jobs, scrape_runs, cv_profiles, job_match_reviews, cover_letters, saved_applications, ai_usage_logs, exhibition_feedback)
│   │       ├── projections/                # Explicit column-selection DTO constants (ZERO SELECT *)
│   │       ├── pagination/                 # Keyset cursor encode/decode helpers (base64url + Zod validation)
│   │       └── repositories/               # Deep modules akses DB (jobs, cv, matches, tracker, scraper, feedback, usage)
│   ├── ai/
│   │   └── src/
│   │       ├── provider/gemini.ts          # Client wrapper: timeout keras, retry/backoff 429/503, structured JSON output
│   │       ├── embedding/                  # gemini-embedding-001 (768-dim), batch embedder, normalized query cache
│   │       ├── cv/                         # PDF text extractor (unpdf), OCR fallback (<120 char), 1-call review prompt + XML sanitizer + Zod schema
│   │       ├── matching/                   # Deterministic 45/35/20 scorer, skill taxonomy/synonyms, deep-review prompt
│   │       ├── search/                     # Deterministic ID/EN NL filter parser (0 Flash LLM) + relaxation planner
│   │       └── cover-letter/               # Smart Template engine (0 LLM, ID/EN, 3 tone, Variasi Kalimat)
│   └── scraper/
│       └── src/
│           ├── types.ts                    # JobScraperAdapter contract
│           ├── polite-http.ts              # Rate-limited fetch (1–2s jitter delay, UA transparan, abort timeout)
│           ├── normalizer/                 # Deterministic cluster, work_mode, salary, skill dictionary, 2-sentence summary
│           ├── adapters/                   # glints, karirhub, techinasia, kalibrr, dealls
│           ├── pipeline.ts                 # Content-hash dedup, batch embedding, snapshot-guarded archive, scrape_runs audit
│           └── cli.ts                      # Entrypoint lokal & GitHub Actions
└── apps/
    └── web/
        └── src/
            ├── app/
            │   ├── (public)/               # /, /jobs, /jobs/[id], /status, /cara-kerja, /partner, /tim, /feedback
            │   ├── (auth)/                 # /login, /forgot-password, /reset-password, /verify-email, /auth/confirm, /auth/callback
            │   ├── (verified)/             # /ai-search, /cv, /cv/share, /tracker
            │   ├── (admin)/                # /admin, /admin/jobs, /admin/scraper, /admin/feedback, ...
            │   └── api/                    # Route Handlers tervalidasi Zod + server-timing
            ├── components/
            │   ├── ui/                     # Primitives + Skeletons (layout-matched)
            │   ├── catalog/                # SearchCapsule, FilterSidebar, ClusterTabs, JobCard, PaginationBar
            │   ├── cv/                     # PdfUploader, ReviewGauge, SectionBreakdown, ShareGateBanner, ShareCardCanvas
            │   ├── copilot/                # MatchProofCard, DeepAdviceCard, CoverLetterDrawer
            │   └── tracker/                # KanbanBoard, ApplicationCard, NoteInspector
            └── lib/
                ├── auth/                   # requireVerifiedUser(), requireAdmin(), safeRedirectPath()
                ├── security/               # originCsrfGuard(), clientIpHash(), verifyHmacSignature(), safeExternalUrl()
                ├── http/                   # Standard API { data, meta } & { error: { code, message, requestId } } envelope
                ├── supabase/               # browser.ts, server.ts, admin.ts
                ├── cache/                  # unstable_cache tags ('jobs-catalog', 'portal-status')
                ├── rate-limit/             # Atomic Postgres rate_limit_buckets + ai_usage_logs quota + advisory/in-flight lock
                └── observability/          # Structured PII-free JSON logger + Server-Timing header helper
```

### Aturan Batas Modul (Non-Negotiable)
1. **Zero DB Access di Komponen UI:** React Server Components dan Route Handlers **hanya** memanggil fungsi di `packages/db/src/repositories/*` — tidak ada raw query Drizzle tersebar di `apps/web/src/app/**`.
2. **Zero Business Logic LLM di Route Handler:** Route handler bertugas tipis: `origin/CSRF check → rate-limit → auth/role guard → Zod validate → panggil service → serialize DTO`.
3. **Strict Server-Only Boundary:** File yang memakai `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `RATE_LIMIT_SALT`, `REVALIDATE_WEBHOOK_SECRET`, atau `GITHUB_DISPATCH_TOKEN` wajib mengimpor `import "server-only"`.

### Architecture Decision Records (ADR Ringkas)
| ADR | Keputusan | Alasan Utama | Trade-Off yang Diterima |
|---|---|---|---|
| **ADR-01** | **Modular Monolith (`pnpm` monorepo) + Next.js App Router** | 1 deployment surface (Vercel) + 1 cron worker (GitHub Actions); cocok untuk solo-builder Rp0 tanpa overhead microservice. | Scaling horizontal terbatas pada serverless concurrency Vercel & koneksi pooler Supabase (dimitigasi via Transaction Pooler `6543`). |
| **ADR-02** | **PostgreSQL Atomic `rate_limit_buckets` (Tanpa Redis)** | Serverless-safe lintas instance/region (tidak seperti in-memory `Map` yang mudah di-bypass) dengan 0 vendor baru & Rp0 biaya. | Menambah ~2–3ms 1 round-trip DB pada endpoint yang dilindungi (sangat aman untuk trafik MVP/pameran). |
| **ADR-03** | **Keyset Cursor Pagination + Cached Single-Pass Facets** | Konsisten O(log N) tanpa `OFFSET` scan dan tanpa `COUNT(*)` total di tiap navigasi halaman. | Tidak menampilkan nomor halaman loncat acak (`Halaman 47`); memakai *Muat Lebih Banyak* / *Berikutnya* yang lebih alami untuk agregator loker. |
| **ADR-04** | **Strict Opsi A LLM + Client-Side Share Card PNG** | Menjaga biaya tetap Rp0 Free-Tier, latensi rendah, dan menghindari cold-start/RAM tinggi Puppeteer di Vercel. | Kualitas render PNG mengikuti font browser klien (dimitigasi dengan `document.fonts.ready` + `Schibsted Grotesk` 2× DPR). |
| **ADR-05** | **Dual DB Client (`6543` Pooler vs `5432` Direct)** | Mencegah kehabisan koneksi Postgres dari Vercel serverless sambil tetap mendukung migrasi DDL & batch scraper. | `SET LOCAL` (seperti `hnsw.iterative_scan`) wajib dibungkus di dalam `db.transaction()` dan `prepare: false`. |

---

## 2. Standar Database, Indexing, Pagination, & Zero N+1

### 2.1 Schema Delta pada `cv_profiles`, `jobs`, & Tabel Operasional (Tambahan dari PRD v1.0)
Tambahkan kolom dan 1 tabel operasional berikut sejak migrasi `M0` agar Share-to-Unlock, PDF dedup caching, vector versioning, dan serverless-safe rate limiting siap tanpa migrasi ulang:

| Tabel | Kolom / Struktur Baru | Tipe | Tujuan |
|---|---|---|---|
| `cv_profiles` | `file_sha256` | `text` *(nullable, indexed)* | Hash SHA-256 biner PDF; memungkinkan **cache hit 0 token LLM** saat user mengunggah PDF identik dengan `target_role` sama. |
| `cv_profiles` | `share_unlocked_at` | `timestamptz` *(nullable)* | Timestamp kapan user menyelesaikan aksi share sosmed untuk membuka detail 3 bagian review, saran kalimat, & 30 loker cocok. |
| `cv_profiles` | `share_channel` | `text CHECK (share_channel IN ('png_download', 'linkedin', 'x', 'copy_text'))` | Audit kanal share untuk analitik pameran & viral loop. |
| `jobs` & `cv_profiles` | `embedding_model` | `text NOT NULL DEFAULT 'gemini-embedding-001:768:v1'` | Versioning model + dimensi + format teks embedding agar ruang vektor berbeda tidak pernah tercampur saat migrasi model / re-embed backfill. |
| `rate_limit_buckets` *(tabel operasional baru, RLS locked — server-only)* | `bucket_key text PK`, `hits integer NOT NULL`, `expires_at timestamptz NOT NULL` (+ index `expires_at`) | Tabel atomic counter | Rate limiting lintas-instance serverless (IP/email/user/global cooldown) tanpa Redis; baris kadaluarsa dibersihkan cron harian. |

*(Catatan: `source_type` di level migrasi SQL awal mempertahankan check constraint historis agar kompatibel dengan database terpasang, sementara aplikasi, API, dan repository secara ketat hanya menerima dan menyimpan `'pdf'` sesuai desain final PDF-only. Pola kompatibilitas serupa berlaku pada migrasi `0004_profile_job_preferences.sql` untuk `profiles.preferred_experience_levels`: check constraint SQL tetap mengizinkan nilai historis `'intern'`, sedangkan UI `/jobs` maupun `/profile?tab=preferensi`, validasi API `PATCH /api/profile`, dan normalizer repository hanya mengekspos/menerima `fresh_grad`, `junior`, `mid`, dan `senior` — opsi `Magang / Intern` ditempatkan khusus di **Tipe Pekerjaan** tanpa duplikasi di **Level Pengalaman**, dan dijembatani di filter katalog `listActiveJobs` serta `computeJobMatchScore` saat `internship` dipadukan dengan `experienceLevels`.)*

### 2.2 Production Indexes & Integrity Constraints (Selain yang Sudah Ada di PRD)

Setiap hot-path query wajib didukung index yang tepat — hindari full table scan dan index bloat oleh lowongan terarsip:

```sql
-- 1. Partial composite index KHUSUS lowongan aktif untuk keyset pagination default
CREATE INDEX idx_jobs_active_keyset
  ON public.jobs (is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

-- 2. Partial index per klaster + filter umum (hanya status = 'active')
CREATE INDEX idx_jobs_active_cluster_filters
  ON public.jobs (category_cluster, employment_type, work_mode, is_featured DESC, last_seen_at DESC, id DESC)
  WHERE status = 'active';

-- 3. Partial HNSW index (hanya vector non-null pada job aktif)
CREATE INDEX idx_jobs_active_embedding_hnsw
  ON public.jobs USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE status = 'active' AND embedding IS NOT NULL;

-- 4. Partial GIN index skill & trigram judul/perusahaan untuk pencarian katalog cepat
CREATE INDEX idx_jobs_active_skills_gin
  ON public.jobs USING gin (required_skills)
  WHERE status = 'active';

CREATE INDEX idx_jobs_active_search_trgm
  ON public.jobs USING gin ((title || ' ' || company_name) gin_trgm_ops)
  WHERE status = 'active';

-- 5. Integrity: maksimal 1 CV aktif per user (anti race condition saat upload cepat)
CREATE UNIQUE INDEX uq_cv_profiles_one_active_per_user
  ON public.cv_profiles (user_id)
  WHERE is_active = true;

-- 6. Fast dedup lookup saat re-upload PDF sama
CREATE INDEX idx_cv_profiles_user_file_hash
  ON public.cv_profiles (user_id, file_sha256)
  WHERE file_sha256 IS NOT NULL;

-- 7. Covering index untuk cek kuota AI O(log N)
CREATE INDEX idx_ai_usage_quota_lookup
  ON public.ai_usage_logs (user_id, action_type, created_at DESC);

-- 8. Tracker & Cover Letter hot paths
CREATE INDEX idx_saved_apps_user_board
  ON public.saved_applications (user_id, status, updated_at DESC);

CREATE INDEX idx_cover_letters_user_job
  ON public.cover_letters (user_id, job_id, created_at DESC);

-- 9. Scrape runs health lookup
CREATE INDEX idx_scrape_runs_portal_latest
  ON public.scrape_runs (source_portal, started_at DESC);
```

### 2.3 Aturan Emas Query: Zero Eager Loading, Zero N+1, Explicit Projection

1. **DILARANG `SELECT *` & DILARANG ORM Eager-Loading (`db.query.*.findMany({ with: ... })`)**
   - Gunakan **Drizzle SQL Query Builder (`db.select({ ... }).from(...)`)** dengan konstanta proyeksi eksplisit di `packages/db/src/projections/`.
   - **Kolom berat yang DILARANG di-select pada endpoint list:**
     - `jobs.embedding` (`vector(768)` → ~3–6 KB teks per baris)
     - `jobs.description_raw` (bisa 5–15 KB per baris)
     - `jobs.requirements_json`
     - `cv_profiles.embedding` & `cv_profiles.raw_text` (hanya diambil pada `/cv/share` panel transparansi atau proses re-scoring)
     - `scrape_runs.logs_json` (hanya diambil bila admin klik detail log run tertentu)
2. **Query Budget Keras per Halaman / Endpoint**

| Halaman / Endpoint | Maks. DB Round-Trip | Pola Query Anti N+1 |
|---|---|---|
| `GET /api/jobs` (Catalog) | **1 query** *(+ 0 query jika facet hit cache)* | Single `SELECT` explicit columns dengan `WHERE status = 'active'` + keyset cursor + `LIMIT pageSize + 1`. Jika user verified & punya CV aktif unlocked, lakukan **1 `LEFT JOIN job_match_reviews`** pada `(cv_profile_id = $activeCvId AND job_id = jobs.id)` — zero per-card lookup! |
| Facet Counts (`/`, `/jobs`) | **1 query** *(di-cache 5 menit)* | Single-pass `COUNT(*) FILTER (WHERE ...)` per cluster, `employment_type`, `work_mode`, dan `source_portal` dalam 1 CTE/UNION ALL; di-cache via `unstable_cache` dengan tag `jobs-catalog` (di-invalidate hanya saat scraper finish atau admin edit job). |
| `GET /api/jobs/[id]` | **1–2 query** *(paralel via `Promise.all`)* | Query 1: detail job (eksplisit tanpa `embedding`). Query 2 *(hanya jika verified user)*: `LEFT JOIN` active CV match review + status `saved_applications` + latest `cover_letters` dalam 1 query gabungan. |
| `POST /api/search/ai` | **2 query** *(quota check + hybrid vector search)* | Quota check `COUNT(*)` di `ai_usage_logs` (pakai index #7), lalu 1 query hybrid SQL filter + `embedding <=> $queryVec` `LIMIT 30` (dengan fallback relaxation maks 2 tahap bila `0` baris). |
| `GET /api/matches` | **2 query** *(1 fetch active CV embedding/skills + 1 HNSW top-60 + batch upsert)* | Stage 1: 1 query HNSW `ORDER BY embedding <=> $cvVec LIMIT 60` (`SET LOCAL hnsw.ef_search = 80`) hanya mengambil kolom scoring + card. Stage 2: hitung `45/35/20` di memori Node.js (<2ms). Cache batch via **1 multi-row `INSERT INTO job_match_reviews ... ON CONFLICT (cv_profile_id, job_id) DO UPDATE`** (bukan loop per job!). |
| `GET /api/applications` (`/tracker`) | **1 query** | 1 query `saved_applications` `INNER JOIN jobs` (card columns only) `LEFT JOIN job_match_reviews` (berdasarkan `activeCvId`) + scalar subquery `EXISTS (SELECT 1 FROM cover_letters cl WHERE cl.user_id = sa.user_id AND cl.job_id = sa.job_id) AS has_cover_letter`. KPI 4 kartu dihitung via CTE/window atau agregasi in-memory dari hasil aktif. |
| `GET /api/status` & `GET /api/admin/scraper` | **2 query paralel** (`Promise.all`) | CTE `DISTINCT ON (source_portal)` untuk status sync terakhir + `GROUP BY source_portal` untuk active job count; query cursor-paginated `scrape_runs`. (Rekap & moderasi `exhibition_feedback` dilayani terpisah via `GET /api/admin/feedback`.) |
| `GET /api/admin/feedback?format=csv` | **Chunked stream** (`LIMIT 500` per batch) | Stream `ReadableStream` pakai cursor `(created_at, id)` agar RAM tetap datar + sanitasi CSV formula injection (`=`, `+`, `-`, `@`). |

### 2.4 Strategi Pagination Industri (Tanpa `OFFSET` Lambat & Tanpa `COUNT(*)` Boros)

| Konteks | Jenis Pagination | Detail Implementasi |
|---|---|---|
| **Catalog Lowongan (`/`, `/jobs`, `GET /api/jobs`)** | **Keyset / Cursor Pagination** (`pageSize = 20`, maks `40`) | - Default sort (`featured_recent`): tuple cursor `(is_featured, last_seen_at, id)` di-encode ke opaque `base64url` JSON tervalidasi Zod.<br>- Query mengambil `LIMIT pageSize + 1` untuk menentukan `hasNextPage` dan `nextCursor` **tanpa menjalankan `COUNT(*)` total baris** di setiap perpindahan halaman.<br>- Sort `salary_desc`: tuple `(COALESCE(salary_max, salary_min, 0), last_seen_at, id)`.<br>- Sort `match_desc` (user dengan CV unlocked): skor di-rank dari Top-60 HNSW lalu di-slice stabil berdasarkan `(overall_score DESC, job_id DESC)`. |
| **Riwayat `scrape_runs` & Kurasi Job Admin** | **Keyset / Cursor Pagination** (`pageSize = 20`) | Tuple `(started_at, id)` untuk `scrape_runs` dan `(last_seen_at, id)` untuk daftar kurasi lowongan. |
| **Tracker Kanban (`/tracker`)** | **Grouped Cap + Per-Column Load More** | Default fetch hingga 60 kartu terbaru milik user (cukup untuk 99% mahasiswa), dengan tombol `"Muat lebih banyak"` berbasis cursor `(updated_at, id)` jika total melebihi batas. |
| **AI Search & CV Matches** | **Bounded Top-K (`K = 30`)** | Pencarian vektor HNSW secara alamiah berbasis Top-K; tidak butuh deep pagination ke halaman 50. Tampilkan maks 30 hasil paling relevan dengan filter klien/server yang presisi. |

### 2.5 Connection Pooling (Vercel Serverless × Supabase)
- **`DATABASE_URL` (Runtime Web):** Gunakan Supabase **Transaction Pooler (port `6543`, `?pgbouncer=true`)** dengan driver `postgres` (`prepare: false`, `max: 1` di lingkungan serverless, `idle_timeout: 20`, `connect_timeout: 10`) agar tidak menabrak limit koneksi Supabase Free Tier.
- **`DIRECT_URL` (Migrasi & Scraper CLI):** Gunakan koneksi direct/session (port `5432`) khusus untuk `drizzle-kit migrate` dan `packages/scraper` di GitHub Actions.
- **Query Timeout Guard:** Set `statement_timeout = '8000ms'` pada sesi runtime web agar satu query bermasalah tidak pernah menggantung serverless function.

### 2.6 Standar Vector Engineering (`pgvector` + `gemini-embedding-001`)

Bagian ini mengunci praktik produksi *vector search* agar hasil AI Search dan CV Matching akurat, cepat, dan terhindar dari jebakan umum `pgvector` + Gemini MRL:

1. **Matryoshka `outputDimensionality: 768` + L2 Normalization Wajib:**
   - `gemini-embedding-001` secara native menghasilkan `3072` dimensi; saat dipangkas ke `outputDimensionality: 768` (MRL), hasil dari API **tidak otomatis unit-normalized**.
   - Setiap vektor keluar dari `ai.models.embedContent()` **wajib** melalui pipeline validasi & normalisasi di `packages/ai/src/embedding/normalize.ts` sebelum disimpan/dipakai query:
     - Verifikasi `values.length === 768`.
     - Verifikasi seluruh elemen `Number.isFinite(v)` dan norma L2 `norm = Math.sqrt(sum(v * v)) > 0` (tolak zero-vector karena menghasilkan `NaN` pada `vector_cosine_ops`!).
     - L2-normalize: `v_norm[i] = v[i] / norm` sehingga `||v||_2 = 1.0`.
   - Batching di `@google/genai`: kirim array `contents: string[]` (chunk `25–50` dokumen per request) ke `ai.models.embedContent({ model: 'gemini-embedding-001', contents, config: { outputDimensionality: 768, taskType } })`.
2. **Asymmetric `taskType` yang Konsisten (Satu Ruang Vektor):**
   - **`jobs.embedding`:** `taskType: "RETRIEVAL_DOCUMENT"` (korpus lowongan yang dicari).
   - **AI Natural Language Search (`POST /api/search/ai`):** `taskType: "RETRIEVAL_QUERY"`.
   - **`cv_profiles.embedding`:** `taskType: "RETRIEVAL_QUERY"` — karena CV bertindak sebagai *query* yang me-retrieve korpus dokumen `jobs` (`RETRIEVAL_DOCUMENT`). **Dilarang** mencampur `SEMANTIC_SIMILARITY` di satu sisi dengan `RETRIEVAL_DOCUMENT` di sisi lain.
3. **Canonical Structured Semantic Text (Bebas Noise & Bebas PII):**
   - Jangan pernah meng-embed `description_raw` atau `raw_text` mentah! Boilerplate HR (*"BPJS, parkir gratis, PT X berdiri sejak..."*) maupun PII CV (*nama, email, HP, alamat*) merusak kemiripan kosinus.
   - **Format `buildJobEmbeddingText(job)`** *(cap ~1.800 karakter)*:
     ```text
     Role: {title}
     Cluster: {category_cluster} | Level: {experience_level} | Type: {employment_type} | Mode: {work_mode}
     Location: {city ?? 'Indonesia'}
     Required Skills: {required_skills.join(', ')}
     Preferred Skills: {preferred_skills.join(', ')}
     Summary: {summary_short}
     Key Qualifications: {cleaned_qualifications_excerpt}
     ```
   - **Format `buildCvEmbeddingText(parsedJson, targetRole)`** *(dibangun dari `parsed_json`, 0 PII, cap ~1.800 karakter)*:
     ```text
     Target Role: {target_role}
     Experience: {yoe_band} | Industry: {primary_industry}
     Skills: {normalized_skills.join(', ')}
     Work & Projects: {role + core stack + compact impact bullets}
     Education: {degree + major}
     ```
   - Saat user mengedit profil lewat `PATCH /api/cv/[id]` (mis. menambah skill `"Docker"` atau mengganti `target_role`), cukup re-embed dari `parsed_json` baru (**1 call embedding, 0 Flash LLM**), lalu hapus cache `job_match_reviews` milik `cv_profile_id` tersebut agar skor langsung terbarukan.
4. **Anti Over-Filtering HNSW (`pgvector >= 0.8.0` Iterative Index Scans + Transaksi Pooler-Safe):**
   - HNSW melakukan *post-filtering*: jika query punya filter `WHERE` ketat (`work_mode`, `city`, `employment_type`), scan default `ef_search = 40` bisa mengembalikan terlalu sedikit baris.
   - Pada `pgvector >= 0.8.0` (verifikasi via `SELECT extversion FROM pg_extension WHERE extname = 'vector'` di `M0`), jalankan query vector search **di dalam `db.transaction()`** dengan `SET LOCAL` (WAJIB `SET LOCAL` di dalam transaksi agar tidak bocor di Supabase Transaction Pooler `port 6543`!):
     ```sql
     BEGIN;
     SET LOCAL hnsw.iterative_scan = relaxed_order;
     SET LOCAL hnsw.max_scan_tuples = 20000;
     SET LOCAL hnsw.ef_search = 100;

     WITH relaxed_results AS MATERIALIZED (
       SELECT id, title, company_name, /* ...JOB_CARD_COLUMNS... */,
              (embedding <=> $1::vector(768)) AS distance
       FROM public.jobs
       WHERE status = 'active'
         AND embedding IS NOT NULL
         AND embedding_model = 'gemini-embedding-001:768:v1'
         /* + filter SQL opsional: category_cluster, work_mode, employment_type, city */
       ORDER BY distance ASC
       LIMIT 60
     )
     SELECT *, (1 - distance) AS cosine_similarity
     FROM relaxed_results
     ORDER BY distance + 0 ASC; -- "+ 0" menjaga exact re-sort pada Postgres 17+
     COMMIT;
     ```
   - **Aturan Predikat Partial Index:** Karena `idx_jobs_active_embedding_hnsw` memakai `WHERE status = 'active' AND embedding IS NOT NULL`, **setiap** query HNSW wajib menyertakan kedua predikat tersebut secara eksplisit agar PostgreSQL planner memilih partial HNSW index.
   - *(Fallback bila Supabase proyek lama masih di `pgvector < 0.8.0`: deteksi versi sekali saat startup/healthcheck, skip `SET LOCAL hnsw.iterative_scan`, naikkan `SET LOCAL hnsw.ef_search = 200`, atau gunakan exact filtered scan untuk subset `< 500` baris.)*
5. **Cosine Distance vs Similarity, Kalibrasi Empiris, & Hybrid Fusion:**
   - Operator `<=>` mengembalikan **cosine distance** (`0` = identik, `2` = berlawanan); selalu konversi `cosine_similarity = 1 - distance` sebelum masuk rumus `S_semantic`.
   - Jadikan `COSINE_FLOOR` & `COSINE_CEILING` konstanta terpusat di `packages/ai/src/matching/constants.ts`, lalu validasi dengan **calibration test set** (10 pasangan CV–Job jelas cocok vs 10 tidak cocok) di M1/M4 agar rentang `0–100%` terasa realistis untuk mahasiswa.
   - Untuk **AI Search (`POST /api/search/ai`)**, jangan bergantung pada pure vector semata: gabungkan `hybrid_rank = 0.70 * cosine_similarity + 0.20 * skill_overlap_ratio + 0.10 * title_trgm_similarity` agar akronim teknis (`Golang`, `SQL`, `UI/UX`, `Next.js`) tidak kalah oleh kemiripan semantik umum.
6. **Drizzle Type Safety, Versioning, & Re-Embed CLI:**
   - Gunakan `cosineDistance(jobs.embedding, vec)` atau bound parameter `$1::vector(768)` (dilarang interpolasi string SQL mentah).
   - Simpan `embedding_model` di `jobs`, `cv_profiles`, serta jadikan bagian dari key cache query AI Search; sediakan perintah `pnpm scraper:reembed` untuk backfill aman bila versi format teks atau model embedding berubah.

---

## 3. Strategi UX, Perceived Performance, & Skeleton Loading

### 3.1 Streaming SSR + Granular `<Suspense>` (Zero Waterfall)
- Jangan menunggu semua query selesai sebelum mengirim byte pertama HTML:
  - **Shell Instan:** `Masthead`, Hero Copy, `SearchCapsule`, dan frame sidebar dirender langsung tanpa memblokir data dinamis.
  - **Streaming Island:** Bungkus setiap blok data independen dengan `<Suspense fallback={<...Skeleton />}>`:
    - `/` & `/jobs`: `<ClusterTabsSkeleton />`, `<FacetSidebarSkeleton />`, `<JobCardGridSkeleton count={6} />`, dan `<HeroCvSummarySkeleton />` (khusus user login).
    - `/jobs/[id]`: `<JobDetailBodySkeleton />` (kiri) + `<JobCopilotPanelSkeleton />` (kanan — Match Proof Card, Saran Taktis, Cover Letter Drawer) terpisah sehingga info lowongan tampil instan walau kalkulasi match masih berjalan.
    - `/cv`: `<CvOverviewSkeleton />` + `<CvSectionCardsSkeleton />`.
    - `/tracker`: `<TrackerKpiSkeleton />` + `<KanbanBoardSkeleton columns={5} />`.
    - `/status` & `/admin/scraper`: `<PortalHealthGridSkeleton />` + `<ScrapeRunsTableSkeleton />`.
- Setiap segmen route wajib menyediakan **`loading.tsx`**, **`error.tsx`** (dengan tombol *Coba Lagi* dan link aman kembali ke `/jobs`), dan **`not-found.tsx`**.

### 3.2 Layout-Matched Skeletons (Target `CLS < 0.05`)
- **Exact Geometry:** Skeleton kartu loker wajib meniru persis **5-line card budget** `MonogramJobCard` (`42px` avatar square, badge bar, 1-line title `h-5`, meta row `h-4`, 2 chip pills `h-6`, footer 2 buttons `h-9`, padding & border radius `12px` identik).
- **Motion Etiquette:** Pakai subtle shimmer/pulse neutral (`#EEF2F6` → `#E2E8F0`), dan patuhi `@media (prefers-reduced-motion: reduce)` (matikan animasi gerak, sisakan surface statis bersih).
- **Anti-Flash Minimum & Filter Transition:**
  - Saat user mengubah filter/tab klaster di `/jobs`, gunakan URL `searchParams` + React `useTransition`: pertahankan kartu lama dengan `opacity-60` + thin top progress bar selama transisi `< 400ms`, baru tampilkan full skeleton jika belum ada data sebelumnya. Ini menghilangkan efek *blank flicker* yang melelahkan mata!

### 3.3 Interaksi UX Kritis Lainnya
1. **Debounced Search (`300ms`) + `AbortController`:** Input pencarian katalog membatalkan request lama otomatis sehingga respon lambat tidak menimpa hasil ketikan terbaru.
2. **Optimistic UI + Automatic Rollback:**
   - `/tracker`: memindahkan kartu antar tahap Kanban (`Disimpan → Dilamar → Wawancara → Penawaran → Ditolak`) dan menekan *"Simpan ke Tracker"* langsung memperbarui UI secara instan; jika `PATCH /api/applications/[id]` gagal, rollback state dan tampilkan toast error Bahasa Indonesia.
   - Catatan pribadi di `/tracker`: debounced autosave (`600ms`) dengan indikator halus `"Menyimpan..."` → `"Tersimpan"`.
   - `/admin/jobs`: toggle `Unggulan ★` dan `Aktif/Diarsipkan` memakai optimistic state + rollback.
3. **Multi-Phase Progress untuk AI CV Review (`D14`/`M11`) & Safe Failure (`D15`/`M12`):**
   - Karena ekstraksi PDF + 1-call `gemini-2.5-flash` + embedding memakan `3–8 detik`, tampilkan progres 3 tahap yang jujur (*1. Membaca teks dari PDF → 2. Menilai 4 bagian CV & menyusun saran → 3. Mencocokkan dengan lowongan aktif*).
   - Jika gagal (PDF terenkripsi, scan terlalu buram, atau kuota AI padat), tampilkan state gagal yang actionable (*Unggah ulang PDF lain*, *Coba lagi*, atau *Lanjut jelajahi katalog lowongan*).
4. **Client-Side Privacy-First Share Card Export (`/cv/share`):**
   - Render kartu skor rasio `1:1` (Feed LinkedIn/X) dan `9:16` (Story IG/TikTok) langsung di browser via Canvas/SVG-to-PNG (tanpa Puppeteer/Playwright server-side yang boros memori & cold start di Vercel).
   - Toggle `Privasi: Sembunyikan Nama & Kontak` default **ON**; saat user klik `Unduh PNG`, `LinkedIn`, `X / Twitter`, atau `Salin Teks`, panggil `POST /api/cv/[id]/unlock-share` dan langsung buka 3 bagian review terkunci + 30 rekomendasi loker tanpa reload penuh.
5. **Dual-Mode Mobile Experience (`390px`):**
   - Filter sidebar menjadi slide-over bottom/side drawer (`M2`), Kanban `/tracker` berubah menjadi segmented status tabs + vertical list agar nyaman satu tangan (`M5`), semua touch target minimal `44×44px`.

---

## 4. Strategi Efisiensi & Keandalan LLM (Strict Opsi A — Rp0 Free-Tier)

### 4.1 Peta Disiplin Model & Anggaran Token

| Fitur | Model AI | Batas Kuota / Pemicu | Strategi Hemat Token & Latensi |
|---|---|---|---|
| **Katalog Guest & Filter SQL** (`/`, `/jobs`, `/jobs/[id]`) | **0 LLM** | Unlimited | Murni PostgreSQL + cached facets (`< 120ms`). |
| **Scraper Ingestion** (`packages/scraper`) | **0 Flash LLM**; hanya `gemini-embedding-001` (`768-dim`) | 1×/hari cron 02:00 WIB | Normalizer deterministik (kamus skill + regex salary + 2-kalimat ringkasan). **Hanya embed job yang `content_hash`-nya baru/berubah**, dikirim dalam **batch 25–50 dokumen**. |
| **AI Natural Language Search** (`POST /api/search/ai`) | **0 Flash LLM**; hanya `gemini-embedding-001` (`768-dim`) | `30 req/jam` per verified user | Parser filter deterministik `< 5ms` (`role`, `skills`, `city`, `work_mode`, `employment_type`, `cluster`) + **cache embedding query** (TTL 15 menit pada `semantic_query` ternormalisasi). |
| **CV-to-Job Matching (`45/35/20`)** (`GET /api/matches`) | **0 LLM** (pakai vector yang sudah ada) | Unlimited setelah CV dianalisis | Stage 1 HNSW `pgvector` Top-60 + Stage 2 rumus deterministik `45/35/20` + cache batch di `job_match_reviews`. |
| **Cover Letter** (`POST /api/cover-letters/generate`) | **0 LLM** | Unlimited | Mesin Smart Template deterministik (`ID`/`EN`, 3 tone + `Variasi Kalimat` rotasi frasa, `< 20ms`). |
| **AI CV Review + Ekstraksi Profil** (`POST /api/cv/analyze`) | **`gemini-2.5-flash`** (1-call) + `gemini-embedding-001` | `10 req/hari` per verified user | 1. Ekstrak PDF lokal via `unpdf` (0 token); multimodal Flash **hanya fallback** jika teks `< 120` karakter (PDF scan Canva).<br>2. **SHA-256 PDF cache hit** → 0 token jika PDF + `target_role` identik.<br>3. Trim & cap input ke `12.000` karakter + `responseMimeType: "application/json"` + `maxOutputTokens: 2048` + `temperature: 0.2`. |
| **Saran Taktis AI (Deep Match)** (`POST /api/matches/[jobId]/deep-review`) | **`gemini-2.5-flash`** (on-demand) | `5 req/hari` per verified user | 1. Cek `job_match_reviews.deep_advice_json` terlebih dahulu (**permanent cache per `(cv_profile_id, job_id)`** — klik ulang = 0 token!).<br>2. Kirim hanya `parsed_json` ringkas (bukan `raw_text` CV penuh!) + `summary_short`/`required_skills`/`missing_skills` (hemat ~70% input token!) + `maxOutputTokens: 900`. |

### 4.2 Keandalan, Keamanan Prompt, & Rate-Limiting
1. **Structured Output + Zod + 1x Repair Retry:**
   - Seluruh output `gemini-2.5-flash` didefinisikan dengan JSON Schema (`responseSchema`) + divalidasi ulang di server menggunakan **Zod**. Jika gagal parse, lakukan maksimal 1 kali retry dengan prompt ketat; jika tetap gagal, kembalikan error terkontrol `502 AI_OUTPUT_INVALID` **tanpa memotong kuota user**.
2. **Hard Timeout & Exponential Backoff:**
   - `AbortSignal.timeout`: `6_000ms` untuk embedding, `12_000ms` untuk Deep Advice, `18_000ms` untuk CV Review (+ `25_000ms` jika OCR PDF scan).
   - Retry dengan exponential backoff + jitter (`500ms → 1500ms`, maks 2 retry) **hanya** untuk `429` dan `503`.
3. **Anti Double-Spend Kuota (In-Flight Guard + Quota-On-Success):**
   - Cek kuota dari `ai_usage_logs` memakai index `(user_id, action_type, created_at DESC)` sebelum memanggil Gemini.
   - Insert `ai_usage_logs` hanya setelah hasil AI valid (atau pakai status `pending` yang otomatis dibersihkan/diabaikan jika gagal) sehingga user tidak dirugikan saat API upstream error.
   - Tolak request duplikat paralel dari user yang sama (button disabled di FE + short-lived in-flight guard di server / idempotent hash check).
4. **Prompt Injection Hardening:**
   - Bungkus seluruh input tak tepercaya dengan delimiter XML: `<candidate_cv>...</candidate_cv>` dan `<job_posting>...</job_posting>`, escape tag penutup yang disisipkan (`</candidate_cv>`), beri system instruction tegas untuk mengabaikan perintah di dalam teks dokumen, dan sanitasi output string (tanpa `dangerouslySetInnerHTML`).
5. **No-PII Logging:**
   - Log server hanya mencatat `request_id`, `user_id` (UUID), `action_type`, `latency_ms`, `tokens_in`, `tokens_out`, `cache_hit`, dan `status`. Dilarang mencetak `raw_text` CV, email, atau nomor HP ke stdout/log.

---

## 5. Security Architecture, Threat Model, & Multi-Layer Rate Limiting

### 5.1 Threat Model (Attack Surface × Mitigation Matrix)

| ID | Ancaman / Vektor Serangan | Dampak | Mitigasi Arsitektur Wajib |
|---|---|---|---|
| **T-01** | **AI Token Drain / Quota Bypass** (spam LLM/embedding, multi-click race, akun unverified) | Habisnya kuota Rp0 Free-Tier Gemini | Wajib `requireVerifiedUser()`, multi-layer rate limit (`rate_limit_buckets` + `ai_usage_logs`), per-user in-flight lock (`409`), SHA-256 & permanent DB caching. |
| **T-02** | **Broken Access Control / IDOR / Privilege Escalation** (akses data user lain, ubah `profiles.role` jadi `'admin'`, bypass verifikasi email) | Kebocoran CV pribadi & pengambilalihan panel admin | `getUser()` server-side (bukan `getSession()`), klausa `AND user_id = $authUserId` di semua query, `FORCE RLS`, trigger DB pengunci kolom `role` & `email_verified_at`. |
| **T-03** | **Client-Side Share Gate Bypass** (intip payload API via DevTools sebelum share) | Hilangnya viral loop pertumbuhan user | **Server-side DTO projection**: 3 bagian review terkunci, `rewrite_suggestions`, & 30 matches tidak dikirim sampai `share_unlocked_at IS NOT NULL`. |
| **T-04** | **Malicious PDF / Storage Abuse / Path Traversal** (HTML/JS menyamar `.pdf`, PDF decompression bomb, `../other-uid/cv.pdf`, orphan upload flood) | XSS, DoS CPU/RAM, kebocoran file CV user lain | Server-generated path `${uid}/${uuid}.pdf`, validasi prefix + anti `..`, cek magic bytes `%PDF-`, ukuran `≤ 5 MB`, batas `≤ 15` halaman, private bucket + signed URL `≤ 5 menit`, cron hapus orphan files. |
| **T-05** | **Prompt Injection & Stored XSS** (payload jahat dalam PDF CV atau HTML lowongan hasil scrape) | Manipulasi skor AI atau eksekusi JS di browser user | Delimiter XML `<candidate_cv>`/`<job_posting>` + escape closing tag, Zod strict output validation, 0 `dangerouslySetInnerHTML`, validasi skema `https://` pada semua `source_url`/`company_logo_url`. |
| **T-06** | **SSRF, Open Redirect, & CSRF** (`?next=//evil.com`, scraper diredirect ke `169.254.169.254`, POST lintas-origin) | Phishing, ekspos metadata cloud, mutasi tanpa izin user | `safeRedirectPath()`, domain allowlist + blokir private IP di `polite-http.ts`, validasi header `Origin`/`Referer` pada mutating API routes. |
| **T-07** | **Secret Leakage & Info Disclosure** (`NEXT_PUBLIC_` salah pasang, stack trace SQL di HTTP 500, PII di log) | Kompromi penuh Supabase/Gemini/GitHub | `import "server-only"`, CI `gitleaks` + grep audit `NEXT_PUBLIC_`, error envelope generik di produksi, PII-free structured logger. |
| **T-08** | **Webhook / Internal Endpoint Spoofing** (pihak luar memanggil cache revalidation) | Cache thrashing / DoS | HMAC-SHA256 signature (`crypto.timingSafeEqual`) + timestamp replay window `±5 menit` pada `POST /api/internal/revalidate`. |

### 5.2 Defense-in-Depth: AuthN, AuthZ, RLS, & Storage Hardening

1. **5 Lapis Otorisasi:**
   - **Lapis 1 — `proxy.ts` (Session Refresh & UX Redirect):** Menyegarkan cookie sesi Supabase (`HttpOnly`, `Secure` prod, `SameSite=Lax`). **Tidak pernah** dijadikan satu-satunya gerbang keamanan (anti bypass middleware).
   - **Lapis 2 — Server Auth Guards (`apps/web/src/lib/auth/`):**
     - `requireVerifiedUser()` **wajib** memanggil `supabase.auth.getUser()` (verifikasi token ke Auth server, **dilarang** hanya `getSession()`), mengembalikan `401 UNAUTHENTICATED` bila tidak ada sesi, dan `403 EMAIL_NOT_VERIFIED` bila `email_confirmed_at` kosong.
     - `requireAdmin()` memanggil `requireVerifiedUser()` lalu membaca `profiles.role` langsung dari PostgreSQL (bukan dari `user_metadata` JWT yang dapat diubah klien!).
   - **Lapis 3 — Strict Ownership (Anti-IDOR):**
     - Setiap operasi `GET/PATCH/DELETE` entitas privat wajib memfilter `WHERE id = $id AND user_id = $authUser.id` — `user_id` selalu dari sesi server, **dilarang** diterima dari `req.body` atau query param. Kembalikan `404 NOT_FOUND` seragam bila tidak cocok agar tidak membocorkan eksistensi ID user lain.
   - **Lapis 4 — PostgreSQL RLS + Column Lock Anti Privilege-Escalation:**
     - Aktifkan `ENABLE ROW LEVEL SECURITY` pada seluruh 9 tabel utama + tabel operasional `rate_limit_buckets` (khusus `rate_limit_buckets`: 0 policy untuk `anon`/`authenticated` sehingga hanya bisa diakses server-side!).
     - Fungsi `public.is_verified_user()` wajib didefinisikan `SECURITY DEFINER SET search_path = public, auth` (kebal *search_path hijacking*).
     - **Pengunci Kolom Sensitif `profiles`:** Pasang trigger `BEFORE UPDATE ON public.profiles` yang menolak perubahan kolom `role` dan `email_verified_at` oleh role non-service (`current_setting('request.jwt.claim.role', true) = 'authenticated'`), sehingga user mustahil mempromosikan dirinya menjadi `'admin'` atau memalsukan status verifikasi email via PostgREST/Supabase client!
     - **Disiplin `SUPABASE_SERVICE_ROLE_KEY`:** Hanya boleh dipakai di `packages/scraper`, handler admin pasca `requireAdmin()`, `rate_limit_buckets`, dan `POST /api/feedback` — tidak boleh dipakai untuk membypass RLS pada endpoint user biasa.
   - **Lapis 5 — Private Storage `cv-files` & PDF Validation:**
     - `POST /api/cv/upload-url` menghasilkan path server-side `${user.id}/${crypto.randomUUID()}.pdf` (client tidak bisa memilih path sendiri).
     - `POST /api/cv/analyze` memverifikasi path diawali `${user.id}/` tanpa `..`, mengunduh buffer file, memeriksa ukuran `<= 5_242_880` bytes, memverifikasi magic bytes `%PDF-`, membatasi jumlah halaman `<= 15`, dan menolak PDF terenkripsi dengan pesan ramah mahasiswa.
     - Signed URL preview (jika dibuka user sendiri) berumur maksimal `300` detik (`5 menit`).

### 5.3 Multi-Layer Rate Limiting & Anti-Abuse (Serverless-Safe Tanpa Redis)

Karena Vercel menjalankan fungsi serverless multi-instance, rate limiter in-memory (`Map`) tidak valid di produksi. LamarIn memakai **PostgreSQL Atomic Bucket (`rate_limit_buckets`)** (1 query `< 3ms`, kebal race condition):

```sql
INSERT INTO public.rate_limit_buckets (bucket_key, hits, expires_at)
VALUES ($1, 1, $2)
ON CONFLICT (bucket_key) DO UPDATE
  SET hits = CASE
        WHEN public.rate_limit_buckets.expires_at <= now() THEN 1
        ELSE public.rate_limit_buckets.hits + 1
      END,
      expires_at = CASE
        WHEN public.rate_limit_buckets.expires_at <= now() THEN EXCLUDED.expires_at
        ELSE public.rate_limit_buckets.expires_at
      END
RETURNING hits, expires_at;
```

- **Ekstraksi & Privasi Client IP:** Di Vercel, ambil IP dari `x-real-ip` (fallback: IP tepercaya yang disuntik edge di `x-forwarded-for`, bukan header pertama yang dapat di-spoof klien), lalu hash `SHA-256(ip + RATE_LIMIT_SALT)` sehingga tidak ada IP mentah yang disimpan di database.
- **Standar Header Respons Rate Limit:** Sertakan `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, dan `Retry-After` (detik) pada setiap `429 RATE_LIMITED`.
- **In-Flight Concurrency Guard (`POST /api/cv/analyze`):** Gunakan atomic lock key `inflight:cv:${userId}` di `rate_limit_buckets` (TTL `45s`, dilepas di blok `finally`) agar double-click / request paralel dari user yang sama langsung ditolak dengan `409 ANALYSIS_IN_PROGRESS` sebelum menyentuh Gemini.

#### Matriks Batas Rate Limit Lengkap per Surface

| Surface / Endpoint | Dimensi Key | Batas | Window | Catatan |
|---|---|---|---|---|
| `GET /api/jobs`, `/api/jobs/facets`, `/api/jobs/[id]`, `/api/status` | IP hash | `120 req` | `1 menit` | Cegah scraping balik agresif & DB exhaustion |
| Auth (`POST /api/auth/resend-verification`, login/reset endpoints) | Email hash + IP hash | `1 req / 60s` per email; `10 req / 15 menit` per IP | Fixed | Anti email bombing & brute force |
| `POST /api/feedback` | IP hash + honeypot field tersembunyi | `3 req` | `1 jam` | Anti spam form masukan publik |
| `POST /api/search/ai` | `user_id` (`ai_usage_logs`) + burst guard | `30 req / jam` (`maks 6 / menit`) | Rolling 1 jam | Lindungi kuota embedding |
| `POST /api/cv/upload-url` | `user_id` | `20 req` | `1 jam` | Anti orphan-file flooding di bucket `cv-files` |
| `POST /api/cv/analyze` | `user_id` (`ai_usage_logs`) + in-flight lock | `10 req / hari` (`1 concurrent`) | Rolling 24 jam | SHA-256 cache hit & error upstream **tidak** memotong kuota |
| `POST /api/matches/[jobId]/deep-review` | `user_id` (`ai_usage_logs`) | `5 req / hari` | Rolling 24 jam | Permanent cache hit **tidak** memotong kuota |
| Mutasi user (`/api/cv/[id]*`, `/api/applications*`, `/api/cover-letters/generate`) | `user_id` | `60 req` | `1 menit` | Anti write-flooding |
| `POST /api/admin/scraper/trigger` | Global cooldown key | `1 trigger` | `5 menit` | Anti flood GitHub Actions `workflow_dispatch` |
| `POST /api/internal/revalidate` | HMAC-SHA256 (`timingSafeEqual`) + replay window `±5m` | `10 req` | `1 menit` | Khusus callback GitHub Actions pasca scrape |

### 5.4 HTTP Security Headers, CSP, CSRF, SSRF, URL Hygiene, & Error Envelope

1. **Global Security Headers (`apps/web/next.config.ts`):**
   - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: DENY`
   - `Referrer-Policy: strict-origin-when-cross-origin`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
   - `Content-Security-Policy`: `default-src 'self'; img-src 'self' data: blob: https:; font-src 'self' https://fonts.gstatic.com; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' https://*.supabase.co; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests` *(perketat `script-src` dengan nonce jika tidak ada inline script di prod)*.
2. **CSRF Same-Origin Verification:**
   - Helper `assertSameOrigin(req)` wajib berjalan di semua mutating Route Handlers (`POST`/`PATCH`/`DELETE`) yang memakai cookie auth: bandingkan header `Origin` (atau origin dari `Referer`) terhadap `NEXT_PUBLIC_APP_URL`; tolak mismatch dengan `403 INVALID_ORIGIN`.
   - Tidak ada wildcard CORS (`*`) pada endpoint ber-credential.
3. **URL Hygiene, Open Redirect, & SSRF Guard:**
   - `safeExternalUrl(url)`: hanya izinkan protokol `https:` atau `http:`; tolak `javascript:`, `data:`, `vbscript:` baik saat ingest scraper maupun sebelum render `<a href>` di UI.
   - `safeRedirectPath(next)`: wajib diawali satu `/`, menolak `//`, `/\`, karakter kontrol, atau URL absolut; fallback aman ke `/cv`.
   - `polite-http.ts` (`packages/scraper`): enforce domain allowlist 8 portal resmi, tolak resolusi DNS/IP ke private/loopback/link-local (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, `::1`, `fc00::/7`), maks `3` redirect hop.
4. **Standard API Response & Safe Error Envelope (`apps/web/src/lib/http/`):**
   - Sukses: `{ data: T, meta?: { nextCursor?, hasNextPage?, remainingQuota? } }`.
   - Gagal: `{ error: { code: ErrorCode, message: string, requestId: string, details?: ZodFlattenedErrors } }` dengan kode standar (`UNAUTHENTICATED`, `EMAIL_NOT_VERIFIED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `RATE_LIMITED`, `ANALYSIS_IN_PROGRESS`, `SHARE_LOCKED`, `AI_UNAVAILABLE`, `INTERNAL_ERROR`).
   - Produksi **dilarang** menampilkan stack trace, SQL query, nama kolom DB, atau raw error dari driver/SDK.
   - **Body Size & Input Caps:** Zod `.strict()` + cap panjang eksplisit (`query ≤ 300`, `target_role ≤ 120`, `notes ≤ 2000`, `feedback_comment ≤ 1000`) + tolak payload JSON `> 64 KB` pada endpoint teks biasa.

### 5.5 Cache Invalidation, Secret Governance, Data Lifecycle, & CI Security Gates

- **Peta Invalidation Cache:**
  - Scraper selesai → panggil `POST /api/internal/revalidate` (HMAC-signed) → `revalidateTag('jobs-catalog')` & `revalidateTag('portal-status')`.
  - Admin mengubah `is_featured`/`status` via `PATCH /api/admin/jobs/[id]` → langsung `revalidateTag('jobs-catalog')`.
  - User mengedit CV via `PATCH /api/cv/[id]` → re-embed `parsed_json` + `DELETE FROM job_match_reviews WHERE cv_profile_id = $id`.
- **Secret Governance Matrix:**
  - **Publik (`NEXT_PUBLIC_*`):** HANYA `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`.
  - **Server-Only Vercel:** `DATABASE_URL` (pooler 6543), `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GITHUB_DISPATCH_TOKEN`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `RATE_LIMIT_SALT`, `REVALIDATE_WEBHOOK_SECRET`.
  - **GitHub Actions Secrets (`scrape-jobs.yml`):** `DIRECT_URL` (5432), `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `APP_REVALIDATE_URL`, `REVALIDATE_WEBHOOK_SECRET`.
- **Housekeeping Cron Harian (02:00 WIB):** Selain sync loker, jalankan 2 cleanup ringan: (1) `DELETE FROM rate_limit_buckets WHERE expires_at < now()`, (2) hapus file yatim (*orphan PDF*) di bucket `cv-files` yang berumur `> 24 jam` dan tidak tercatat di `cv_profiles.storage_path`.
- **CI Security Gate (`.github/workflows/ci.yml`):** Setiap push/PR menjalankan `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm audit --prod --audit-level=high`, cek 0 secret berprefix `NEXT_PUBLIC_`, dan `gitleaks detect --no-banner`.

---

## 6. Rencana Technical Tasks Terstruktur (`M0`–`M7`)

> Setiap task di bawah berurutan mengikuti strategi *tracer bullet* dari risiko tertinggi, dan dilengkapi kriteria penerimaan teknis (*Definition of Done*).

### Fase M0 — Monorepo Foundation, DB Schema + Partial Indexes, Auth Anti-Bypass, & UI Primitives
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T0.1** | Inisialisasi `pnpm` workspace, `tsconfig.base.json` (strict + `noUncheckedIndexedAccess`), Biome/ESLint, Vitest, `.gitignore`, `.env.example`, dan `.github/workflows/ci.yml` (`typecheck`, `lint`, `test`, `pnpm audit`, `gitleaks`, cek 0 `NEXT_PUBLIC_` secret) | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `.env.example`, `.github/workflows/ci.yml` | `pnpm typecheck`, `pnpm lint`, `pnpm test` jalan tanpa error; env publik vs secret server-only terpisah tegas. |
| **T0.2** | Schema Drizzle 9 tabel + `rate_limit_buckets` (termasuk delta `cv_profiles`: `file_sha256`, `share_unlocked_at`, `share_channel`, serta `embedding_model` di `jobs` & `cv_profiles`) + konfigurasi dual DB client (Pooler `6543` `prepare: false` vs Direct `5432`) | `packages/db/src/schema/*`, `packages/db/src/client.ts`, `packages/db/drizzle.config.ts` | Semua constraint `CHECK`, `UNIQUE`, `vector(768)`, dan FK cascade terdefinisi typed 100%; cek versi `pgvector` (`>= 0.8.0`) di `/api/health`. |
| **T0.3** | Custom SQL Migration: ekstensi `vector` & `pg_trgm`, 9 production/partial indexes (Bagian 2.2), trigger sinkron `auth.users → public.profiles`, **trigger pengunci kolom `profiles.role` & `email_verified_at` anti privilege-escalation**, fungsi `public.is_verified_user()` (`SET search_path = public, auth`), RLS 9 tabel + lock `rate_limit_buckets`, dan Private Storage Bucket `cv-files` | `packages/db/drizzle/0001_extensions_indexes_rls.sql` | Migrasi sukses di Supabase; uji langsung client unverified ditolak RLS & user `authenticated` ditolak saat mencoba `UPDATE profiles SET role = 'admin'`. |
| **T0.4** | Core DB & Security utilities: explicit DTO projections (`JOB_CARD_COLUMNS`, `CV_SUMMARY_COLUMNS`), opaque base64url keyset cursor encoder/decoder, atomic Postgres rate limiter (`checkRateLimit()` + in-flight lock), `assertSameOrigin()`, `clientIpHash()`, `safeExternalUrl()`, standard API error envelope, & unit test | `packages/db/src/projections/*`, `packages/db/src/pagination/cursor.ts`, `apps/web/src/lib/rate-limit/*`, `lib/security/*`, `lib/http/*` | Unit test cursor round-trip, atomic rate limit `429` + header `Retry-After`, CSRF origin mismatch `403`, dan penolakan `javascript:` URL. |
| **T0.5** | Bootstrap `apps/web` (Next.js App Router, Tailwind CSS, `Schibsted Grotesk` via `next/font/google`), **HTTP Security Headers & CSP di `next.config.ts`** (Bagian 5.4), design tokens `DESIGN.md`, `.tnum-strict`, App Shell (`Masthead`, `MobileHeader`, `Footer`), & base Skeleton primitives | `apps/web/next.config.ts`, `src/app/layout.tsx`, `globals.css`, `components/ui/*` | Response headers memverifikasi HSTS, CSP, `X-Frame-Options: DENY`, `nosniff`; token Pacific Teal & Midnight Petrol cocok `DESIGN.md`; `0` layout shift. |
| **T0.6** | Supabase SSR (`browser/server/admin`), `proxy.ts` + server guard `requireVerifiedUser()` (`getUser()` + `email_confirmed_at`), `requireAdmin()` (DB role check), `safeRedirectPath()` anti open-redirect, halaman Auth (`D8`/`D12`/`D13`/`D17`), `/auth/confirm`, `/auth/callback`, `POST /api/auth/resend-verification` (rate-limited email+IP), `GET /api/health` | `apps/web/src/lib/auth/*`, `apps/web/src/app/(auth)/*`, `apps/web/src/app/api/health/route.ts` | User register email tanpa klik verifikasi mendapat `403 EMAIL_NOT_VERIFIED` di `/api/cv` & redirect ke `/verify-email`; `/auth/confirm?next=//evil.com` ditolak aman. |

---

### Fase M1 — Multi-Vendor Polite Scraper & Batch `768-dim` Embedding Pipeline *(Risiko #1)*
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T1.1** | `packages/ai` Gemini core: wrapper `gemini-embedding-001` (`outputDimensionality: 768`, batch array `contents` chunk 25–50, `taskType: 'RETRIEVAL_DOCUMENT' \| 'RETRIEVAL_QUERY'`, **L2 normalization** + finite/non-zero guard), builder `buildJobEmbeddingText()`, hard timeout, retry/backoff `429`/`503` | `packages/ai/src/provider/gemini.ts`, `packages/ai/src/embedding/*` | Unit test mock backoff `429`, validasi panjang tepat `768` float, `||v||_2 ≈ 1.0`, dan penolakan zero-vector/`NaN`. |
| **T1.2** | Kamus skill & normalizer deterministik (`0 Flash LLM`): skill taxonomy + sinonim (`go↔golang`, `pg↔postgresql`, dll.), `category_cluster` 6 bidang, `work_mode`, `employment_type`, `experience_level`, parser rentang gaji IDR/USD, generator `summary_short` 2 kalimat | `packages/scraper/src/normalizer/*` | Unit test ≥25 kasus judul/deskripsi nyata lintas 6 klaster dengan akurasi tinggi & 0 panggilan LLM. |
| **T1.3** | `JobScraperAdapter` + `polite-http.ts` (delay `1–2s` + jitter, timeout `12s`, User-Agent transparan, **SSRF private-IP block + domain allowlist 8 portal + max 3 redirects + `https://` URL validator**) + 8 adapters (`glints`, `karirhub`, `techinasia`, `kalibrr`, `dealls`, `foundit`, `pintarnya`, `kitalulus`) | `packages/scraper/src/adapters/*`, `polite-http.ts` | Setiap adapter fail-isolated; unit test SSRF memblokir `127.0.0.1`/`169.254.169.254` & skema `javascript:`; hasil riset endpoint dicatat di `DEV_LOG.md`. |
| **T1.4** | Pipeline sinkronisasi batch: `content_hash` SHA-256 dedup (skip embedding bila konten & `embedding_model` sama), canonical job text → batch embedding `RETRIEVAL_DOCUMENT` L2-normalized, batch upsert PostgreSQL (`ON CONFLICT (source_portal, external_id)`), Snapshot-Guarded auto-archive (`> 30` hari hanya bila run sehat & `jobs_found >= threshold`), CLI `pnpm scraper:reembed`, pencatatan `scrape_runs`, housekeeping cleanup (`rate_limit_buckets` expired + orphan `cv-files` `>24h`), dan **HMAC-signed callback `POST /api/internal/revalidate`** | `packages/scraper/src/pipeline.ts`, `cli.ts`, `.github/workflows/scrape-jobs.yml`, `apps/web/src/app/api/internal/revalidate/route.ts` | Dry-run & real run memasukkan **≥100 lowongan nyata lintas 6 klaster** dengan `embedding` terisi (`0 Flash LLM`), idempotent 2× run, dan callback tanpa signature HMAC valid ditolak `401`. |

---

### Fase M2 — Guest Catalog, Cached Facets, Keyset Pagination, Job Detail, & Portal Status
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T2.1** | Repository `jobsRepository`: `listActiveJobs()` (keyset cursor + `LIMIT n+1` + `JOB_CARD_COLUMNS` + optional single `LEFT JOIN job_match_reviews`), `getCatalogFacets()` (single-pass `COUNT FILTER` + `unstable_cache` tag `jobs-catalog`), `getJobDetailById()`, `getPortalStatusSummary()` (CTE `DISTINCT ON`) | `packages/db/src/repositories/jobs.ts`, `status.ts` | `EXPLAIN ANALYZE` memverifikasi penggunaan partial index (tanpa Seq Scan pada `jobs`), total query `/api/jobs` = **1** (tanpa N+1). |
| **T2.2** | Route Handlers Guest (`0 LLM`, Zod `.strict()`, IP rate limit `120 req/menit`, `Server-Timing`): `GET /api/jobs`, `GET /api/jobs/facets`, `GET /api/jobs/[id]`, `GET /api/status` | `apps/web/src/app/api/jobs/*`, `api/status/route.ts` | Payload JSON `/api/jobs` (20 item) `< 25 KB` gzipped; invalid cursor/query param mengembalikan `400` dengan error envelope standar; burst `>120/m` mendapat `429`. |
| **T2.3** | UI `/` & `/jobs` (`D1`, `D16`, `M1`, `M2`, `M13`): Hero + Search Capsule (tab `Cari Katalog · Gratis`), Cluster Tabs dengan counts, Filter Sidebar + Mobile Drawer, 2-col `MonogramJobCard` (5-line budget), tombol *"Muat Lebih Banyak"* / Cursor Pagination, Empty State + `Perluas ke Semua Kota`, plus `<Suspense>` + layout-matched skeletons & transition opacity | `apps/web/src/app/(public)/page.tsx`, `jobs/page.tsx`, `components/catalog/*` | Debounce 300ms + `AbortController`; 0 layout shift saat skeleton → real cards; responsif `1440px` & `390px` (0 horizontal overflow). |
| **T2.4** | UI `/jobs/[id]` (`D3`/`M4` Guest view) & `/status` (`D7`/`M5`): Detail lowongan, Quick Fact tiles, `Ringkasan Peran`, `Kualifikasi Asli`, CTA `"Lamar di Portal [Sumber] ↗"`, teaser login untuk Match Score; halaman `/status` dengan health 8 portal + distribusi 6 klaster + skeleton loading | `apps/web/src/app/(public)/jobs/[id]/*`, `status/*` | Streaming SSR aktif (`loading.tsx` + `not-found.tsx`); tombol eksternal selalu `rel="noopener noreferrer" target="_blank"`. |

---

### Fase M3 — AI Natural Language & Hybrid `pgvector` Search *(Risiko #2)*
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T3.1** | Deterministic NL Filter Parser (`0 Flash LLM`) di `packages/ai`: ekstrak `employment_type`, `work_mode`, `city`, `category_cluster`, `required_skills[]`, dan `semantic_query` bersih dari bahasa alami Indonesia/campuran + unit test ekstensif | `packages/ai/src/search/nl-parser.ts` | `< 5ms` eksekusi; unit test ≥20 prompt natural (mis. *"magang backend golang remote jakarta"*, *"fresh grad ui ux wfh bandung"*). |
| **T3.2** | Query embedding (`taskType: 'RETRIEVAL_QUERY'`, L2-normalized) + TTL cache 15 menit (key termasuk `embedding_model`) + repository `searchJobsHybrid()` di dalam `db.transaction()` dengan `SET LOCAL hnsw.iterative_scan = relaxed_order` + `MATERIALIZED CTE` (`ORDER BY distance + 0`) + predikat `status = 'active' AND embedding IS NOT NULL` + hybrid score fusion (`0.70` cosine + `0.20` skill + `0.10` trigram) + **Smart Relaxation** | `packages/ai/src/embedding/query-cache.ts`, `packages/db/src/repositories/search.ts` | Total round-trip DB ≤ 2 (atau 3 saat relaxation); tidak over-filter saat `work_mode`+`city` aktif; P95 response `< 2.5s`; 0 Flash LLM calls. |
| **T3.3** | Endpoint `POST /api/search/ai` (`requireVerifiedUser`, rate-limit `30 req/jam` via `ai_usage_logs`, kembalikan `remainingQuota`, `detectedFilters`, `relaxedFilters`, `items`) | `apps/web/src/app/api/search/ai/route.ts` | Unverified user mendapat `403 EMAIL_NOT_VERIFIED`; melebihi 30/jam mendapat `429` dengan `Retry-After`. |
| **T3.4** | UI Tab `Pencarian Pintar AI` di Search Capsule + rute `/ai-search`: chip `Filter terdeteksi:` yang bisa dihapus per-chip, banner relaxation transparan, indikator `Sisa kuota: X / 30 pencarian per jam`, quick prompt pills, & skeleton hasil AI | `apps/web/src/components/catalog/SearchCapsule.tsx`, `apps/web/src/app/(verified)/ai-search/page.tsx` | Guest yang klik tab AI diarahkan halus ke login dengan `next=/ai-search`; state kuota & error tampil rapi. |

---

### Fase M4 — AI CV Review (PDF-Only), OCR Fallback, Share-to-Unlock, & `45/35/20` Copilot *(Risiko #3)*
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T4.1** | PDF Extractor (`unpdf`) + validasi magic bytes `%PDF-` + fallback multimodal `gemini-2.5-flash` hanya saat teks `< 120` char (PDF scan Canva) + SHA-256 file hash helper | `packages/ai/src/cv/pdf-extractor.ts` | Unit/integration test pada PDF teks normal (`0` OCR token), PDF scan gambar (fallback OCR aktif), dan file korup/non-PDF (ditolak aman). |
| **T4.2** | 1-call `gemini-2.5-flash` CV Review & Optional Profile Extractor: XML delimiter hardening, Zod strict schema (`parsed_json` semua opsional, `target_role` auto-detect jika kosong, `review_json`: total 0–100, 4 section scores, `✓`/`⚠`, `rewrite_suggestions[]`) | `packages/ai/src/cv/analyzer.ts`, `schemas.ts` | Output invalid ter-catch oleh Zod (max 1 retry); token input ter-trim (`≤12k char`); 0 PII bocor ke log. |
| **T4.3** | Builder `buildCvEmbeddingText(parsedJson, targetRole)` (**0 PII**, `taskType: 'RETRIEVAL_QUERY'`, L2-normalized) + Deterministic `45/35/20` Match Engine (`1 - distance` → `S_semantic` terkalibrasi + `S_skill` 80/20 + `S_fit` 10/5/5) + `deep_advice_json` service (pakai `parsed_json` ringkas, bukan `raw_text`, cached permanen di `job_match_reviews`) | `packages/ai/src/embedding/cv-text.ts`, `packages/ai/src/matching/scorer.ts`, `deep-advice.ts` | Unit test memverifikasi 0 PII di teks embedding CV, formula `45/35/20`, sinonim skill, calibration benchmark (10 cocok vs 10 tidak cocok), dan simulasi kenaikan skor *"Tambah di CV → skor naik"*. |
| **T4.4** | API Endpoints (`requireVerifiedUser` + in-flight mutex + quota check): `POST /api/cv/upload-url`, `POST /api/cv/analyze` (PDF-only + SHA-256 cache hit + server-side lock projection), `GET /api/cv`, `PATCH /api/cv/[id]` (edit profil & re-embed ringan), `POST /api/cv/[id]/unlock-share`, `DELETE /api/cv/[id]`, `DELETE /api/account/cv-data`, `GET /api/matches` (batch upsert + lock enforcement), `POST /api/matches/[jobId]/deep-review` (`5/hari`, permanent cache) | `apps/web/src/app/api/cv/*`, `apps/web/src/app/api/matches/*`, `apps/web/src/app/api/account/cv-data/route.ts` | **Security & N+1 check:** sebelum `unlock-share`, API TIDAK mengirim detail 3 bagian terkunci & 30 loker penuh; `GET /api/matches` memakai 1 query HNSW + 1 batch upsert (zero loop query); `DELETE` menghapus file di bucket `cv-files` + row DB cascade. |
| **T4.5** | UI `/cv` (`D2`, `D14`, `D15`, `M3`, `M11`, `M12`): PDF-only dropzone + target role opsional, multi-phase processing skeleton (`D14`), error fallback (`D15`), radial gauge `84/100`, 4 section meters, locked-section overlay dengan CTA `"Bagikan ke Sosmed"`, editable optional profile, Lihat Teks PDF, & Hapus Data 1-klik | `apps/web/src/app/(verified)/cv/*`, `components/cv/*` | Tidak ada tab Tempel Teks maupun Preset CV; transisi locked → unlocked instan pasca share tanpa full reload. |
| **T4.6** | UI `/cv/share` (`D11`/`M8` — sesuai `19-desktop-cv-review-share.png`): kartu skor `1:1` & `9:16`, toggle `Privasi: Sembunyikan Nama & Kontak` default ON, export PNG client-side, share intents (`LinkedIn`, `X`, `Salin Teks`) yang memicu `unlock-share`, + panel transparansi Tahap 1 & Tahap 2 | `apps/web/src/app/(verified)/cv/share/*`, `components/cv/ShareCardCanvas.tsx` | Export PNG tajam (2x DPR) tanpa server Puppeteer; info pribadi disamarkan saat toggle aktif. |
| **T4.7** | UI Job Detail Copilot (`/jobs/[id]` right column — sesuai `04-desktop-job-detail-copilot.png`): Midnight Petrol `45/35/20` Proof Card + `Saran Taktis AI` (`Tersimpan · Cache AI` badge, loading skeleton saat generate, sisa kuota `5/hari`) | `apps/web/src/components/copilot/MatchProofCard.tsx`, `DeepAdviceCard.tsx` | Klik ulang loker yang sama menampilkan cache instan (`0` panggilan Flash). |

---

### Fase M5 — Smart Template Cover Letter (`0 LLM`) & Application Tracker
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T5.1** | Mesin Smart Template Cover Letter di `packages/ai` (`0 LLM`, `< 20ms`): bilingual `Indonesia` / `English`, 3 tone (`formal`, `semi-formal`, `startup`), interpolasi cerdas profil CV + `matched_skills` + ringkasan proyek, plus mode `Variasi Kalimat` deterministik (seeded variant rotation) | `packages/ai/src/cover-letter/template-engine.ts` | Unit test semua kombinasi `2 bahasa × 3 tone × ≥3 variasi` tanpa placeholder kosong bila field opsional CV null. |
| **T5.2** | API `POST /api/cover-letters/generate` & `GET/POST/PATCH/DELETE /api/applications` (`requireVerifiedUser`): tracker memakai **1 SQL query gabungan** (`saved_applications` ⋈ `jobs` ⟕ `job_match_reviews` + `EXISTS(cover_letters)`) + cursor pagination & search filter | `packages/db/src/repositories/tracker.ts`, `apps/web/src/app/api/cover-letters/*`, `apps/web/src/app/api/applications/*` | Total DB query `/api/applications` = **1**; ownership check ketat (`user_id = authUser.id`) pada semua mutasi. |
| **T5.3** | UI Cover Letter Drawer di `/jobs/[id]` (`04-desktop-job-detail-copilot.png`: `Template Pintar · Instan`, pill `Indonesia/English`, 3 tone, `Salin Surat`, `Variasi Kalimat`) & Halaman `/tracker` (`05-desktop-tracker.png` & `M5`: 4 KPI cards, filter portal/draf/sort, 5-kolom Kanban desktop / tab list mobile, optimistic stage move + rollback, selected note strip, debounced autosave, & `<TrackerBoardSkeleton />`) | `apps/web/src/components/copilot/CoverLetterDrawer.tsx`, `apps/web/src/app/(verified)/tracker/*` | 0 layout shift; pindah kolom Kanban terasa instan; data persisten lintas refresh; tombol *"Buka Detail & Surat"* langsung membuka drawer surat terkait. |

---

### Fase M6 — Admin Scraper Panel, Halaman Informasi `0689`, & Exhibition Feedback
| ID | Task Teknis | Target File / Modul | Kriteria Selesai (Technical DoD) |
|---|---|---|---|
| **T6.1** | API: `POST /api/feedback` (public + IP rate limit + Zod), `GET /api/admin/scraper` (CTE health + cursor `scrape_runs`), `POST /api/admin/scraper/trigger` (GitHub `workflow_dispatch` + cooldown guard 5 menit), `PATCH /api/admin/jobs/[id]` (toggle `is_featured`/`status` + `revalidateTag('jobs-catalog')`), `GET /api/admin/feedback?format=csv` (chunked `ReadableStream` + CSV formula-injection guard) | `apps/web/src/app/api/feedback/route.ts`, `apps/web/src/app/api/admin/*` | Non-admin menerima `403 FORBIDDEN`; CSV export aman terhadap sel berawalan `=`, `+`, `-`, `@`; `PATCH` langsung merefresh cache katalog. |
| **T6.2** | UI `/admin/scraper` (`06-desktop-admin-scraper.png`, role `admin` only): 8 portal health chips, tabel `scrape_runs` ber-pagination, tombol `Jalankan Sinkronisasi`, & skeletons (kurasi loker dikelola di `/admin/jobs` & rekap masukan + `Unduh CSV` di `/admin/feedback`) | `apps/web/src/app/(admin)/admin/scraper/*`, `apps/web/src/app/(admin)/admin/feedback/*` | Data 100% live dari DB; tanpa copy dummy usang terkait preset CV; non-admin di-redirect aman. |
| **T6.3** | Halaman informasi & masukan (`D6`, `D9`, `D10`, `M7`): `/cara-kerja`, `/partner`, `/tim` (profil solo builder Zidane + kredit proporsional tim UBSI `0689`), dan `/feedback` (form rating 3 aspek + komentar + state sukses) | `apps/web/src/app/(public)/cara-kerja/*`, `partner/*`, `tim/*`, `feedback/*` | Copywriting 100% Bahasa Indonesia natural, tanpa jargon internal (`M0`, `pgvector`, `scrape_runs`), responsif `1440px` & `390px`. |

---

### Fase M7 — QA End-to-End, Performance & Security Audit, & Public Deploy
| ID | Task Teknis | Kriteria Selesai (Technical DoD) |
|---|---|---|
| **T7.1** | Automated Quality Gate: `pnpm typecheck`, `pnpm lint`, full `vitest` suite (cursor pagination, NL parser, `45/35/20` scorer, Smart Template, PDF magic-bytes/XML sanitizer), `pnpm build` | 100% hijau, 0 warning blocking. |
| **T7.2** | Query & Performance Audit: jalankan `EXPLAIN ANALYZE` pada 5 hot queries (`listActiveJobs`, `getCatalogFacets`, `searchJobsHybrid`, `getMatchesTopK`, `getTrackerBoard`), verifikasi partial HNSW index + `iterative_scan` aktif pada filtered vector query, cek `Server-Timing` & ukuran payload JSON | 0 N+1 terdeteksi, semua query menggunakan index (termasuk `idx_jobs_active_embedding_hnsw` saat filter aktif), `/api/jobs` P95 `< 150ms`, `/api/search/ai` P95 `< 2.5s`, Lighthouse CLS `< 0.05`. |
| **T7.3** | Playwright E2E Desktop (`1440×900`) & Mobile (`390×844`): flow Guest Catalog → Email Register (verifikasi diblokir sebelum confirm) → `/auth/confirm` → AI Search → PDF Upload CV → Locked State → Share-to-Unlock → 30 Matches → Deep Advice Cache Hit → Smart Cover Letter → Tracker Kanban → Admin Scraper & Feedback CSV | 0 console errors, 0 uncaught exceptions, 0 HTTP 5xx, 0 horizontal overflow di mobile. |
| **T7.4** | Security Hardening (`solo-security` full sweep): `gitleaks detect`, `pnpm audit --prod --audit-level=high`, audit 0 secret `NEXT_PUBLIC_`, verifikasi HTTP security headers & CSP, uji bypass RLS Supabase (unverified user, cross-user IDOR, & upaya `UPDATE profiles SET role='admin'`), uji CSRF origin mismatch (`403`), uji open-redirect `/auth/confirm?next=//evil.com`, uji rate limit `429` & concurrent CV lock `409`, uji PDF fake magic-bytes & prompt-injection payload, uji HMAC replay window `/api/internal/revalidate` | 0 temuan P0/P1; seluruh uji penetrasi dasar & automated security checks lulus 100%. |
| **T7.5** | Deploy produksi ke Vercel + konfigurasi env produksi + aktifkan cron `.github/workflows/scrape-jobs.yml` + smoke test live URL & QR code + finalisasi `docs/DEV_LOG.md` | URL publik 24/7 aktif, cron scraper berjalan otomatis, dan `DEV_LOG.md` lengkap untuk bahan laporan `0689`. |

---

## 7. Performance Budgets, Observability, & Release Readiness Gate

| Metrik | Target Produksi | Cara Verifikasi |
|---|---|---|
| **Guest Catalog (`GET /api/jobs`)** | P95 `< 150ms`, payload `< 25 KB` gzipped, `1` DB query | `Server-Timing` header + Network tab + `EXPLAIN ANALYZE` |
| **AI Search (`POST /api/search/ai`)** | P95 `< 2.5s` (`< 300ms` saat embedding cache hit), `0` Flash LLM | `Server-Timing` (`parse`, `embed`, `db`) |
| **AI CV Review (`POST /api/cv/analyze`)** | P95 `< 9s` (teks PDF) / `< 15s` (OCR scan), `< 100ms` saat SHA-256 cache hit | Multi-phase progress UX + server structured log |
| **Tracker Board (`GET /api/applications`)** | P95 `< 120ms`, tepat `1` DB query | `Server-Timing` + Drizzle query counter di test |
| **Cumulative Layout Shift (CLS)** | `< 0.05` di semua halaman utama | Layout-matched skeletons + `next/font` `Schibsted Grotesk` |
| **Keamanan & Anti-Abuse** | `0` kebocoran secret, `0` unverified/IDOR/role-escalation bypass, `0` detail review bocor sebelum share unlock, rate limit `429` + CSP/HSTS aktif | `gitleaks`, `pnpm audit`, automated security test suite, & RLS live test |
