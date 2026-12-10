"use client";

import { RotateCcw, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/Button";
import {
  type CatalogFilterQuery,
  CLUSTER_META,
  EMPLOYMENT_TYPE_LABELS,
  EXPERIENCE_LEVEL_SHORT_LABELS,
  getPortalDisplayLabel,
  WORK_MODE_LABELS,
} from "@/lib/catalog/format";

export type CatalogFilterRemoval =
  | { kind: "q" }
  | { kind: "role"; value: string }
  | { kind: "cluster" }
  | { kind: "city" }
  | { kind: "featuredOnly" }
  | { kind: "hasSalaryOnly" }
  | { kind: "postedWithinDays" }
  | { kind: "employmentType"; value: string }
  | { kind: "experienceLevel"; value: string }
  | { kind: "workMode"; value: string }
  | { kind: "sourcePortal"; value: string };

export interface ActiveCatalogChipItem {
  id: string;
  label: string;
  removal: CatalogFilterRemoval;
}

export function buildActiveCatalogChips(query: CatalogFilterQuery): ActiveCatalogChipItem[] {
  const chips: ActiveCatalogChipItem[] = [];

  if (query.q.trim().length > 0) {
    chips.push({
      id: "q",
      label: `Kata kunci: "${query.q.trim()}"`,
      removal: { kind: "q" },
    });
  }
  for (const role of query.roles) {
    chips.push({
      id: `role-${role.toLowerCase()}`,
      label: `Posisi: ${role}`,
      removal: { kind: "role", value: role },
    });
  }
  if (query.cluster !== "all") {
    chips.push({
      id: `cluster-${query.cluster}`,
      label: `Bidang: ${CLUSTER_META[query.cluster].label}`,
      removal: { kind: "cluster" },
    });
  }
  if (query.city.trim().length > 0) {
    chips.push({
      id: `city-${query.city.trim()}`,
      label: `Kota: ${query.city.trim()}`,
      removal: { kind: "city" },
    });
  }
  for (const type of query.employmentTypes) {
    chips.push({
      id: `type-${type}`,
      label: EMPLOYMENT_TYPE_LABELS[type] ?? type,
      removal: { kind: "employmentType", value: type },
    });
  }
  for (const level of query.experienceLevels) {
    chips.push({
      id: `level-${level}`,
      label: `Level: ${EXPERIENCE_LEVEL_SHORT_LABELS[level] ?? level}`,
      removal: { kind: "experienceLevel", value: level },
    });
  }
  for (const mode of query.workModes) {
    chips.push({
      id: `mode-${mode}`,
      label: WORK_MODE_LABELS[mode] ?? mode,
      removal: { kind: "workMode", value: mode },
    });
  }
  for (const portal of query.sourcePortals) {
    chips.push({
      id: `portal-${portal}`,
      label: `Portal: ${getPortalDisplayLabel(portal)}`,
      removal: { kind: "sourcePortal", value: portal },
    });
  }
  if (query.hasSalaryOnly) {
    chips.push({
      id: "hasSalaryOnly",
      label: "Menampilkan Gaji",
      removal: { kind: "hasSalaryOnly" },
    });
  }
  if (query.postedWithinDays !== null) {
    chips.push({
      id: `posted-${query.postedWithinDays}`,
      label: `${query.postedWithinDays} Hari Terakhir`,
      removal: { kind: "postedWithinDays" },
    });
  }
  if (query.featuredOnly) {
    chips.push({
      id: "featuredOnly",
      label: "Partner Unggulan",
      removal: { kind: "featuredOnly" },
    });
  }

  return chips;
}

export interface CatalogEmptyStateProps {
  query: CatalogFilterQuery;
  isPreferenceActive?: boolean;
  onDisablePreferences?: () => void;
  onClearCity: () => void;
  onRemoveFilter: (removal: CatalogFilterRemoval) => void;
  onResetAll: () => void;
}

export function CatalogEmptyState({
  query,
  isPreferenceActive = false,
  onDisablePreferences,
  onClearCity,
  onRemoveFilter,
  onResetAll,
}: CatalogEmptyStateProps) {
  const activeChips = buildActiveCatalogChips(query);
  const hasCityFilter = query.city.trim().length > 0;

  return (
    <div className="rounded-[14px] border border-[#E5E7EB] bg-white px-5 py-10 text-center shadow-card sm:px-8 sm:py-12">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
        <Search className="h-6 w-6" aria-hidden="true" />
      </div>

      <h3 className="mt-4 text-lg font-bold tracking-tight text-[#111827]">
        {isPreferenceActive
          ? "Belum ada lowongan yang pas dengan preferensi kamu"
          : "Belum ada lowongan yang pas dengan filter ini"}
      </h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[#5B6779]">
        {isPreferenceActive
          ? "Matikan filter preferensi sementara untuk melihat semua lowongan aktif, atau lepas beberapa filter di bawah."
          : "Klik ikon × pada filter di bawah untuk melonggarkan pencarian, atau gunakan AI CV Review untuk mencocokkan profilmu langsung dengan lowongan aktif."}
      </p>

      {activeChips.length > 0 ? (
        <div className="mx-auto mt-4 flex max-w-xl flex-wrap items-center justify-center gap-2">
          {activeChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => onRemoveFilter(chip.removal)}
              aria-label={`Hapus filter ${chip.label}`}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 text-xs font-semibold text-[#334155] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:min-h-[36px] lg:px-3"
            >
              <span>{chip.label}</span>
              <X className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap">
        {isPreferenceActive && onDisablePreferences ? (
          <Button
            variant="primary"
            size="lg"
            onClick={onDisablePreferences}
            className="min-h-[44px] w-full sm:w-auto"
          >
            Matikan Preferensi &amp; Lihat Semua Loker
          </Button>
        ) : null}

        {hasCityFilter ? (
          <Button
            variant={isPreferenceActive && onDisablePreferences ? "secondary" : "primary"}
            size="lg"
            onClick={onClearCity}
            className="min-h-[44px] w-full sm:w-auto"
          >
            Perluas ke Semua Kota
          </Button>
        ) : null}

        <Button
          variant={
            (isPreferenceActive && onDisablePreferences) || hasCityFilter ? "secondary" : "primary"
          }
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
