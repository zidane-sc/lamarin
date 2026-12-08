# Product Requirements Document (PRD) — LamarIn

> **Status:** Locked (Pasca Sesi `grill-me` Round 1–3)  
> **Versi:** 1.0  
> **Tanggal:** 2 Desember 2026  
> **Repository:** `/data/work/self-project/lamarin` *(symlink: `0689-digital-kreatif/tugas-akhir/LamarIn`)*  
> **Konteks Akademik:** Proyek Akhir Mata Kuliah **0689 – Digital Kreatif** (S1 Sistem Informasi UBSI Kaliabang, Semester VII, Dosen Pengampu: `YDK`) & Produk Real *Startup-Ready*

---

## 0. Identitas Karya, Tim, & Keselarasan Kurikulum `0689`

| Atribut | Detail |
|---|---|
| **Nama Karya** | **LamarIn** |
| **Tagline** | *Cari Lowongan Lebih Cerdas — Analisis CV, Cek Skor Kecocokan AI, dan Lamar Lebih Tepat.* |
| **Kategori Produk** | Platform Agregator Lowongan Kerja & Magang Indonesia Berbasis Analisis CV, Vector Matching, & Pencarian Semantik AI |
| **Orientasi** | **Produk Real / Startup-Ready** dengan arsitektur **Rp0 Free-Tier** yang siap di-demo saat Pameran `0689` dan dikembangkan jangka panjang |
| **Tim Pengembang** | 1. Muhammad Zidane Sc (`19231022`)<br>2. Muhammad Farhan (`19231273`)<br>3. Ferdian Khoirul Anam (`19232152`)<br>4. Abizar Syahrul Ramadhan (`19231492`)<br>5. Christopher Alberitino (`19230240`) |
| **Keselarasan `0689-P05`** | Menggunakan **Two-Stage Vector + Weighted Scoring Engine (45% Semantic + 35% Skill Overlap + 20% Fit)** sebagai *core smart decision-support/recommendation engine* yang transparan (*explainable*) |
| **Pemetaan RTM** | Bahan langsung **Laporan BAB I** (1.1–1.4), **BAB II** (2.1–2.2), dasar **Fase 3** (Flyer & Video), **Fase 4** (Pameran & Feedback BAB IV 4.2) |

---

## 1. Masalah, Pengguna, & Posisi Produk (Bahan BAB I)

### 1.1 Rumusan Masalah & Peluang Nyata (`BAB I — 1.1`)
Mahasiswa tingkat akhir, pencari magang (*internship*), dan *fresh graduate* di Indonesia menghadapi tiga friksi utama saat mencari pekerjaan:
1. **Fragmentasi Informasi Lowongan:** Lowongan kerja dan magang tersebar di banyak portal berbeda (Glints, Karirhub Kemnaker, Tech in Asia Jobs, Kalibrr, Dealls, dll.) dengan format syarat, lokasi, dan kategori yang tidak seragam.
2. **Melamar Secara Acak (*Spray & Pray*) Tanpa Visibilitas Kecocokan:** Kandidat tidak tahu seberapa cocok profil/CV mereka terhadap kualifikasi suatu lowongan, tidak melihat *skill gap* spesifik yang membuat CV gugur di tahap screening ATS, dan sering menyusun surat lamaran generik.
3. **Pencarian Kata Kunci Kaku:** Portal konvensional memaksa pengguna bermain tebak-tebakan filter dan kata kunci manual, padahal pencari kerja sering berpikir dalam bahasa alami (*"cari kerjaan magang backend yang butuh skill golang remote"*).

### 1.2 Target Pengguna (`BAB I — 1.2`)
- **Pengguna Primer (B2C — Katalog & Tracker 100% Gratis, Fitur AI Berbasis Kredit):**
  - Mahasiswa tingkat akhir, pencari magang (*internship*), dan *fresh graduate* (usia ~19–25 tahun) di Indonesia.
  - **Fokus 6 Klaster Bidang Digital & Bisnis Mahasiswa:**
    1. `software-it` — Software Engineering, Web/Mobile, QA, IT Support, DevOps
    2. `data-analytics` — Data Analyst, Data Science, BI, Data Engineering
    3. `uiux-design` — UI/UX Design, Product Design, Graphic & Creative Digital
    4. `digital-marketing` — Social Media, Performance Marketing, SEO/Content, Copywriting
    5. `product-ops` — Product Management, Business Development, Operations, Project Support
    6. `finance-admin` — Finance, Accounting, Tax, HR/People Ops, Administration
- **Pengguna Sekunder (B2B & Ekosistem — Tanpa Dashboard HR di MVP):**
  - HR/Recruiter perusahaan, UMKM, serta pengelola Pusat Karier Kampus yang ingin menjangkau kandidat terkurasi dan memantau kesiapan talenta mahasiswa.
  - Di rilis MVP, segmen ini terwakili melalui narasi model bisnis, halaman informasi **Untuk Perusahaan & Kampus**, serta dukungan label **`Featured Partner`** yang dikelola dari Admin Dashboard.

### 1.3 Value Proposition & Positioning (`BAB I — 1.3` & `1.4`)
- **Positioning:** **Dual-Entry dengan Bias Kuat ke CV-First**.
  - *Guest (tanpa login)* langsung merasakan nilai agregator: dapat menelusuri, mencari, dan memfilter seluruh katalog lowongan multi-portal secara cepat (query database murni).
  - *Logged-in User* membuka inti keunggulan LamarIn: **AI Natural Language & Vector Search**, **Upload/Review CV otomatis**, **Ranking Lowongan Berbasis Vector + Skill Matching**, **On-Demand Deep Match Advice (Cached AI)**, **Draf Surat Lamaran Instan (Smart Template, 0 LLM)**, dan **Application Tracker** persisten.

---

## 2. Market & Competitor Reality Check

| Kompetitor | Segmen & Wedge Utama | Model Monetisasi | Friksi UX / Keterbatasan Utama | Celah Diferensiasi **LamarIn** |
|---|---|---|---|---|
| **JobStreet (by SEEK)** | Portal loker formal, korporat, & BUMN terbesar di Indonesia/SEA | B2B Employer listing & talent search (gratis B2C) | *Walled garden* (hanya loker di JobStreet); pencarian masih berbasis keyword/filter tradisional; tidak ada analisis *skill gap* CV lintas portal | Agregator **multi-portal** + pencarian bahasa alami (*vector search*) + skor kecocokan CV terboboti |
| **Glints Indonesia** | Loker startup, tech, magang, & *fresh graduate* SEA | B2B Recruitment / Employer-funded (gratis B2C) | Hanya menampilkan lowongan internal Glints; tidak melakukan *reverse job ranking* otomatis dari upload PDF CV dengan breakdown rumus skor | Menyatukan Glints bersama portal lain (Karirhub, TIA, Kalibrr, Dealls, dll.) dan me-ranking otomatis sesuai CV |
| **Dealls Indonesia** | Job board lokal + **AI CV Reviewer / ATS Checker** + mentoring | B2B Employer + ekosistem karier | Pesaing lokal terdekat, tetapi katalog terbatas pada ekosistem Dealls sendiri dan belum menawarkan pencarian semantik *natural language* lintas agregator + transparansi rumus bobot | **Multi-vendor aggregator** + **Hybrid NL Vector Search** + rumus skor transparan (`45/35/20`) + *Template Pintar Surat Lamaran* gratis |
| **Karirhub Kemnaker & Kalibrr** | Portal resmi pemerintah (Karirhub) & platform *skill assessment* (Kalibrr) | Pemerintah / B2B Employer | UX filter masih konvensional; belum ada review CV berbasis LLM atau draf surat lamaran instan yang disesuaikan CV | Mengagregasi data publik mereka ke dalam antarmuka modern berotak **AI CV Review** + `pgvector` |
| **Jobscan (Global)** | Spesialis ATS Resume-to-Job Scanner | **Freemium mahal** (`5 free scans/bln`, Premium `~$49.95/bln`) | Tidak menyediakan katalog loker Indonesia; user harus *copy-paste* deskripsi lowongan satu per satu; harga tidak ramah mahasiswa Indonesia | **100% gratis untuk B2C**, otomatis mencocokkan 1 CV terhadap ratusan lowongan Indonesia sekaligus |
| **Teal HQ (Global)** | Resume Builder + Job Tracker + AI Tailoring | Freemium / Langganan Teal+ (USD) | Fokus pasar AS/Inggris; masih bergantung pada simpan loker manual/ekstensi browser | Lokal Indonesia (UI Bahasa Indonesia, AI bilingual ID/EN) dengan katalog lowongan yang ter-scrape otomatis |

### Verifikasi Kelayakan Layanan Free-Tier (Arsitektur Rp0)
1. **Google Gemini API (`gemini-2.5-flash` + `gemini-embedding-001`):**
   - Tersedia **Free Tier ($0)** dengan dukungan native *Structured JSON Output* dan *multimodal PDF* (dapat membaca PDF hasil scan Canva!).
   - `gemini-embedding-001` mendukung **Matryoshka Representation Learning (MRL)** sehingga dimensi vector dapat dipangkas ke **`768`** (`outputDimensionality: 768`) + L2 normalization — menghemat ~4x ruang PostgreSQL `pgvector` dibanding 3072-dim dengan kualitas retrieval tetap tinggi.
   - **Catatan Limit & Privasi:** Batas RPM/TPM/RPD Free Tier dinamis per akun di Google AI Studio dan Google dapat memakai data Free Tier untuk peningkatan layanan. **Mitigasi (`Opsi A — Disiplin Kuota`):** (a) **Scraper Ingestion** dan **Parser Filter Pencarian AI** menggunakan parser deterministik + kamus skill + `gemini-embedding-001` saja (**0 panggilan Flash LLM**); (b) `gemini-2.5-flash` hanya dipakai pada **AI CV Review** & **Saran Taktis AI** (on-demand + cache permanen); (c) *smart caching* hash SHA-256 PDF & rate-limit ketat per user; (d) pengungkapan privasi eksplisit + opsi upgrade mudah ke Paid Tier via *Provider Abstraction*.
