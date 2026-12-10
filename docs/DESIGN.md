---
name: LamarIn
description: Pacific Teal & Midnight Petrol design system for LamarIn (Indonesia Career Aggregator & Transparent AI CV Match Workspace), inspired by Otta/Welcome to the Jungle, FinJob, and Behance Career SaaS while preserving single-family Schibsted Grotesk typography.
colors:
  canvas: "#E5E7EB"
  ground: "#F5F7FA"
  surface: "#FFFFFF"
  surfaceInset: "#EEF2F6"
  surfaceInput: "#F9FAFB"
  ink: "#111827"
  inkSecondary: "#334155"
  inkMuted: "#5B6779"
  border: "#E5E7EB"
  borderStrong: "#D1D5DB"
  inputBorder: "#CBD5E1"
  controlWell: "#F1F5F9"
  primary: "#0F766E"
  primaryDeep: "#115E59"
  primaryDark: "#042F2E"
  primaryMid: "#134E4A"
  primarySoft: "#F0FDFA"
  primaryBorder: "#99F6E4"
  primaryMint: "#2DD4BF"
  match: "#15803D"
  matchBright: "#22C55E"
  matchLight: "#4ADE80"
  matchSoft: "#DCFCE7"
  matchBorder: "#86EFAC"
  accentGap: "#B45309"
  accentGapBar: "#F59E0B"
  accentGapLight: "#FBBF24"
  accentGapSoft: "#FFFBEB"
  accentGapBorder: "#FDE68A"
  danger: "#BE123C"
  dangerBright: "#F43F5E"
  dangerSoft: "#FFF1F2"
  dangerBorder: "#FECDD3"
typography:
  display:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "38px"
    fontWeight: 800
    lineHeight: "1.15"
    letterSpacing: "-0.03em"
  displayCompact:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: "1.2"
    letterSpacing: "-0.025em"
  h1:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 800
    lineHeight: "1.2"
    letterSpacing: "-0.02em"
  h2:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: "1.3"
    letterSpacing: "-0.015em"
  metricHighlight:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 800
    lineHeight: "1.05"
    letterSpacing: "-0.02em"
  sectionHeading:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "16.5px"
    fontWeight: 800
    lineHeight: "1.3"
  cardTitle:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: "1.35"
    letterSpacing: "-0.01em"
  body:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "1.55"
  bodyCompact:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: "1.45"
  meta:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "1.4"
  badge:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: "1.3"
  microProof:
    fontFamily: "\"Schibsted Grotesk\", system-ui, sans-serif"
    fontSize: "10.5px"
    fontWeight: 700
    lineHeight: "1.2"
rounded:
  bar: "4px"
  chip: "6px"
  button: "8px"
  input: "9px"
  card: "12px"
  proofCard: "14px"
  mobileShell: "26px"
  full: "9999px"
spacing:
  base: "4px"
  unit: "8px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  section: "28px"
  desktopPaddingX: "24px"
  mobilePaddingX: "16px"
