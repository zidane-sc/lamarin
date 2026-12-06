import type {
  ApplicationStatus,
  CoverLetterLanguage,
  CoverLetterTone,
  TrackerApplicationDto,
  WorkMode,
} from "@lamarin/db";
import type { ChipVariant } from "@/components/ui/Chip";
import { sanitizeCsvCell } from "@/lib/admin/csv";
import { getPortalDisplayLabel, WORK_MODE_LABELS } from "@/lib/catalog/format";

export type TrackerApplicationItem = Omit<
  TrackerApplicationDto,
  "appliedAt" | "createdAt" | "updatedAt"
> & {
  appliedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export type TrackerStatusCounts = Record<ApplicationStatus, number>;

export type TrackerStatusFilter = "all" | ApplicationStatus;
export type TrackerWorkModeFilter = "all" | WorkMode;
export type TrackerCoverLetterFilter = "all" | "with_draft" | "without_draft";
export type TrackerSortOption = "recent" | "match_desc" | "company_asc" | "stage_desc";

export interface TrackerColumnConfig {
  status: ApplicationStatus;
  label: string;
  shortLabel: string;
  description: string;
  chipVariant: ChipVariant;
  headerBgClass: string;
  headerBorderClass: string;
  dotClass: string;
  topStripClass: string;
  dropHighlightClass: string;
  barColorClass: string;
}

export const TRACKER_STATUS_SEQUENCE: readonly ApplicationStatus[] = [
  "saved",
  "applied",
  "interview",
  "offer",
  "rejected",
] as const;

const STAGE_ORDER_WEIGHT: Readonly<Record<ApplicationStatus, number>> = {
  offer: 5,
  interview: 4,
  applied: 3,
  saved: 2,
  rejected: 1,
};

export const TRACKER_COLUMNS: readonly TrackerColumnConfig[] = [
  {
    status: "saved",
    label: "Tersimpan",
    shortLabel: "Tersimpan",
    description: "Siap disiapkan & dilamar.",
    chipVariant: "neutral",
    headerBgClass: "bg-[#F8FAFC]",
    headerBorderClass: "border-[#CBD5E1]",
    dotClass: "bg-[#64748B]",
    topStripClass: "bg-[#64748B]",
    dropHighlightClass: "border-[#64748B] bg-[#F8FAFC] ring-2 ring-[#64748B]/25",
    barColorClass: "bg-[#64748B]",
  },
  {
    status: "applied",
    label: "Sudah Dilamar",
    shortLabel: "Dilamar",
    description: "Lamaran sudah terkirim.",
    chipVariant: "teal",
    headerBgClass: "bg-[#F0FDFA]",
    headerBorderClass: "border-[#99F6E4]",
    dotClass: "bg-[#0F766E]",
    topStripClass: "bg-[#0F766E]",
    dropHighlightClass: "border-[#0F766E] bg-[#F0FDFA]/80 ring-2 ring-[#0F766E]/30",
    barColorClass: "bg-[#0F766E]",
  },
  {
    status: "interview",
    label: "Wawancara",
    shortLabel: "Wawancara",
    description: "Tes teknis atau interview.",
    chipVariant: "amber",
    headerBgClass: "bg-[#FFFBEB]",
    headerBorderClass: "border-[#FDE68A]",
    dotClass: "bg-[#D97706]",
    topStripClass: "bg-[#D97706]",
    dropHighlightClass: "border-[#D97706] bg-[#FFFBEB]/80 ring-2 ring-[#D97706]/30",
    barColorClass: "bg-[#F59E0B]",
  },
  {
    status: "offer",
    label: "Penawaran",
    shortLabel: "Penawaran",
    description: "Offering & negosiasi final.",
    chipVariant: "match",
    headerBgClass: "bg-[#F0FDF4]",
    headerBorderClass: "border-[#86EFAC]",
    dotClass: "bg-[#15803D]",
    topStripClass: "bg-[#15803D]",
    dropHighlightClass: "border-[#15803D] bg-[#F0FDF4]/85 ring-2 ring-[#15803D]/30",
    barColorClass: "bg-[#22C55E]",
  },
  {
    status: "rejected",
    label: "Ditolak",
    shortLabel: "Ditolak",
    description: "Belum lolos tahap ini.",
    chipVariant: "rose",
    headerBgClass: "bg-[#FFF1F2]",
    headerBorderClass: "border-[#FECDD3]",
    dotClass: "bg-[#BE123C]",
    topStripClass: "bg-[#BE123C]",
    dropHighlightClass: "border-[#BE123C] bg-[#FFF1F2]/80 ring-2 ring-[#BE123C]/25",
    barColorClass: "bg-[#F43F5E]",
  },
] as const;

export const TRACKER_COLUMN_MAP: Readonly<Record<ApplicationStatus, TrackerColumnConfig>> = {
  saved: TRACKER_COLUMNS[0] as TrackerColumnConfig,
  applied: TRACKER_COLUMNS[1] as TrackerColumnConfig,
  interview: TRACKER_COLUMNS[2] as TrackerColumnConfig,
  offer: TRACKER_COLUMNS[3] as TrackerColumnConfig,
  rejected: TRACKER_COLUMNS[4] as TrackerColumnConfig,
};

export const APPLICATION_STATUS_LABELS: Readonly<Record<ApplicationStatus, string>> = {
  saved: "Tersimpan",
  applied: "Sudah Dilamar",
  interview: "Wawancara",
  offer: "Penawaran",
  rejected: "Ditolak",
};

export const COVER_LETTER_LANGUAGE_OPTIONS: ReadonlyArray<{
  value: CoverLetterLanguage;
  label: string;
}> = [
  { value: "id", label: "Indonesia" },
  { value: "en", label: "English" },
] as const;

export const COVER_LETTER_TONE_OPTIONS: ReadonlyArray<{
  value: CoverLetterTone;
  label: string;
}> = [
  { value: "semi-formal", label: "Semi-Formal" },
  { value: "formal", label: "Formal" },
  { value: "startup", label: "Startup Santai" },
] as const;

export const TRACKER_SORT_OPTIONS: ReadonlyArray<{
  value: TrackerSortOption;
  label: string;
}> = [
  { value: "recent", label: "Terbaru Diperbarui" },
  { value: "match_desc", label: "Skor Cocok Tertinggi" },
  { value: "stage_desc", label: "Tahap Progres" },
  { value: "company_asc", label: "Perusahaan A–Z" },
] as const;

export const NOTE_QUICK_TEMPLATES: ReadonlyArray<{
  id: string;
  label: string;
  snippet: string;
}> = [
  {
    id: "schedule",
    label: "Jadwal Wawancara",
    snippet: "Jadwal wawancara: [Hari/Tgl, Jam] via [Link/Lokasi]",
  },
  {
    id: "hr_contact",
    label: "Kontak HR",
    snippet: "Kontak rekruter: [Nama HR] — [Email/WhatsApp/LinkedIn]",
  },
  {
    id: "portfolio",
    label: "Portofolio",
    snippet: "Tautan yang dikirim: [GitHub / Portofolio / CV v2]",
  },
  {
    id: "followup",
    label: "Follow-up",
    snippet: "Rencana follow-up: [Tanggal] jika belum ada kabar",
  },
] as const;

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

export function formatShortDateId(dateInput: Date | string | null | undefined): string | null {
  if (!dateInput) {
    return null;
  }
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return SHORT_DATE_FORMATTER.format(parsed);
}

export interface TrackerFilterCriteria {
  searchQuery: string;
  statusFilter: TrackerStatusFilter;
  portalFilter: string;
  workModeFilter: TrackerWorkModeFilter;
  coverLetterFilter: TrackerCoverLetterFilter;
  sortBy: TrackerSortOption;
  noteDrafts?: Readonly<Record<string, string>>;
}

export function filterAndSortTrackerItems(
  items: readonly TrackerApplicationItem[],
  criteria: TrackerFilterCriteria,
): TrackerApplicationItem[] {
  const needle = criteria.searchQuery.trim().toLowerCase();

  const matched = items.filter((item) => {
    if (criteria.statusFilter !== "all" && item.status !== criteria.statusFilter) {
      return false;
    }
    if (criteria.portalFilter !== "all" && item.sourcePortal !== criteria.portalFilter) {
      return false;
    }
    if (criteria.workModeFilter !== "all" && item.workMode !== criteria.workModeFilter) {
      return false;
    }
    if (criteria.coverLetterFilter === "with_draft" && !item.hasCoverLetter) {
      return false;
    }
    if (criteria.coverLetterFilter === "without_draft" && item.hasCoverLetter) {
      return false;
    }
    if (!needle) {
      return true;
    }

    const noteText = criteria.noteDrafts?.[item.id] ?? item.notes ?? "";
    const searchable = [
      item.jobTitle,
      item.companyName,
      item.city ?? "",
      item.locationRaw ?? "",
      noteText,
    ]
      .join(" ")
      .toLowerCase();

    return searchable.includes(needle);
  });

  const sorted = [...matched];
  sorted.sort((a, b) => {
    if (criteria.sortBy === "match_desc") {
      const scoreA = a.matchOverallScore ?? -1;
      const scoreB = b.matchOverallScore ?? -1;
      if (scoreB !== scoreA) {
        return scoreB - scoreA;
      }
    } else if (criteria.sortBy === "company_asc") {
      const cmp = a.companyName.localeCompare(b.companyName, "id", { sensitivity: "base" });
      if (cmp !== 0) {
        return cmp;
      }
    } else if (criteria.sortBy === "stage_desc") {
      const weightDiff = STAGE_ORDER_WEIGHT[b.status] - STAGE_ORDER_WEIGHT[a.status];
      if (weightDiff !== 0) {
        return weightDiff;
      }
    }

    const timeA = Date.parse(String(a.updatedAt)) || 0;
    const timeB = Date.parse(String(b.updatedAt)) || 0;
    return timeB - timeA;
  });

  return sorted;
}

export interface TrackerPipelineMetrics {
  totalAll: number;
  appliedOrFurther: number;
  interviewOrOffer: number;
  interviewRatePercent: number | null;
  activePipelineCount: number;
  segments: Array<{
    status: ApplicationStatus;
    label: string;
    shortLabel: string;
    count: number;
    percent: number;
    barColorClass: string;
    dotClass: string;
  }>;
}

export function computeTrackerPipelineMetrics(
  statusCounts: TrackerStatusCounts,
): TrackerPipelineMetrics {
  const totalAll =
    statusCounts.saved +
    statusCounts.applied +
    statusCounts.interview +
    statusCounts.offer +
    statusCounts.rejected;

  const appliedOrFurther =
    statusCounts.applied + statusCounts.interview + statusCounts.offer + statusCounts.rejected;
  const interviewOrOffer = statusCounts.interview + statusCounts.offer;
  const activePipelineCount = statusCounts.saved + statusCounts.applied + statusCounts.interview;
  const interviewRatePercent =
    appliedOrFurther > 0 ? Math.round((interviewOrOffer / appliedOrFurther) * 100) : null;

  const segments = TRACKER_COLUMNS.map((col) => {
    const count = statusCounts[col.status];
    const percent = totalAll > 0 ? Math.round((count / totalAll) * 1000) / 10 : 0;
    return {
      status: col.status,
      label: col.label,
      shortLabel: col.shortLabel,
      count,
      percent,
      barColorClass: col.barColorClass,
      dotClass: col.dotClass,
    };
  });

  return {
    totalAll,
    appliedOrFurther,
    interviewOrOffer,
    interviewRatePercent,
    activePipelineCount,
    segments,
  };
}

const TRACKER_CSV_HEADERS = [
  "Posisi",
  "Perusahaan",
  "Status",
  "Skor Kecocokan (%)",
  "Kota / Lokasi",
  "Sistem Kerja",
  "Portal",
  "Draf Surat",
  "Tanggal Dilamar",
  "Catatan",
  "Tautan Portal",
] as const;

export function formatTrackerCsv(
  items: readonly TrackerApplicationItem[],
  noteDrafts?: Readonly<Record<string, string>>,
): string {
  const headerLine = TRACKER_CSV_HEADERS.map((h) => sanitizeCsvCell(h)).join(",");
  const rows = items.map((item) => {
    const location = item.city?.trim() || item.locationRaw?.trim() || "Indonesia";
    const workMode = WORK_MODE_LABELS[item.workMode] ?? item.workMode;
    const statusLabel = APPLICATION_STATUS_LABELS[item.status] ?? item.status;
    const matchScore =
      item.matchOverallScore !== null ? String(Math.round(item.matchOverallScore)) : "";
    const appliedDate = formatShortDateId(item.appliedAt) ?? "";
    const noteText = (noteDrafts?.[item.id] ?? item.notes ?? "").replace(/\r?\n/g, " ");

    const cells = [
      item.jobTitle,
      item.companyName,
      statusLabel,
      matchScore,
      location,
      workMode,
      getPortalDisplayLabel(item.sourcePortal),
      item.hasCoverLetter ? "Ada" : "Belum",
      appliedDate,
      noteText,
      item.sourceUrl,
    ];
    return cells.map((cell) => sanitizeCsvCell(cell)).join(",");
  });

  return `\uFEFF${[headerLine, ...rows].join("\r\n")}`;
}

export interface ApiEnvelopeSuccess<T> {
  ok: true;
  data: T;
  meta?: {
    nextCursor?: string | null;
    hasNextPage?: boolean;
    statusCounts?: TrackerStatusCounts;
    totalAll?: number;
  };
}

export interface ApiEnvelopeError {
  ok: false;
  code: string | null;
  message: string;
}

function parseStatusCounts(raw: unknown): TrackerStatusCounts | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const keys: ApplicationStatus[] = ["saved", "applied", "interview", "offer", "rejected"];
  const result: TrackerStatusCounts = {
    saved: 0,
    applied: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
  };
  for (const key of keys) {
    const val = obj[key];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
      return undefined;
    }
    result[key] = Math.trunc(val);
  }
  return result;
}

