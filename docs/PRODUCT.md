# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Next.js App Router, TypeScript, Tailwind CSS, Drizzle ORM, Supabase (PostgreSQL 15+ with `pgvector` HNSW `768-dim`, Auth Google/Email, private buckets `cv-files` & `mission-proofs`), GitHub Actions cron scraper (`packages/scraper`), Google Gemini (`gemini-2.5-flash` + `gemini-embedding-001`), and Midtrans Snap (Production) for pay-as-you-go AI credit top-ups (`docs/PRD.md`).

## Users

- **Primary (B2C — Katalog & Tracker 100% Gratis, Fitur AI Berbasis Kredit):** Indonesian job seekers across experience levels (internship seekers, fresh graduates, junior, mid-level, and senior professionals) across six career clusters: `software-it`, `data-analytics`, `uiux-design`, `digital-marketing`, `product-ops`, and `finance-admin`.
- **Secondary (Ecosystem & Admin):** Internal operations, job curation, scraper monitoring, mission-verification, & feedback moderation administrators (`/admin`, `/admin/jobs`, `/admin/scraper`, `/admin/credits`, `/admin/feedback`, public `/status`), plus prospective UMKM/recruiter/campus career-center partners represented via ecosystem info (`/partner`) and curated `Featured Partner` labels without a full HR dashboard in MVP.
- **Academic Evaluators & Exhibition Visitors (`0689`):** Lecturers (`YDK`) and peers testing LamarIn live across FlipHTML5 virtual exhibition and UBSI campus QR tryouts.

## Product Purpose

End fragmented Indonesian job hunting and blind "spray-and-pray" applications by uniting multi-portal job & internship listings in one catalog and pairing them with transparent, explainable CV analysis (`45% Vector + 35% Skill Overlap + 20% Fit`), explicit skill-gap detection, and targeted application tracking.

## Positioning

Dual-entry Indonesian job aggregator with a decisive CV-first intelligence loop: guests immediately browse, search, and filter real aggregated listings without signing in, while authenticated verified users receive **+20 starter AI credits** (plus free missions, daily check-ins, referrals, and optional Midtrans Snap top-ups) to unlock Hybrid AI Natural Language Search (`5` credits/query, `2h` session pagination & chip-edit free), PDF-only CV analysis (`25` credits with SHA-256 duplicate free reactivation and multimodal OCR fallback), deterministic transparent match scoring (`45/35/20`), on-demand permanently cached Deep Match Advice (`3` credits), zero-LLM Smart Template Cover Letter drafting (`0` credits, `ID`/`EN`, 3 tones + sentence variations), and a persistent Application Tracker (`0` credits).

## Operating Context

- **Balanced Desktop (`1440px`) + Mobile QR (`390px`):** Campus exhibition visitors frequently scan a QR code on smartphones to try the catalog, match breakdown, and built-in feedback form; primary job-hunters and presenters operate full CV Studio, Copilot, Tracker, and Admin Scraper on desktop.
- **UI Copy & Bilingual Engine:** Interface copy is strictly Bahasa Indonesia (`ID`); the CV review, skill normalization, and matching engine processes both Bahasa Indonesia and English CVs and job descriptions.
- **Human-in-the-Loop Transparency:** Scores are decision-support estimates, source portal attribution is always preserved, apply buttons link directly to the original portal URL, and users can delete all CV files and data in one click.

## Capabilities and Constraints

