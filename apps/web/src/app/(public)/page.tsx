import { ArrowRight, Briefcase, CheckCircle2, FileSearch, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CatalogSectionSkeleton } from "@/components/catalog/CatalogSkeletons";
import { HomeFeaturedCatalogSection } from "@/components/catalog/HomeFeaturedCatalogSection";
import { HomeHeroSearch } from "@/components/catalog/HomeHeroSearch";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { formatPortalNamesBullets, PORTAL_COUNT } from "@/lib/catalog/format";
import { searchParamsRecordToUrlParams } from "@/lib/catalog/query";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "LamarIn — Agregator Lowongan Kerja & AI CV Review Indonesia",
  description: `Temukan lowongan kerja lintas jenjang dari ${PORTAL_COUNT} portal karier Indonesia, evaluasi CV berbasis AI, dan pantau lamaran dalam satu platform.`,
  alternates: { canonical: "/" },
  openGraph: {
    title: "LamarIn — Cari Loker Lebih Cerdas. Mulai dari AI CV Review.",
    description: `Katalog lowongan kerja lintas jenjang dari ${PORTAL_COUNT} portal Indonesia, evaluasi CV 4 bagian, dan pelacak lamaran pribadi.`,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "LamarIn — Cari Loker Lebih Cerdas. Mulai dari AI CV Review.",
    description: `Katalog lowongan kerja dari ${PORTAL_COUNT} portal Indonesia, evaluasi CV berbasis AI, dan tracker lamaran.`,
  },
};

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

const HOW_IT_WORKS_STEPS = [
  {
    step: "01",
    title: "Unggah File PDF CV",
    description:
      "Unggah dokumen CV berformat PDF hingga 3 MB (mendukung hasil ekspor Canva maupun pindai). Sistem mengekstrak teks bersih secara aman.",
    icon: FileSearch,
  },
  {
    step: "02",
    title: "Ekstraksi Profil Terstruktur",
    description:
      "Pendidikan, pengalaman kerja maupun proyek, dan daftar skill dirangkum rapi agar mudah kamu tinjau atau sunting sebelum melamar.",
    icon: Briefcase,
  },
  {
    step: "03",
    title: "Skor Kesiapan & Loker Cocok",
    description:
      "Skor total 4 bagian CV lengkap dengan saran perbaikan kalimat dan rekomendasi lowongan paling relevan.",
    icon: CheckCircle2,
  },
] as const;

export interface PublicLandingPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PublicLandingPage({ searchParams }: PublicLandingPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const urlParams = searchParamsRecordToUrlParams(resolvedParams);
  const queryKeys = Array.from(urlParams.keys()).filter(
    (k) =>
      [
        "q",
        "cluster",
        "type",
        "level",
        "mode",
        "source",
        "city",
        "featured",
        "has_salary",
        "posted_days",
        "sort",
        "cursor",
      ].includes(k) ||
      (k === "tab" && urlParams.get("tab") === "ai"),
  );
  if (queryKeys.length > 0) {
    redirect(`/jobs?${urlParams.toString()}`);
  }

  return (
    <div className="bg-[#F5F7FA]">
      {/* Hero Section */}
      <section className="border-b border-[#E5E7EB] bg-gradient-to-b from-white via-white to-[#F8FAFC]">
        <div className="mx-auto grid w-full max-w-[1640px] items-center gap-8 px-4 py-7 sm:px-5 sm:py-9 lg:grid-cols-12 lg:gap-10 lg:px-6 lg:py-10">
          <div className="min-w-0 lg:col-span-6">
            <Chip variant="teal" className="max-w-full py-1 leading-snug">
              <span className="sm:hidden">{PORTAL_COUNT} Portal Karier Indonesia</span>
              <span className="hidden sm:inline">
                {PORTAL_COUNT} Portal Indonesia · {formatPortalNamesBullets()}
              </span>
            </Chip>

            <h1 className="mt-3.5 text-3xl font-extrabold leading-[1.15] tracking-tight text-[#111827] sm:text-4xl lg:text-[42px]">
              Cari Loker Lebih Cerdas. Mulai dari{" "}
              <span className="text-[#0F766E]">AI CV Review.</span>
            </h1>

            <p className="mt-3.5 max-w-2xl text-sm leading-relaxed text-[#334155] sm:text-[16.5px]">
              Himpun lowongan kerja terkurasi dari {PORTAL_COUNT} portal karier Indonesia dalam satu
              tempat—mulai dari magang, fresh graduate, hingga profesional. Evaluasi kesiapan CV
              kamu secara transparan dan temukan peluang paling pas.
            </p>

            {/* First-fold Quick Job Search (Mobile + Desktop) */}
            <HomeHeroSearch />

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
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
              </Link>
              <Link
                href="/jobs"
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <span>Jelajahi Katalog Lengkap</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#E5E7EB] pt-4 text-xs font-medium text-[#5B6779]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                Katalog &amp; Tracker gratis selamanya (+20 kredit awal AI)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#0F766E]" />
                Tautan langsung ke portal resmi
              </span>
            </div>
          </div>

          {/* Right Showcase Card: Midnight Petrol AI CV Review */}
          <div className="min-w-0 lg:col-span-6">
            <div className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white sm:p-7 lg:ml-auto lg:max-w-[640px]">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/15 pb-5">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2DD4BF]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    Contoh Evaluasi AI CV Review
                  </span>
                  <p className="mt-2.5 text-lg font-bold text-white">Target: Frontend Engineer</p>
                  <p className="mt-0.5 text-xs text-white/75">
                    Penilaian 4 bagian CV beserta rekomendasi loker cocok
                  </p>
                </div>

                <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-right">
                  <div className="flex items-baseline justify-end gap-1">
                    <span className="tnum-strict text-3xl font-extrabold text-[#4ADE80]">84</span>
                    <span className="text-xs font-semibold text-white/75">/ 100</span>
                  </div>
                  <p className="mt-0.5 text-[11px] font-bold text-[#4ADE80]">Siap Melamar</p>
                </div>
              </div>

              <div className="mt-5 space-y-3.5">
                {SCORE_BREAKDOWN.map((item) => (
                  <div key={item.label}>
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-white/90">{item.label}</span>
                      <span className="font-bold text-white">{item.score}</span>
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
                  prefetch={false}
                  className="inline-flex min-h-[44px] items-center gap-1 font-semibold text-[#2DD4BF] hover:underline sm:min-h-[32px]"
                >
                  <span>Cek CV Kamu</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Curated Live Catalog Preview (Distinct from /jobs Full Explorer) */}
      <section
        id="katalog-lowongan"
        className="mx-auto w-full max-w-[1640px] px-4 py-8 sm:px-5 lg:px-6"
      >
        <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <Chip variant="neutral">Lowongan Terbaru Pilihan</Chip>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[#111827]">
              Lowongan Kerja Terkurasi
            </h2>
            <p className="mt-1 text-sm text-[#5B6779]">
              Pilih bidang karier atau telusuri seluruh filter lengkap di halaman katalog.
            </p>
          </div>
          <Link
            href="/jobs"
            prefetch={false}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#0F766E] hover:text-[#115E59] sm:min-h-[36px]"
          >
            <span>Buka Semua Filter di Katalog</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <Suspense fallback={<CatalogSectionSkeleton />}>
          <HomeFeaturedCatalogSection />
        </Suspense>
      </section>

      {/* Transparent 3-Step Summary */}
      <section className="border-t border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-10 sm:px-5 lg:px-6">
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
