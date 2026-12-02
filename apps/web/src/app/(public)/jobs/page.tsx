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
};

export interface JobsCatalogPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default function JobsCatalogPage({ searchParams }: JobsCatalogPageProps) {
  return (
    <div className="bg-[#F5F7FA]">
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-4 px-4 py-8 sm:flex-row sm:items-end sm:px-6 lg:px-[52px]">
          <div className="max-w-2xl">
            <Chip variant="teal">6 Portal Karier Terkurasi</Chip>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              Katalog Lowongan Magang &amp; Kerja Pemula
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5B6779]">
              Cari posisi impianmu berdasarkan bidang karier, tipe kontrak, lokasi kota, atau portal
              sumber resmi.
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

      <section className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 lg:px-[52px]">
        <Suspense fallback={<CatalogSectionSkeleton />}>
          <CatalogSectionServer searchParamsPromise={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}
