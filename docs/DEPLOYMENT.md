# Panduan Deploy Produksi — LamarIn

Panduan langkah demi langkah untuk menayangkan **LamarIn** ke produksi (**Supabase + GitHub Actions + Vercel**) sesuai arsitektur *Rp0 Free-Tier* pada [`docs/PRD.md`](./PRD.md) dan [`docs/TECHNICAL_PLAN.md`](./TECHNICAL_PLAN.md).

---

## 1. Push Repository ke GitHub

Pastikan remote GitHub sudah terhubung (rekomendasi **Public repo** agar GitHub Actions cron harian mendapat menit eksekusi gratis tanpa batas, atau **Private repo** dengan kuota 2.000 menit/bulan):

```bash
cd /data/work/self-project/lamarin
gh repo create lamarin --public --source=. --remote=origin --push
# atau jika ingin private:
# gh repo create lamarin --private --source=. --remote=origin --push
```

Buat **Fine-grained Personal Access Token (PAT)** di GitHub (`Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens`) khusus untuk repository `lamarin` dengan izin:
- `Actions: Read and write` *(dipakai oleh `POST /api/admin/scraper/trigger` untuk `workflow_dispatch`)*
- `Metadata: Read-only`

---

## 2. Provisioning Supabase Produksi

1. Buat project Supabase baru (pilih region terdekat: **Singapore / `ap-southeast-1`**).
2. Catat kredensial berikut dari **Project Settings -> API & Database**:
   - `NEXT_PUBLIC_SUPABASE_URL` (`https://<project-ref>.supabase.co`)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` *(server-only)*
   - `DATABASE_URL` — **Transaction Pooler** port `6543` (`?pgbouncer=true&sslmode=require`) untuk runtime serverless Vercel
   - `DIRECT_URL` — **Session Pooler** port `5432` (`postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require`) untuk migrasi & GitHub Actions *(penting: Direct host `db.<ref>.supabase.co` di Free Tier bersifat IPv6-only sehingga runner IPv4 seperti GitHub Actions membutuhkan **Session Pooler** port `5432`; klien `@lamarin/db` otomatis menegakkan TLS `"require"` untuk host non-loopback — karena pooler Supabase memakai private Root CA, tambahkan `PG_SSL_CA_CERT` berisi PEM/base64 `prod-ca-2021.crt` dari **Database -> SSL Configuration** atau `PGSSLROOTCERT` bila ingin mengaktifkan verifikasi sertifikat penuh `rejectUnauthorized: true`)*
3. Jalankan migrasi SQL (`0000_initial_tables.sql`, `0001_extensions_indexes_rls.sql`, & `0002_security_hardening_rls.sql`) ke database produksi (tanpa `--local-compat`, gunakan `--strict-security` untuk fail-closed bila policy storage lama masih tersisa):
   ```bash
   DIRECT_URL="postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require" \
     pnpm db:migrate -- --strict-security
   ```
   > **Catatan Storage Policy:** Migrasi `0002` mengunci bucket privat `cv-files` (`public = false`, batas **3 MB**, `application/pdf`) secara **server-only (`service_role`)** dan menghapus policy akses langsung klien `cv_files_verified_owner_*` pada `storage.objects`. Jika log migrasi menampilkan `SECURITY WARNING` karena pembatasan kepemilikan `supabase_storage_admin`, buka **Supabase Dashboard -> Storage -> Policies** pada bucket `cv-files` dan hapus policy `cv_files_verified_owner_*` secara manual.
4. Konfigurasi **Authentication -> Providers, URL Configuration, & Email Templates**:
   - **Email Provider:** Pastikan **Confirm email = ON** (wajib untuk penegakan anti-bypass).
   - **Google OAuth (opsional tapi disarankan untuk demo cepat):** Aktifkan Google Provider dan isi Client ID & Secret dari Google Cloud Console.
   - **Site URL:** `https://<domain-vercel-anda>.vercel.app`
   - **Redirect URLs:** tambahkan kedua URL berikut:
     - `https://<domain-vercel-anda>.vercel.app/auth/confirm`
     - `https://<domain-vercel-anda>.vercel.app/auth/callback`
   - **Email Templates (disarankan untuk verifikasi lintas perangkat):**
     - **Confirm signup:** ubah tautan tombol verifikasi ke `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup&next=/cv`
     - **Reset password:** ubah tautan tombol reset kata sandi ke `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`
     - *(Memakai `{{ .TokenHash }}` memastikan tautan email tetap bisa dibuka dari perangkat berbeda seperti HP pengunjung pameran tanpa cookie PKCE browser asal; rute `/auth/confirm` juga tetap mendukung fallback `?code=` dari template bawaan `{{ .ConfirmationURL }}` untuk browser yang sama.)*

