import {
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ExternalLink,
  GraduationCap,
  Handshake,
  Mail,
  ShieldCheck,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { PORTAL_COUNT } from "@/lib/catalog/format";

export const metadata: Metadata = {
  title: "Untuk Perusahaan & Kampus — LamarIn",
  description:
    "Kolaborasi mitra perekrut perusahaan dan pusat karier bersama LamarIn: kurasi lowongan terverifikasi lintas jenjang, sorotan Partner Unggulan, dan standar agregasi etis.",
  alternates: { canonical: "/partner" },
  openGraph: {
    title: "Untuk Perusahaan & Kampus — LamarIn",
    description: "Kolaborasi mitra perekrut perusahaan dan pusat karier bersama LamarIn.",
    url: "/partner",
  },
  twitter: {
    card: "summary_large_image",
    title: "Untuk Perusahaan & Kampus — LamarIn",
    description: "Kolaborasi mitra perekrut perusahaan dan pusat karier bersama LamarIn.",
  },
};

const CAMPUS_BENEFITS = [
  {
    title: "Pembekalan Kesiapan CV Lulusan",
    description:
      "Mendukung mahasiswa dan alumni meninjau kualitas CV mereka sebelum mendaftar program magang MBKM, kerja praktik, atau bursa kerja kampus.",
  },
  {
    title: "Filter Khusus Magang & Lulusan Baru",
    description:
      "Kandidat dari kampus dapat langsung menyaring posisi magang maupun fresh graduate secara terpisah lewat filter tipe pekerjaan dan jenjang pengalaman.",
  },
  {
    title: "Katalog & Tracker Bebas Iklan Mengganggu",
    description:
      "Dapat direkomendasikan langsung oleh pengelola CDC maupun dosen pembimbing karier: penjelajahan katalog dan pelacak lamaran 100% gratis tanpa langganan bulanan.",
  },
] as const;

const EMPLOYER_BENEFITS = [
  {
    title: "Kurasi Lowongan Terverifikasi",
    description:
      "Lowongan penuh waktu, kontrak, spesialis, management trainee, hingga magang dari startup, BUMN, dan korporat tampil terstruktur dengan rincian keahlian yang jelas.",
  },
  {
    title: "Visibilitas Partner Unggulan",
    description:
      "Lowongan prioritas, program rekrutmen perusahaan, maupun batch magang dapat memperoleh penandaan khusus agar menonjol di katalog utama.",
  },
  {
    title: "Kandidat Lebih Siap Melamar",
    description:
      "Pelamar terbantu mengevaluasi kecocokan keahlian dan merapikan CV terlebih dahulu sebelum mengunjungi halaman lamaran resmi perusahaanmu.",
  },
] as const;

const ETHICAL_STANDARDS = [
  {
    title: "Tautan Langsung ke Portal Resmi",
    description:
      "Setiap tombol lamar mengarahkan kandidat langsung ke halaman rekrutmen atau portal karier resmi mitra—LamarIn tidak mengambil alih proses seleksi.",
    icon: ExternalLink,
  },
  {
    title: "Atribusi Nama Perusahaan & Sumber Jelas",
    description:
      "Identitas perusahaan dan portal asal selalu ditampilkan apa adanya tanpa menyamarkan pemilik lowongan.",
    icon: ShieldCheck,
  },
  {
    title: "Pembaruan & Penonaktifan Cepat",
    description:
      "Posisi yang telah ditutup otomatis diarsipkan pada siklus pembaruan harian, serta dapat dinonaktifkan segera atas permintaan resmi mitra.",
    icon: CheckCircle2,
  },
] as const;

const INQUIRY_STEPS = [
  {
    step: "01",
    title: "Siapkan Tautan Resmi Program",
    description:
      "Sertakan nama institusi atau perusahaan, tautan halaman karier resmi, dan jenis posisi atau program yang ingin ditonjolkan (penuh waktu, kontrak, lulusan baru, magang, atau kerja sama rekrutmen).",
  },
  {
    step: "02",
    title: "Kirim Pengajuan Kolaborasi",
    description:
      "Kirim informasi melalui halaman masukan dengan memilih peran Recruiter / HR atau Dosen / Penguji, atau hubungi email kemitraan resmi kami.",
  },
  {
    step: "03",
    title: "Kurasi & Penayangan Terverifikasi",
    description:
      "Tim LamarIn memverifikasi keaslian tautan sumber resmi agar pelamar terlindung dari lowongan fiktif sebelum ditayangkan sebagai Partner Unggulan.",
  },
] as const;

export default function PartnerPage() {
  return (
    <div className="bg-[#F5F7FA]">
      {/* Page Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-7 sm:px-5 sm:py-9 lg:px-6">
          <div className="max-w-3xl">
            <Chip variant="teal">Untuk Perusahaan &amp; Kampus</Chip>
            <h1 className="mt-3 text-2xl font-extrabold leading-[1.18] tracking-tight text-[#111827] sm:text-3xl lg:text-[38px]">
              Bermitra Membangun Ekosistem Karier yang Terpercaya
            </h1>
            <p className="mt-3.5 text-sm leading-relaxed text-[#334155] sm:text-base">
              LamarIn membuka ruang kolaborasi bagi Pusat Karier Kampus (CDC / Kemahasiswaan) serta
              mitra industri—mulai dari startup, BUMN, hingga UMKM teknologi—dengan prinsip agregasi
              yang etis dan berpihak pada kualitas pengalaman pelamar.
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/feedback"
                className={buttonVariants({
                  variant: "primary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <Handshake className="h-4 w-4" aria-hidden="true" />
                <span>Kirim Minat Kemitraan</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/status"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Lihat Transparansi {PORTAL_COUNT} Portal</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1640px] space-y-10 px-4 py-7 sm:px-5 sm:py-9 lg:px-6">
        {/* Dual Audience Value Cards */}
        <section
          aria-label="Manfaat untuk kampus dan perusahaan"
          className="grid gap-6 lg:grid-cols-2"
        >
          {/* Campus Career Center Card */}
          <article className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
            <div className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] pb-4">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#0F766E] text-white">
                  <GraduationCap className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-lg font-bold text-[#111827]">
                    Pusat Karier Kampus &amp; Kemahasiswaan
                  </h2>
                  <p className="text-xs text-[#5B6779]">
                    Untuk pengelola CDC, fakultas, dan pembimbing karier
                  </p>
                </div>
              </div>
              <Chip variant="teal" className="hidden sm:inline-flex">
                Kampus
              </Chip>
            </div>

            <ul className="mt-5 space-y-4">
              {CAMPUS_BENEFITS.map((item) => (
                <li key={item.title} className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-sm font-bold text-[#111827]">{item.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
                      {item.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </article>

          {/* Hiring Partner Card */}
          <article className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-7">
            <div className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] pb-4">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-[#115E59] text-white">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-lg font-bold text-[#111827]">
                    Mitra Perekrut &amp; Industri
                  </h2>
                  <p className="text-xs text-[#5B6779]">
                    Untuk Startup, BUMN, dan UMKM Teknologi Indonesia
                  </p>
                </div>
              </div>
              <Chip variant="match" className="hidden sm:inline-flex">
                Partner Unggulan
              </Chip>
            </div>

            <ul className="mt-5 space-y-4">
              {EMPLOYER_BENEFITS.map((item) => (
                <li key={item.title} className="flex items-start gap-3">
                  <Award className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-bold text-[#111827]">{item.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
                      {item.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </article>
        </section>

        {/* Ethical Aggregation Standard */}
        <section
          aria-labelledby="ethical-standard-heading"
          className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white sm:p-8"
        >
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-3 py-1 text-xs font-semibold text-[#2DD4BF]">
              Standar Agregasi Etis
            </span>
            <h2
              id="ethical-standard-heading"
              className="mt-3 text-2xl font-bold tracking-tight text-white"
            >
              Menghormati Alur Rekrutmen Resmi Setiap Mitra
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-white/80">
              LamarIn berfungsi sebagai jembatan penemuan karier yang bersih—bukan perantara yang
              mengambil alih proses seleksi atau mengumpulkan berkas lamaran tanpa izin.
            </p>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {ETHICAL_STANDARDS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="rounded-xl border border-white/15 bg-white/10 p-5 backdrop-blur-xs"
                >
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#2DD4BF]/15 text-[#2DD4BF]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-3.5 text-base font-bold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/80">{item.description}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Structured Inquiry Guidance */}
        <section
          aria-labelledby="inquiry-guide-heading"
          className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <Chip variant="neutral">Panduan Pengajuan</Chip>
              <h2
                id="inquiry-guide-heading"
                className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
              >
                Cara Mengajukan Kurasi &amp; Kemitraan
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                Ikuti tiga langkah ringkas berikut agar lowongan atau program kemitraan perusahaan
                maupun kampusmu segera ditinjau oleh tim kami.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2.5 text-xs font-medium text-[#334155]">
              <Mail className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
              <span>Kontak kemitraan:</span>
              <a
                href="mailto:kemitraan@lamarin.id?subject=Pengajuan%20Kemitraan%20LamarIn"
                className="break-all font-bold text-[#0F766E] hover:underline"
              >
                kemitraan@lamarin.id
              </a>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {INQUIRY_STEPS.map((item) => (
              <article
                key={item.step}
                className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-5"
              >
                <span className="tnum-strict inline-flex rounded-full bg-[#F0FDFA] px-2.5 py-1 text-xs font-bold text-[#0F766E]">
                  Langkah {item.step}
                </span>
                <h3 className="mt-3 text-base font-bold text-[#111827]">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">{item.description}</p>
              </article>
            ))}
          </div>

          <div className="mt-6 flex flex-col justify-between gap-4 border-t border-[#E5E7EB] pt-5 sm:flex-row sm:items-center">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/feedback"
                className={buttonVariants({
                  variant: "primary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Kirim Masukan &amp; Minat Kemitraan</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/status"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Cek Status Sumber Portal</span>
              </Link>
            </div>

            <Link
              href="/cara-kerja"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline sm:min-h-[36px]"
            >
              <span>Pelajari cara kerja penilaian AI</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