components:
  topMasthead: "64px crisp white #FFFFFF header (max-w-1840px inner bar with 28px desktop edge padding, wider than 1640px main content) with 1px #E5E7EB bottom rule, Pacific Teal 36px L mark + AI Karir chip, 5 nav links with 2.5px #0F766E active bottom indicator, and dual Masuk / AI CV Review CTA or user/admin avatar pill."
  searchCapsule: "Elevated white #FFFFFF capsule (1.5px #99F6E4, 12px radius, soft teal shadow) toggling between Cari Katalog · Gratis and Pencarian Pintar AI, with #F9FAFB input well, Pacific Teal CTA, detected AI filter chips, and quick prompt ideas."
  cvReviewHeroCard: "Midnight Petrol gradient (#042F2E -> #134E4A) card (14px radius, hero elevation) presenting the 84/100 AI CV Review summary (or target-aware score), 4 section bars (Profil & Kontak, Pengalaman Kerja & Proyek, Pendidikan & Prestasi, Skill & Kesesuaian Target), and Bagikan Skor footer."
  jobMatchProofCard: "Midnight Petrol gradient (#042F2E -> #134E4A) card on Job Detail (/jobs/[id]) displaying Match Green #4ADE80 percentage (91%), proportional 45/35/20 segmented bar (#2DD4BF / #FBBF24 / #4ADE80), hairline breakdown rows, and frosted skill-gap improvement footer."
  clusterFilterWorkspace: "Single-row horizontal cluster tabs with tabular counts (horizontally scrollable rail on mobile), paired with a 248-258px sticky left Filter Loker sidebar (Tipe Pekerjaan checkboxes, Sistem Kerja pills, Portal Sumber pills) and a responsive 2-to-3 column elevated job card grid (3 columns on >=1360px via @theme wide breakpoint)."
  monogramJobCard: "Strict 5-line card budget on elevated #FFFFFF (12px radius): (1) 42px pastel company monogram + portal/age/Unggulan pills + Green MatchBadge, (2) 1-line truncated role title, (3) location/mode/job-type/salary fact strip, (4) max 2 skill pills (Matched Green vs Perlu Amber), (5) formula caption + Cek Detail / Lamar footer."
  cvReviewStudio: "3-step AI CV Review workspace (/cv): 384px left intake (PDF-only file dropzone <=3 MB, optional Target Pekerjaan yang Dilamar + quick chips, active file Lihat Teks PDF & Hapus Data RLS card); right column pairs Midnight Petrol 84/100 radial gauge + 4 section meters + general review, optional extracted profile grid (Identitas, YoE/Industri, Kerja, Pendidikan, Skill) + raw PDF text toggle, per-section bullet reviews, and Before vs After rewrite strip."
  shareReviewModal: "Privacy-safe social share modal/sheet (/cv/share, D11 & M8) supporting Feed 1:1 (LinkedIn/X) and Story 9:16 (IG/TikTok), default-on Sembunyikan Nama & Kontak toggle, Midnight Petrol shareable card + PNG/text copy export, paired with Tahap 1 PDF->Teks & Tahap 2 Extracted Profile transparency drawer."
  jobDetailCopilot: "Breadcrumb bar + 62/38 split: left elevated broadsheet with 58px monogram, 3 Otta-style quick fact tiles, dual CTAs, deterministic Ringkasan Peran, 5-vs-2 Matched/Gap skill matrix, and original requirements; right sticky Midnight Petrol Job Match Proof Card + permanently cached Saran Taktis AI + zero-LLM Smart Template Cover Letter drawer (Template Pintar · Instan, ID/EN, 3 tone switches + Variasi Kalimat)."
  trackerAdminLedger: "5-column Kanban pipeline (/tracker) with 3px color-coded top accent strips, compact monogram cards, and dashed empty-column states; admin operational views with 5-portal sync health tiles + sync runs table (/admin/scraper), job management (/admin/jobs), and Masukan visual rating bars + CSV export (/admin/feedback)."
  authEditorialSplit: "Centered 940px editorial split on Mist Ground (#F5F7FA) pairing a 444px airy feature list + D8_GuestCatalog escape tile with a focused 440px white form card (374px fields with #CBD5E1 borders, #F1F5F9 segmented tabs, 4-color Google OAuth button, Lupa sandi? recovery link, dedicated Daftar Gratis / Lupa Sandi / Verifikasi Email Wajib screens D12/D13/D17 & M9/M10/M14, and hairline privacy footer)."
---

# LamarIn Design System (`Pacific Teal & Midnight Petrol`)

## Overview

LamarIn is a general Indonesian job aggregator and transparent AI CV Review & job match platform serving candidates across career levels (from internships and fresh graduates to experienced professionals). The **v3 visual system (`Pacific Teal & Midnight Petrol`)** uses a distinctive modern AI-tech identity that avoids purple/indigo (Dealls), corporate navy/blue (LinkedIn/JobStreet/Kalibrr), yellow-cyan (Glints), and dull olive-paper (v2) while keeping the locked **Schibsted Grotesk** (`400`–`800`) typography and v3 card/grid layout informed by **Otta / Welcome to the Jungle** (strict match-green exclusivity and quick-fact strips), **FinJob** (5-line card density and mobile filter chips), and **Behance Career SaaS** (`Upmatch`, `LEZO Career`, `Recruiterfy.ai` elevated white card grids, pastel company monograms, and colored Kanban column accents).