2. **Supabase (Free Tier):**
   - Mendukung PostgreSQL dengan ekstensi **`pgvector`** (HNSW index), Supabase Auth (Google OAuth + Email), dan Private Storage Bucket + Row Level Security (RLS).
   - **Batasan & Mitigasi:** Kuota DB 500 MB & Storage 1 GB dijaga melalui embedding 768-dim, auto-archive lowongan >30 hari, serta batas file PDF CV `<= 3 MB`. Kebijakan *inactivity pause* 7 hari pada Free Tier **termitigasi otomatis** karena GitHub Actions Cron Scraper menulis ke DB setiap hari.
3. **Vercel (Hobby / Free Tier):**
   - Menyediakan URL HTTPS publik stabil 24/7 untuk QR Code Flyer, Video, & Virtual Exhibition.
   - **Batasan & Mitigasi:** Karena batas durasi serverless function & payload request body (4.5 MB), **seluruh pekerjaan scraping berjalan di GitHub Actions Worker** (dipicu Cron atau `workflow_dispatch`), dan upload file PDF CV menggunakan **Direct Signed Upload URL ke Supabase Storage** agar tidak melewati limit body Vercel.
4. **GitHub Actions (Free Tier):**
   - Menjalankan scheduled cron harian & manual dispatch untuk multi-vendor scraper + normalisasi deterministik + `768-dim` embedding tanpa biaya VPS 24/7.

---

## 3. Model Bisnis Digital & Ekonomi Kreatif (`CPMK.10.1` — Bobot 43%)

1. **Value Creation:** Mengubah pencarian kerja/magang yang terfragmentasi dan spekulatif menjadi keputusan berbasis data melalui agregasi multi-sumber, pencarian bahasa alami (*vector search*), skor kecocokan CV yang transparan, dan pembuatan *cover letter* personal.
2. **Value Delivery:** Aplikasi web responsif (desktop & mobile) ber-URL HTTPS publik yang dapat diakses langsung melalui browser atau scan QR Code pada Flyer, Video, dan Virtual Exhibition.
3. **Value Capture (Freemium Berbasis Kredit AI + B2B Featured & Campus Partnership):**
   - **B2C Katalog & Tracker (100% Gratis Selamanya):** Penjelajahan seluruh katalog lowongan, detail + tautan ke portal asal, Application Tracker, & Draf Surat Lamaran Smart Template (`0` LLM) bebas biaya langganan bulanan.
   - **B2C Fitur AI Berbasis Kredit:** Pengguna terverifikasi mendapat **`+20` kredit awal**, misi gratis (Lengkapi Profil `+10`, Bagikan Kartu Skor `+5`, Check-In Harian `+2/hari` + bonus streak 7 hari `+6`, Upload Screenshot Komentar/Like YouTube `+15` melalui antrean verifikasi admin `/admin/credits`), Referral (`+15` pengundang / `+5` diundang setelah 1st AI CV Review), serta opsional **Top-Up Midtrans Snap** (`Paket Mini Rp10.000/18 cr`, `Starter Rp15.000/30 cr`, `Pejuang Rp29.000/70 cr`, `All-Out Rp59.000/160 cr`). Tarif pemakaian: AI CV Review `25` kredit (re-aktivasi SHA-256 lama `0` kredit), Pencarian Pintar AI `5` kredit (`2` jam pagination & edit chip gratis), Saran Taktis AI `3` kredit (buka ulang cache permanen `0` kredit), dengan **auto-refund** jika AI/DB gagal.
   - **B2B — Featured Job / Internship Slot:** UMKM/perusahaan membayar penempatan prioritas (*badge* `Featured Partner`, dikontrol lewat flag `is_featured` di Admin Dashboard) agar lowongan muncul di slot unggulan relevan.
   - **B2B — Campus Career Center Partnership:** Paket kemitraan kampus/program studi berupa laporan agregat anonim *Student Skill-Gap & Talent Readiness* (memetakan kesenjangan skill mahasiswa terhadap kebutuhan industri lokal).
4. **Data, Learning, & Metrik Keberhasilan (`0689-P02` & `BAB IV`):**
   - **Efisiensi Waktu:** Waktu menemukan ≥3 lowongan relevan turun dari pencarian manual lintas 4+ portal (~30–60 menit) menjadi **< 2 menit** lewat CV Matching / AI Search.
   - **Kualitas Relevansi:** Minimal **≥ 80%** responden pengunjung pameran menilai rekomendasi kecocokan & *skill gap* membantu perbaikan CV mereka.
   - **Pengalaman Pengguna:** Skor rata-rata kegunaan & kejelasan nilai bisnis **≥ 4.2 / 5.0** pada form masukan pengguna built-in.

---

## 4. Ruthless MVP Scoping (`P0 Plus`, `P1`, `Non-Goals`) & Matriks Akses

### 4.1 Matriks Kontrol Akses
| Fitur / Kapabilitas | Guest (Tanpa Login) | Logged-in User (Google / Email Terverifikasi) | Admin (`role = 'admin'`) |
|---|:---:|:---:|:---:|
| Browse katalog lowongan & detail + link lamar ke sumber asli | ✅ | ✅ | ✅ |
| Pencarian & filter terstruktur (query DB langsung) | ✅ | ✅ | ✅ |
| Halaman `/status`, *Cara Kerja AI*, *Partner B2B*, *Profil Tim*, & *Masukan* (`/feedback`) | ✅ | ✅ | ✅ |
| **AI Natural Language & Vector Search** (*"cari kerjaan butuh golang"*) | 🔒 (CTA Login) | ✅ (`5` kredit/kueri baru; `2` jam pagination & chip-edit gratis; auto-refund jika gagal) | ✅ |
| **Upload File PDF CV** → AI CV Review & Extraction | 🔒 | ✅ (`25` kredit; re-aktivasi SHA-256 lama `0` kredit; auto-refund jika gagal) | ✅ |
| **Two-Stage Vector Job Matching** (45/35/20) + *Matched/Missing Skills* | 🔒 | ✅ (`0` kredit) | ✅ |
| **On-Demand Deep LLM Match Advice** per lowongan | 🔒 | ✅ (`3` kredit; buka ulang cache permanen `0` kredit; auto-refund jika gagal) | ✅ |
| **Draf Surat Lamaran (Smart Template · 0 LLM)** `ID`/`EN` + 3 Tone | 🔒 | ✅ (Instan, Unlimited, `0` kredit) | ✅ |
| **Application Tracker** + Preview/Download PDF CV + **Hapus Semua Data (1-klik)** | 🔒 | ✅ (Owned via RLS, `0` kredit) | ✅ |
| **`/credits` (Dompet Kredit, Check-In, Misi YouTube, Referral, & Top-Up Midtrans)** | 🔒 | ✅ (`+20` awal, misi gratis, referral `LMR-*`, Snap top-up) | ✅ |
| **`/admin/scraper`, `/admin/jobs`, `/admin/credits`, & `/admin/feedback`** (Monitor Scraper & Trigger GitHub Actions, Kelola & Kurasi Loker, Verifikasi Misi YouTube, Moderasi Masukan, & Monitoring Order) | ❌ | ❌ | ✅ |

> **Catatan Demo Pameran & Anti-Bypass:** Tidak ada tombol *1-klik Akun Demo publik* (menutup celah spam & penyalahgunaan kuota LLM). Guest tetap dapat mengeksplorasi seluruh katalog & filter DB tanpa login; pendaftaran **Email + Kata Sandi wajib melalui verifikasi tautan inbox** (`/verify-email`) sebelum sesi atau fitur AI terbuka (tidak dapat di-bypass lewat API/direct URL). Untuk masuk cepat saat demo langsung, presenter/pengunjung dapat login dengan akun terverifikasi (Email atau **Google OAuth** jika aktif) lalu mengunggah file PDF CV di Studio CV.

