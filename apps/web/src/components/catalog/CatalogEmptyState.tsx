"use client";

import { RotateCcw, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import {
  type CatalogFilterQuery,
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
} from "@/lib/catalog/format";

export interface CatalogEmptyStateProps {
  query: CatalogFilterQuery;
  onClearCity: () => void;
  onResetAll: () => void;
}

function buildActiveFilterLabels(query: CatalogFilterQuery): string[] {
  const labels: string[] = [];

  if (query.q.trim().length > 0) {
    labels.push(`Kata kunci: "${query.q.trim()}"`);
  }
  if (query.cluster !== "all") {
    labels.push(`Bidang: ${CLUSTER_META[query.cluster].label}`);
  }
  if (query.city.trim().length > 0) {
    labels.push(`Kota: ${query.city.trim()}`);
  }
  for (const type of query.employmentTypes) {
    labels.push(EMPLOYMENT_TYPE_LABELS[type] ?? type);
  }
  for (const mode of query.workModes) {
    labels.push(WORK_MODE_LABELS[mode] ?? mode);
  }
  for (const portal of query.sourcePortals) {
    labels.push(`Portal: ${getPortalDisplayLabel(portal)}`);
  }
  if (query.featuredOnly) {
    labels.push("Partner Unggulan");
  }

  return labels;
}

export function CatalogEmptyState({ query, onClearCity, onResetAll }: CatalogEmptyStateProps) {
  const activeLabels = buildActiveFilterLabels(query);
  const hasCityFilter = query.city.trim().length > 0;

  return (
    <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-5 py-10 text-center shadow-card sm:px-8 sm:py-12">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
        <Search className="h-6 w-6" aria-hidden="true" />
      </div>

      <h3 className="mt-4 text-lg font-bold tracking-tight text-[#111827]">
        Belum ada lowongan yang pas dengan filter ini
      </h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5B6779]">
        Coba perluas pilihan kota, hapus sebagian filter, atau gunakan AI CV Review untuk mencari
        kecocokan peran dari pengalamanmu.
      </p>

      {activeLabels.length > 0 ? (
        <div className="mx-auto mt-4 flex max-w-xl flex-wrap items-center justify-center gap-1.5">
          {activeLabels.map((label) => (
            <Chip key={label} variant="neutral">
              {label}
            </Chip>
          ))}
        </div>
      ) : null}

      <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap">
        {hasCityFilter ? (
          <Button
            variant="primary"
            size="lg"
            onClick={onClearCity}
            className="min-h-[44px] w-full sm:w-auto"
          >
            Perluas ke Semua Kota
          </Button>
        ) : null}

        <Button
          variant={hasCityFilter ? "secondary" : "primary"}
          size="lg"
          onClick={onResetAll}
          className="min-h-[44px] w-full sm:w-auto"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Atur Ulang Semua Filter</span>
        </Button>

        <Link
          href="/cv"
          className={buttonVariants({
            variant: "soft",
            size: "lg",
            className: "min-h-[44px] w-full sm:w-auto",
          })}
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          <span>Coba AI CV Review →</span>
        </Link>
      </div>
    </div>
  );
}
