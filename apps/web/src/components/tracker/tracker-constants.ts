import type {
  ApplicationStatus,
  CoverLetterLanguage,
  CoverLetterTone,
  TrackerApplicationDto,
} from "@lamarin/db";
import type { ChipVariant } from "@/components/ui/Chip";

export type TrackerApplicationItem = Omit<
  TrackerApplicationDto,
  "appliedAt" | "createdAt" | "updatedAt"
> & {
  appliedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

export type TrackerStatusCounts = Record<ApplicationStatus, number>;

export interface TrackerColumnConfig {
  status: ApplicationStatus;
  label: string;
  shortLabel: string;
  description: string;
  chipVariant: ChipVariant;
  headerBgClass: string;
  headerBorderClass: string;
  dotClass: string;
}

export const TRACKER_COLUMNS: readonly TrackerColumnConfig[] = [
  {
    status: "saved",
    label: "Tersimpan",
    shortLabel: "Tersimpan",
    description: "Lowongan yang ingin ditinjau & disiapkan lamarannya.",
    chipVariant: "neutral",
    headerBgClass: "bg-[#F8FAFC]",
    headerBorderClass: "border-[#CBD5E1]",
    dotClass: "bg-[#64748B]",
  },
  {
    status: "applied",
    label: "Sudah Dilamar",
    shortLabel: "Dilamar",
    description: "Lamaran sudah terkirim ke perusahaan atau portal.",
    chipVariant: "teal",
    headerBgClass: "bg-[#F0FDFA]",
    headerBorderClass: "border-[#99F6E4]",
    dotClass: "bg-[#0F766E]",
  },
  {
    status: "interview",
    label: "Wawancara",
    shortLabel: "Wawancara",
    description: "Tahap tes teknis, HR interview, atau user interview.",
    chipVariant: "amber",
    headerBgClass: "bg-[#FFFBEB]",
    headerBorderClass: "border-[#FDE68A]",
    dotClass: "bg-[#D97706]",
  },
  {
    status: "offer",
    label: "Penawaran",
    shortLabel: "Penawaran",
    description: "Menerima offering atau tahap negosiasi final.",
    chipVariant: "match",
    headerBgClass: "bg-[#F0FDF4]",
    headerBorderClass: "border-[#86EFAC]",
    dotClass: "bg-[#15803D]",
  },
  {
    status: "rejected",
    label: "Ditolak",
    shortLabel: "Ditolak",
    description: "Belum lolos seleksi pada kesempatan kali ini.",
    chipVariant: "rose",
    headerBgClass: "bg-[#FFF1F2]",
    headerBorderClass: "border-[#FECDD3]",
    dotClass: "bg-[#BE123C]",
  },
] as const;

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
