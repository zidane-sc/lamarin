import type { AdminFeedbackItemDto } from "@lamarin/db";

export type CsvCellValue = string | number | null | undefined;

export type SerializableAdminFeedbackItem = Omit<AdminFeedbackItemDto, "createdAt"> & {
  createdAt: Date | string;
};

const FORMULA_PREFIX_PATTERN = /^[=+\-@\t\r]/;
const NEEDS_RFC4180_QUOTES_PATTERN = /[,;"\r\n]/;

function stripLeadingControlsAndWhitespace(text: string): string {
  let index = 0;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code <= 0x20 || code === 0x00a0) {
      index += 1;
    } else {
      break;
    }
  }
  return (index > 0 ? text.slice(index) : text).trimStart();
}

export const FEEDBACK_CSV_HEADERS = [
  "id",
  "visitor_name",
  "visitor_role",
  "rating_usability",
  "rating_ui",
  "rating_business_value",
  "comment",
  "created_at",
] as const;

export function sanitizeCsvCell(value: CsvCellValue): string {
  if (value === null || value === undefined) {
    return "";
  }

  let text =
    typeof value === "number" ? (Number.isFinite(value) ? String(value) : "") : String(value);

  if (text.length === 0) {
    return "";
  }

  const withoutLeadingWhitespace = stripLeadingControlsAndWhitespace(text);
  if (
    FORMULA_PREFIX_PATTERN.test(text) ||
    (withoutLeadingWhitespace.length > 0 && FORMULA_PREFIX_PATTERN.test(withoutLeadingWhitespace))
  ) {
    text = `'${text}`;
  }

  if (NEEDS_RFC4180_QUOTES_PATTERN.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export function formatFeedbackCsvHeaderRow(): string {
  return FEEDBACK_CSV_HEADERS.map((header) => sanitizeCsvCell(header)).join(",");
}

export function formatFeedbackCsvRow(item: SerializableAdminFeedbackItem): string {
  const createdAtIso =
    item.createdAt instanceof Date
      ? Number.isNaN(item.createdAt.getTime())
        ? ""
        : item.createdAt.toISOString()
      : typeof item.createdAt === "string"
        ? item.createdAt
        : "";

  const cells: CsvCellValue[] = [
    item.id,
    item.visitorName,
    item.visitorRole,
    item.ratingUsability,
    item.ratingUi,
    item.ratingBusinessValue,
    item.comment ?? "",
    createdAtIso,
  ];

  return cells.map((cell) => sanitizeCsvCell(cell)).join(",");
}
