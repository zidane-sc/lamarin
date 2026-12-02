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

## M0 — Bootstrap & Data Foundation *(Menunggu Eksekusi)*
- **Tanggal / Agent:** —
- **Ringkasan Implementasi:** —
- **Prompt / Pendekatan Kunci:** —
- **Kendala & Solusi:** —
- **Hasil Uji & Verifikasi:** —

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
