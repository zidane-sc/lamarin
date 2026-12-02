import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Code2,
  FileSearch,
  Layers,
  Megaphone,
  Palette,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";

const SCORE_BREAKDOWN = [
  {
    label: "Profil & Kontak",
    score: "92 / 100",
    percent: "92%",
    barClass: "bg-[#4ADE80]",
  },
  {
    label: "Pengalaman Kerja & Proyek",
    score: "74 / 100",
    percent: "74%",
    barClass: "bg-[#FBBF24]",
  },
  {
    label: "Pendidikan & Prestasi",
    score: "88 / 100",
    percent: "88%",
    barClass: "bg-[#2DD4BF]",
  },
  {
    label: "Skill & Kesesuaian Target",
    score: "85 / 100",
    percent: "85%",
    barClass: "bg-[#4ADE80]",
  },
] as const;

const JOB_CLUSTERS = [
  {
    name: "Software & IT",
    slug: "software-it",
    description: "Frontend, Backend, Mobile, QA Engineer, dan DevOps pemula.",
    icon: Code2,
  },
  {
    name: "Data & Analytics",
    slug: "data-analytics",
    description: "Data Analyst, Business Intelligence, dan Data Science magang.",
    icon: BarChart3,
  },
  {
    name: "UI/UX & Desain",
    slug: "uiux-design",
    description: "Product Designer, UI/UX Researcher, dan Graphic Designer.",
    icon: Palette,
  },
  {
    name: "Digital Marketing",
    slug: "digital-marketing",
    description: "Social Media, Content Strategist, SEO, dan Performance Ads.",
    icon: Megaphone,
  },
  {
    name: "Product & Ops",
    slug: "product-ops",
    description: "Associate Product Manager, Business Ops, dan Project Support.",
    icon: Layers,
  },
  {
    name: "Finance & Admin",
    slug: "finance-admin",
    description: "Finance Accounting, Tax Intern, HRGA, dan People Operations.",
    icon: TrendingUp,
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "PDF → Teks Mentah",
    description:
      "Unggah berkas CV PDF kamu. Sistem mengekstrak teks bersih secara cepat di server tanpa menyimpan dokumen berlebih.",
    icon: FileSearch,
  },
  {
    step: "02",
    title: "Ekstraksi Profil Opsional",
    description:
      "Pendidikan, pengalaman magang, proyek, dan daftar skill dirangkum rapi agar mudah kamu cek atau sunting sebelum melamar.",
    icon: Briefcase,
  },
  {
    step: "03",
    title: "Skor & Review AI",
    description:
      "Skor total 4 bagian CV beserta poin perbaikan dan rekomendasi loker yang relevan.",
    icon: CheckCircle2,
  },
] as const;

export default function PublicLandingPage() {
  return (
    <div className="bg-[#F5F7FA]">
      {/* Hero Section */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-12 lg:px-[52px]">
          <div className="lg:col-span-6">
            <Chip variant="teal">Gratis untuk Mahasiswa &amp; Fresh Graduate</Chip>

            <h1 className="mt-4 text-3xl font-extrabold leading-[1.15] tracking-tight text-[#111827] sm:text-4xl lg:text-[42px]">
              Cari Loker Lebih Cerdas. Mulai dari{" "}
              <span className="text-[#0F766E]">AI CV Review.</span>
            </h1>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#334155] sm:text-[17px]">
              Gabungkan ratusan lowongan magang dan kerja pemula dari portal karir Indonesia dalam
              satu tempat. Cek kesiapan CV PDF kamu dengan skor objektif dan temukan peluang yang
              paling pas dengan keahlianmu.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/cv"
                className={buttonVariants({
                  variant: "primary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Mulai AI CV Review</span>
              </Link>
              <Link
                href="/login"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Masuk / Daftar</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#E5E7EB] pt-5 text-xs font-medium text-[#5B6779]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                Bebas iklan &amp; tanpa biaya langganan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
                Tautan langsung ke portal resmi
              </span>
            </div>
          </div>

          {/* Right Showcase Card: Midnight Petrol Sample Breakdown */}
          <div className="lg:col-span-6">
            <div className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/15 pb-5">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2DD4BF]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Pratinjau Hasil Analisis CV
                  </span>
                  <h2 className="mt-2.5 text-base font-bold text-white sm:text-lg">
                    Kandidat Magang Frontend &amp; Product
                  </h2>
                  <p className="mt-0.5 text-xs text-white/70">
                    Evaluasi otomatis struktur CV dan kecocokan peran target
                  </p>
                </div>

                <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-right backdrop-blur-xs">
                  <div className="flex items-baseline justify-end gap-1">
                    <span className="tnum-strict text-3xl font-extrabold tracking-tight text-[#2DD4BF]">
                      84
                    </span>
                    <span className="text-xs font-medium text-white/70">/ 100</span>
                  </div>
                  <p className="mt-0.5 text-[11px] font-semibold text-[#4ADE80]">Siap Melamar</p>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                {SCORE_BREAKDOWN.map((item) => (
                  <div key={item.label}>
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-white/90">{item.label}</span>
                      <span className="tnum-strict font-bold text-white">{item.score}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className={`h-full rounded-full ${item.barClass}`}
                        style={{ width: item.percent }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#22C55E]/20 px-2.5 py-0.5 font-medium text-[#4ADE80]">
                    React
                  </span>
                  <span className="rounded-full bg-[#22C55E]/20 px-2.5 py-0.5 font-medium text-[#4ADE80]">
                    TypeScript
                  </span>
                  <span className="rounded-full bg-[#F59E0B]/20 px-2.5 py-0.5 font-medium text-[#FBBF24]">
                    Perlu Metrik Dampak
                  </span>
                </div>
                <Link
                  href="/cv"
                  className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-[#2DD4BF] hover:underline"
                >
                  <span>Cek CV Kamu</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6-Cluster Grid Preview */}
      <section className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-[52px]">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <Chip variant="neutral">Bidang Populer</Chip>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]">
              Jelajahi Jalur Karir Mahasiswa &amp; Lulusan Baru
            </h2>
            <p className="mt-1 text-sm text-[#5B6779]">
              Lowongan dikelompokkan otomatis agar kamu cepat fokus pada peran yang relevan.
            </p>
          </div>
          <Link
            href="/jobs"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0F766E] hover:text-[#115E59]"
          >
            <span>Lihat Semua Lowongan</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {JOB_CLUSTERS.map((cluster) => {
            const Icon = cluster.icon;
            return (
              <Link
                key={cluster.slug}
                href={`/jobs?cluster=${cluster.slug}`}
                className="group rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card transition-all hover:border-[#99F6E4] hover:bg-[#F0FDFA]/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#99F6E4]/70 bg-[#F0FDFA] text-[#0F766E]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#5B6779] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0F766E]" />
                </div>

                <h3 className="mt-4 text-base font-bold text-[#111827] group-hover:text-[#0F766E]">
                  {cluster.name}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">{cluster.description}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Transparent 3-Step Summary */}
      <section className="border-t border-[#E5E7EB] bg-white">
        <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-[52px]">
          <div className="max-w-2xl">
            <Chip variant="teal">Transparan &amp; Terstruktur</Chip>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]">
              Cara Kerja Penilaian CV di LamarIn
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Setiap saran dibangun dari teks CV kamu secara transparan tanpa menebak-nebak atau
              menambahkan klaim palsu.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-6"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#0F766E] text-white">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="tnum-strict text-xs font-bold tracking-wider text-[#0F766E]">
                      {item.step}
                    </span>
                  </div>

                  <h3 className="mt-4 text-base font-bold text-[#111827]">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