**Creative North Star: "Airy Pacific-Teal Career Studio with Crisp Match-Green Proof Signals"**
- **Airy Cool Mist & Elevated White Cards:** Cool Mist (`#F5F7FA`) canvas with crisp `#FFFFFF` sheets, `1px` `#E5E7EB` hairlines, and subtle elevation shadows instead of boxy wireframe borders.
- **Role-Separated Color Hierarchy:** Pacific Teal (`#0F766E`) drives primary actions, active navigation, and AI search controls; Midnight Petrol (`#042F2E → #134E4A`) anchors the `84/100` AI CV Review card (`D1`/`D2`/`D6`/`D11`/`M3`/`M8`) and the `45/35/20` Job Match Proof Card (`D3`/`M4`); Match Green (`#15803D` / `#DCFCE7`) is separated from blue-teal and reserved exclusively for CV/job readiness scores, satisfied skills, and healthy sync status; Warm Amber (`#F59E0B` / `#FFFBEB`) signals improvement/missing skills (`Perlu: Docker`) and `Unggulan` highlights; Rose (`#BE123C` / `#FFF1F2`) marks destructive data removal and `Kalimat Saat Ini` before-rewrite examples.
- **Natural Indonesian Career Copy:** Zero internal engineering or milestone jargon (`M0`, `pgvector`, `kanonis`, `scrape_runs`, `0689-P02`) anywhere in user-facing UI labels, and natural product copy without cluttering cards with repetitive `(Contoh)` / `Data Contoh` suffixes.

## Colors

### Ground, Elevated Surfaces & Ink
- **Canvas Backdrop (`#E5E7EB`)**: Outer FigCraft artboard backdrop framing desktop (`1440px`) and mobile (`390px`) screens.
- **Mist Ground (`#F5F7FA`)**: Primary application background providing airy daylight contrast behind elevated cards.
- **Card Sheet (`#FFFFFF`)**: Primary elevated containers, masthead bar, search capsule, job cards, CV review panels, auth form card, Kanban columns, and broadsheet job details.
- **Cool Well (`#EEF2F6` / `#F1F5F9`)**: Passive mode tabs (`#F1F5F9` for auth segmented control), portal origin pills, quick-fact tiles, empty Kanban badge wells, and table headers.
- **Input Interior (`#F9FAFB`)**: Search inputs, Kanban item cards, tactical tip boxes, extracted profile tiles, and comment inputs (focused auth form inputs use crisp `#FFFFFF` interior with `#CBD5E1` stroke).
- **Carbon Ink (`#111827`)**: Display headlines, job titles, active field values, and score numbers (`16.53:1` on Mist Ground).
- **Slate Body (`#334155`)**: Prose descriptions, secondary card metadata, and inactive navigation items (`10.35:1` on White).
- **Muted Slate (`#5B6779`)**: Timestamps (`2 jam lalu`), helper captions, facet counts, and empty-state guidance (`5.34:1` on Mist Ground, `5.10:1` on Cool Well, `5.74:1` on White).
- **Hairline Border (`#E5E7EB`), Strong Border (`#D1D5DB`) & Control Border (`#CBD5E1`)**: Subtle `1px` separators (`#E5E7EB`), outer strokes (`#D1D5DB`), and crisp form input outlines (`#CBD5E1`).

### Brand Pacific Teal & Midnight Petrol
- **Pacific Teal (`#0F766E`) & Deep Teal (`#115E59`)**: Primary brand mark (`L`), primary CTAs (`Temukan Loker`, `Lamar`, `Mulai AI CV Review`, `Bagikan Hasil Review`, `Sinkronkan Sekarang`), active nav underline, and inline display headline highlights (`AI CV Review.`) (`5.47:1` on White, `5.25:1` on Teal Wash).
- **Midnight Petrol (`#042F2E → #134E4A`)**: Signature gradient surface for the `84/100` AI CV Review Score & Share Cards (`D1`/`D2`/`D6`/`D11`/`M3`/`M8`) and the `45/35/20` Job Match Proof Card (`D3`/`M4`).
- **Teal Wash (`#F0FDFA`) & Hairline (`#99F6E4`)**: Active filter chips (`Remote (112)`), detected AI query tags, dropzone surface, and eyebrow text on Midnight Petrol (`#99F6E4` / `#CCFBF1`, `7.52:1+` on Petrol).
- **Aqua Bar Segment (`#2DD4BF`)**: `Pendidikan & Prestasi` meter / `45%` semantic profile & role relevance segment inside Midnight Petrol cards.

