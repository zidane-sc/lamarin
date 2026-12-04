# Brand Logo Kit & Template Email — LamarIn

Seluruh aset logo resmi **LamarIn** dirancang mengikuti sistem visual **Pacific Teal & Midnight Petrol** (`docs/DESIGN.md`) dengan tipografi **Schibsted Grotesk ExtraBold** (sudah di-outline menjadi vector path pada SVG sehingga aman dibuka di Figma, Canva, Illustrator, maupun browser tanpa perlu menginstal font).

Pratinjau lengkap seluruh varian tersedia di [`docs/design/lamarin-brand-sheet.png`](../design/lamarin-brand-sheet.png).

---

## 1. Daftar Aset Logo & Ikon (`apps/web/public/`)

### Favicon & App Icons (Otomatis Terpasang di `layout.tsx`)
| File | Ukuran / Format | Kegunaan |
|---|---|---|
| `apps/web/public/icon.svg` | Vector SVG (`64×64`) | Favicon modern (Chrome, Firefox, Edge, Safari) |
| `apps/web/public/favicon.ico` | Multi-size ICO (`16/32/48px`) | Fallback tab browser & bookmark lama |
| `apps/web/public/apple-touch-icon.png` | PNG `180×180` | Ikon Home Screen iOS / iPadOS |
| `apps/web/public/icon-192.png` | PNG `192×192` | PWA & Android launcher |
| `apps/web/public/icon-512.png` | PNG `512×512` | PWA splash / store listing |
| `apps/web/public/site.webmanifest` | Web App Manifest | Metadata aplikasi (`theme_color: #0F766E`) |

### Brand Kit (`apps/web/public/brand/`)
| File | Format / Ukuran | Kegunaan |
|---|---|---|
| `lamarin-mark.svg` | SVG (`64×64`) | Ikon utama Pacific Teal (background terang) |
| `lamarin-mark-dark.svg` | SVG (`64×64`) | Ikon Midnight Petrol (background gelap/emerald) |
| `lamarin-mark-mono-dark.svg` | SVG (`64×64`) | Stempel / watermark monokrom gelap (`#111827`) |
| `lamarin-mark-mono-white.svg` | SVG (`64×64`) | Watermark / overlay putih murni (`#FFFFFF`) |
| `lamarin-mark-512.png` / `lamarin-mark-1024.png` | PNG transparan `512px` / `1024px` | Profil media sosial, avatar GitHub, Google OAuth app icon, flyer |
| `lamarin-logo-light.svg` / `.png` | SVG & PNG `1200×310` | Lockup horizontal untuk background terang (web, deck, poster) |
| `lamarin-logo-dark.svg` / `.png` | SVG & PNG `1200×310` | Lockup horizontal untuk background gelap / Midnight Petrol |
| `lamarin-logo-stacked-light.svg` | SVG (`180×131`) | Lockup vertikal untuk poster, QR card, atau square badge |
| `lamarin-logo-stacked-dark.svg` | SVG (`180×131`) | Lockup vertikal untuk slide gelap / video bumper |
| `lamarin-email-light.png` | PNG `420×108` (`2.5×` retina) | Header email background putih (`width="168" height="43"`) |
| `lamarin-email-dark.png` | PNG `420×108` (`2.5×` retina) | Header email Midnight Petrol (`width="168" height="43"`) |
| `lamarin-og.png` | PNG `1200×630` | OpenGraph & Twitter Card preview (WhatsApp, LinkedIn, X) |

---

## 2. Pemasangan Template Email di Supabase Auth

Buka **Supabase Dashboard → Authentication → Emails** lalu tempel isi file berikut (pastikan `apps/web/public/brand/` sudah ter-deploy ke Vercel agar `{{ .SiteURL }}/brand/lamarin-email-dark.png` dapat dimuat oleh Gmail/Outlook/Apple Mail):

| Template Supabase | Subject Disarankan | File HTML |
|---|---|---|
| **Confirm sign up** | `Konfirmasi Email Akun LamarIn Kamu` | [`confirm-signup.html`](./confirm-signup.html) |
| **Reset password** | `Atur Ulang Kata Sandi Akun LamarIn` | [`reset-password.html`](./reset-password.html) |
| **Change email address** | `Konfirmasi Perubahan Email Akun LamarIn` | [`change-email.html`](./change-email.html) |

> **Catatan kompatibilitas email client & tautan verifikasi:** Email client seperti Gmail & Outlook memblokir SVG inline maupun eksternal. Karena itu semua template di folder ini menggunakan raster PNG retina **`{{ .SiteURL }}/brand/lamarin-email-dark.png`** (`420×108px`, dirender `168×43px`) dengan atribut `alt="LamarIn"` bergaya kontras tinggi sebagai fallback bila gambar dimatikan. Template `confirm-signup.html` dan `reset-password.html` memakai `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}` agar tautan aman dibuka lintas perangkat, sedangkan `change-email.html` memakai `{{ .ConfirmationURL }}` bawaan Supabase Auth.

---

## 3. Snippet Cepat untuk Email Lain / Signature

**Pada header gelap (Midnight Petrol `#042F2E`):**
```html
<img
  src="https://lamarin-drab.vercel.app/brand/lamarin-email-dark.png"
  alt="LamarIn"
  width="168"
  height="43"
  style="display:block;border:0;width:168px;height:43px;"
/>
```

**Pada header putih / terang (`#FFFFFF`):**
```html
<img
  src="https://lamarin-drab.vercel.app/brand/lamarin-email-light.png"
  alt="LamarIn"
  width="168"
  height="43"
  style="display:block;border:0;width:168px;height:43px;"
/>
```
