import { z } from "zod";

const MAX_CURSOR_LENGTH = 512;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

const isoDatetimeSchema = z
  .string()
  .min(10)
  .max(64)
  .datetime({ offset: true, message: "Invalid ISO timestamp" })
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Invalid ISO timestamp",
  });

export const jobsFeaturedRecentCursorSchema = z
  .object({
    sort: z.literal("featured_recent"),
    scopeTier: z.number().int().min(0).max(1).optional(),
    companyRank: z.number().int().min(1).optional(),
    isFeatured: z.boolean(),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsNewestCursorSchema = z
  .object({
    sort: z.literal("newest"),
    effectivePostedAt: isoDatetimeSchema,
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsOldestCursorSchema = z
  .object({
    sort: z.literal("oldest"),
    effectivePostedAt: isoDatetimeSchema,
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsSalaryDescCursorSchema = z
  .object({
    sort: z.literal("salary_desc"),
    salaryRank: z.number().int().min(0),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsSalaryAscCursorSchema = z
  .object({
    sort: z.literal("salary_asc"),
    hasSalaryTier: z.number().int().min(0).max(1),
    salaryRank: z.number().int().min(0),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsSalaryDisclosedRecentCursorSchema = z
  .object({
    sort: z.literal("salary_disclosed_recent"),
    hasSalaryTier: z.number().int().min(0).max(1),
    isFeatured: z.boolean(),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsMatchDescCursorSchema = z
  .object({
    sort: z.literal("match_desc"),
    overallScore: z.number().int().min(0).max(100),
    id: z.string().uuid(),
  })
  .strict();

export const jobsInfoRichestCursorSchema = z
  .object({
    sort: z.literal("info_richest"),
    completenessScore: z.number().int().min(0).max(8),
    isFeatured: z.boolean(),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsSkillsMostCursorSchema = z
  .object({
    sort: z.literal("skills_most"),
    skillsCount: z.number().int().min(0),
    isFeatured: z.boolean(),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsTitleAscCursorSchema = z
  .object({
    sort: z.literal("title_asc"),
    titleKey: z.string().max(60),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsCompanyAscCursorSchema = z
  .object({
    sort: z.literal("company_asc"),
    companyKey: z.string().max(60),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsCityAscCursorSchema = z
  .object({
    sort: z.literal("city_asc"),
    hasCityTier: z.number().int().min(0).max(1),
    cityKey: z.string().max(60),
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const jobsKeysetCursorSchema = z.discriminatedUnion("sort", [
  jobsFeaturedRecentCursorSchema,
  jobsNewestCursorSchema,
  jobsOldestCursorSchema,
  jobsSalaryDescCursorSchema,
  jobsSalaryAscCursorSchema,
  jobsSalaryDisclosedRecentCursorSchema,
  jobsMatchDescCursorSchema,
  jobsInfoRichestCursorSchema,
  jobsSkillsMostCursorSchema,
  jobsTitleAscCursorSchema,
  jobsCompanyAscCursorSchema,
  jobsCityAscCursorSchema,
]);

export const scrapeRunsCursorSchema = z
  .object({
    startedAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const trackerCursorSchema = z
  .object({
    updatedAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const adminJobsCursorSchema = z
  .object({
    lastSeenAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const adminFeedbackCursorSchema = z
  .object({
    createdAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export const adminAuditLogsCursorSchema = z
  .object({
    createdAt: isoDatetimeSchema,
    id: z.string().uuid(),
  })
  .strict();

export type JobsKeysetCursor = z.infer<typeof jobsKeysetCursorSchema>;
export type ScrapeRunsCursor = z.infer<typeof scrapeRunsCursorSchema>;
export type TrackerCursor = z.infer<typeof trackerCursorSchema>;
export type AdminJobsCursor = z.infer<typeof adminJobsCursorSchema>;
export type AdminFeedbackCursor = z.infer<typeof adminFeedbackCursorSchema>;
export type AdminAuditLogsCursor = z.infer<typeof adminAuditLogsCursorSchema>;

export class InvalidCursorError extends Error {
  readonly code = "INVALID_CURSOR" as const;

  constructor(message = "Invalid pagination cursor") {
    super(message);
    this.name = "InvalidCursorError";
  }
}

export function encodeCursor<TSchema extends z.ZodTypeAny>(
  payload: z.input<TSchema>,
  schema?: TSchema,
): string {
  const validated = schema ? schema.parse(payload) : payload;
  const serialized = JSON.stringify(validated);
  return Buffer.from(serialized, "utf8").toString("base64url");
}

export function decodeCursor<TSchema extends z.ZodTypeAny>(
  cursor: string,
  schema: TSchema,
): z.output<TSchema> | null {
  if (typeof cursor !== "string") {
    return null;
  }
  const trimmed = cursor.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CURSOR_LENGTH) {
    return null;
  }
  if (!BASE64URL_PATTERN.test(trimmed)) {
    return null;
  }

  try {
    const decoded = Buffer.from(trimmed, "base64url").toString("utf8");
    // Ensure round-trip canonical base64url encoding so trailing-bit tampering is rejected
    if (Buffer.from(decoded, "utf8").toString("base64url") !== trimmed) {
      return null;
    }
    const parsedJson: unknown = JSON.parse(decoded);
    const result = schema.safeParse(parsedJson);
    if (!result.success) {
      return null;
    }
    return result.data;
  } catch {
    return null;
  }
}

export function decodeCursorOrThrow<TSchema extends z.ZodTypeAny>(
  cursor: string,
  schema: TSchema,
): z.output<TSchema> {
  const decoded = decodeCursor(cursor, schema);
  if (decoded === null) {
    throw new InvalidCursorError();
  }
  return decoded;
}