export function parseClientApiEnvelope<T>(
  payload: unknown,
  httpOk: boolean,
  fallbackError: string,
): ApiEnvelopeSuccess<T> | ApiEnvelopeError {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return {
      ok: false,
      code: null,
      message: fallbackError,
    };
  }

  const record = payload as {
    data?: unknown;
    meta?: {
      nextCursor?: unknown;
      hasNextPage?: unknown;
      statusCounts?: unknown;
      totalAll?: unknown;
    };
    error?: { code?: unknown; message?: unknown };
  };

  if (!httpOk || record.error !== undefined) {
    const code = record.error && typeof record.error.code === "string" ? record.error.code : null;
    const message =
      record.error && typeof record.error.message === "string"
        ? record.error.message
        : fallbackError;
    return { ok: false, code, message };
  }

  if (record.data === undefined) {
    return {
      ok: false,
      code: null,
      message: fallbackError,
    };
  }

  const parsedCounts = parseStatusCounts(record.meta?.statusCounts);
  const parsedTotalAll =
    typeof record.meta?.totalAll === "number" &&
    Number.isFinite(record.meta.totalAll) &&
    record.meta.totalAll >= 0
      ? Math.trunc(record.meta.totalAll)
      : undefined;

  return {
    ok: true,
    data: record.data as T,
    meta: record.meta
      ? {
          nextCursor: typeof record.meta.nextCursor === "string" ? record.meta.nextCursor : null,
          hasNextPage: Boolean(record.meta.hasNextPage),
          ...(parsedCounts ? { statusCounts: parsedCounts } : {}),
          ...(parsedTotalAll !== undefined ? { totalAll: parsedTotalAll } : {}),
        }
      : undefined,
  };
}
