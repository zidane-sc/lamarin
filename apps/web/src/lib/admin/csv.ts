import type {
  AdminFeedbackItemDto,
  AdminJobManageItemDto,
  AdminOrderListItemDto,
  AdminUserListItemDto,
} from "@lamarin/db";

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

function toIsoCell(value: Date | string | null | undefined): string {
  if (!value) {
    return "";
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  }
  return String(value);
}

export const ADMIN_JOBS_CSV_HEADERS = [
  "id",
  "title",
  "company_name",
  "source_portal",
  "category_cluster",
  "work_mode",
  "employment_type",
  "experience_level",
  "city",
  "salary_min",
  "salary_max",
  "salary_currency",
  "status",
  "is_featured",
  "has_embedding",
  "saved_count",
  "match_count",
  "source_url",
  "last_seen_at",
] as const;

export function formatAdminJobsCsvHeaderRow(): string {
  return ADMIN_JOBS_CSV_HEADERS.map((h) => sanitizeCsvCell(h)).join(",");
}

export function formatAdminJobCsvRow(
  item: Omit<
    AdminJobManageItemDto,
    "postedAt" | "lastSeenAt" | "scrapedAt" | "createdAt" | "updatedAt"
  > & {
    lastSeenAt: Date | string;
  },
): string {
  const cells: CsvCellValue[] = [
    item.id,
    item.title,
    item.companyName,
    item.sourcePortal,
    item.categoryCluster,
    item.workMode,
    item.employmentType,
    item.experienceLevel,
    item.city ?? "",
    item.salaryMin ?? "",
    item.salaryMax ?? "",
    item.salaryCurrency,
    item.status,
    item.isFeatured ? "true" : "false",
    item.hasEmbedding ? "true" : "false",
    item.savedCount,
    item.matchCount,
    item.sourceUrl,
    toIsoCell(item.lastSeenAt),
  ];
  return cells.map((cell) => sanitizeCsvCell(cell)).join(",");
}

export const ADMIN_USERS_CSV_HEADERS = [
  "id",
  "email",
  "full_name",
  "role",
  "verified",
  "credit_balance",
  "lifetime_earned",
  "lifetime_spent",
  "referral_code",
  "cv_count",
  "active_cv_score",
  "saved_apps_count",
  "paid_orders_count",
  "total_spent_idr",
  "created_at",
] as const;

export function formatAdminUsersCsvHeaderRow(): string {
  return ADMIN_USERS_CSV_HEADERS.map((h) => sanitizeCsvCell(h)).join(",");
}

export function formatAdminUserCsvRow(
  item: Omit<AdminUserListItemDto, "emailVerifiedAt" | "createdAt" | "updatedAt"> & {
    emailVerifiedAt: Date | string | null;
    createdAt: Date | string;
  },
): string {
  const cells: CsvCellValue[] = [
    item.id,
    item.email,
    item.fullName ?? "",
    item.role,
    item.emailVerifiedAt ? "verified" : "unverified",
    item.creditBalance,
    item.lifetimeEarned,
    item.lifetimeSpent,
    item.referralCode ?? "",
    item.cvCount,
    item.activeCvScore ?? "",
    item.savedAppsCount,
    item.paidOrdersCount,
    item.totalSpentIdr,
    toIsoCell(item.createdAt),
  ];
  return cells.map((cell) => sanitizeCsvCell(cell)).join(",");
}

export const ADMIN_ORDERS_CSV_HEADERS = [
  "order_id",
  "user_email",
  "user_full_name",
  "package_key",
  "credits_amount",
  "gross_amount_idr",
  "status",
  "payment_type",
  "paid_at",
  "created_at",
] as const;

export function formatAdminOrdersCsvHeaderRow(): string {
  return ADMIN_ORDERS_CSV_HEADERS.map((h) => sanitizeCsvCell(h)).join(",");
}

export function formatAdminOrderCsvRow(
  item: Omit<AdminOrderListItemDto, "paidAt" | "expiresAt" | "createdAt"> & {
    paidAt: Date | string | null;
    createdAt: Date | string;
  },
): string {
  const cells: CsvCellValue[] = [
    item.orderId,
    item.userEmail,
    item.userFullName ?? "",
    item.packageKey,
    item.creditsAmount,
    item.grossAmountIdr,
    item.status,
    item.paymentType ?? "",
    toIsoCell(item.paidAt),
    toIsoCell(item.createdAt),
  ];
  return cells.map((cell) => sanitizeCsvCell(cell)).join(",");
}