### 4.2 Bucket Scope
- **P0 Plus (Wajib Rilis MVP — Sebelum Flyer, Video, & Pameran):**
  1. **Multi-Vendor Polite Scraper Engine** (Adapter Pattern, Scheduled GitHub Actions Cron 1x/hari, `content_hash` deduplication, parser/kamus skill & ringkasan 2 kalimat deterministik — **0 Flash LLM**, `768-dim` embedding ke `pgvector`, auto-archive 30 hari, Snapshot Guard).
  2. **Katalog Agregator & Filter DB (Guest + User):** Search keyword SQL, filter Klaster Bidang (6 klaster), Tipe (`Magang`, `Full-time`, `Part-time`, `Kontrak`, `Freelance`), Mode (`Remote`, `Hybrid`, `Onsite`), Lokasi/Kota, Sumber Portal, dan prioritas `Featured Partner`.
  3. **AI Natural Language & Vector Search (Login-Only):** Prompt bahasa alami → **Parser Filter Deterministik** (`Filter terdeteksi:`) + `gemini-embedding-001` (`768-dim`) `pgvector` Hybrid Search (**0 Flash LLM**), menampilkan chip filter yang dipahami agar transparan.
  4. **AI CV Review, Ekstraksi Profil Opsional, & Privacy Vault (Login-Only):** Upload PDF-only (≤3 MB ke Supabase Storage Private Bucket; ekstraksi PDF → teks mentah via `unpdf` + **fallback multimodal Gemini** untuk PDF scan Canva), disertai input **`target_role` Opsional** (dengan *auto-detect fallback* jika kosong). AI mengekstrak data profil terstruktur (identitas/kontak, pengalaman kerja & industri, pendidikan, lama pengalaman/YoE, dan skill — **seluruh field opsional & dapat ditinjau/diedit**), lalu menghasilkan **Skor Total (0–100) + Skor 4 Bagian + Review General + Review Poin per Bagian (`✓`/`⚠`) + Saran Rewrite**, inspeksi **Lihat Teks PDF**, tombol **Bagikan Hasil Review** (kartu sosmed `Feed 1:1` / `Story 9:16` dengan privasi default sembunyikan nama & kontak), serta **Hapus CV & Data Saya (1-klik)**.
  5. **Two-Stage Transparent Job Matching (Login-Only):** Stage 1 `pgvector` HNSW top-K retrieval → Stage 2 **Rumus Transparan (`45% Vector + 35% Skill Overlap + 20% Level/Mode/Lokasi Fit`)** + visual breakdown + *Matched/Missing Skills* + tombol **Analisis Mendalam AI** (*on-demand*, di-cache permanen di DB).
  6. **Draf Surat Lamaran Instan (Login-Only, Smart Template — 0 LLM):** Menyusun draf surat lamaran otomatis secara deterministik dari profil CV × data lowongan (pilih bahasa `ID`/`EN`, tone `Formal`/`Semi-Formal`/`Startup Santai`, + variasi kalimat instan), bisa diedit, disalin, & disimpan ke riwayat tanpa memakan kuota LLM.
  7. **Application Tracker (Login-Only):** Simpan lowongan & ubah status (`Disimpan` → `Dilamar` → `Wawancara` → `Penawaran` / `Ditolak`) beserta catatan pribadi di DB.
  8. **Admin Panel (`/admin/scraper`, `/admin/jobs`, `/admin/feedback`) & Public Status (`/status`):** Monitoring `scrape_runs` per vendor, log error, & tombol **Trigger Sync Manual** via GitHub Actions `workflow_dispatch` di `/admin/scraper`; manajemen & kurasi lowongan (`active`/`archived` & `is_featured`) di `/admin/jobs`; serta rekap & moderasi **Masukan** (dengan ekspor CSV untuk BAB IV 4.2) di `/admin/feedback`.
  9. **Halaman Ekosistem `0689` & Form Masukan Built-In:** Halaman *Cara Kerja AI & Transparansi Skor*, *Untuk Perusahaan & Kampus (Model Bisnis B2B)*, *Profil Tim*, serta halaman *Beri Masukan* (`/feedback`) yang tersimpan di Supabase.
- **P1 (Post-Launch / Pasca Tugas Akhir):**
  - Multi-CV A/B comparison & version history lengkap.
  - Email / WhatsApp Job Alert otomatis saat ada lowongan baru dengan match ≥80%.
  - Portal Self-Service B2B untuk HR/Kampus + integrasi payment gateway.
  - Ekstraksi file `.docx` native & *tailored resume bullet exporter* ke PDF.
- **Non-Goals (Dipotong Tegas di v1):**
  - Dashboard HR/Recruiter multi-tenant dengan RBAC perusahaan.
  - Langganan berulang otomatis (*auto-debit / recurring subscription*) — monetisasi B2C memakai sistem kredit *pay-as-you-go* via Midtrans Snap + misi gratis.
  - *Live on-demand scraping* saat request HTTP user (berisiko timeout & diblokir).
  - Multi-bahasa UI switch (UI dikunci Bahasa Indonesia; AI Engine tetap bilingual ID/EN).
  - Microservices terpisah atau Vector DB eksternal (cukup `pgvector` dalam PostgreSQL Supabase).

---

## 5. Lean Technical Architecture

### 5.1 Diagram Arsitektur End-to-End (Hybrid Free-Tier + Midtrans Snap)

```text
                        ┌──────────────────────────────────────────────┐
                        │        Pengguna (Desktop / Mobile / QR)      │
                        └──────────────────────┬───────────────────────┘
                                               │ HTTPS
                                               ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                      VERCEL (Hobby / Free Tier) — Monorepo TS                     │
│  Next.js App Router (UI Bahasa Indonesia + Route Handlers)                        │
│  • Guest Routes: /, /jobs, /jobs/[id], /status, /cara-kerja, /partner, /tim       │
│  • Auth Routes: /login, /register, /verify-email, /auth/confirm, /auth/callback   │
│  • User Routes (Verified Auth): /ai-search, /cv, /cv/share, /tracker, /credits    │
│  • Admin Routes (Role=admin): /admin, /admin/jobs, /admin/scraper, /admin/feedback│
└───────────────┬─────────────────────────────┬──────────────────────────┬──────────┘
                │ Drizzle / Supabase SDK      │ Gemini / Midtrans API    │ GitHub REST API
                ▼                             ▼                          ▼
┌─────────────────────────────────┐  ┌────────────────────────┐  ┌─────────────────────────┐
│     SUPABASE (Free Tier)        │  │  GEMINI + MIDTRANS     │  │  GITHUB ACTIONS (Free)  │
│  • PostgreSQL 15+ & pgvector    │  │  • gemini-2.5-flash    │  │  • Cron 1x/hari 02:00   │
│    (HNSW 768-dim cosine index)  │  │    & embedding-001     │  │    WIB (keep-alive DB)  │
│  • Auth (Google / Verified Mail)│  │  • Midtrans Snap API   │  │  • Manual dispatch      │
│  • Private Storage (cv-files &  │  │    (Production + SHA512│  │  • Worker TS: Multi-    │
│    mission-proofs)              │  │     Webhook Verify)    │  │    Vendor Adapters →    │
│  • Strict RLS + Credit Ledger   │  └───────────▲────────────┘  │    Dedup → Rule Extract │
└───────────────▲─────────────────┘              └───────────────┤    → Embed → Upsert DB  │
                └────────────────────────────────────────────────┴─────────────────────────┘
```

### 5.2 Struktur Monorepo (`/data/work/self-project/lamarin`)

```text
lamarin/
├── .github/workflows/
│   └── scrape-jobs.yml              # Cron 1x/hari (19:00 UTC / 02:00 WIB) + workflow_dispatch
├── docs/
│   ├── PRD.md                       # Dokumen ini
│   └── DEV_LOG.md                   # Log Vibe Coding, Role Prompting, & Testing (BAB II 2.3)
├── packages/
│   ├── db/                          # Drizzle schema, migrations (0000–0005), credit ledger, pgvector helpers
│   ├── ai/                          # Provider abstraction (Gemini 2.5 Flash untuk 2 fitur inti + Embedding 768-dim), Zod schemas, prompts, smart template & scoring engine
│   └── scraper/                     # Adapter interface, multi-vendor adapters, polite rate-limiter, hash dedup, rule-based normalizer, CLI runner
├── apps/
│   └── web/                         # Next.js (App Router) + Tailwind CSS + Supabase SSR Auth + API Routes + Midtrans Snap Checkout & Webhook
└── package.json                     # pnpm workspaces
```

### 5.3 Multi-Vendor Scraper Engine & Lifecycle Lowongan
- **Adapter Contract (`JobScraperAdapter`):**
  - Setiap vendor mengimplementasikan `fetchListings(config): Promise<RawScrapedJob[]>` dengan *polite delay* (1–2 detik/request), `User-Agent` transparan, timeout keras, dan penghormatan terhadap `robots.txt` / endpoint publik.
- **Daftar Vendor Modular (Target Kaya Sampel Lintas 6 Klaster):**
  - **Inti Indonesia:**
    1. `glints` — **Glints Indonesia** (tech, magang, startup, bisnis, desain, marketing)
    2. `karirhub` — **Karirhub Kemnaker** (lowongan & magang nasional lintas bidang)
    3. `techinasia` — **Tech in Asia Jobs** (startup & ekosistem digital Indonesia/regional)
  - **Ekspansi Modular (Diuji & Diaktifkan Sesuai Verifikasi Endpoint Live):**
    4. `kalibrr` — **Kalibrr Indonesia** (korporat, *fresh graduate*, internship)
    5. `dealls` — **Dealls Indonesia** (startup, FMCG, tech, magang)
    6. `remotive` / `arbeitnow` — Feed API publik resmi untuk *remote tech/digital* global (ditandai `work_mode = 'remote'` & badge sumber jelas).
