import { CREDIT_MISSIONS } from "@lamarin/db";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  FileSearch,
  Gift,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  UserCheck,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Monogram } from "@/components/ui/Monogram";
import { resolveEffectiveAiCreditCosts } from "@/lib/ai/runtime-config";
import { PORTAL_COUNT, PORTAL_KEYS, PORTAL_LABELS } from "@/lib/catalog/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cara Kerja AI & Pencocokan — LamarIn",
  description: `Pelajari alur 3 tahap AI CV Review, formula transparan kecocokan lowongan 45 / 35 / 20, integrasi ${PORTAL_COUNT} portal karier Indonesia, dan komitmen privasi LamarIn.`,
  alternates: { canonical: "/cara-kerja" },
  openGraph: {
    title: "Cara Kerja AI & Pencocokan — LamarIn",
    description:
      "Pelajari alur 3 tahap AI CV Review, formula transparan kecocokan lowongan 45 / 35 / 20, dan sistem kredit AI LamarIn.",
    url: "/cara-kerja",
  },
  twitter: {
    card: "summary_large_image",
    title: "Cara Kerja AI & Pencocokan — LamarIn",
    description:
      "Alur 3 tahap AI CV Review, formula kecocokan 45 / 35 / 20, dan sistem kredit transparan LamarIn.",
  },
};

const CV_REVIEW_STAGES = [
  {
    step: "01",
    title: "Ekstraksi Teks PDF",
    badge: "Mendukung PDF desain Canva & pindai",
    description:
      "Unggah dokumen CV PDF kamu—baik hasil ekspor aplikasi pengolah kata, desain Canva, maupun PDF hasil pindai yang masih memiliki teks terbaca. Sistem membaca isi dokumen secara bersih tanpa mengubah tata letak asli berkasmu.",
    icon: FileSearch,
  },
  {
    step: "02",
    title: "Ekstraksi Profil Opsional",
    badge: "Identitas, pendidikan, pengalaman, keahlian",
    description:
      "Data penting seperti kontak, riwayat pendidikan, pengalaman kerja atau organisasi, proyek, hingga daftar keahlian dirangkum rapi. Semua bagian bersifat opsional dan dapat kamu tinjau ulang sebelum dipakai mencari lowongan.",
    icon: UserCheck,
  },
  {
    step: "03",
    title: "Skor Kesiapan & Saran Perbaikan per Bagian",
    badge: "Berbasis bukti nyata dari isi CV",
    description:
      "Kamu memperoleh skor kesiapan total beserta nilai terpisah per bagian—Profil & Kontak, Pengalaman, Pendidikan, dan Keahlian—lengkap dengan saran perbaikan kalimat yang realistis tanpa mengada-ada fakta baru.",
    icon: CheckCircle2,
  },
] as const;

const MATCH_WEIGHTS = [
  {
    percent: "45%",
    title: "Kesesuaian Profil & Peran",
    subtitle: "Kemiripan makna pengalaman & peran target",
    description:
      "Menilai kedekatan konteks antara riwayat kerja, proyek, dan target peranmu dengan deskripsi pekerjaan pada lowongan—tidak hanya bergantung pada pencocokan kata persis.",
    barColor: "bg-[#0F766E]",
    textColor: "text-[#0F766E]",
    chipVariant: "teal" as const,
    icon: Target,
  },
  {
    percent: "35%",
    title: "Kecocokan Keahlian",
    subtitle: "Skill terpenuhi vs celah yang perlu ditambah",
    description:
      "Membandingkan daftar keahlian yang tercantum di CV dengan kebutuhan utama lowongan. Kamu langsung melihat mana keahlian yang sudah terpenuhi dan mana celah skill yang perlu diperkuat.",
    barColor: "bg-[#22C55E]",
    textColor: "text-[#15803D]",
    chipVariant: "match" as const,
    icon: Layers,
  },
  {
    percent: "20%",
    title: "Kecocokan Lokasi, Sistem Kerja & Level",
    subtitle: "Preferensi kota, sistem kerja, & jenjang karier",
    description:
      "Mengukur keselarasan lokasi penempatan, sistem kerja (Remote, Hybrid, atau On-site), serta tingkat pengalaman mulai dari Magang, Fresh Graduate, Junior, Menengah, hingga Senior.",
    barColor: "bg-[#F59E0B]",
    textColor: "text-[#B45309]",
    chipVariant: "amber" as const,
    icon: SlidersHorizontal,
  },
] as const;