---

## 3. Siapkan Secret Aplikasi & Gemini API Key

Buat 2 secret kriptografis acak (`64-char hex`):

```bash
openssl rand -hex 32   # pakai sebagai RATE_LIMIT_SALT
openssl rand -hex 32   # pakai sebagai REVALIDATE_WEBHOOK_SECRET
```

Siapkan juga `GEMINI_API_KEY` (mendukung 1 key atau beberapa key dipisahkan koma untuk rotasi/failover otomatis; pastikan model `gemini-3.5-flash-lite` & `gemini-embedding-001` aktif, atau set `GEMINI_FLASH_MODEL` opsional).

---

## 4. Deploy ke Vercel (`apps/web`)

1. Import repository GitHub `lamarin` di **Vercel -> Add New Project**.
2. Konfigurasi Build Settings:
   - **Framework Preset:** `Next.js`
   - **Root Directory:** `apps/web`
   - **Node.js Version:** `22.x`
   - **Function Region:** `sin1` (Singapore — sudah dikunci via `apps/web/vercel.json` agar satu region dengan Supabase `ap-southeast-1`)
3. Isi seluruh **Environment Variables** (Production & Preview):

| Variabel | Scope | Keterangan |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Publik (`NEXT_PUBLIC_`) | URL project Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publik (`NEXT_PUBLIC_`) | Anon key Supabase |
| `NEXT_PUBLIC_APP_URL` | Publik (`NEXT_PUBLIC_`) | Origin produksi exact, mis. `https://lamarin.vercel.app` *(tanpa trailing slash)* |
| `DATABASE_URL` | Server-only | Connection string Transaction Pooler port `6543` (`?pgbouncer=true&sslmode=require`) |
| `DIRECT_URL` | Server-only | Connection string Direct / Session Pooler port `5432` (`?sslmode=require`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | Service role key Supabase |
| `GEMINI_API_KEY` | Server-only | Google AI Studio API Key |
| `RATE_LIMIT_SALT` | Server-only | Random 64-char hex |
| `REVALIDATE_WEBHOOK_SECRET` | Server-only | Random 64-char hex |
| `GITHUB_DISPATCH_TOKEN` | Server-only | GitHub fine-grained PAT (`Actions: write`) |
| `GITHUB_REPO_OWNER` | Server-only | Username/org GitHub pemilik repo (mis. `zidane-sc`) |
| `GITHUB_REPO_NAME` | Server-only | Nama repository (mis. `lamarin`) |
| `MIDTRANS_IS_PRODUCTION` | Server-only | `true` untuk Production Live (`Mid-*`), `false` untuk Sandbox (`SB-Mid-*`) |
| `MIDTRANS_SERVER_KEY` | Server-only | Midtrans Server Key untuk otorisasi Snap & Core API |
| `MIDTRANS_SIGNATURE_SECRET_KEY` | Server-only | Midtrans Signature Secret Key untuk verifikasi `signature_key` webhook SHA-512 |
| `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY` | Publik (`NEXT_PUBLIC_`) | Midtrans Client Key untuk popup `snap.js` di browser |
| `NEXT_PUBLIC_YOUTUBE_INTRO_URL` | Publik (`NEXT_PUBLIC_`) | URL video YouTube perkenalan LamarIn untuk misi screenshot |

4. Setelah deploy pertama selesai dan domain `.vercel.app` terbit:
   - Pastikan `NEXT_PUBLIC_APP_URL` di Vercel bernilai persis `https://<domain-anda>.vercel.app`, lalu klik **Redeploy** (wajib karena variabel `NEXT_PUBLIC_*` di-inline saat build).
   - Perbarui **Site URL** dan **Redirect URLs** di Supabase Auth sesuai domain `.vercel.app` final.

---

## 5. Konfigurasi GitHub Actions (`scrape-jobs.yml`) & Isi Data Awal

Di repository GitHub (**Settings -> Secrets and variables -> Actions -> Repository secrets**), tambahkan:
- `DIRECT_URL` *(Session Pooler port `5432` agar kompatibel dengan runner IPv4 GitHub Actions)*
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `GEMINI_API_KEY`
- `APP_REVALIDATE_URL` = `https://<domain-anda>.vercel.app/api/internal/revalidate`
- `REVALIDATE_WEBHOOK_SECRET` *(sama persis dengan di Vercel)*

Lalu isi katalog lowongan & vektor awal ke Supabase produksi (bisa lewat CLI lokal atau langsung memicu workflow **Daily Job Scraper & Vector Indexing** di tab GitHub Actions):

```bash
DIRECT_URL="postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require" \
DATABASE_URL="$DIRECT_URL" \
GEMINI_API_KEY="<GEMINI_API_KEY>" \
APP_REVALIDATE_URL="https://<domain-anda>.vercel.app/api/internal/revalidate" \
REVALIDATE_WEBHOOK_SECRET="<REVALIDATE_WEBHOOK_SECRET>" \
  pnpm scraper:run -- --limit=30 --triggered-by=manual
```

Jika ada lowongan tanpa embedding vektor, jalankan backfill:

```bash
DIRECT_URL="postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require" \
DATABASE_URL="$DIRECT_URL" \
GEMINI_API_KEY="<GEMINI_API_KEY>" \
  pnpm scraper:reembed -- --limit=200
```

### Trigger Harian Deterministik dari `schomeserver` (Hybrid + Fallback Malam)
Agar scraper tidak bergantung pada penjadwalan `on: schedule` GitHub Actions yang kerap tertunda/terlewat, `schomeserver` dapat memicu `workflow_dispatch` dengan `triggered_by=cron` pada jam acak (mis. via systemd timer + `RandomizedDelaySec=2h`). Slot `schedule` malam (`~23:13 WIB`) tetap dipertahankan sebagai cadangan (*fallback* otomatis `skip` bila hari itu sudah tercatat `triggered_by='cron'` di DB):

```bash
curl -fsS -X POST \
  -H "Accept: application/vnd.github+json" \
  -H "Authorization: Bearer ${GITHUB_DISPATCH_TOKEN}" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  "https://api.github.com/repos/zidane-sc/lamarin/actions/workflows/scrape-jobs.yml/dispatches" \
  -d '{"ref":"main","inputs":{"triggered_by":"cron"}}'
```

---

## 6. Promosikan Akun Admin & Smoke Test Live

1. Daftar / login ke aplikasi produksi menggunakan email admin (dan selesaikan verifikasi email / Google OAuth).
2. Promosikan akun tersebut menjadi `admin` lewat Supabase SQL Editor:
   ```sql
   UPDATE public.profiles
   SET role = 'admin', updated_at = now()
   WHERE email = 'email-admin-anda@contoh.com';
   ```
3. Uji end-to-end pada URL produksi:
   - [ ] `GET /api/health` mengembalikan `ok: true` dan `supportsIterativeScan: true`
   - [ ] Guest: `/`, `/jobs`, `/jobs/[id]`, `/status`, `/cara-kerja`, `/partner`, `/tim`, `/feedback` tampil mulus & katalog terisi
   - [ ] Daftar email baru → akses `/cv` ditolak ke `/verify-email` sebelum konfirmasi → klik tautan email → masuk `/cv`
   - [ ] Upload CV PDF (dan PDF scan jika ada) → skor & review tampil → `/cv/share` Unduh PNG + Unlock → daftar 30 loker cocok & `Saran Taktis AI` terbuka
   - [ ] `/ai-search`, Draft Cover Letter di `/jobs/[id]`, `/tracker` persist setelah reload
   - [ ] `/admin/scraper`, `/admin/jobs`, & `/admin/feedback`: tombol **Jalankan Sinkronisasi** memicu GitHub Actions `workflow_dispatch`, toggle `Unggulan` di `/admin/jobs` memperbarui katalog, dan ekspor CSV di `/admin/feedback` bekerja
   - [ ] Generate & scan **QR Code** URL produksi di HP (`390px`) untuk keperluan pameran `0689`, lalu centang item deploy pada `docs/task-queue.md`.

---

## 7. Backup Otomatis Database & Restore Drill (Telegram Terenkripsi)

Karena Supabase Free Tier tidak menyediakan *automated daily backup* / PITR, workflow [`.github/workflows/backup-db.yml`](../.github/workflows/backup-db.yml) menjalankan backup terenkripsi harian pukul **03:00 WIB (`20:00 UTC`)** setelah pipeline scraper selesai:

1. **Buat Passphrase Enkripsi (`BACKUP_ENCRYPTION_KEY`):**
   ```bash
   openssl rand -base64 32
   ```
   Simpan passphrase ini di **password manager** yang aman *di luar* GitHub (tanpa passphrase ini, file `.tar.gz.enc` tidak bisa dibuka).
2. **Siapkan Bot & Channel/Group Telegram:**
   - Buat bot di `@BotFather` lalu catat `TELEGRAM_BACKUP_BOT_TOKEN`.
   - **Opsi A (Private Channel):** Buat Private Channel, tambahkan bot sebagai administrator (izin *Post Messages*), lalu ambil `TELEGRAM_BACKUP_CHAT_ID` (format `-100...`).
   - **Opsi B (Forum Group dengan Topics):** Buat Private Group, aktifkan **Topics**, tambahkan bot sebagai administrator, buat topic khusus (mis. `DB Backup`), lalu ambil `TELEGRAM_BACKUP_CHAT_ID` (`-100...`) dan **ID Topic** (`TELEGRAM_BACKUP_THREAD_ID`, angka positif dari `message_thread_id`).
3. **Tambahkan GitHub Actions Repository Secrets:**
   - `BACKUP_ENCRYPTION_KEY` *(passphrase AES-256)*
   - `TELEGRAM_BACKUP_BOT_TOKEN`
   - `TELEGRAM_BACKUP_CHAT_ID`
   - `TELEGRAM_BACKUP_THREAD_ID` *(opsional — isi hanya jika mengirim ke Topic tertentu di Forum Group)*
   - *(Pastikan `DIRECT_URL` Session Pooler port `5432` sudah terisi dari Langkah 5.)*
4. **Cara Kerja Keamanan:**
   - Dump `public` (`pg_dump -Fc`) + snapshot opsional data `auth.users` & `auth.identities` diverifikasi TOC-nya (`pg_restore --list`), dikemas ke `.tar.gz`, lalu dienkripsi **AES-256-CBC + PBKDF2 (`200,000` iterasi)** menjadi `.tar.gz.enc`.
   - Arsip terenkripsi diverifikasi bisa didekripsi kembali sebelum dikirim.
   - Jika ukuran > 45 MiB (di bawah batas 50 MB Bot API Telegram), file otomatis dipecah menjadi `.part000`, `.part001`, dst.
   - Pada repository **Public**, artifact GitHub Actions juga **hanya** mengunggah file `.tar.gz.enc` terenkripsi (retensi 14 hari).
5. **Backup Manual & Restore Drill Lokal:**
   ```bash
   # Backup manual lokal (tersimpan terenkripsi di ./backups/)
   DIRECT_URL="<SESSION_POOLER_5432_URL>" \
   BACKUP_ENCRYPTION_KEY="<PASSPHRASE>" \
     pnpm db:backup -- --keep-local=7

   # Verifikasi arsip backup tanpa mengubah DB (mendukung file tunggal .enc atau .part000 / folder parts)
   BACKUP_ENCRYPTION_KEY="<PASSPHRASE>" \
     pnpm db:restore -- --file=./backups/lamarin-backup-YYYYMMDD-HHMMSSZ.tar.gz.enc.part000 --dry-run

   # Restore ke Postgres lokal kosong (mis. container pgvector/pgvector:pg17)
   # Catatan: cukup arahkan --file ke .part000 atau folder berisi semua part; CLI otomatis menggabungkan seluruh part!
   DIRECT_URL="postgresql://postgres:postgres@localhost:5432/lamarin" \
   BACKUP_ENCRYPTION_KEY="<PASSPHRASE>" \
     pnpm db:restore -- --file=./backups/lamarin-backup-YYYYMMDD-HHMMSSZ.tar.gz.enc.part000 --local-compat --include-auth --clean
   ```
   > Untuk restore langsung ke host Supabase produksi, CLI mewajibkan flag pengaman ganda `--allow-remote --confirm-restore=LAMARIN_RESTORE`.

---

## 8. Monitoring Traffic, Web Vitals, & Alert Error Telegram

1. **Vercel Web Analytics & Speed Insights (`@vercel/analytics` + `@vercel/speed-insights`):**
   - Buka **Vercel Project -> Analytics** dan **Speed Insights**, lalu klik **Enable** (gratis di Hobby plan: kuota `50,000` events/bulan untuk Web Analytics dan `10,000` events/30 hari untuk Speed Insights, otomatis *pause* tanpa biaya tambahan bila tercapai).
   - Header CSP di `apps/web/src/proxy.ts` sudah mengizinkan beacon Vercel (`https://vitals.vercel-insights.com`, `https://va.vercel-scripts.com`).
2. **Real-Time Alert Telegram (1 Bot + Topic Terpisah):**
   - Di grup Telegram Forum yang sama dengan backup DB, buat topic baru khusus alert (mis. `#alerts`) dan catat `message_thread_id`-nya sebagai `TELEGRAM_ALERT_THREAD_ID`.
   - Tambahkan env berikut di **Vercel (Production & Preview)** serta **GitHub Repository Secrets**:
     - `TELEGRAM_BACKUP_BOT_TOKEN` & `TELEGRAM_BACKUP_CHAT_ID` *(atau pisah lewat `TELEGRAM_ALERT_BOT_TOKEN` & `TELEGRAM_ALERT_CHAT_ID`)*
     - `TELEGRAM_ALERT_THREAD_ID` *(opsional — direkomendasikan agar alert tidak tercampur file backup `.enc`)*
     - `ALERT_HIGH_LATENCY_MS` *(opsional, default `4000` ms untuk endpoint reguler dan `12000` ms untuk endpoint AI)*
   - Alert mencakup: API `5xx` (`500`/`502`/`503`), unhandled server error (`instrumentation.ts`), crash client boundary (`error.tsx`/`global-error.tsx`), Gemini `429` (`429_daily`/`429_rate`/`auth_error`), high latency `ServerTiming`, kegagalan pipeline `scrape-jobs.yml`, dan peringatan ukuran DB Supabase `>= 400 MB` (dari limit `500 MB` Free Tier).