- **Pipeline Ingestion Hemat Kuota Gemini Free Tier (`0 Flash LLM`):**
  1. Fetch listing mentah per vendor → normalisasi URL kanonis (`source_url`) & hitung `content_hash = sha256(title + company + location + description_raw)`.
  2. **Deduplication Gate:**
     - Jika `(source_portal, external_id)` sudah ada **dan** `content_hash` sama → cukup update `last_seen_at = now()`, **0 panggilan API**.
     - Jika baru atau `content_hash` berubah → masukkan ke antrean normalisasi & vector indexing (dengan *per-run cap* default maks **25 job baru per vendor per run** & *pacing* agar batch embedding tetap aman di Free Tier).
  3. **Normalisasi & Ekstraksi Deterministik (`0 Flash LLM`):** Adapter metadata + kamus sinonim skill/klaster/kota mengekstrak `category_cluster` (1 dari 6 klaster), `employment_type`, `work_mode`, `experience_level`, `city`, `required_skills[]`, `preferred_skills[]`, `salary_min/max`, serta **ringkasan 2 kalimat deterministik** (`Ringkasan Peran`) langsung dari deskripsi lowongan bersih.
  4. **Vector Embedding (`gemini-embedding-001`, `outputDimensionality: 768` + L2 normalize):** Representasi teks terstruktur (`title + cluster + level + required_skills + preferred_skills + summary_short`) diindeks ke `jobs.embedding` (*Diindeks Vector*).
  5. **Auto-Archive & Snapshot Guard:**
     - Lowongan dengan `last_seen_at < now() - interval '30 days'` diubah ke `status = 'archived'`.
     - **Snapshot Guard:** Jika sebuah vendor gagal total (`jobs_found = 0` karena perubahan DOM/blokir sementara), worker mencatat status `'failed'` di `scrape_runs` dan **tidak** mengarsipkan paksa lowongan lama dari vendor tersebut agar katalog tetap hidup.

### 5.4 Mesin Analisis CV, Vector Matching (45/35/20), & AI NL Search

#### Matriks Penggunaan LLM (`Opsi A — Maksimal 2 Fitur Flash LLM + Embedding Only`)
Agar kuota `gemini-2.5-flash` Free Tier tidak habis oleh fitur berulang atau background job, arsitektur dikunci menjadi **3 lapisan tegas**:

| Lapisan | Fitur / Operasi | Model / Mesin | Tarif Kredit & Strategi Hemat |
|---|---|---|---|
| **Flash LLM (2 Fitur Inti Saja)** | **1. AI CV Review & Ekstraksi Profil** (`/cv`) | `gemini-2.5-flash` (1 JSON call; multimodal PDF *hanya* fallback scan `<120` char) | **`25` kredit** (auto-refund jika gagal); **SHA-256 PDF cache/re-aktivasi = `0` kredit & `0` LLM**; edit profil `PATCH /api/cv/[id]` re-embed = **`0` kredit**. |
| **Flash LLM (2 Fitur Inti Saja)** | **2. Saran Taktis AI per Lowongan** (`/jobs/[id]`) | `gemini-2.5-flash` (1 JSON call *on-demand*) | **`3` kredit** (auto-refund jika gagal) + **cache permanen** di `job_match_reviews` (`Tersimpan · Cache AI`, buka ulang = `0` kredit). |
| **Embedding Only (`0 Flash LLM`)** | **Scraper Ingestion Harian** & **Pencarian Pintar AI** (`/ai-search`) | Adapter/Parser Deterministik + `gemini-embedding-001` (`768-dim`) | Worker scraper: `content_hash` dedup + max 25 job baru/vendor/run; NL Search: **`5` kredit** per kueri baru (`Muat Lebih Banyak` & ubah chip filter dalam sesi `2` jam = `0` kredit). |
| **0 AI Request (100% Gratis & Lokal / SQL / Template)** | **Draf Surat Lamaran (`Template Pintar · Instan`)**, **Katalog & Filter**, **Skor `45/35/20`**, **`Ringkasan Peran`**, **Share Card `/cv/share`**, & **Tracker `/tracker`** | SQL / `pgvector` HNSW / Rumus Deterministik / Smart Template (`ID`/`EN`, 3 tone + `Variasi Kalimat`) | **Unlimited & `0` kredit**, bebas kuota API. |

#### A. AI CV Review, Target Posisi Opsional, & Ekstraksi Profil (`PDF → Teks → Profil → Review`)
1. User login → unggah **File PDF CV (≤ 3 MB)**, plus input opsional **`Target Pekerjaan yang Dilamar`** (quick chips mis. `Backend`, `UI/UX`, `Data Analyst`, atau **`Otomatis`**).
   - **Perilaku Target Pekerjaan Opsional:** Jika user mengisi target pekerjaan (mis. `"Backend Engineer Intern"`), AI mengkalibrasi review, gap skill, dan skor bagian *Skill & Kesesuaian Target* secara spesifik terhadap peran tersebut. Jika dikosongkan/`Otomatis`, AI melakukan *auto-detect* peran & bidang paling relevan dari isi CV agar review tetap akurat tanpa memaksa user menebak jabatan.
2. **Tahap 1 — Konversi PDF → Teks Mentah & Transparansi:**
   - Browser mengunggah file PDF via `multipart/form-data` ke server (`POST /api/cv/analyze`), lalu server memvalidasi magic bytes `%PDF-` dan menyimpannya ke Supabase Private Bucket `cv-files/{user_id}/{uuid}.pdf`.
   - Server mengekstrak `raw_text` memakai `unpdf`.
   - **Deteksi PDF Scan (Canva/Gambar):** Jika hasil teks `< 120 karakter`, server mengirim buffer PDF ke **`gemini-2.5-flash` Multimodal PDF** untuk membaca teks mentah sebelum analisis struktur CV.
   - `raw_text` disimpan pada `cv_profiles` dan selalu dapat diperiksa ulang oleh user lewat toggle **Lihat Teks PDF** (`Tahap 1 · Konversi PDF → Teks Mentah`).
3. **Tahap 2 — Ekstraksi Profil Terstruktur (Semua Field Opsional & Dapat Diedit):**
   - `gemini-2.5-flash` (JSON mode, tervalidasi Zod) mengekstrak `parsed_json` di mana seluruh field profil bersifat opsional/nullable agar tahan terhadap CV mahasiswa dengan format beragam:
     - `target_role_used?: string | null` dan `target_role_source: 'user' | 'auto_detected'`
     - `identity?: { full_name?: string | null; email?: string | null; phone?: string | null; location?: string | null }`
     - `years_of_experience?: number | null` *(YoE)* dan `primary_industry?: string | null`
     - `work_experiences?: Array<{ company?: string | null; role?: string | null; industry?: string | null; start_date?: string | null; end_date?: string | null; skills?: string[]; description?: string | null }>`
     - `educations?: Array<{ institution?: string | null; degree_major?: string | null; start_year?: string | null; end_year?: string | null; achievements?: string | null }>`
     - `skills: string[]` *(kanonis lowercase untuk matching + label tampil)*
     - `headline?: string | null`, `summary?: string | null`, `inferred_level?: 'intern' | 'fresh_grad' | 'junior' | 'mid' | null`, `inferred_clusters?: string[]`, `preferred_city?: string | null`
   - User dapat mengoreksi atau melengkapi data hasil ekstrak maupun mengubah target pekerjaan lalu memicu review ulang (`PATCH /api/cv/[id]`).
4. **Tahap 3 — Skor Total, Review per Bagian, & Kartu Bagikan ke Sosmed (`/cv/share`):**
   - Menghasilkan `review_json` tervalidasi Zod berisi:
     - `overall_score` (`0–100`), `readiness_label` (`Siap Melamar | Perlu Poles | Butuh Perbaikan`), `general_review[]` (ringkasan poin review umum terhadap CV & target posisi).
     - `sections`: 4 bagian terstruktur — `profile_contact` (*Profil & Kontak*), `work_experience` (*Pengalaman Kerja & Proyek*), `education_achievements` (*Pendidikan & Prestasi*), dan `skills_target_fit` (*Skill & Kesesuaian Target*) — masing-masing berisi `score` (`0–100`), `positives[]` (`✓`), dan `improvements[]` (`⚠`).
     - `rewrite_suggestions[]` (contoh *Before `Kalimat Saat Ini` → After `Saran AI`* berbasis metrik).
   - **Shareable Social Score Card (`/cv/share` / modal Share):** User dapat mengekspor/membagikan ringkasan skor AI CV Review (skor total + 4 skor bagian + kutipan saran utama) dalam format **Feed 1:1 (LinkedIn/X)** atau **Story 9:16 (IG/TikTok)** maupun **Salin Teks**, dengan **toggle privasi default ON (`hide_personal_info = true`)** yang otomatis menyamarkan nama lengkap, email, nomor HP, dan kontak pribadi sebelum dibagikan.
5. Buat embedding CV `768-dim` (L2 normalized) dari ringkasan profil + target peran + skills + pengalaman → simpan ke `cv_profiles` untuk langsung menggerakkan ranking lowongan `45/35/20` (*Stage B* di bawah).
6. Unggahan file PDF identik (hash `file_sha256` + `target_role` sama) langsung memulihkan hasil review & embedding tersimpan di DB (instan `<200ms`, 0 token Gemini).