const PORTAL_DESCRIPTIONS: Readonly<Record<(typeof PORTAL_KEYS)[number], string>> = {
  glints:
    "Peluang karier di startup teknologi, perusahaan digital, dan posisi lintas bidang di Indonesia maupun Asia Tenggara.",
  karirhub:
    "Portal resmi Kementerian Ketenagakerjaan RI yang menghimpun lowongan kerja nasional terverifikasi.",
  techinasia:
    "Lowongan di ekosistem perusahaan rintisan, tim produk digital, serta rekayasa perangkat lunak.",
  kalibrr:
    "Lowongan terkurasi dari perusahaan korporat dan teknologi untuk berbagai jenjang pengalaman karier.",
  dealls:
    "Lowongan profesional, management trainee, program magang, hingga peran spesialis lintas bidang di Indonesia.",
  foundit: "Lowongan korporat, teknologi, konsultansi, dan perusahaan multinasional di Indonesia.",
  pintarnya:
    "Lowongan kerja lokal Indonesia untuk bidang administrasi, keuangan, pemasaran kreatif, dan IT dengan transparansi gaji.",
  kitalulus:
    "Lowongan aktif lintas kota Indonesia untuk peran digital, operasional bisnis, keuangan, dan spesialis.",
  jobstreet:
    "Salah satu portal lowongan kerja terbesar di Asia Tenggara untuk posisi teknologi, korporat, dan spesialis di Indonesia.",
};

const HITL_PRINCIPLES = [
  {
    title: "Pendukung Keputusan, Bukan Penentu Akhir",
    description:
      "Skor kesiapan CV, persentase kecocokan 45 / 35 / 20, dan saran perbaikan AI berfungsi sebagai panduan awal untuk membantu evaluasi—bukan keputusan otomatis penerimaan kerja.",
  },
  {
    title: "Verifikasi Fakta Tetap di Tangan Pelamar",
    description:
      "Kamu memegang kendali penuh untuk memeriksa ulang profil terekstrak, melengkapi detail pengalaman nyata, dan menyesuaikan draf surat lamaran sebelum dikirim.",
  },
  {
    title: "Seleksi Sepenuhnya oleh Perusahaan Resmi",
    description:
      "Setiap tombol lamar mengarahkan langsung ke situs rekrutmen asli. Proses peninjauan CV dan keputusan wawancara tetap dilakukan oleh tim perekrut perusahaan.",
  },
] as const;

const PRIVACY_COMMITMENTS = [
  {
    title: "File PDF Privat",
    description:
      "Berkas CV yang kamu unggah hanya diproses untuk keperluan evaluasimu sendiri. Dokumen tidak dipublikasikan dan tidak dibagikan ke pihak lain.",
    icon: Lock,
  },
  {
    title: "Tombol Hapus Semua Data CV 1-Klik Permanen",
    description:
      "Kamu memegang kendali penuh atas data pribadimu. Tersedia tombol Hapus Semua Data CV untuk menghapus permanen berkas dan riwayat analisis dalam satu klik.",
    icon: Trash2,
  },
  {
    title: "Katalog & Tracker Gratis, AI Berbasis Kredit",
    description:
      "Jelajahi seluruh lowongan, pelacak lamaran, dan draf Smart Cover Letter gratis selamanya tanpa langganan bulanan. Fitur AI menggunakan kredit dengan +20 kredit awal & misi harian gratis.",
    icon: ShieldCheck,
  },
] as const;

export default async function CaraKerjaPage() {
  const costs = await resolveEffectiveAiCreditCosts();

  return (
    <div className="bg-[#F5F7FA]">
      {/* Hero Section */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto grid w-full max-w-[1640px] items-center gap-8 px-4 py-7 sm:px-5 sm:py-9 lg:grid-cols-12 lg:gap-10 lg:px-6">
          <div className="min-w-0 lg:col-span-7">
            <Chip variant="teal">Transparansi AI &amp; Katalog</Chip>
            <h1 className="mt-3 text-2xl font-extrabold leading-[1.18] tracking-tight text-[#111827] sm:text-3xl lg:text-[38px]">
              Cara Kerja LamarIn: Jelas, Terukur, &amp; Berpihak pada Pelamar
            </h1>
            <p className="mt-3.5 max-w-2xl text-sm leading-relaxed text-[#334155] sm:text-base">
              Kami merancang setiap analisis CV dan skor kecocokan lowongan agar mudah dipahami
              alasan di baliknya. Kamu tahu persis bagaimana teks PDF dibaca, bagaimana bobot
              dihitung, dan ke mana tautan lamaran mengarah.
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/cv"
                prefetch={false}
                className={buttonVariants({
                  variant: "primary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Mulai AI CV Review</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/jobs"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Jelajahi Lowongan</span>
              </Link>
            </div>
          </div>

          {/* Midnight Petrol Quick Summary */}
          <div className="min-w-0 lg:col-span-5">
            <div className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white">
              <p className="text-xs font-semibold tracking-wide text-[#2DD4BF] uppercase">
                Ringkasan Sistem Terbuka
              </p>
              <h2 className="mt-1.5 text-lg font-bold text-white">
                Dari PDF CV hingga Lowongan Siap Lamar
              </h2>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
                  <p className="tnum-strict text-2xl font-extrabold text-[#2DD4BF]">3</p>
                  <p className="mt-0.5 text-xs font-medium text-white/85">Tahap AI CV Review</p>
                </div>
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
                  <p className="text-2xl font-extrabold text-[#4ADE80]">
                    <span className="tnum-strict">45</span>
                    <span className="mx-1 text-base font-semibold text-white/60">/</span>
                    <span className="tnum-strict">35</span>
                    <span className="mx-1 text-base font-semibold text-white/60">/</span>
                    <span className="tnum-strict">20</span>
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-white/85">Bobot Skor Terbuka</p>
                </div>
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
                  <p className="tnum-strict text-2xl font-extrabold text-white">{PORTAL_COUNT}</p>
                  <p className="mt-0.5 text-xs font-medium text-white/85">Portal Karier Resmi</p>
                </div>
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
                  <p className="tnum-strict text-2xl font-extrabold text-[#2DD4BF]">100%</p>
                  <p className="mt-0.5 text-xs font-medium text-white/85">
                    Katalog &amp; Tracker Gratis
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1640px] space-y-10 px-4 py-7 sm:px-5 sm:py-9 lg:px-6">
        {/* Section 1: 3-Stage AI CV Review */}
        <section aria-labelledby="cv-pipeline-heading">
          <div className="max-w-2xl">
            <Chip variant="teal">Tahapan Evaluasi CV</Chip>
            <h2
              id="cv-pipeline-heading"
              className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
            >
              Alur 3 Tahap AI CV Review
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Setiap saran perbaikan dibangun langsung dari teks CV milikmu—bukan angka acak dan
              tidak menambahkan pengalaman palsu.
            </p>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {CV_REVIEW_STAGES.map((stage) => {
              const Icon = stage.icon;
              return (
                <article
                  key={stage.step}
                  className="flex flex-col justify-between rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] bg-[#0F766E] text-white">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="tnum-strict rounded-full bg-[#F0FDFA] px-2.5 py-1 text-xs font-bold text-[#0F766E]">
                        Tahap {stage.step}
                      </span>
                    </div>

                    <h3 className="mt-4 text-lg font-bold text-[#111827]">{stage.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#334155]">
                      {stage.description}
                    </p>
                  </div>

                  <div className="mt-5 border-t border-[#F1F5F9] pt-3.5">
                    <Chip variant="neutral">{stage.badge}</Chip>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 2: Transparent Matching Formula 45 / 35 / 20 */}
        <section
          aria-labelledby="matching-formula-heading"
          className="rounded-[16px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <Chip variant="teal">Formula Kecocokan Lowongan</Chip>
              <h2
                id="matching-formula-heading"
                className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
              >
                Formula Transparan{" "}
                <span className="text-[#0F766E]">
                  <span className="tnum-strict">45</span> / <span className="tnum-strict">35</span>{" "}
                  / <span className="tnum-strict">20</span>
                </span>
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                Setiap angka kecocokan di halaman detail lowongan berasal dari tiga komponen yang
                selalu dapat kamu audit sendiri.
              </p>
            </div>

            <div className="shrink-0 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-2.5 text-xs font-semibold text-[#0F766E]">
              Total Skor = <span className="tnum-strict font-bold">45%</span> +{" "}
              <span className="tnum-strict font-bold">35%</span> +{" "}
              <span className="tnum-strict font-bold">20%</span>
            </div>
          </div>

          {/* Stacked Proportion Bar */}
          <div className="mt-6">
            <div
              aria-hidden="true"
              className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]"
            >
              <div className="h-full bg-[#0F766E]" style={{ width: "45%" }} />
              <div className="h-full bg-[#22C55E]" style={{ width: "35%" }} />
              <div className="h-full bg-[#F59E0B]" style={{ width: "20%" }} />
            </div>
            <div className="mt-2 flex justify-between text-xs font-medium text-[#5B6779]">
              <span>
                Profil &amp; Peran (<span className="tnum-strict font-bold">45%</span>)
              </span>
              <span>
                Keahlian (<span className="tnum-strict font-bold">35%</span>)
              </span>
              <span>
                Lokasi &amp; Level (<span className="tnum-strict font-bold">20%</span>)
              </span>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {MATCH_WEIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <article
                  key={item.title}
                  className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className={`tnum-strict text-3xl font-extrabold ${item.textColor}`}>
                      {item.percent}
                    </span>
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#334155]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>

                  <h3 className="mt-3 text-base font-bold text-[#111827]">{item.title}</h3>
                  <p className="mt-1 text-xs font-semibold text-[#0F766E]">{item.subtitle}</p>
                  <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">{item.description}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 2.5: Human-in-the-Loop Advisory Disclaimer */}
        <section
          aria-labelledby="hitl-disclaimer-heading"
          className="rounded-[16px] border border-[#FDE68A] bg-[#FFFBEB] p-6 shadow-card sm:p-8"
        >
          <div className="flex flex-col justify-between gap-3 border-b border-[#FDE68A] pb-5 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <Chip variant="amber">Prinsip Human-in-the-Loop</Chip>
              <h2
                id="hitl-disclaimer-heading"
                className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
              >
                AI Membantu Pertimbangan, Keputusan Akhir Tetap Milikmu
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#334155]">
                Seluruh hasil analisis CV, pemetaan skill, dan saran taktis melamar disusun sebagai
                alat bantu pengambilan keputusan—bukan pengganti penilaian manusia.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {HITL_PRINCIPLES.map((item) => (
              <article
                key={item.title}
                className="rounded-[12px] border border-[#FDE68A] bg-white p-5"
              >
                <h3 className="text-base font-bold text-[#111827]">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">{item.description}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Section 3: Integrated Career Portals */}
        <section aria-labelledby="portals-heading">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <Chip variant="neutral">Agregasi Terkurasi</Chip>
              <h2
                id="portals-heading"
                className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
              >
                <span className="tnum-strict">{PORTAL_COUNT}</span> Portal Lowongan Terintegrasi
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                Katalog menghimpun lowongan dari {PORTAL_COUNT} portal resmi lengkap dengan tautan
                langsung ke halaman lamaran asli. Ketersediaan langsung masing-masing sumber dapat
                dipantau setiap saat di halaman status.
              </p>
            </div>

            <Link
              href="/status"
              className={buttonVariants({
                variant: "secondary",
                size: "md",
                className: "min-h-[44px] w-full shrink-0 sm:w-auto",
              })}
            >
              <span>Pantau Status {PORTAL_COUNT} Portal</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PORTAL_KEYS.map((portalKey) => {
              const label = PORTAL_LABELS[portalKey] ?? portalKey;
              return (
                <article
                  key={portalKey}
                  className="flex flex-col justify-between rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Monogram name={label} size="sm" />
                        <div className="min-w-0">
                          <h3 className="truncate text-base font-bold text-[#111827]">{label}</h3>
                          <p className="text-xs text-[#5B6779]">Sumber portal terintegrasi</p>
                        </div>
                      </div>
                      <Chip variant="neutral">Sumber Portal</Chip>
                    </div>

                    <p className="mt-3.5 text-sm leading-relaxed text-[#5B6779]">
                      {PORTAL_DESCRIPTIONS[portalKey]}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3">
                    <Link
                      href={`/jobs?source=${portalKey}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#0F766E] transition-colors hover:text-[#115E59] lg:min-h-[32px]"
                    >
                      <span>Lihat lowongan di {label}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>

                    <Link
                      href="/status"
                      className="inline-flex min-h-[44px] items-center text-xs font-medium text-[#5B6779] transition-colors hover:text-[#111827] hover:underline lg:min-h-[32px]"
                    >
                      Status langsung
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 3.5: Credit System & Free Core */}
        <section
          aria-labelledby="credit-system-heading"
          className="rounded-[16px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-5 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <Chip variant="teal">Transparansi Sistem Kredit</Chip>
              <h2
                id="credit-system-heading"
                className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
              >
                Katalog &amp; Tracker <span className="tnum-strict">100%</span> Gratis, AI Berbasis
                Kredit
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                Penjelajahan lowongan, Pelacak Lamaran, dan Smart Cover Letter selalu gratis tanpa
                langganan bulanan. Kredit hanya dipakai saat menjalankan analisis AI, dan otomatis
                kembali jika proses gagal.
              </p>
            </div>

            <Link
              href="/credits"
              className={buttonVariants({
                variant: "secondary",
                size: "md",
                className: "min-h-[44px] w-full shrink-0 sm:w-auto",
              })}
            >
              <Coins className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Buka Dompet &amp; Misi Kredit</span>
            </Link>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <article className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <Coins className="h-4 w-4" aria-hidden="true" />
              </span>
              <h3 className="mt-3 text-base font-bold text-[#111827]">Tarif Kredit AI Jelas</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-[#5B6779]">
                <li>
                  <strong className="text-[#111827]">AI CV Review:</strong>{" "}
                  <span className="tnum-strict font-bold text-[#0F766E]">{costs.CV_REVIEW}</span>{" "}
                  kredit (re-aktivasi PDF lama gratis)
                </li>
                <li>
                  <strong className="text-[#111827]">AI CV Builder:</strong>{" "}
                  <span className="tnum-strict font-bold text-[#0F766E]">{costs.CV_BUILDER}</span>{" "}
                  kredit (edit manual, ganti template ATS &amp; PDF gratis)
                </li>
                <li>
                  <strong className="text-[#111827]">Pencarian Pintar AI:</strong>{" "}
                  <span className="tnum-strict font-bold text-[#0F766E]">{costs.NL_SEARCH}</span>{" "}
                  kredit (pagination &amp; chip edit 2 jam gratis)
                </li>
                <li>
                  <strong className="text-[#111827]">Saran Taktis AI:</strong>{" "}
                  <span className="tnum-strict font-bold text-[#0F766E]">{costs.DEEP_MATCH}</span>{" "}
                  kredit (buka ulang cache gratis selamanya)
                </li>
              </ul>
            </article>

            <article className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <Gift className="h-4 w-4" aria-hidden="true" />
              </span>
              <h3 className="mt-3 text-base font-bold text-[#111827]">
                Kredit Gratis Tanpa Wajib Top Up
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Akun terverifikasi langsung memperoleh{" "}
                <strong className="text-[#111827]">
                  +{CREDIT_MISSIONS.SIGNUP_VERIFIED} kredit awal
                </strong>
                , plus misi Lengkapi Profil (+{CREDIT_MISSIONS.COMPLETE_PROFILE}), Bagikan Skor CV
                (+{CREDIT_MISSIONS.SHARE_CV_SCORE}), Check-In Harian (+
                {CREDIT_MISSIONS.DAILY_CHECKIN_BASE}/hari), bukti interaksi YouTube (+
                {CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT}), dan referral.
              </p>
            </article>

            <article className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </span>
              <h3 className="mt-3 text-base font-bold text-[#111827]">
                Auto-Refund &amp; Katalog Gratis
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                Jika pembacaan PDF, OCR pindai, atau layanan AI mengalami gangguan sementara, kredit
                otomatis dikembalikan ke dompetmu. Katalog lowongan, Ringkasan Peran, dan Smart
                Cover Letter selalu <strong className="text-[#111827]">0 kredit</strong>.
              </p>
            </article>
          </div>
        </section>

        {/* Section 4: Privacy & Full User Control */}
        <section
          aria-labelledby="privacy-heading"
          className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white sm:p-8"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-white/15 pb-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-3 py-1 text-xs font-semibold text-[#2DD4BF]">
                Komitmen Privasi &amp; Kontrol Penuh
              </span>
              <h2
                id="privacy-heading"
                className="mt-3 text-2xl font-bold tracking-tight text-white"
              >
                Privasi CV Terjaga, Katalog Gratis Selamanya
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-white/80">
                Kepercayaan pelamar adalah prioritas utama kami. Kamu selalu memiliki kendali penuh
                atas berkas CV maupun data hasil analisis.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {PRIVACY_COMMITMENTS.map((item) => {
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

          <div className="mt-7 flex flex-col justify-between gap-4 border-t border-white/15 pt-6 sm:flex-row sm:items-center">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/cv"
                prefetch={false}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-5 text-sm font-bold text-[#042F2E] transition-colors hover:bg-[#5EEAD4]"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Mulai AI CV Review</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/jobs"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/20"
              >
                <span>Jelajahi Lowongan</span>
              </Link>
            </div>

            <Link
              href="/feedback"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[#2DD4BF] hover:underline sm:min-h-[36px]"
            >
              <span>Punya saran untuk cara kerja AI? Beri Masukan</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
