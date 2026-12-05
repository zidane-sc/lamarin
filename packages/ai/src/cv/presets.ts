import type { CvParsedProfile, CvReviewResult, TargetRoleSource } from "@lamarin/db";

export type CvPresetKey = "frontend-intern" | "data-analyst" | "uiux-design";

export interface CvPresetDefinition {
  key: CvPresetKey;
  title: string;
  subtitle: string;
  targetRole: string;
  targetRoleSource: TargetRoleSource;
  rawText: string;
  parsedProfile: CvParsedProfile;
  review: CvReviewResult;
}

export const CV_PRESETS: readonly CvPresetDefinition[] = [
  {
    key: "frontend-intern",
    title: "Mahasiswa IT · Frontend & Web Intern",
    subtitle: "React, Next.js, TypeScript · 2 proyek & magang",
    targetRole: "Frontend Engineer Intern",
    targetRoleSource: "auto_detected",
    rawText: `RAFII PRATAMA
Jakarta Timur · rafii.pratama@kampus.ac.id · github.com/rafiipratama

RINGKASAN
Mahasiswa semester 7 S1 Sistem Informasi dengan fokus pengembangan antarmuka web modern menggunakan React, Next.js, TypeScript, dan Tailwind CSS. Berpengalaman membangun proyek dashboard akademik dan magang pengembangan web kampus.

PENGALAMAN & PROYEK
Web Developer Intern — PT Kreasi Digital Nusantara (Jul 2026 – Okt 2026)
- Mengembangkan halaman katalog produk dan form pemesanan menggunakan React, TypeScript, dan REST API.
- Membantu merapikan komponen UI agar responsif pada perangkat seluler dan desktop.

Ketua Tim Frontend — Proyek Sistem Informasi Perpustakaan Kampus (Feb 2026 – Jun 2026)
- Membangun fitur pencarian katalog buku dan riwayat peminjaman dengan Next.js dan PostgreSQL.
- Berkolaborasi dengan 3 rekan tim menggunakan GitHub dan metode Scrum mingguan.

PENDIDIKAN
Universitas Bina Sarana Informatika — S1 Sistem Informasi (2023 – 2027) · IPK 3.74/4.00
Juara 2 Lomba Web Design Tingkat Fakultas 2025.

KEAHLIAN
TypeScript, JavaScript, React, Next.js, Tailwind CSS, HTML, CSS, Git, REST API, PostgreSQL`,
    parsedProfile: {
      target_role_used: "Frontend Engineer Intern",
      target_role_source: "auto_detected",
      identity: {
        full_name: "Rafii Pratama",
        email: "rafii.pratama@kampus.ac.id",
        phone: null,
        location: "Jakarta Timur",
      },
      years_of_experience: 0.5,
      primary_industry: "Technology",
      work_experiences: [
        {
          company: "PT Kreasi Digital Nusantara",
          role: "Web Developer Intern",
          industry: "Technology",
          start_date: "2026-07",
          end_date: "2026-10",
          skills: ["React", "TypeScript", "REST API", "Tailwind CSS"],
          description:
            "Mengembangkan halaman katalog produk dan form pemesanan responsif menggunakan React, TypeScript, dan REST API.",
        },
        {
          company: "Proyek Sistem Informasi Perpustakaan Kampus",
          role: "Ketua Tim Frontend",
          industry: "Education",
          start_date: "2026-02",
          end_date: "2026-06",
          skills: ["Next.js", "PostgreSQL", "Git"],
          description:
            "Membangun fitur pencarian katalog buku dan riwayat peminjaman menggunakan Next.js dan PostgreSQL.",
        },
      ],
      educations: [
        {
          institution: "Universitas Bina Sarana Informatika",
          degree_major: "S1 Sistem Informasi",
          start_year: "2023",
          end_year: "2027",
          achievements: "IPK 3.74/4.00 · Juara 2 Lomba Web Design Tingkat Fakultas 2025",
        },
      ],
      skills: [
        "TypeScript",
        "JavaScript",
        "React",
        "Next.js",
        "Tailwind CSS",
        "Git",
        "REST API",
        "PostgreSQL",
      ],
      headline: "Frontend Engineer Intern (React / Next.js / TypeScript)",
      summary:
        "Mahasiswa Sistem Informasi dengan pengalaman magang Web Developer dan kepemimpinan proyek web Next.js.",
      inferred_level: "intern",
      inferred_clusters: ["software-it"],
      preferred_city: "Jakarta",
    },
    review: {
      overall_score: 82,
      readiness_label: "Siap Melamar",
      general_review: [
        "Susunan bagian CV bersih dan langsung menonjolkan pengalaman magang serta proyek React/Next.js yang relevan untuk posisi magang frontend.",
        "Nilai jual dapat dinaikkan lagi dengan menambahkan angka dampak terukur (mis. kecepatan muat halaman, jumlah pengguna, atau persentase penurunan bug).",
      ],
      sections: {
        profile_contact: {
          score: 86,
          positives: [
            "Kota domisili, email aktif, dan tautan GitHub langsung terlihat di bagian atas.",
            "Ringkasan profil singkat dan langsung menyebut stack utama.",
          ],
          improvements: [
            "Tambahkan tautan demo langsung (Vercel/portfolio) agar rekruter bisa melihat hasil antarmuka dalam 1 klik.",
          ],
        },
        work_experience: {
          score: 79,
          positives: [
            "Mencantumkan pengalaman magang nyata dan proyek tim lengkap dengan periode bulan.",
          ],
          improvements: [
            "Ubah kalimat umum seperti 'membantu merapikan UI' menjadi hasil terukur, misalnya pengurangan waktu muat atau jumlah halaman yang diselesaikan.",
            "Sebutkan apakah fitur diintegrasikan dengan pengujian otomatis atau state management tertentu.",
          ],
        },
        education_achievements: {
          score: 85,
          positives: [
            "Mencantumkan IPK yang kompetitif beserta prestasi lomba desain web fakultas.",
          ],
          improvements: [
            "Bisa menambahkan 1–2 mata kuliah inti yang paling relevan seperti Pemrograman Web atau Basis Data.",
          ],
        },
        skills_target_fit: {
          score: 81,
          positives: [
            "Kombinasi TypeScript, React, Next.js, Tailwind CSS, dan Git selaras dengan kebutuhan mayoritas magang frontend di Indonesia.",
          ],
          improvements: [
            "Pertimbangkan menambahkan pengalaman dasar unit/E2E testing (Vitest/Playwright) sebagai nilai pembeda.",
          ],
        },
      },
      rewrite_suggestions: [
        {
          section: "Pengalaman Magang",
          before:
            "Membantu merapikan komponen UI agar responsif pada perangkat seluler dan desktop.",
          after:
            "Merancang ulang 8 komponen UI utama dengan Tailwind CSS sehingga tampil konsisten di layar seluler 390px hingga desktop tanpa pergeseran tata letak.",
          rationale:
            "Menunjukkan cakupan komponen nyata dan ketelitian terhadap tata letak responsif.",
        },
        {
          section: "Proyek Kampus",
          before: "Membangun fitur pencarian katalog buku dengan Next.js dan PostgreSQL.",
          after:
            "Mengimplementasikan fitur pencarian katalog buku real-time berbasis Next.js dan PostgreSQL untuk 300+ judul koleksi bersama 3 rekan tim.",
          rationale: "Memberi konteks skala data dan kolaborasi tim yang jelas bagi rekruter.",
        },
      ],
    },
  },
  {
    key: "data-analyst",
    title: "Fresh Graduate · Data & Business Analyst",
    subtitle: "SQL, Python, Power BI, Excel · Proyek & studi kasus",
    targetRole: "Data Analyst",
    targetRoleSource: "auto_detected",
    rawText: `NADIA AULIA PUTRI
Bandung · nadia.aulia@gmail.com · linkedin.com/in/nadia-aulia

RINGKASAN
Lulusan baru S1 Statistika/Sistem Informasi yang gemar mengolah data penjualan dan perilaku pengguna menjadi dasbor KPI interaktif dengan SQL, Python (Pandas), Microsoft Excel, dan Power BI.

PENGALAMAN & PROYEK
Data Analyst Intern — PT Ritel Amanah Bandung (Mei 2026 – Agu 2026)
- Mengumpulkan data transaksi harian dari spreadsheet dan database untuk laporan mingguan tim operasional.
- Membuat visualisasi tren penjualan dan stok barang menggunakan Power BI dan Excel Pivot Table.

Proyek Akhir: Analisis Retensi Pelanggan E-Commerce (2026)
- Membersihkan 45.000 baris data transaksi dengan Python (Pandas) dan menyusun segmentasi RFM.
- Menghasilkan 3 rekomendasi kampanye retensi yang dipresentasikan pada seminar tugas akhir.

PENDIDIKAN
Universitas Padjadjaran — S1 Matematika / Statistika Terapan (2022 – 2026) · IPK 3.68/4.00

KEAHLIAN
SQL, Python, Pandas, Microsoft Excel, Power BI, Tableau, Data Visualization, Statistics`,
    parsedProfile: {
      target_role_used: "Data Analyst",
      target_role_source: "auto_detected",
      identity: {
        full_name: "Nadia Aulia Putri",
        email: "nadia.aulia@gmail.com",
        phone: null,
        location: "Bandung",
      },
      years_of_experience: 0.4,
      primary_industry: "Analytics & Retail",
      work_experiences: [
        {
          company: "PT Ritel Amanah Bandung",
          role: "Data Analyst Intern",
          industry: "Retail",
          start_date: "2026-05",
          end_date: "2026-08",
          skills: ["SQL", "Power BI", "Excel"],
          description:
            "Menyusun laporan mingguan tim operasional dan membuat visualisasi tren penjualan serta stok dengan Power BI dan Excel.",
        },
        {
          company: "Proyek Tugas Akhir",
          role: "Peneliti Data E-Commerce",
          industry: "E-Commerce",
          start_date: "2026-01",
          end_date: "2026-06",
          skills: ["Python", "Pandas", "Statistics"],
          description:
            "Membersihkan 45.000 baris data transaksi menggunakan Pandas dan menyusun segmentasi RFM pelanggan.",
        },
      ],
      educations: [
        {
          institution: "Universitas Padjadjaran",
          degree_major: "S1 Statistika Terapan",
          start_year: "2022",
          end_year: "2026",
          achievements: "IPK 3.68/4.00",
        },
      ],
      skills: [
        "SQL",
        "Python",
        "Pandas",
        "Excel",
        "Power BI",
        "Tableau",
        "Data Visualization",
        "Statistics",
      ],
      headline: "Fresh Graduate Data & Business Intelligence Analyst",
      summary:
        "Lulusan baru Statistika Terapan berpengalaman mengolah data transaksi dan membangun dasbor KPI dengan SQL, Python, dan Power BI.",
      inferred_level: "fresh_grad",
      inferred_clusters: ["data-analytics"],
      preferred_city: "Bandung",
    },
    review: {
      overall_score: 79,
      readiness_label: "Siap Melamar",
      general_review: [
        "Keterampilan inti Data Analyst (SQL, Python Pandas, Power BI, Excel) sudah lengkap dan didukung pengalaman magang ritel.",
        "Perjelas dampak bisnis dari dasbor atau analisis RFM yang dibuat agar menonjol dibanding pelamar fresh graduate lain.",
      ],
      sections: {
        profile_contact: {
          score: 82,
          positives: ["Profil LinkedIn, email profesional, dan kota domisili jelas."],
          improvements: [
            "Tambahkan tautan portofolio dasbor publik (Tableau Public / GitHub notebook) di baris kontak.",
          ],
        },
        work_experience: {
          score: 76,
          positives: [
            "Sudah mencantumkan volume data konkret (45.000 baris transaksi) pada proyek akhir.",
          ],
          improvements: [
            "Tambahkan hasil nyata pada bagian magang ritel, misalnya penghematan jam kerja pelaporan mingguan berkat otomatisasi Power BI.",
          ],
        },
        education_achievements: {
          score: 81,
          positives: ["Latar belakang pendidikan kuantitatif relevan dengan IPK 3.68."],
          improvements: ["Sertakan sertifikasi atau kompetisi olah data yang relevan bila ada."],
        },
        skills_target_fit: {
          score: 78,
          positives: [
            "Kombinasi kuat antara alat olah data (SQL, Pandas) dan BI (Power BI, Tableau).",
          ],
          improvements: [
            "Tambahkan penyebutan teknik SQL spesifik yang dikuasai seperti JOIN, CTE, atau window functions.",
          ],
        },
      },
      rewrite_suggestions: [
        {
          section: "Pengalaman Magang",
          before:
            "Mengumpulkan data transaksi harian dari spreadsheet dan database untuk laporan mingguan tim operasional.",
          after:
            "Mengotomasi penggabungan data transaksi harian dari SQL dan Excel untuk memangkas waktu penyusunan laporan mingguan tim operasional.",
          rationale: "Menonjolkan kemampuan efisiensi proses dan penguasaan SQL.",
        },
      ],
    },
  },
  {
    key: "uiux-design",
    title: "Mahasiswa Desain · UI/UX & Product Designer",
    subtitle: "Figma, Design System, Wireframing, User Research",
    targetRole: "UI/UX Designer",
    targetRoleSource: "auto_detected",
    rawText: `CLARISSA WIDYA
Tangerang Selatan · clarissa.widya@designmail.id · dribbble.com/clarissawidya

RINGKASAN
Mahasiswa tingkat akhir yang berfokus pada perancangan pengalaman pengguna aplikasi seluler dan web menggunakan Figma, wireframing, prototyping, serta usability testing.

PENGALAMAN & STUDI KASUS
UI/UX Designer Intern — Studio Produk Karya (Jun 2026 – Sep 2026)
- Mendesain ulang alur registrasi aplikasi edukasi dan membuat komponen Figma untuk tim developer.
- Ikut melakukan wawancara pengguna dengan 6 responden mahasiswa untuk validasi prototipe.

Studi Kasus Produk: Redesign Aplikasi Pemesanan Kantin Kampus (2026)
- Melakukan riset pengguna, menyusun user flow, wireframe, prototipe interaktif, dan uji kegunaan sederhana.

PENDIDIKAN
Universitas Multimedia Nusantara — S1 Desain Komunikasi Visual (2023 – 2027) · IPK 3.79/4.00

KEAHLIAN
Figma, Wireframing, Prototyping, User Research, Usability Testing, Design System, Canva`,
    parsedProfile: {
      target_role_used: "UI/UX Designer",
      target_role_source: "auto_detected",
      identity: {
        full_name: "Clarissa Widya",
        email: "clarissa.widya@designmail.id",
        phone: null,
        location: "Tangerang",
      },
      years_of_experience: 0.4,
      primary_industry: "Design & Digital Product",
      work_experiences: [
        {
          company: "Studio Produk Karya",
          role: "UI/UX Designer Intern",
          industry: "Digital Agency",
          start_date: "2026-06",
          end_date: "2026-09",
          skills: ["Figma", "Design System", "User Research"],
          description:
            "Mendesain ulang alur registrasi aplikasi edukasi, menyusun komponen Figma untuk developer, dan menguji prototipe pada 6 responden.",
        },
        {
          company: "Studi Kasus Mandiri",
          role: "Product Designer",
          industry: "Campus Product",
          start_date: "2026-01",
          end_date: "2026-04",
          skills: ["Wireframing", "Prototyping", "Usability Testing"],
          description:
            "Merancang ulang alur pemesanan kantin kampus mulai dari riset pengguna hingga prototipe interaktif.",
        },
      ],
      educations: [
        {
          institution: "Universitas Multimedia Nusantara",
          degree_major: "S1 Desain Komunikasi Visual",
          start_year: "2023",
          end_year: "2027",
          achievements: "IPK 3.79/4.00",
        },
      ],
      skills: [
        "Figma",
        "Wireframing",
        "Prototyping",
        "User Research",
        "Usability Testing",
        "Design System",
        "Canva",
      ],
      headline: "UI/UX & Product Designer Intern (Figma & User Research)",
      summary:
        "Mahasiswa DKV dengan pengalaman magang UI/UX, penyusunan komponen Design System di Figma, dan riset pengguna.",
      inferred_level: "intern",
      inferred_clusters: ["uiux-design"],
      preferred_city: "Tangerang",
    },
    review: {
      overall_score: 81,
      readiness_label: "Siap Melamar",
      general_review: [
        "Alur desain end-to-end dari riset responden hingga handoff komponen Figma sudah tercermin baik.",
        "Tambahkan hasil metrik usability testing (mis. tingkat keberhasilan tugas atau penurunan waktu checkout) agar studi kasus terasa lebih kuat.",
      ],
      sections: {
        profile_contact: {
          score: 84,
          positives: ["Tautan portofolio Dribbble dan domisili Tangerang tercantum rapi."],
          improvements: [
            "Pastikan tautan menuju langsung ke studi kasus Figma/Notion yang memaparkan proses berpikir, bukan sekadar galeri visual.",
          ],
        },
        work_experience: {
          score: 78,
          positives: [
            "Menyebutkan jumlah responden nyata (6 orang) saat validasi prototipe magang.",
          ],
          improvements: [
            "Jelaskan masalah utama yang ditemukan pada alur registrasi lama dan perubahan spesifik yang kamu buat.",
          ],
        },
        education_achievements: {
          score: 82,
          positives: ["Jurusan relevan dengan IPK 3.79."],
          improvements: [
            "Cantumkan keikutsertaan kompetisi UI/UX atau proyek organisasi bila ada.",
          ],
        },
        skills_target_fit: {
          score: 80,
          positives: [
            "Seluruh skill inti peran UI/UX Designer (Figma, Design System, User Research, Usability Testing) terpenuhi.",
          ],
          improvements: [
            "Tambahkan pemahaman dasar aksesibilitas warna/kontras (WCAG) atau desain responsif multi-breakpoint.",
          ],
        },
      },
      rewrite_suggestions: [
        {
          section: "Studi Kasus Produk",
          before:
            "Melakukan riset pengguna, menyusun user flow, wireframe, prototipe interaktif, dan uji kegunaan sederhana.",
          after:
            "Merancang ulang alur pemesanan kantin kampus dari 5 langkah menjadi 3 langkah melalui wawancara pengguna, wireframing, dan uji kegunaan di Figma.",
          rationale: "Memperlihatkan hasil penyederhanaan alur secara konkret.",
        },
      ],
    },
  },
] as const;

export function getCvPresetByKey(key: string): CvPresetDefinition | null {
  const normalized = key.trim().toLowerCase();
  return CV_PRESETS.find((preset) => preset.key === normalized) ?? null;
}