#### B. Two-Stage Transparent Matching Formula
- **Stage 1 — Fast Candidate Retrieval (`<100ms`):** Query `pgvector` HNSW di tabel `jobs` (`status = 'active'`, plus filter opsional user) mengambil **Top 30 kandidat** berdasarkan `1 - (jobs.embedding <=> cv_profiles.embedding)`.
- **Stage 2 — Explainable Weighted Scoring (0–100%):**
  $$\text{Overall Score} = \text{round}\big(0.45 \times S_{\text{vector}} + 0.35 \times S_{\text{skill}} + 0.20 \times S_{\text{fit}}\big)$$
  - **$S_{\text{vector}}$ (Bobot 45%):** `clamp(((cosine_similarity - 0.35) / 0.55) * 100, 0, 100)` — mengkalibrasi rentang cosine embedding nyata (`0.35–0.90`) ke skala intuitif `0–100`.
  - **$S_{\text{skill}}$ (Bobot 35%):** Rasio kecocokan skill CV terhadap `required_skills` (bobot 80%) + `preferred_skills` (bobot 20%) setelah normalisasi kamus sinonim ringan (`go`↔`golang`, `ts`↔`typescript`, `pg`↔`postgresql`, `figma`/`ui design`, dll.). Menghasilkan daftar eksplisit **`matched_skills[]`** dan **`missing_skills[]`**.
  - **$S_{\text{fit}}$ (Bobot 20%):** Kecocokan level pengalaman (`intern`/`fresh_grad`/`junior`, termasuk jembatan preferensi `internship` pada tipe pekerjaan agar lowongan magang tidak terkena penalti level), kecocokan klaster bidang, kesesuaian lokasi/mode kerja, serta penyesuaian deterministik dari `preferred_roles`, `preferred_employment_types`, dan `preferred_experience_levels`.
- **On-Demand Deep LLM Match Advice (`Saran Taktis AI`):** Saat user mengklik *"Analisis Mendalam Kecocokan"* pada suatu lowongan, backend mengecek cache `job_match_reviews(cv_profile_id, job_id)`. Jika belum ada (dan saldo `3` kredit mencukupi), panggil `gemini-2.5-flash` untuk menghasilkan saran taktis spesifik (*mengapa cocok, celah terpenting, 2 poin CV yang perlu ditonjolkan, dan 3 pertanyaan wawancara kemungkinan besar muncul*) lalu simpan permanen ke DB (`Tersimpan · Gratis Dibuka Ulang`), dengan auto-refund bila gagal.

#### C. Hybrid AI Natural Language Search (`POST /api/search/ai` — `0 Flash LLM`, Embedding Only)
1. User login mengetik prompt bebas, mis: *"cari kerjaan magang backend yang memerlukan skill golang remote di jakarta"*.
2. **Parser Filter Deterministik (`0 Flash LLM`):** Kamus sinonim & rule-based parser mengekstrak secara instan (`<5ms`):
   - `semantic_query`: `"backend developer golang"`
   - `filters`: `{ employment_type: "internship", work_mode: "remote", city: "Jakarta", category_cluster: "software-it", required_skills: ["golang"] }` *(ditampilkan sebagai chip **`Filter terdeteksi:`** agar transparan)*
3. Buat embedding `768-dim` (`gemini-embedding-001`) dari `semantic_query` → jalankan query gabungan **SQL Structured Filters + `pgvector` Cosine Similarity** (+ boost bila `required_skills` cocok).
4. **Smart Relaxation Fallback:** Jika filter keras menghasilkan `0` lowongan (mis. tidak ada magang Golang yang sekaligus *remote* dan berkantor di Jakarta), sistem otomatis melonggarkan filter kota/mode secara bertahap sambil menampilkan banner transparan *"Filter lokasi diperluas agar hasil tetap relevan"*.

---

## 6. Data Model Exact (PostgreSQL + `pgvector`)

Ekstensi wajib: `CREATE EXTENSION IF NOT EXISTS vector;`, `CREATE EXTENSION IF NOT EXISTS pg_trgm;`.

### 6.1 Tabel & Constraint

1. **`profiles`** *(sinkron otomatis via trigger `auth.users` insert & update)*
   - `id uuid PK REFERENCES auth.users(id) ON DELETE CASCADE`
   - `email text NOT NULL`, `full_name text`, `avatar_url text`
   - `email_verified_at timestamptz` *(sinkron otomatis dari `auth.users.email_confirmed_at`)*
   - `role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))`
   - `preferred_city text`, `preferred_work_mode text`, `preferred_clusters text[] DEFAULT '{}'`
   - `preferred_roles text[] NOT NULL DEFAULT '{}'` *(maks. 5 target posisi)*, `preferred_employment_types text[] NOT NULL DEFAULT '{}'` (`internship | full_time | part_time | contract | freelance`), `preferred_experience_levels text[] NOT NULL DEFAULT '{}'` *(di UI/API hanya `fresh_grad | junior | mid | senior`; opsi `Magang / Intern` dikelola khusus melalui `preferred_employment_types` agar tidak duplikat, sementara DB check constraint menjaga kompatibilitas historis `intern`)*, `preferred_salary_min integer`, `prefer_salary_disclosed boolean NOT NULL DEFAULT false`
   - `created_at timestamptz DEFAULT now()`, `updated_at timestamptz DEFAULT now()`

2. **`jobs`**
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `source_portal text NOT NULL` *(e.g. `'glints'`, `'karirhub'`, `'techinasia'`, `'kalibrr'`, `'dealls'`, `'remotive'`)*
   - `external_id text NOT NULL`
   - `source_url text NOT NULL UNIQUE`
   - `content_hash text NOT NULL`
   - `title text NOT NULL`, `company_name text NOT NULL`, `company_logo_url text`
   - `location_raw text`, `city text`
   - `work_mode text NOT NULL DEFAULT 'onsite' CHECK (work_mode IN ('remote', 'hybrid', 'onsite'))`
   - `employment_type text NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('internship', 'full_time', 'part_time', 'contract', 'freelance'))`
   - `category_cluster text NOT NULL CHECK (category_cluster IN ('software-it', 'data-analytics', 'uiux-design', 'digital-marketing', 'product-ops', 'finance-admin'))`
   - `experience_level text NOT NULL DEFAULT 'fresh_grad' CHECK (experience_level IN ('intern', 'fresh_grad', 'junior', 'mid', 'senior'))`
   - `salary_min integer`, `salary_max integer`, `salary_currency text DEFAULT 'IDR'`
   - `description_raw text NOT NULL`, `summary_short text`
   - `required_skills text[] NOT NULL DEFAULT '{}'`, `preferred_skills text[] NOT NULL DEFAULT '{}'`
   - `requirements_json jsonb NOT NULL DEFAULT '{}'`
   - `embedding vector(768)`
   - `is_featured boolean NOT NULL DEFAULT false`
   - `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'))`
   - `posted_at timestamptz`, `last_seen_at timestamptz NOT NULL DEFAULT now()`, `scraped_at timestamptz NOT NULL DEFAULT now()`
   - `created_at timestamptz DEFAULT now()`, `updated_at timestamptz DEFAULT now()`
   - **Unique Constraint:** `UNIQUE (source_portal, external_id)`
   - **Hot-Path Indexes:**
     - `idx_jobs_embedding_hnsw` — `USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)`
     - `idx_jobs_active_filters` — `BTREE (status, is_featured DESC, category_cluster, employment_type, work_mode, last_seen_at DESC)`
     - `idx_jobs_required_skills_gin` — `GIN (required_skills)`
     - `idx_jobs_title_trgm` — `GIN (title gin_trgm_ops)` *(percepatan search guest)*

3. **`scrape_runs`**
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `triggered_by text NOT NULL CHECK (triggered_by IN ('cron', 'manual'))`
   - `triggered_by_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL`
   - `github_run_id text`
   - `source_portal text NOT NULL`
   - `status text NOT NULL CHECK (status IN ('queued', 'running', 'success', 'partial', 'failed'))`
   - `jobs_found integer NOT NULL DEFAULT 0`, `jobs_inserted integer NOT NULL DEFAULT 0`, `jobs_updated integer NOT NULL DEFAULT 0`, `jobs_archived integer NOT NULL DEFAULT 0`, `vector_indexed_count integer NOT NULL DEFAULT 0`
   - `error_summary text`, `logs_json jsonb NOT NULL DEFAULT '[]'`
   - `started_at timestamptz DEFAULT now()`, `finished_at timestamptz`
   - **Index:** `BTREE (source_portal, started_at DESC)`

4. **`cv_profiles`**
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
   - `label text NOT NULL DEFAULT 'CV Utama'`
   - `target_role text` *(nullable; target posisi opsional dari user atau hasil auto-detect AI)*
   - `target_role_source text NOT NULL DEFAULT 'auto_detected' CHECK (target_role_source IN ('user', 'auto_detected'))`
   - `source_type text NOT NULL DEFAULT 'pdf'` *(aplikasi & API hanya menerima `'pdf'`; kolom `preset_key` tidak dipakai)*
   - `storage_path text` *(diisi untuk berkas PDF di bucket privat `cv-files`)*
   - `file_name text`, `file_size_bytes integer`
   - `raw_text text NOT NULL`
   - `parsed_json jsonb NOT NULL` *(seluruh field identitas/kontak, YoE, industri, work_experiences, educations, skills bersifat opsional)*
   - `review_json jsonb NOT NULL` *(overall_score, general_review[], 4 section scores + positives/improvements per bagian, rewrite_suggestions[])*
   - `embedding vector(768) NOT NULL`
   - `is_active boolean NOT NULL DEFAULT true`
   - `created_at timestamptz DEFAULT now()`, `updated_at timestamptz DEFAULT now()`
   - **Index:** `BTREE (user_id, is_active DESC, created_at DESC)`