- **Guest vs. Auth Boundary & Anti-Bypass Email Verification:** Zero login walls for catalog browse/filter (`/`, `/jobs`, `/jobs/[id]`, `/status`, `/cara-kerja`, `/partner`, `/tim`, `/feedback`) and no public 1-click demo login; AI NL Search, PDF CV upload, match scores, Deep Advice, Smart Template Cover Letter drafting, and Tracker require authentication with verified email (`email_confirmed_at IS NOT NULL`). Email + password sign-ups cannot obtain an active session or pass server/RLS guards until the inbox PKCE confirmation link (`/auth/confirm`) is completed via `/verify-email`; Google OAuth verifies automatically.
- **Credit Billing, Free Missions, Referrals, & Midtrans Snap (Production):** Catalog browsing (`/`, `/jobs`, `/jobs/[id]`), Application Tracker (`/tracker`), Smart Template Cover Letters (`0 LLM`, `ID`/`EN`, 3 tones + `Variasi Kalimat`), `Ringkasan Peran`, `/cv/share` privacy cards, and CV profile edit re-embedding (`PATCH /api/cv/[id]`) stay **100% free (0 credits)**. Verified accounts receive **+20 signup credits** and earn additional credits via **Complete Profile (`+10`)**, **Share CV Score (`+5`)**, **Daily Check-In (`+2/day` WIB + `+6` bonus on 7-day streak)**, **YouTube Comment & Like Screenshot (`+15` via private `mission-proofs` bucket + Admin review `/admin/credits`)**, and **Referrals (`+15` inviter / `+5` invitee after verified email + 1st AI CV Review, max `10` referrals)**. Paid AI usage bills atomically (`AI CV Review = 25`, `AI NL Search = 5` with free `2h` filter/pagination reuse, `Deep Match Advice = 3` permanently cached; auto-refunded on AI/DB failures), with optional Midtrans Snap top-ups (`Mini Rp10k/18`, `Starter Rp15k/30`, `Pejuang Rp29k/70`, `All-Out Rp59k/160`).
- **Gemini AI & Embedding Boundary:** `gemini-2.5-flash` stays restricted to AI CV Review (multimodal OCR fallback only for scanned PDFs; identical PDF SHA-256 reactivation costs `0` credits) and on-demand Deep Match Advice; `gemini-embedding-001` (`768-dim` MRL + L2-normalized) powers scraper indexing & AI NL Search (`0 Flash LLM`).
- **Privacy & Security:** RLS on user tables, private signed-URL storage for PDFs, explicit warning not to upload NIK/sensitive IDs, prompt-injection stripping on scraped descriptions.
- **v1 Visual Replacement:** Prior draft `docs/design/lamarin.figcraft` (`v1.0`) is retired as anti-reference; all surfaces are being redesigned before application coding (`M0`–`M7`).

## Brand Commitments

- **Name & Voice:** **LamarIn** — *Cari Lowongan Lebih Cerdas — Analisis CV, Cek Skor Kecocokan AI, dan Lamar Lebih Tepat.* Honest, practical, accessible across career stages, non-bureaucratic, and transparent.
- **Independent App Identity:** Campus UBSI branding (logo and video bumper from `bsi.ac.id/s/dig_kreatif`) is required on `0689` promotional flyers, videos, and team/exhibition artifacts, NOT imposed on the LamarIn application UI itself.

## Evidence on Hand

- Product architecture, data schema (`PostgreSQL + pgvector`, migrations `0000`–`0005`), scoring formulas, and milestone plan (`M0`–`M7`): `docs/PRD.md`.
- Academic exhibition, flyer, video, and team roster requirements (`5` creators): `/home/imyourdream/Study/university/BSI/semester-7/0689-digital-kreatif/tugas-akhir/PROYEK_AKHIR_0689_GUIDE.md`.
- Production monorepo (`apps/web`, `packages/db`, `packages/ai`, `packages/scraper`) is live and tracked in `docs/DEV_LOG.md` & `docs/task-queue.md`, including migration `0005_credit_system.sql`, credit wallet/missions/referrals, admin verification queue, and Midtrans Snap integration.

## Product Principles

1. **Instant Guest Utility, High-Signal AI Upgrade:** Never trap first-time visitors behind forced sign-up walls before proving catalog quality.
2. **Explainable Over Black-Box AI:** Every match score shows its exact `45% / 35% / 20%` math, matched skills, and actionable skill gaps.
3. **Graceful Under Real-World Inputs:** Handle Canva-exported image PDFs, Indonesian/English mixes, zero-result filters, and API rate limits cleanly.
4. **Ethical Aggregation:** Credit every source portal and send applicants straight to the original posting.

## Accessibility & Inclusion

- High-legibility contrast across mobile screens in bright campus/exhibition lighting and desktop workspaces; responsive `390px` mobile and `1440px` desktop ergonomics with clear touch targets (`>=44px` on mobile actions) and crisp tabular alignment on Indonesian Rupiah ranges and match percentages.
