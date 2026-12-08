import { Activity, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CatalogSectionServer } from "@/components/catalog/CatalogSectionServer";
import { CatalogSectionSkeleton } from "@/components/catalog/CatalogSkeletons";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Katalog Lowongan — LamarIn",
  description:
    "Jelajahi lowongan magang dan kerja pemula dari Glints, Karirhub, Tech in Asia, Kalibrr, Dealls, dan Remotive.",
  alternates: { canonical: "/jobs" },
  openGraph: {
    title: "Katalog Lowongan Magang & Kerja Pemula — LamarIn",
    description:
      "Filter ribuan lowongan aktif atau gunakan Pencarian Pintar AI dari 6 portal karier Indonesia.",
    url: "/jobs",
  },
  twitter: {
    card: "summary_large_image",
    title: "Katalog Lowongan Magang & Kerja Pemula — LamarIn",
    description:
      "Filter lowongan aktif atau gunakan Pencarian Pintar AI dari 6 portal karier Indonesia.",
  },
};

export interface JobsCatalogPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default function JobsCatalogPage({ searchParams }: JobsCatalogPageProps) {
  return (
    <div className="bg-[#F5F7FA]">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[1640px] flex-col justify-between gap-3.5 px-4 py-4 sm:flex-row sm:items-end sm:px-5 sm:py-4.5 lg:px-6">
          <div className="max-w-2xl">
            <Chip variant="teal">6 Portal Karier Terkurasi</Chip>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              Katalog Lowongan Magang &amp; Kerja Pemula
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
              Cari posisi impianmu lewat filter katalog instan atau Pencarian Pintar AI dari 6
              portal sumber resmi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/status"
              className={buttonVariants({
                variant: "secondary",
                size: "sm",
                className: "min-h-[44px] sm:min-h-[38px]",
              })}
            >
              <Activity className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Status Portal</span>
            </Link>
            <Link
              href="/cv"
              className={buttonVariants({
                variant: "soft",
                size: "sm",
                className: "min-h-[44px] sm:min-h-[38px]",
              })}
            >
              <span>Cek Kecocokan CV</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-[1640px] px-4 py-4 sm:px-5 sm:py-5 lg:px-6">
        <Suspense fallback={<CatalogSectionSkeleton />}>
          <CatalogSectionServer searchParamsPromise={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}