5. **`job_match_reviews`** *(cache skor & deep LLM advice)*
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
   - `cv_profile_id uuid NOT NULL REFERENCES cv_profiles(id) ON DELETE CASCADE`
   - `job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE`
   - `overall_score smallint NOT NULL CHECK (overall_score BETWEEN 0 AND 100)`
   - `vector_score smallint NOT NULL`, `skill_score smallint NOT NULL`, `fit_score smallint NOT NULL`
   - `matched_skills text[] NOT NULL DEFAULT '{}'`, `missing_skills text[] NOT NULL DEFAULT '{}'`
   - `deep_advice_json jsonb`
   - `created_at timestamptz DEFAULT now()`
   - **Unique Constraint:** `UNIQUE (cv_profile_id, job_id)`

6. **`cover_letters`**
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
   - `cv_profile_id uuid REFERENCES cv_profiles(id) ON DELETE SET NULL`
   - `job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE`
   - `tone text NOT NULL DEFAULT 'semi-formal' CHECK (tone IN ('formal', 'semi-formal', 'startup'))`
   - `language text NOT NULL DEFAULT 'id' CHECK (language IN ('id', 'en'))`
   - `content text NOT NULL`
   - `created_at timestamptz DEFAULT now()`, `updated_at timestamptz DEFAULT now()`
   - **Index:** `BTREE (user_id, created_at DESC)`

7. **`saved_applications`** *(Application Tracker)*
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
   - `job_id uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE`
   - `status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved', 'applied', 'interview', 'offer', 'rejected'))`
   - `notes text DEFAULT ''`
   - `applied_at timestamptz`
   - `created_at timestamptz DEFAULT now()`, `updated_at timestamptz DEFAULT now()`
   - **Unique Constraint:** `UNIQUE (user_id, job_id)`
   - **Index:** `BTREE (user_id, status, updated_at DESC)`

8. **`ai_usage_logs`** *(Rate-limit & audit biaya)*
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
   - `action_type text NOT NULL CHECK (action_type IN ('cv_review', 'nl_search', 'deep_match'))`
   - `status text NOT NULL CHECK (status IN ('success', 'fallback', 'rate_limited', 'error'))`
   - `latency_ms integer`, `created_at timestamptz DEFAULT now()`
   - **Index:** `BTREE (user_id, action_type, created_at DESC)`

9. **`exhibition_feedback`** *(Data nyata BAB IV 4.2)*
   - `id uuid PK DEFAULT gen_random_uuid()`
   - `user_id uuid REFERENCES profiles(id) ON DELETE SET NULL`
   - `visitor_name text NOT NULL`, `visitor_role text NOT NULL` *(Mahasiswa / Fresh Grad / Dosen / Praktisi / Umum)*
   - `rating_usability smallint NOT NULL CHECK (rating_usability BETWEEN 1 AND 5)`
   - `rating_ui smallint NOT NULL CHECK (rating_ui BETWEEN 1 AND 5)`
   - `rating_business_value smallint NOT NULL CHECK (rating_business_value BETWEEN 1 AND 5)`
   - `comment text`
   - `created_at timestamptz DEFAULT now()`

### 6.2 Ringkasan RLS (Row Level Security)
- Helper database `public.is_verified_user()` (`SECURITY DEFINER`, memeriksa `EXISTS (SELECT 1 FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL)`): memastikan akun email yang belum mengklik tautan verifikasi tidak dapat membaca/menulis tabel privat maupun storage meski mencoba memanggil API Supabase secara langsung.
- `jobs`: `SELECT` publik untuk `status = 'active'`; `INSERT/UPDATE/DELETE` hanya `service_role` atau `profiles.role = 'admin'`.
- `scrape_runs`: `SELECT` terbatas (summary kolom non-sensitif via view/API `/status`); akses penuh & mutasi hanya `admin`/`service_role`.
- `cv_profiles`, `job_match_reviews`, `cover_letters`, `saved_applications`, `ai_usage_logs`: `ALL` ketat hanya saat `auth.uid() = user_id AND public.is_verified_user()`.
- `exhibition_feedback`: `INSERT` publik/authenticated (rate-limited per IP); `SELECT` agregat & daftar lengkap hanya `admin`.
- **Supabase Storage `cv-files` (Private Bucket):** Hanya pemilik folder `{auth.uid()}/*` dengan `public.is_verified_user()` yang dapat `INSERT`, `SELECT`, dan `DELETE`.

---

## 7. API & Auth Surface

Semua request payload divalidasi dengan **Zod** dan mengembalikan format error konsisten `{ error: { code, message, details? } }`.

### 7.1 Public / Guest & Auth Callback Endpoints
| Method & Path | Auth | Deskripsi & Contract Ringkas |
|---|---|---|
| `GET /api/jobs` | Public | Filter DB murni: `?q=&cluster=&type=&mode=&city=&source=&featured=&page=&limit=`. Returns `{ items, total, facets }`. |
| `GET /api/jobs/[id]` | Public | Detail 1 lowongan lengkap (`description_raw`, `summary_short`, `required_skills`, `source_url`, dll.). |
| `GET /api/status` | Public | Statistik agregasi read-only: total lowongan aktif per vendor, waktu sync terakhir per vendor, dan status pipeline. |
| `POST /api/feedback` | Public | Submit form masukan (`/feedback`: `visitor_name`, `visitor_role`, 3 rating `1–5`, `comment`), dilindungi rate-limit IP. |
| `GET /auth/confirm` | Public (Token) | Verifikasi PKCE token email (`token_hash`, `type` = `signup`\|`recovery`\|`email`) via `supabase.auth.verifyOtp(...)`, validasi path relatif `next` (anti open-redirect), lalu arahkan ke `/cv` atau `/reset-password`. |
| `GET /auth/callback` | Public (OAuth) | Tukar `code` Google OAuth via `supabase.auth.exchangeCodeForSession(code)` & validasi path relatif `next`. |
| `POST /api/auth/resend-verification` | Public (Rate-limited) | Body `{ email }`. Memicu `supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo } })` dengan cooldown 60 detik per email/IP. |

### 7.2 Authenticated & Verified User Endpoints (`401` jika belum login, `403 EMAIL_NOT_VERIFIED` jika `email_confirmed_at` kosong)
| Method & Path | Tarif Kredit / Batas | Deskripsi & Contract Ringkas |
|---|---|---|
| `POST /api/search/ai` | **5 kredit** (`2` jam pagination & edit chip gratis; burst `60 req/menit`) | Body `{ query, offset?, overrides? }`. Parser filter deterministik (`Filter terdeteksi:`) + `gemini-embedding-001` (`768-dim`) Hybrid `pgvector` Search → auto-refund jika DB/mode terdegradasi gagal. |
| `POST /api/cv/check-duplicate` & `POST /api/cv/activate` | **0 kredit** | Cek SHA-256 PDF duplikat sebelum analisis (`fileSha256`, `targetRole?`) dan aktifkan kembali `cv_profiles` lama tanpa biaya kredit. |
| `POST /api/cv/analyze` | **25 kredit** *(SHA-256 cache / `activate` = 0 kredit; `forceReanalyze=1` paksa analisis baru)* | `multipart/form-data` berisi `file` (PDF ≤ 3 MB) + `targetRole?` → ekstraksi PDF & review AI per bagian + embedding `768-dim` → auto-refund jika PDF/OCR/AI/DB gagal; memicu hadiah referral (`+15/+5`) bila memenuhi syarat. |
| `GET /api/cv` | — | Ambil daftar CV milik `auth.uid()` beserta `raw_text`, `parsed_json`, `review_json`, dan signed preview URL sementara (expired 5 menit) untuk CV PDF. |
| `PATCH /api/cv/[id]` | **0 kredit** *(10 re-embed/hari)* | Perbarui data profil terekstrak (koreksi field opsional) dan/atau ubah `target_role` lalu hitung ulang embedding bila diminta. |
| `DELETE /api/cv/[id]` & `DELETE /api/account/cv-data` | — | Hapus 1 CV (termasuk objek di Supabase Storage) atau **Hapus Semua Data CV, Match Review, & Cover Letter** milik user (1-klik privacy control). |
| `GET /api/matches` | **0 kredit** | Query `?cv_id=&cluster=&type=&mode=&city=&limit=30` → jalankan Two-Stage `pgvector` + Rumus `45/35/20`, returns ranked jobs lengkap dengan breakdown skor & `matched_skills`/`missing_skills`. |
| `POST /api/matches/[jobId]/deep-review` | **3 kredit** *(buka ulang cache = 0 kredit)* | Cek cache `job_match_reviews` → jika belum ada, potong 3 kredit & panggil Gemini untuk saran taktis spesifik & simpan permanen di cache (`Tersimpan · Cache AI`); auto-refund jika AI/DB gagal. |
| `POST /api/cover-letters/generate` | **0 kredit** *(0 LLM · Smart Template)* | Body `{ job_id, cv_profile_id?, tone, language, variation? }` → susun & simpan draf surat lamaran deterministik berbasis data CV × lowongan (`ID`/`EN`, 3 tone + variasi kalimat instan) → returns `cover_letter`. |
| `GET / POST / PATCH / DELETE /api/applications` | **0 kredit** | CRUD Application Tracker (`job_id`, `status`, `notes`) terikat ketat ke `auth.uid()`. |
| `GET /api/credits` | — | Ringkasan saldo, riwayat mutasi ledger (`credit_transactions`), misi (+20/+10/+5/+15, streak check-in WIB, kuota referral), daftar paket top-up Midtrans, dan status pesanan terbaru. |
| `POST /api/credits/checkin`, `/missions/claim`, `/missions/youtube`, `/referrals/apply` | — | Klaim check-in harian WIB (`+2` / `+8` di hari ke-7), klaim misi profil (`+10`) / bagikan kartu skor (`+5`), unggah screenshot YouTube PNG/JPG/WEBP ≤ 3 MB ke bucket privat `mission-proofs` (`+15` menunggu approval admin), serta kaitkan kode referral `LMR-*`. |
| `POST /api/credits/orders` & `/orders/[orderId]/sync` | — | Buat order top-up Midtrans Snap (`mini`, `starter`, `pejuang`, `allout`) + verifikasi sinkronisasi status ke Core API Midtrans (`/v2/{orderId}/status`) secara idempoten. |
| `POST /api/webhooks/midtrans` | Server Webhook (SHA-512) | Webhook publik stateless Midtrans (`settlement` / `capture` / `expire` / `cancel` / `deny`) dengan verifikasi tanda tangan SHA-512 + nominal paket sebelum mengkreditkan saldo secara atomik. |

### 7.3 Admin Endpoints (`403` jika `profiles.role !== 'admin'`)
| Method & Path | Deskripsi |
|---|---|
| `GET /api/admin/scraper` | Daftar `scrape_runs` terbaru & ringkasan health per vendor. |
| `POST /api/admin/scraper/trigger` | Body `{ vendors?: string[] }` → memanggil GitHub Actions REST API `workflow_dispatch` untuk `scrape-jobs.yml` & membuat row awal `status='queued'` di `scrape_runs`. |
| `PATCH /api/admin/jobs/[id]` | Toggle `status` (`active`/`archived`) atau `is_featured` (`true`/`false` — demo B2B Featured Slot) untuk halaman `/admin/jobs`. |
| `GET /api/admin/feedback` | Rekap rata-rata rating + daftar komentar & moderasi untuk `/admin/feedback` + `?format=csv` untuk ekspor laporan. |
| `GET /api/admin/credits/missions`, `GET .../proof`, & `POST .../review` | Antrean verifikasi manual bukti screenshot YouTube (`approve` memberi `+15` kredit / `reject` + catatan), stream gambar aman (`nosniff`, `no-store`), dan ringkasan pesanan Midtrans terbaru. |

---

## 8. Core UI Flows & States (Desktop & Mobile)

1. **Landing & Dual-Entry Workspace (`/` & `/jobs`):**
   - Hero section jelas (*Masalah → Solusi 3 Langkah → CTA Upload CV / AI Search* + contoh kartu skor **AI CV Review** per bagian).
   - Bar pencarian punya 2 mode tab eksplisit: **Filter Katalog (Gratis Tanpa Login)** dan **AI Semantic Search (Login)**.
   - Jika user sudah login & punya CV aktif, setiap kartu lowongan langsung menampilkan **Badge `% Match`**, top *matched/missing skills*, dan tab urutan *"Paling Cocok dengan CV Saya"*.
   - **States:** Skeleton loading cards; Empty state saat filter ketat (*"Tidak ada loker cocok — reset filter atau coba AI Search"*); Error banner ramah bila jaringan/API bermasalah.
2. **AI CV Review, Ekstraksi Profil, & Kartu Bagikan (`/cv` & `/cv/share`):**
   - Stepper 3 tahap transparan: **`1. PDF → Teks Mentah`** → **`2. Ekstraksi Profil Terstruktur (Semua Field Opsional)`** → **`3. AI CV Review & Bagikan ke Sosmed`**.
   - Panel kiri: Upload File PDF (drag-and-drop ≤3 MB) + input opsional **Target Pekerjaan yang Dilamar** (quick chips + *auto-detect* bila kosong) + tombol **Lihat Teks PDF** & **Hapus Data**.
   - Panel kanan: Skor Total (`0–100`), Skor 4 Bagian (*Profil & Kontak*, *Pengalaman Kerja & Proyek*, *Pendidikan & Prestasi*, *Skill & Kesesuaian Target*), Review General AI, grid **Informasi Terekstrak** (identitas, YoE, industri, kerja, pendidikan, skill — opsional & dapat diedit) dengan tab *Profil Terstruktur / Teks Mentah PDF*, **Review per Bagian** (`✓` kelebihan & `⚠` perbaikan konkret), Saran Rewrite (*Before → After*), tombol **Bagikan Hasil Review** (modal/halaman `/cv/share` dengan rasio `Feed 1:1` & `Story 9:16`, privasi default *Sembunyikan Nama & Kontak*, PNG download & copy text), dan tombol **Lihat Loker Cocok**.
   - **States:** Progress bertahap (*"Membaca PDF → Mengekstrak Profil Opsional → Review per Bagian..."*); Fallback banner bila PDF kosong/korup atau kuota AI sedang padat.
3. **Job Detail & AI Career Copilot (`/jobs/[id]`):**
   - Info lengkap lowongan + badge sumber portal + tombol utama **"Lamar di Sumber Asli ↗"** + tombol **"Simpan ke Tracker"**.
   - Untuk user login ber-CV: Kartu Breakdown Skor (`45% Semantik | 35% Skill | 20% Fit`), pill hijau (*Matched Skills*) & oranye (*Missing Skills*), bagian **"Saran Taktis AI untuk Melamar"** (*on-demand*, cache permanen **`Tersimpan · Cache AI`**), dan drawer **"Draf Surat Lamaran (Cover Letter)"** bertag **`Template Pintar · Instan`** (0 LLM: `ID`/`EN`, 3 tone + tombol `Variasi Kalimat`).
4. **Application Tracker (`/tracker`):**
   - Tampilan Kanban/List responsif per status (`Disimpan`, `Dilamar`, `Wawancara`, `Penawaran`, `Ditolak`) + catatan pribadi & akses cepat ke draf surat lamaran yang tersimpan.
5. **Admin Panel (`/admin/scraper`, `/admin/jobs`, `/admin/credits`, `/admin/feedback`) & Public Status (`/status`):**
   - Kartu status setiap vendor scraper, tabel `scrape_runs`, dan tombol **"Jalankan Sinkronisasi"** di `/admin/scraper`; manajemen & kurasi `Unggulan` / `Aktif` / `Diarsipkan` di `/admin/jobs`; halaman khusus **Masukan** (`/admin/feedback`) berisi rekap rata-rata, moderasi komentar, & *Unduh CSV*; serta halaman **Kredit & Order** (`/admin/credits`) untuk verifikasi bukti screenshot YouTube (`Terima +15` / `Tolak`) dan monitoring transaksi Midtrans.
6. **Dompet Kredit, Misi Gratis, Referral, & Top-Up Midtrans (`/credits`):**
   - Menampilkan saldo kredit real-time (tersinkron ke badge Navbar), riwayat mutasi ledger, check-in harian WIB (`+2` / `+8` hari ke-7), klaim misi otomatis (`+10` profil, `+5` bagikan skor), unggah screenshot YouTube (`+15` menunggu approval admin), kode & tautan referral (`?ref=LMR-*`), serta checkout paket top-up Midtrans Snap (`Mini`, `Starter`, `Pejuang`, `All-Out`) dengan konfirmasi modal pra-eksekusi sebelum pemotongan kredit AI.
7. **Autentikasi & Verifikasi Email Wajib (`/login`, `/register`, `/verify-email`, `/forgot-password`):**
   - Pendaftaran via email/sandi tidak langsung mengaktifkan sesi; pengguna diarahkan ke `/verify-email` untuk mengonfirmasi tautan inbox (berlaku 60 menit) dengan tombol *Kirim Ulang* (cooldown 60 detik) & *Ganti Email*. Login dengan email belum terverifikasi otomatis ditolak & diarahkan ke `/verify-email`. Tautan undangan `?ref=LMR-*` tersimpan otomatis untuk diselesaikan setelah AI CV Review pertama.
8. **Halaman Informasi & Masukan (`/cara-kerja`, `/partner`, `/tim`, `/feedback`):** `/cara-kerja` (alur 3 tahap AI CV Review `PDF → Teks → Profil Opsional → Review per Bagian`, transparansi pencocokan `45/35/20`, transparansi sistem kredit & katalog gratis, privasi 1-klik, + disclaimer *Human-in-the-Loop*), `/partner` (model bisnis B2B & Campus Partnership), `/tim` (profil kreator & kredit anggota kelompok UBSI), dan halaman `/feedback` (Form Masukan Pengguna).

---

## 9. Security, Privacy, Ethics & Abuse Guardrails (`0689-P02` & `P04`)

1. **Zero Secret Leakage:** `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_SECRET_KEY`, dan `GITHUB_DISPATCH_TOKEN` hanya hidup di environment server/GitHub Secrets — tidak pernah berawalan `NEXT_PUBLIC_`.
2. **Privasi CV & Transparansi AI:**
   - File PDF CV disimpan di **Private Bucket** Supabase Storage dengan RLS ketat (`auth.uid()`), hanya diakses lewat signed URL berumur pendek (5 menit).
   - Sebelum upload CV, tampilkan pemberitahuan singkat & jujur: *(a) data CV diproses oleh Google Gemini API untuk ekstraksi & rekomendasi; (b) hindari mencantumkan NIK/data sensitif yang tidak perlu; (c) skor AI bersifat pendukung keputusan (Human-in-the-Loop); (d) pengguna dapat menghapus PDF & seluruh data analisis kapan saja dalam 1 klik*.
