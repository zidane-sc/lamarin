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

## M1 — Multi-Vendor Scraper & Embedding Pipeline *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

---

## M2 — Guest Catalog & DB Filter *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

---

## M3 — AI Natural Language & Vector Search *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

---

## M4 — AI CV Review, PDF OCR Fallback, Share Card, & Match Ranking *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

---

## M5 — Smart Template Cover Letter & Application Tracker *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

---

## M6 — Admin Scraper Dashboard, Halaman Informasi, & Feedback *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

---

## M7 — QA, Security Hardening, & Public Deploy *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —
