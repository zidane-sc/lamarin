import {
  ArrowRight,
  Code2,
  Compass,
  HeartHandshake,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Monogram } from "@/components/ui/Monogram";
import { formatPortalNamesList, PORTAL_COUNT } from "@/lib/catalog/format";

export const metadata: Metadata = {
  title: "Tim Pembuat & Arsitektur — LamarIn",
  description:
    "Kenali tim pengembang mahasiswa, misi sosial, prinsip produk, serta arsitektur ringkas LamarIn yang transparan dengan katalog gratis selamanya dan fitur AI berbasis kredit.",
  alternates: { canonical: "/tim" },
  openGraph: {
    title: "Tim Pembuat & Arsitektur — LamarIn",
    description: "Kenali tim pengembang mahasiswa, prinsip produk, dan arsitektur LamarIn.",
    url: "/tim",
  },
  twitter: {
    card: "summary_large_image",
    title: "Tim Pembuat & Arsitektur — LamarIn",
    description: "Kenali tim pengembang mahasiswa, prinsip produk, dan arsitektur LamarIn.",
  },
};

const PRODUCT_PRINCIPLES = [
  {
    title: "Katalog Gratis & Sistem Transparan",
    description:
      "Katalog lowongan, Pelacak Lamaran, dan Smart Cover Letter gratis 100% tanpa langganan. Fitur AI memakai sistem kredit fleksibel dengan +20 kredit awal serta misi gratis.",
    icon: Compass,
  },
  {
    title: "Privasi Pertama",
    description:
      "Berkas CV PDF hanya dianalisis untuk kebutuhan pelamar sendiri, dilengkapi tombol hapus permanen satu klik untuk menghapus seluruh riwayat data CV.",
    icon: Lock,
  },
  {
    title: "Etika Agregasi",
    description:
      "Menghargai portal karier dan perusahaan perekrut dengan menampilkan sumber asli secara jelas serta tautan langsung ke halaman rekrutmen resmi.",
    icon: ShieldCheck,
  },
] as const;

const SOLO_CREATOR = {
  name: "Muhammad Zidane Sc",
  role: "Pembuat Utama & Pengembang Sistem (Solo Builder)",
  campus: "Mahasiswa S1 Sistem Informasi · Universitas Bina Sarana Informatika (UBSI) Kaliabang",
  description: `Merancang dan membangun keseluruhan arsitektur serta implementasi LamarIn secara mandiri—mulai dari pengumpulan lowongan ${PORTAL_COUNT} portal Indonesia, alur pembacaan CV PDF dan evaluasi AI per bagian, formula pencocokan transparan 45 / 35 / 20, hingga ruang kerja pelamar dan panel administrasi.`,
  highlights: [
    "Arsitektur Full-Stack & Keamanan",
    `Pipeline Katalog ${PORTAL_COUNT} Portal`,
    "AI CV Review & Skor 45/35/20",
    "Desain Antarmuka & Pengalaman Pengguna",
  ],
} as const;

const TEAM_CONTRIBUTORS = [
  {
    name: "Muhammad Farhan",
    role: "Riset Pelamar & Pengujian Alur",
    description:
      "Membantu pemetaan kebutuhan mahasiswa pencari magang serta mendampingi sesi uji coba penelusuran lowongan dan evaluasi CV bersama responden kampus.",
  },
  {
    name: "Ferdian Khoirul Anam",
    role: "Kurasi Bidang & Validasi Katalog",
    description:
      "Mendukung pengelompokan enam bidang karier utama bagi lulusan baru serta meninjau kejelasan informasi lowongan dan tautan sumber resmi.",
  },
  {
    name: "Abizar Syahrul Ramadhan",
    role: "Dokumentasi Karya & Materi Pameran",
    description:
      "Menyusun narasi pengenalan karya, bahan presentasi pameran mahasiswa, dan dokumentasi uji coba langsung di lingkungan kampus UBSI.",
  },
  {
    name: "Christopher Alberitino",
    role: "Komunikasi Produk & Umpan Balik",
    description:
      "Mengkoordinasikan pengumpulan tanggapan pengunjung pameran serta merapikan komunikasi produk untuk mahasiswa dan mitra pusat karier.",
  },
] as const;

