# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js App Router, TypeScript, Tailwind CSS, Drizzle ORM, Supabase (PostgreSQL 15+ with `pgvector` HNSW `768-dim`, Auth Google/Email, private bucket `cv-files`), GitHub Actions cron scraper (`packages/scraper`), and Google Gemini (`gemini-2.5-flash` + `gemini-embedding-001`) on an Rp0 free-tier architecture (`docs/PRD.md`).

## Users

- **Primary (B2C — 100% Free):** Indonesian final-year university students, internship seekers, and fresh graduates (~19–25 years old) across six career clusters: `software-it`, `data-analytics`, `uiux-design`, `digital-marketing`, `product-ops`, and `finance-admin`.
- **Secondary (Ecosystem & Admin):** Internal curation/scraper administrators (`/admin/scraper`, public `/status`), plus prospective UMKM/recruiter/campus career-center partners represented via ecosystem info (`/partner`) and curated `Featured Partner` labels without a full HR dashboard in MVP.
- **Academic Evaluators & Exhibition Visitors (`0689`):** Lecturers (`YDK`) and peers testing LamarIn live across FlipHTML5 virtual exhibition and UBSI campus QR tryouts.

## Product Purpose

End fragmented Indonesian job hunting and blind "spray-and-pray" applications by uniting multi-portal job & internship listings in one catalog and pairing them with transparent, explainable CV analysis (`45% Vector + 35% Skill Overlap + 20% Fit`), explicit skill-gap detection, and targeted application tracking.

## Positioning

Dual-entry Indonesian job aggregator with a decisive CV-first intelligence loop: guests immediately browse, search, and filter real aggregated listings without signing in, while authenticated users unlock Hybrid AI Natural Language Search (deterministic filter parser + `pgvector` embedding + smart filter relaxation), multi-input CV analysis (PDF upload with Gemini multimodal OCR fallback for scanned Canva PDFs, pasted text, or 3 zero-token cached preset CVs), deterministic transparent match scoring (`45/35/20`), on-demand permanently cached Deep Match Advice, zero-LLM Smart Template Cover Letter drafting (`ID`/`EN`, 3 tones + sentence variations), and a persistent Application Tracker.

## Operating Context

- **Balanced Desktop (`1440px`) + Mobile QR (`390px`):** Campus exhibition visitors frequently scan a QR code on smartphones to try the catalog, preset CVs, match breakdown, and built-in feedback form; primary job-hunters and presenters operate full CV Studio, Copilot, Tracker, and Admin Scraper on desktop.
- **UI Copy & Bilingual Engine:** Interface copy is strictly Bahasa Indonesia (`ID`); the CV review, skill normalization, and matching engine processes both Bahasa Indonesia and English CVs and job descriptions.
- **Human-in-the-Loop Transparency:** Scores are decision-support estimates, source portal attribution is always preserved, apply buttons link directly to the original portal URL, and users can delete all CV files and data in one click.

## Capabilities and Constraints

- **Guest vs. Auth Boundary & Anti-Bypass Email Verification:** Zero login walls for catalog browse/filter (`/`, `/jobs`, `/jobs/[id]`, `/status`, `/cara-kerja`, `/partner`, `/tim`, `/feedback`) and no public 1-click demo login; AI NL Search, CV upload/presets, match scores, Deep Advice, Smart Template Cover Letter drafting, and Tracker require authentication with verified email (`email_confirmed_at IS NOT NULL`). Email + password sign-ups cannot obtain an active session or pass server/RLS guards until the inbox PKCE confirmation link (`/auth/confirm`) is completed via `/verify-email`; Google OAuth verifies automatically.
- **Rp0 Free-Tier Resilience (Strict 2-Flash-LLM + Embedding-Only Boundary):** `gemini-2.5-flash` is reserved strictly for **2 high-value user features**: (1) 1-call AI CV Review & optional profile extraction (`10 req/day`; multimodal PDF OCR only as fallback for scanned PDFs; 3 preset CVs use `0` LLM tokens) and (2) on-demand Deep Match Advice (`5 req/day`, permanently cached in `job_match_reviews`). Scraper ingestion (adapter + skill dictionary + 2-sentence summary) and AI Natural Language Search filter parsing use **0 Flash LLM** (deterministic parsers + `gemini-embedding-001` `768-dim` only). Catalog filtering, `45/35/20` match math, **Smart Template Cover Letters (`ID`/`EN`, 3 tones + `Variasi Kalimat`)**, `Ringkasan Peran`, `/cv/share` privacy cards, and `/tracker` consume **0 LLM requests**, backed by per-user rate limits (`ai_usage_logs`) and graceful `429` degradation.
- **Privacy & Security:** RLS on user tables, private signed-URL storage for PDFs, explicit warning not to upload NIK/sensitive IDs, prompt-injection stripping on scraped descriptions.
- **v1 Visual Replacement:** Prior draft `docs/design/lamarin.figcraft` (`v1.0`) is retired as anti-reference; all surfaces are being redesigned before application coding (`M0`–`M7`).

## Brand Commitments

- **Name & Voice:** **LamarIn** — *Cari Lowongan Lebih Cerdas — Analisis CV, Cek Skor Kecocokan AI, dan Lamar Lebih Tepat.* Honest, practical, student-friendly, non-corporate, and transparent.
- **Independent App Identity:** Campus UBSI branding (logo and video bumper from `bsi.ac.id/s/dig_kreatif`) is required on `0689` promotional flyers, videos, and team/exhibition artifacts, NOT imposed on the LamarIn application UI itself.

## Evidence on Hand

- Product architecture, data schema (9 PostgreSQL tables), scoring formulas, and milestone plan (`M0`–`M7`): `docs/PRD.md`.
- Academic exhibition, flyer, video, and team roster requirements (`5` creators): `/home/imyourdream/Study/university/BSI/semester-7/0689-digital-kreatif/tugas-akhir/PROYEK_AKHIR_0689_GUIDE.md`.
- Production application code (`apps/`, `packages/`), real scraped jobs, testimonials, and live deployment URL do **not** exist yet — sample listings and metrics shown in design comps are illustrative previews until `M1`–`M7` ship (avoiding repetitive `(Contoh)` / `Data Contoh` suffixes in UI cards).

## Product Principles

1. **Instant Guest Utility, High-Signal AI Upgrade:** Never trap first-time visitors behind forced sign-up walls before proving catalog quality.
2. **Explainable Over Black-Box AI:** Every match score shows its exact `45% / 35% / 20%` math, matched skills, and actionable skill gaps.
3. **Graceful Under Real-World Student Inputs:** Handle Canva-exported image PDFs, Indonesian/English mixes, zero-result filters, and API rate limits cleanly.
4. **Ethical Aggregation:** Credit every source portal and send applicants straight to the original posting.

## Accessibility & Inclusion

- High-legibility contrast across mobile screens in bright campus/exhibition lighting and desktop workspaces; responsive `390px` mobile and `1440px` desktop ergonomics with clear touch targets (`>=44px` on mobile actions) and crisp tabular alignment on Indonesian Rupiah ranges and match percentages.