### Semantic Signals (Match Green, Amber Gap, Rose Privacy)
- **Match Green (`#15803D` / `#22C55E` / `#4ADE80` / `#DCFCE7` / `#86EFAC`)**: Hue-separated leaf green (`4.57:1` on `#DCFCE7`, `5.02:1` on White, `8.30:1` `#4ADE80` on `#042F2E`), strictly reserved for `91% Cocok` badges, satisfied CV skill pills (`✓ Golang · PostgreSQL`), `Siap Melamar` ATS badge, `Saran AI` after-rewrite card, `Sukses` sync status, and the `20%` level/location fit bar.
- **Warm Amber (`#B45309` / `#F59E0B` / `#FBBF24` / `#FFFBEB` / `#FDE68A`)**: Missing skill indicators (`+ Perlu: Docker`), `Unggulan` featured partner tags, `Sebagian` sync warning, privacy NIK callout, and the `35%` skill-overlap bar segment (`4.84:1` on `#FFFBEB`).
- **Rose Privacy (`#BE123C` / `#F43F5E` / `#FFF1F2` / `#FECDD3`)**: 1-click `Hapus Semua Data` privacy action, `Kalimat Saat Ini · Kurang Spesifik` before-rewrite comparison card, and `Ditolak` Kanban column top strip (`5.72:1` on `#FFF1F2`).

### Company Monogram Palettes (Visual Anchors)
Five curated soft pastel square tiles (`40–58px`, `8–10px` radius) anchor every job card, Kanban item, and detail header without external logo dependencies or competitor purple hues: `teal` (`#F0FDFA`/`#0F766E`), `sky` (`#E0F2FE`/`#0369A1`), `emerald` (`#DCFCE7`/`#15803D`), `slate` (`#F1F5F9`/`#334155`), and `amber` (`#FEF3C7`/`#B45309`).

## Typography

**Font Family:** `Schibsted Grotesk` (`400` Regular, `500` Medium, `600` SemiBold, `700` Bold, `800` ExtraBold) across all Display, Heading, Body, Meta, and Metric roles. Zero decorative monospace or fallback generic fonts (`Plus Jakarta Sans`, `JetBrains Mono`, `Inter`, `DM Sans`, `Geist`, `Space Grotesk`, `Poppins`).

### Hierarchy
- **Display (`38px`, ExtraBold 800, lh `44px`, ls `-0.03em`)**: Desktop hero headline with Pacific Teal accent span (`AI CV Review.`).
- **Display Compact (`26px`, ExtraBold 800, lh `31px`, ls `-0.025em`)**: Mobile hero headline (`390px`) and Desktop Job Detail role heading.
- **H1 (`24px`, ExtraBold 800, ls `-0.02em`)**: Page headers (`AI CV Review & Ekstraksi Profil`, `Pelacak Lamaran Kerja`).
- **H2 (`18px`, Bold 700, ls `-0.015em`)**: Design system section headers and modal/card group headings.
- **Metric Highlight (`28–36px`, ExtraBold 800)**: AI CV Review score (`84` / `84 / 100`) and Job Detail match percentage (`91%`).
- **Section Heading (`16.5px`, ExtraBold 800)**: Admin sync card (`Status Sinkronisasi Portal Loker`) and feedback panel titles.
- **Card Title (`16px`, Bold 700, ls `-0.01em`)**: Job card role titles (truncated cleanly at 1 line on catalog grids).
- **Body (`13.5–14.5px`, Regular 400)**: Hero lead copy, role summaries, and AI cover letter draft text.
- **Body Compact (`12–13px`, Medium/SemiBold)**: Filter checkboxes, Kanban card titles, table cells, and sidebar items.
- **Meta & Badge (`10.5–11.5px`, Medium/SemiBold/Bold)**: Portal origin pills, skill badges, timestamps, and state tags.

### The Tabular Figures (`tnum`) Punctuation Rule
Apply `font-variant-numeric: tabular-nums` (`tnum`) strictly to isolated numeric scores, percentages, ratios, and counts (`91%`, `84`, `92 / 100`, `90%`, `428`, `#SYNC-104`, `28/30`). **Do not** set OpenType `tnum` on whole prose strings containing commas or colons (such as `Rp 4,0–5,5 jt/bln`, `4,7 / 5`, or `Sisa kuota: 28 / 30`) because Schibsted Grotesk widens `,` and `:` punctuation glyphs under `tnum`. Wrap only pure digit spans when tabular alignment is needed alongside punctuation.

## Layout & Artboards (`docs/design/lamarin.figcraft`)