const ARCHITECTURE_LAYERS = [
  {
    step: "01",
    title: "Lapisan Katalog Terpadu",
    description: `Menggabungkan lowongan kerja lintas jenjang dari ${formatPortalNamesList("serta")} setiap hari sambil memantau kesehatan setiap portal.`,
    icon: Layers,
  },
  {
    step: "02",
    title: "Lapisan Analisis CV & Pencocokan",
    description:
      "Mengekstrak teks PDF menjadi profil terstruktur opsional, mengevaluasi empat dimensi kesiapan CV, dan memetakan skill yang terpenuhi maupun celah keahlian.",
    icon: Sparkles,
  },
  {
    step: "03",
    title: "Lapisan Ruang Kerja Pelamar",
    description:
      "Menyatukan pencarian cerdas bahasa alami, penyusun template surat lamaran praktis, dan papan tracker status lamaran pribadi dalam satu alur.",
    icon: Code2,
  },
] as const;

export default function TimPage() {
  return (
    <div className="bg-[#F5F7FA]">
      {/* Page Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-7 sm:px-5 sm:py-9 lg:px-6">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-3xl">
              <Chip variant="teal">Tentang &amp; Tim Pembuat</Chip>
              <h1 className="mt-3 text-2xl font-extrabold leading-[1.18] tracking-tight text-[#111827] sm:text-3xl lg:text-[38px]">
                Tim Pembuat &amp; Arsitektur LamarIn
              </h1>
              <p className="mt-3.5 text-sm leading-relaxed text-[#334155] sm:text-base">
                LamarIn lahir dari pengalaman nyata saat menyusun CV dan menyaring ribuan lowongan
                kerja yang tersebar di berbagai situs—lalu berkembang menjadi platform karier untuk
                pencari kerja Indonesia lintas jenjang.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/cara-kerja"
                className={buttonVariants({
                  variant: "primary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Pelajari Cara Kerja</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/feedback"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Beri Masukan</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1640px] space-y-10 px-4 py-7 sm:px-5 sm:py-9 lg:px-6">
        {/* Mission Banner */}
        <section
          aria-labelledby="mission-heading"
          className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white sm:p-8"
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-3xl">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-3 py-1 text-xs font-semibold text-[#2DD4BF]">
                <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
                Misi Proyek
              </span>
              <h2
                id="mission-heading"
                className="mt-3 text-xl font-extrabold leading-snug tracking-tight text-white sm:text-2xl"
              >
                &ldquo;Membantu pencari kerja Indonesia melamar lebih terarah dengan AI yang
                transparan dan katalog gratis.&rdquo;
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-white/80">
                Banyak kandidat sebenarnya memiliki pengalaman kerja, proyek, dan keahlian yang
                relevan, tetapi belum tersampaikan secara jelas di CV. Kami ingin menghadirkan
                panduan yang jujur dan mudah diakses siapa saja.
              </p>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-center">
                <p className="tnum-strict text-2xl font-extrabold text-[#2DD4BF]">{PORTAL_COUNT}</p>
                <p className="mt-0.5 text-xs text-white/80">Portal Karier</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-center">
                <p className="tnum-strict text-2xl font-extrabold text-[#4ADE80]">0</p>
                <p className="mt-0.5 text-xs text-white/80">Biaya Langganan</p>
              </div>
            </div>
          </div>
        </section>

        {/* Core Product Principles */}
        <section aria-labelledby="principles-heading">
          <div className="max-w-2xl">
            <Chip variant="teal">Nilai Utama</Chip>
            <h2
              id="principles-heading"
              className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
            >
              Tiga Prinsip Produk LamarIn
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Setiap keputusan fitur selalu diuji terhadap tiga komitmen dasar berikut.
            </p>
          </div>

          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {PRODUCT_PRINCIPLES.map((principle) => {
              const Icon = principle.icon;
              return (
                <article
                  key={principle.title}
                  className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card"
                >
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#F0FDFA] text-[#0F766E]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-bold text-[#111827]">{principle.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                    {principle.description}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Solo Creator & UBSI Student Team */}
        <section aria-labelledby="team-heading" className="space-y-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <Chip variant="neutral">Tim Pengembang Mahasiswa UBSI</Chip>
              <h2
                id="team-heading"
                className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
              >
                Pembuat Utama &amp; Kontributor Mahasiswa
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                Dikembangkan secara mandiri dari sisi rekayasa sistem dengan dukungan riset, kurasi,
                serta dokumentasi bersama rekan mahasiswa UBSI Kaliabang.
              </p>
            </div>

            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F766E]">
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>Karya Pameran Inovasi Mahasiswa UBSI</span>
            </div>
          </div>

          {/* Featured Solo Creator Profile */}
          <article className="rounded-[14px] border border-[#99F6E4] bg-white p-6 shadow-card sm:p-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <Monogram name={SOLO_CREATOR.name} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip variant="teal">Pembuat Utama &amp; Solo Builder</Chip>
                  <Chip variant="neutral">Universitas Bina Sarana Informatika</Chip>
                </div>

                <h3 className="mt-3 text-xl font-extrabold tracking-tight text-[#111827]">
                  {SOLO_CREATOR.name}
                </h3>
                <p className="mt-0.5 text-sm font-semibold text-[#0F766E]">{SOLO_CREATOR.role}</p>
                <p className="mt-0.5 text-xs text-[#5B6779]">{SOLO_CREATOR.campus}</p>

                <p className="mt-3 text-sm leading-relaxed text-[#334155]">
                  {SOLO_CREATOR.description}
                </p>

                <div className="mt-4 flex flex-wrap gap-2">
                  {SOLO_CREATOR.highlights.map((item) => (
                    <Chip key={item} variant="neutral">
                      {item}
                    </Chip>
                  ))}
                </div>
              </div>
            </div>
          </article>

          {/* Proportional UBSI Student Contributors */}
          <div>
            <h3 className="text-sm font-bold text-[#111827]">
              Kontributor Kelompok Mahasiswa UBSI
            </h3>
            <p className="mt-1 text-xs text-[#5B6779]">
              Mendukung riset pengalaman pengguna, validasi bidang karier, materi pameran, dan
              pengujian bersama mahasiswa kampus.
            </p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {TEAM_CONTRIBUTORS.map((member) => (
                <article
                  key={member.name}
                  className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card"
                >
                  <div className="flex items-start gap-3.5">
                    <Monogram name={member.name} size="md" />
                    <div className="min-w-0">
                      <h4 className="text-base font-bold text-[#111827]">{member.name}</h4>
                      <p className="mt-0.5 text-xs font-semibold text-[#0F766E]">{member.role}</p>
                      <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
                        {member.description}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Brief System Architecture */}
        <section
          aria-labelledby="architecture-heading"
          className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8"
        >
          <div className="max-w-2xl border-b border-[#E5E7EB] pb-5">
            <Chip variant="teal">Arsitektur Ringkas</Chip>
            <h2
              id="architecture-heading"
              className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]"
            >
              Bagaimana Tiga Lapisan LamarIn Bekerja Bersama
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Dirancang agar pencarian lowongan tetap cepat, hasil analisis CV akurat, dan data
              pengguna tetap terlindungi.
            </p>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {ARCHITECTURE_LAYERS.map((layer) => {
              const Icon = layer.icon;
              return (
                <article
                  key={layer.step}
                  className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F766E] text-white">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="tnum-strict text-xs font-bold text-[#0F766E]">
                      {layer.step}
                    </span>
                  </div>
                  <h3 className="mt-3.5 text-base font-bold text-[#111827]">{layer.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                    {layer.description}
                  </p>
                </article>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] pt-5">
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/cara-kerja"
                className={buttonVariants({
                  variant: "primary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <span>Detail Cara Kerja AI</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/status"
                className={buttonVariants({
                  variant: "secondary",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <span>Pantau Status Portal</span>
              </Link>
              <Link
                href="/feedback"
                className={buttonVariants({
                  variant: "soft",
                  size: "md",
                  className: "min-h-[44px]",
                })}
              >
                <span>Beri Masukan</span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