3. **Prompt-Injection Hardening:** Teks mentah lowongan hasil scrape dan teks CV user selalu dibungkus delimiter XML (`<job_posting>...</job_posting>`, `<candidate_cv>...</candidate_cv>`) dengan instruksi sistem eksplisit untuk mengabaikan perintah yang tertanam di dalam dokumen, dan seluruh output LLM wajib melewati validasi **Zod** + sanitasi HTML/Markdown sebelum dirender.
4. **Abuse, Anti-Farming, & Payment Integrity Protection:**
   - Guest tidak pernah memicu panggilan Gemini API (0 risiko *wallet/quota drain* dari traffic anonim).
   - Fitur AI berbayar kredit dilindungi reservasi atomik idempoten + *burst rate limit* + *in-flight lock* (`credit_wallets` & `credit_transactions`), **auto-refund otomatis** bila terjadi kegagalan PDF/OCR/Gemini/Embedding/DB, caching permanen `job_match_reviews`, serta re-aktivasi SHA-256 CV lama (`0` kredit).
   - Anti-farming misi & referral: kanonisasi email Gmail/Googlemail, batas maks 10 referral berhadiah per pengundang, validasi magic bytes + SHA-256 duplikat bukti screenshot YouTube di bucket privat `mission-proofs` (`nosniff`, `service_role` only).
   - Integritas pembayaran Midtrans: webhook `POST /api/webhooks/midtrans` memverifikasi tanda tangan SHA-512 `timingSafeEqual`, kecocokan nominal `gross_amount`, serta idempotensi transaksi (`topup:${orderId}`) sebelum mengkreditkan saldo.
   - Jika Gemini mengembalikan `429 RESOURCE_EXHAUSTED`, sistem menampilkan pesan ramah + *graceful fallback* (untuk matching, Stage 1 + skor overlap skill tetap tampil tanpa crash).
5. **Anti-Bypass Verifikasi Email (Auth + Server + RLS):**
   - Supabase Auth wajib mengaktifkan **Confirm email = ON** (`signUp()` tidak menerbitkan session aktif sampai tautan verifikasi diklik melalui `GET /auth/confirm` → `verifyOtp`).
   - Upaya login via `signInWithPassword` sebelum verifikasi ditolak dan diarahkan ke `/verify-email`.
   - Defense-in-depth: seluruh route terproteksi di `proxy.ts` dan API handler (`/api/cv/*`, `/api/search/ai`, `/api/matches*`, `/api/cover-letters/*`, `/api/applications*`, `/api/credits/*`, `/api/admin/*`) memanggil `requireVerifiedUser()` yang memeriksa `Boolean(user?.email_confirmed_at)` dari `supabase.auth.getUser()`, sementara kebijakan RLS DB/Storage dan `REVOKE` tabel kredit turut menegakkan keamanan agar tidak dapat di-bypass lewat panggilan REST/Storage langsung.
6. **Etika Agregasi Data (`0689-P02`):** Hanya mengindeks metadata & deskripsi lowongan yang bersifat publik, menerapkan *polite crawling* (rate-limit + cache harian), selalu mencantumkan **atribusi sumber portal**, dan **mengarahkan tombol melamar langsung ke URL sumber asli** (tidak membajak alur pelamaran portal asal).

---

## 10. Rencana Promosi & Pameran `0689` (`Fase 3` & `Fase 4`)

- **Flyer Digital (`0689-P06`):** Format `MASALAH → SOLUSI → MANFAAT → CTA` dengan Logo resmi `bsi.ac.id/s/dig_kreatif`, screenshot nyata UI CV Match & AI Search LamarIn, identitas tim, dan QR Code URL produksi Vercel (dipublikasikan ke media sosial → Lampiran 2).
- **Video Promosi 30–60 Detik (`0689-P07`):** Menggunakan Logo & Bumper resmi kampus, alur `Hook (0–3s) → Problem (3–10s) → Solution (10–25s) → Screen Recording Demo Nyata (25–40s) → Benefit (40–50s) → CTA + QR + Tim (50–60s)` disertai tabel Storyboard lengkap (→ Lampiran 3).
- **Pameran (`0689-P03`, `P09`–`P13`, Tugas 2 — 43%):**
  - **Wadah Utama:** *Immersive Virtual Exhibition* via FlipHTML5 (`7 struktur wajib`: Landing, About, Gallery, Detail Karya LamarIn, Demo/Video, Creator/Team, Feedback/CTA → Lampiran 1).
  - **Mini-Showcase Langsung di Kampus UBSI:** Pengujian langsung dengan mahasiswa/teman kampus menggunakan QR Code HP + pengisian **Form Feedback Built-In** di aplikasi (data nyata untuk **BAB IV 4.2**) + dokumentasi **minimal 5 foto dari arah/angle berbeda** (→ Lampiran 4).

---

## 11. Tracer-Bullet Build Milestones (Urut Risiko Tertinggi Dahulu)

> Setiap milestone dicatat proses *Role Prompting*, iterasi *Vibe Coding*, kendala bug, dan hasil uji ke **`docs/DEV_LOG.md`** (bahan langsung **BAB II sub-bab 2.3**).

| Milestone | Fokus & Asumsi Paling Berisiko yang Dibuktikan | Deliverable & Kriteria Selesai |
|---|---|---|
| **M0 — Bootstrap & Data Foundation** | Validasi koneksi Vercel/Next.js + Supabase `pgvector` + Drizzle + Auth Google/Email terverifikasi | Monorepo `pnpm` aktif, migrasi SQL lengkap (9 tabel + HNSW + RLS `is_verified_user()` + Private Bucket `cv-files`), login/register Google & Email dengan verifikasi wajib (`/auth/confirm`, `/verify-email`, guard `email_confirmed_at` anti-bypass), `typecheck` & `lint` hijau. |
| **M1 — Multi-Vendor Scraper & Embedding Pipeline** *(Risiko #1)* | Membuktikan endpoint publik portal Indonesia (Glints, Karirhub, TIA + ekspansi Kalibrr/Dealls/Remotive) benar-benar dapat di-scrape secara sopan & dinormalisasi deterministik + embedding Free Tier | Package `packages/scraper` + `packages/ai` berjalan lokal & via `.github/workflows/scrape-jobs.yml`; ≥100 lowongan nyata lintas 6 klaster masuk ke DB lengkap dengan `required_skills` & `embedding (768-dim)` (**0 Flash LLM**); `content_hash` dedup & auto-archive teruji. |
| **M2 — Guest Catalog & DB Filter** | Memastikan pengalaman awal pengunjung tanpa login super cepat, responsif mobile, & kaya data | Halaman `/`, `/jobs`, `/jobs/[id]`, dan `/status` berjalan dengan filter SQL cepat, badge sumber portal + `Featured`, dan tombol *Lamar di Sumber Asli*. |
| **M3 — AI Natural Language & Vector Search** *(Risiko #2)* | Membuktikan prompt alami (*"cari kerjaan butuh golang"*) akurat diterjemahkan parser filter deterministik + `pgvector` + relaxation fallback (**0 Flash LLM**) | Endpoint `POST /api/search/ai` + UI AI Search (login-only) menampilkan chip `Filter terdeteksi:`, hasil relevan `<2.5s`, dan rate-limit embedding aktif. |
| **M4 — AI CV Review, PDF Scan Fallback, Share Card, & Transparent Match Ranking** *(Risiko #3)* | Membuktikan upload PDF-only (termasuk PDF scan Canva), konversi PDF → teks → ekstraksi profil opsional + target opsional, review per bagian, share card aman privasi, SHA-256 PDF cache, & rumus `45/35/20` akurat & transparan | Halaman `/cv` & `/cv/share` (atau modal Share), endpoints `/api/cv/*`, `/api/matches`, & `/api/matches/[jobId]/deep-review` lulus uji (PDF teks, PDF scan, penolakan payload teks/preset, target opsional + auto-detect, share PNG/text privat, & hapus data 1-klik). |
| **M5 — Smart Template Cover Letter & Application Tracker** | Menyempurnakan *core career loop* dari analisis hingga lamaran tersimpan tanpa membebani kuota LLM | Mesin Draf Surat Lamaran Smart Template (`0 LLM`, `ID`/`EN`, 3 tone, `Variasi Kalimat`) + halaman `/tracker` (status pipeline & catatan persisten di DB). |
| **M6 — Admin Panel, Halaman Informasi, & Masukan** | Memenuhi kebutuhan operasional startup & seluruh syarat penilaian `0689` | `/admin/scraper` (trigger `workflow_dispatch`, log `scrape_runs`), `/admin/jobs` (kelola & kurasi `featured`/`archived`), `/admin/feedback` (rekap, moderasi, & ekspor CSV masukan) + `/cara-kerja`, `/partner`, `/tim`, & `/feedback`. |
| **M7 — QA, Security Hardening, & Public Deploy** | Verifikasi produksi 24/7 sebelum pembuatan Flyer, Video, & Pameran | Lulus `solo-qa` (unit test rumus skor + E2E browser desktop/mobile + 0 console/5xx error), lulus `solo-security` (RLS, secret scan, rate-limit, prompt-injection check), deploy URL publik Vercel, QR Code teruji, & `docs/DEV_LOG.md` lengkap. |