**Spatial Grid:** `4px / 8px` spacing scale (`52px` outer desktop padding, `16px` outer mobile padding), `272px` sticky desktop filter sidebar + flexible 2-column card grid, and `>= 42–44px` minimum mobile touch targets.

1. **Page 1 (`01 Design System`)**:
   - `DS — LamarIn Design System v3.0` (`1440 x 1436px`) → `01-design-system.png`
2. **Page 2 (`02 Desktop Screens (1440px)`)**:
   - `D1 — Desktop Landing & Katalog Lowongan (1440px)` → `02-desktop-landing-katalog.png` (`/`, `/jobs`, `/ai-search`)
   - `D2 — Desktop AI CV Review & Ekstraksi Profil (1440px)` → `03-desktop-cv-review.png` (`/cv`)
   - `D3 — Desktop Detail Lowongan & Asisten Karier AI (1440px)` → `04-desktop-job-detail-copilot.png` (`/jobs/[id]`, `/cover-letter`: breakdown skor `45/35/20`, `Saran Taktis AI` cache permanen, & `Draf Surat Lamaran` `Template Pintar · Instan` 0 LLM)
   - `D4 — Desktop Pelacak Lamaran Kerja (1440px)` → `05-desktop-tracker.png` (`/tracker`: 4 KPI cards, filter toolbar, 5-column Kanban, catatan & draf surat lamaran preview)
   - `D5 — Desktop Panel Admin & Scraper (1440px)` → `06-desktop-admin-scraper.png` (`/admin/scraper`: 5-portal health & sync runs; kurasi loker di `/admin/jobs`; rekap masukan + CSV di `/admin/feedback`)
   - `D6 — Desktop Cara Kerja AI CV Review & Transparansi (1440px)` → `07-desktop-cara-kerja.png` (`/cara-kerja`: 3 tahap PDF→Teks & Target Opsional, Ekstraksi Profil Opsional, Review per Bagian & Bagikan ke Sosmed, 3 kriteria penilaian CV, privasi 1-klik, Human-in-the-Loop)
   - `D7 — Desktop Status Portal & Kesehatan Data (1440px)` → `08-desktop-status-portal.png` (`/status`: 4 KPI publik, kartu 5 portal, distribusi 6 klaster bidang)
   - `D8 — Desktop Masuk, Daftar & Gerbang AI (1440px)` → `09-desktop-auth.png` (`/login`: asymmetric editorial split, 440px form card / 374px fields, Google OAuth, email/password, `Lupa sandi?`, `D8_GuestCatalog` escape card)
   - `D9 — Desktop Partner B2B, Kampus & Pembuat (1440px)` → `10-desktop-partner-tim.png` (`/partner`, `/tim`: model kemitraan B2B/kampus, profil pembuat utama solo & kredit anggota kelompok mata kuliah UBSI)
   - `D10 — Desktop Form Masukan (1440px)` → `11-desktop-feedback.png` (`/feedback`: form rating & saran pengguna tanpa blok state campuran)
   - `D11 — Desktop Bagikan Hasil CV Review & Teks PDF (1440px)` → `19-desktop-cv-review-share.png` (`/cv/share`: kartu ringkasan skor AI CV Review & ekspor teks PDF)
   - `D12 — Desktop Daftar Akun Gratis (1440px)` → `21-desktop-daftar-gratis.png` (`/login?tab=register`: pendaftaran akun gratis nama opsional, email, konfirmasi sandi, & pemberitahuan verifikasi email wajib)
   - `D13 — Desktop Lupa & Atur Ulang Kata Sandi (1440px)` → `22-desktop-lupa-sandi.png` (`/forgot-password`: form kirim tautan reset sandi 60 menit & state terkirim)
   - `D14 — Desktop Proses AI CV Review (1440px)` → `23-desktop-cv-review-proses.png` (`/cv?state=processing`: progress bertahap 3 fase PDF → teks → AI CV Review)
   - `D15 — Desktop Gagal Proses AI CV Review (1440px)` → `24-desktop-cv-review-gagal.png` (`/cv?state=error`: fallback aman PDF terkunci / kuota AI padat dengan katalog tetap aktif)
   - `D16 — Desktop Hasil Filter Lowongan Kosong (1440px)` → `25-desktop-filter-kosong.png` (`/jobs?state=empty`: hasil filter kosong dengan chip hapus per-filter & tombol `Perluas ke Semua Kota`)
   - `D17 — Desktop Verifikasi Email Wajib (1440px)` → `31-desktop-verifikasi-email.png` (`/verify-email`: gerbang verifikasi email wajib anti-bypass dengan status `Belum Terverifikasi`, kirim ulang 60 detik, & ganti email)
3. **Page 3 (`03 Mobile Screens (390px)`)**:
   - `M1 — Mobile Katalog & Pencarian AI (390px)` → `12-mobile-katalog-ai.png`
   - `M2 — Mobile Menu Navigasi & Drawer Filter (390px)` → `13-mobile-filter-menu.png`
   - `M3 — Mobile AI CV Review & Ekstraksi Profil (390px)` → `14-mobile-cv-review.png`
   - `M4 — Mobile Detail Lowongan & Copilot AI (390px)` → `15-mobile-detail-copilot.png`
   - `M5 — Mobile Pelacak Lamaran & Status Portal (390px)` → `16-mobile-tracker-status.png`
   - `M6 — Mobile Masuk & Daftar Akun (390px)` → `17-mobile-auth.png`
   - `M7 — Mobile Cara Kerja AI & Masukan (390px)` → `18-mobile-cara-kerja-feedback.png`
   - `M8 — Mobile Bagikan Hasil CV Review ke Sosmed (390px)` → `20-mobile-cv-review-share.png`
   - `M9 — Mobile Daftar Akun Gratis (390px)` → `26-mobile-daftar-gratis.png`
   - `M10 — Mobile Lupa Kata Sandi (390px)` → `27-mobile-lupa-sandi.png`
   - `M11 — Mobile Proses AI CV Review (390px)` → `28-mobile-cv-review-proses.png`
   - `M12 — Mobile Gagal Proses AI CV Review (390px)` → `29-mobile-cv-review-gagal.png`
   - `M13 — Mobile Hasil Filter Lowongan Kosong (390px)` → `30-mobile-filter-kosong.png`
   - `M14 — Mobile Verifikasi Email Wajib (390px)` → `32-mobile-verifikasi-email.png`

## Elevation & Depth

- **Canvas (`#E5E7EB` / `#F5F7FA`):** Flat ground canvas separating pages and cards without noisy patterns.
- **Card Shadow:** Whisper-soft `0 2px 10px rgba(17, 24, 39, 0.04)` paired with `1px solid #E5E7EB` on elevated white cards.
- **Search Capsule Shadow:** Soft teal lift `0 4px 18px rgba(15, 118, 110, 0.09)` with `1.5px solid #99F6E4`.
- **Proof Card Hero Shadow:** Deep petrol elevation `0 10px 28px rgba(4, 47, 46, 0.16)` anchoring Midnight Petrol (`#042F2E → #134E4A`).

## Do's and Don'ts

### Do
- Keep every catalog job card within the **5-line card budget** (Monogram/Meta/Score -> 1-line Title -> Fact Strip -> Max 2 Skill Chips -> Clean Footer).
- Reserve **Match Green (`#15803D` / `#DCFCE7`)** strictly for candidate match scores, satisfied skills, `Siap Melamar`, and `Saran AI` improvements so match quality separates cleanly from Pacific Teal actions.
- Keep all copywriting in **warm, student-empathetic Bahasa Indonesia** (`Cari loker lebih cerdas`, `Mulai dari AI CV Review`, `Cek detail`, `Pelacak Lamaran Kerja`, `Bagikan Hasil Review`) without repetitive `(Contoh)` / `Data Contoh` suffixes inside UI cards.
- Apply `tnum` only on pure numeric values/percentages/counts, avoiding commas and colons inside `tnum` runs.

### Don't
- Don't use purple/indigo tones (Dealls overlap), corporate LinkedIn/JobStreet blues, boxy v2 `#F4F3EF`/`#14532D` military-ledger tones, or generic `#0F172A` telemetry blocks.
- Don't expose internal developer/PRD identifiers (`M0`, `pgvector`, `kanonis`, `scrape_runs`, `0689-P02`, `Plus Jakarta Sans`, `JetBrains Mono`) in user-facing UI text.
- Don't pack more than 2 skill pills into catalog cards; show full matched/missing breakdown on `/jobs/[id]`.
- Don't use `->` ASCII arrows in UI copy; use `→` or `↗` vector icons.
