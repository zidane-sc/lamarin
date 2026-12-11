import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";
import type {
  CreditOrderStatus,
  CreditPackageKey,
  CreditReferenceType,
  CreditReferralStatus,
  CreditTxType,
  ManualMissionKey,
  MissionKey,
  MissionSubmissionStatus,
} from "../credits/constants";
import type { JobPortalLink } from "../jobs/canonical";

export const EMBEDDING_DIMENSIONS = 768 as const;
export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-001:768:v1" as const;

export type ProfileRole = "user" | "admin";
export type WorkMode = "remote" | "hybrid" | "onsite";
export type EmploymentType = "internship" | "full_time" | "part_time" | "contract" | "freelance";
export type CategoryCluster =
  | "software-it"
  | "data-analytics"
  | "uiux-design"
  | "digital-marketing"
  | "product-ops"
  | "finance-admin";
export type ExperienceLevel = "intern" | "fresh_grad" | "junior" | "mid" | "senior";
export type JobStatus = "active" | "archived";
export const JOB_CLOSURE_REPORT_REASONS = [
  "closed_on_portal",
  "broken_link",
  "duplicate",
  "other",
] as const;
export type JobClosureReportReason = (typeof JOB_CLOSURE_REPORT_REASONS)[number];
export const JOB_CLOSURE_AUTO_ARCHIVE_THRESHOLD = 3 as const;
export type ScrapeTriggerSource = "cron" | "manual";
export type ScrapeRunStatus = "queued" | "running" | "success" | "partial" | "failed";
export type TargetRoleSource = "user" | "auto_detected";
export type CvSourceType = "pdf" | "text" | "preset" | "builder";
export type ShareChannel = "png_download" | "linkedin" | "x" | "copy_text";
export type CoverLetterTone = "formal" | "semi-formal" | "startup";
export type CoverLetterLanguage = "id" | "en";
export type ApplicationStatus = "saved" | "applied" | "interview" | "offer" | "rejected";
export type AiActionType = "cv_review" | "nl_search" | "deep_match" | "cv_builder";
export type AiUsageStatus = "success" | "fallback" | "rate_limited" | "error";
export type GeminiKeyEventType = "ok" | "429_daily" | "429_rate" | "auth_error" | "error";

export type CvBuilderLanguage = "id" | "en";
export type CvBuilderTemplateKey = "classic-ats" | "fresh-grad-project" | "modern-minimal";
export type CvBuilderDensity = "comfortable" | "compact";
export type CvBuilderSectionKey =
  | "summary"
  | "experience"
  | "projects"
  | "education"
  | "skills"
  | "certifications";
export type CvBuilderBulletProvenance = "user" | "ai_grounded" | "ai_needs_review";

export interface CvBuilderBulletItem {
  id: string;
  text: string;
  provenance: CvBuilderBulletProvenance;
  verifiedByUser: boolean;
}

export interface CvBuilderExperienceEntry {
  id: string;
  role: string;
  company: string;
  location?: string | null;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  entryType: "work" | "internship" | "organization";
  rawNotes: string;
  toolsUsed: string[];
  bullets: CvBuilderBulletItem[];
}

export interface CvBuilderProjectEntry {
  id: string;
  name: string;
  role?: string | null;
  url?: string | null;
  period?: string | null;
  rawNotes: string;
  toolsUsed: string[];
  bullets: CvBuilderBulletItem[];
}

export interface CvBuilderEducationEntry {
  id: string;
  institution: string;
  degreeMajor: string;
  location?: string | null;
  startYear?: string | null;
  endYear?: string | null;
  gpa?: string | null;
  showGpa: boolean;
  achievements?: string | null;
}

export interface CvBuilderCertificationEntry {
  id: string;
  name: string;
  issuer?: string | null;
  year?: string | null;
}

export interface CvBuilderDocument {
  version: 1;
  language: CvBuilderLanguage;
  templateKey: CvBuilderTemplateKey;
  density: CvBuilderDensity;
  targetRole: string | null;
  sectionOrder: CvBuilderSectionKey[];
  identity: {
    fullName: string;
    email: string;
    phone: string;
    city: string;
    linkedinUrl?: string | null;
    portfolioUrl?: string | null;
  };
  summary: {
    text: string;
    provenance: CvBuilderBulletProvenance;
    visible: boolean;
  };
  experiences: CvBuilderExperienceEntry[];
  projects: CvBuilderProjectEntry[];
  educations: CvBuilderEducationEntry[];
  certifications: CvBuilderCertificationEntry[];
  skills: {
    technical: string[];
    tools: string[];
    softOrDomain: string[];
    languages: string[];
    suggestedFromAi: string[];
  };
  lastAiGeneratedAt: string | null;
}

export const ADMIN_AUDIT_ACTIONS = [
  "job.create",
  "job.update",
  "job.delete",
  "job.bulk_update",
  "job.bulk_delete",
  "job.reembed",
  "user.credit_adjust",
  "user.role_change",
  "user.auth_moderate",
  "mission.approve",
  "mission.reject",
  "credit.order_sync",
  "feedback.delete",
  "scraper.trigger",
  "admin.csv_export",
  "ai.config_update",
  "ai.cache_cleanup",
  "ai.cache_delete",
  "ai.key_events_cleanup",
  "ai.logs_cleanup",
  "ai.cv_reembed",
  "ai.cv_unlock_share",
  "ai.cv_delete",
  "ai.deep_match_reset",
] as const;

export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];

export const ADMIN_AUDIT_TARGET_TYPES = [
  "job",
  "user",
  "mission_submission",
  "credit_order",
  "feedback",
  "scraper",
  "export",
  "ai_config",
  "ai_cache",
  "cv_profile",
  "job_match_review",
] as const;

export type AdminAuditTargetType = (typeof ADMIN_AUDIT_TARGET_TYPES)[number];

export type JobRequirementsJson = Record<string, unknown>;

export interface ScrapeLogEntry {
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
  meta?: Record<string, unknown>;
}

export interface CvIdentityProfile {
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
}

export interface CvWorkExperienceItem {
  company?: string | null;
  role?: string | null;
  industry?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  skills?: string[];
  description?: string | null;
}

export interface CvEducationItem {
  institution?: string | null;
  degree_major?: string | null;
  start_year?: string | null;
  end_year?: string | null;
  achievements?: string | null;
}

export interface CvParsedProfile {
  target_role_used?: string | null;
  target_role_source?: TargetRoleSource;
  identity?: CvIdentityProfile;
  years_of_experience?: number | null;
  primary_industry?: string | null;
  work_experiences?: CvWorkExperienceItem[];
  educations?: CvEducationItem[];
  skills: string[];
  headline?: string | null;
  summary?: string | null;
  inferred_level?: Exclude<ExperienceLevel, "senior"> | null;
  inferred_clusters?: CategoryCluster[];
  preferred_city?: string | null;
}

export interface CvReviewSection {
  score: number;
  positives: string[];
  improvements: string[];
}

export interface CvReviewRewriteSuggestion {
  section: string;
  before: string;
  after: string;
  rationale?: string;
}

export interface CvReviewResult {
  overall_score: number;
  readiness_label: "Siap Melamar" | "Perlu Poles" | "Butuh Perbaikan";
  general_review: string[];
  sections: {
    profile_contact: CvReviewSection;
    work_experience: CvReviewSection;
    education_achievements: CvReviewSection;
    skills_target_fit: CvReviewSection;
  };
  rewrite_suggestions: CvReviewRewriteSuggestion[];
}

export interface DeepMatchAdvice {
  why_fit: string[];
  biggest_gap: string;
  cv_highlights: string[];
  interview_questions: string[];
}

export type AiUsageMetadata = Record<string, unknown>;

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey().notNull(),
    email: text("email").notNull(),
    fullName: text("full_name"),
    avatarUrl: text("avatar_url"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    bannedUntil: timestamp("banned_until", { withTimezone: true }),
    role: text("role").$type<ProfileRole>().notNull().default("user"),
    preferredCity: text("preferred_city"),
    preferredWorkMode: text("preferred_work_mode").$type<WorkMode>(),
    preferredClusters: text("preferred_clusters")
      .array()
      .$type<CategoryCluster[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    preferredRoles: text("preferred_roles")
      .array()
      .$type<string[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    preferredEmploymentTypes: text("preferred_employment_types")
      .array()
      .$type<EmploymentType[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    preferredExperienceLevels: text("preferred_experience_levels")
      .array()
      .$type<ExperienceLevel[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    preferredSalaryMin: integer("preferred_salary_min"),
    preferSalaryDisclosed: boolean("prefer_salary_disclosed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.id],
      foreignColumns: [authUsers.id],
      name: "profiles_id_auth_users_fk",
    }).onDelete("cascade"),
    check("chk_profiles_role", sql`${table.role} IN ('user', 'admin')`),
    check(
      "chk_profiles_preferred_work_mode",
      sql`${table.preferredWorkMode} IS NULL OR ${table.preferredWorkMode} IN ('remote', 'hybrid', 'onsite')`,
    ),
    check("chk_profiles_preferred_roles_max", sql`cardinality(${table.preferredRoles}) <= 5`),
    check(
      "chk_profiles_preferred_employment_types",
      sql`${table.preferredEmploymentTypes} <@ ARRAY['internship', 'full_time', 'part_time', 'contract', 'freelance']::text[]`,
    ),
    check(
      "chk_profiles_preferred_experience_levels",
      sql`${table.preferredExperienceLevels} <@ ARRAY['intern', 'fresh_grad', 'junior', 'mid', 'senior']::text[]`,
    ),
    check(
      "chk_profiles_preferred_salary_min",
      sql`${table.preferredSalaryMin} IS NULL OR (${table.preferredSalaryMin} >= 0 AND ${table.preferredSalaryMin} <= 1000000000)`,
    ),
  ],
);

export const jobs = pgTable(
  "jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    canonicalKey: text("canonical_key").notNull(),
    sourcePortal: text("source_portal").notNull(),
    externalId: text("external_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    sourcePortals: text("source_portals").array().notNull().default(sql`'{}'::text[]`),
    portalLinks: jsonb("portal_links").$type<JobPortalLink[]>().notNull().default([]),
    contentHash: text("content_hash").notNull(),
    title: text("title").notNull(),
    companyName: text("company_name").notNull(),
    companyLogoUrl: text("company_logo_url"),
    locationRaw: text("location_raw"),
    city: text("city"),
    workMode: text("work_mode").$type<WorkMode>().notNull().default("onsite"),
    employmentType: text("employment_type").$type<EmploymentType>().notNull().default("full_time"),
    categoryCluster: text("category_cluster").$type<CategoryCluster>().notNull(),
    experienceLevel: text("experience_level")
      .$type<ExperienceLevel>()
      .notNull()
      .default("fresh_grad"),
    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    salaryCurrency: text("salary_currency").notNull().default("IDR"),
    descriptionRaw: text("description_raw").notNull(),
    summaryShort: text("summary_short"),
    requiredSkills: text("required_skills").array().notNull().default(sql`'{}'::text[]`),
    preferredSkills: text("preferred_skills").array().notNull().default(sql`'{}'::text[]`),
    requirementsJson: jsonb("requirements_json").$type<JobRequirementsJson>().notNull().default({}),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingModel: text("embedding_model").notNull().default(DEFAULT_EMBEDDING_MODEL),
    isFeatured: boolean("is_featured").notNull().default(false),
    status: text("status").$type<JobStatus>().notNull().default("active"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    scrapedAt: timestamp("scraped_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("uq_jobs_canonical_key").on(table.canonicalKey),
    check("chk_jobs_work_mode", sql`${table.workMode} IN ('remote', 'hybrid', 'onsite')`),
    check(
      "chk_jobs_employment_type",
      sql`${table.employmentType} IN ('internship', 'full_time', 'part_time', 'contract', 'freelance')`,
    ),
    check(
      "chk_jobs_category_cluster",
      sql`${table.categoryCluster} IN ('software-it', 'data-analytics', 'uiux-design', 'digital-marketing', 'product-ops', 'finance-admin')`,
    ),
    check(
      "chk_jobs_experience_level",
      sql`${table.experienceLevel} IN ('intern', 'fresh_grad', 'junior', 'mid', 'senior')`,
    ),
    check("chk_jobs_status", sql`${table.status} IN ('active', 'archived')`),
    index("idx_jobs_active_keyset")
      .on(table.isFeatured.desc(), table.lastSeenAt.desc(), table.id.desc())
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_cluster_filters")
      .on(
        table.categoryCluster,
        table.employmentType,
        table.workMode,
        table.isFeatured.desc(),
        table.lastSeenAt.desc(),
        table.id.desc(),
      )
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_embedding_hnsw")
      .using("hnsw", table.embedding.op("vector_cosine_ops"))
      .with({ m: 16, ef_construction: 64 })
      .where(sql`${table.status} = 'active' AND ${table.embedding} IS NOT NULL`),
    index("idx_jobs_active_skills_gin")
      .using("gin", table.requiredSkills)
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_search_trgm")
      .using("gin", sql`(${table.title} || ' ' || ${table.companyName}) gin_trgm_ops`)
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_newest")
      .on(
        sql`COALESCE(${table.postedAt}, ${table.lastSeenAt}) DESC`,
        table.lastSeenAt.desc(),
        table.id.desc(),
      )
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_salary_desc")
      .on(
        sql`(${table.salaryMax} IS NOT NULL OR ${table.salaryMin} IS NOT NULL) DESC`,
        sql`COALESCE(${table.salaryMax}, ${table.salaryMin}, 0) DESC`,
        table.isFeatured.desc(),
        table.lastSeenAt.desc(),
        table.id.desc(),
      )
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_cluster_keyset")
      .on(table.categoryCluster, table.isFeatured.desc(), table.lastSeenAt.desc(), table.id.desc())
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_title_trgm")
      .using("gin", sql`${table.title} gin_trgm_ops`)
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_active_city_trgm")
      .using("gin", sql`${table.city} gin_trgm_ops`)
      .where(sql`${table.status} = 'active' AND ${table.city} IS NOT NULL`),
    index("idx_jobs_admin_search_trgm").using(
      "gin",
      sql`(${table.title} || ' ' || ${table.companyName} || ' ' || COALESCE(${table.city}, '')) gin_trgm_ops`,
    ),
    index("idx_jobs_missing_embedding")
      .on(table.lastSeenAt.desc(), table.id.desc())
      .where(sql`${table.embedding} IS NULL`),
    index("idx_jobs_portal_last_seen").on(
      table.sourcePortal,
      table.lastSeenAt.desc(),
      table.id.desc(),
    ),
    index("idx_jobs_created_id").on(table.createdAt.desc(), table.id.desc()),
    index("idx_jobs_active_expires_at")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'active' AND ${table.expiresAt} IS NOT NULL`),
    index("idx_jobs_active_source_portals_gin")
      .using("gin", table.sourcePortals)
      .where(sql`${table.status} = 'active'`),
    index("idx_jobs_admin_source_portals_gin").using("gin", table.sourcePortals),
  ],
);

export const jobPortalListings = pgTable(
  "job_portal_listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    sourcePortal: text("source_portal").notNull(),
    externalId: text("external_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    status: text("status").$type<JobStatus>().notNull().default("active"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    scrapedAt: timestamp("scraped_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("uq_job_portal_listings_source_external").on(table.sourcePortal, table.externalId),
    unique("uq_job_portal_listings_source_url").on(table.sourceUrl),
    check("chk_job_portal_listings_status", sql`${table.status} IN ('active', 'archived')`),
    index("idx_job_portal_listings_job_status_seen").on(
      table.jobId,
      table.status,
      table.lastSeenAt.desc(),
    ),
    index("idx_job_portal_listings_portal_status_seen").on(
      table.sourcePortal,
      table.status,
      table.lastSeenAt.desc(),
    ),
  ],
);

export const scrapeRuns = pgTable(
  "scrape_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    triggeredBy: text("triggered_by").$type<ScrapeTriggerSource>().notNull(),
    triggeredByUserId: uuid("triggered_by_user_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    githubRunId: text("github_run_id"),
    sourcePortal: text("source_portal").notNull(),
    status: text("status").$type<ScrapeRunStatus>().notNull(),
    jobsFound: integer("jobs_found").notNull().default(0),
    jobsInserted: integer("jobs_inserted").notNull().default(0),
    jobsUpdated: integer("jobs_updated").notNull().default(0),
    jobsArchived: integer("jobs_archived").notNull().default(0),
    vectorIndexedCount: integer("vector_indexed_count").notNull().default(0),
    errorSummary: text("error_summary"),
    logsJson: jsonb("logs_json").$type<ScrapeLogEntry[]>().notNull().default([]),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    check("chk_scrape_runs_triggered_by", sql`${table.triggeredBy} IN ('cron', 'manual')`),
    check(
      "chk_scrape_runs_status",
      sql`${table.status} IN ('queued', 'running', 'success', 'partial', 'failed')`,
    ),
    index("idx_scrape_runs_portal_latest").on(table.sourcePortal, table.startedAt.desc()),
  ],
);

export const cvProfiles = pgTable(
  "cv_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    label: text("label").notNull().default("CV Utama"),
    targetRole: text("target_role"),
    targetRoleSource: text("target_role_source")
      .$type<TargetRoleSource>()
      .notNull()
      .default("auto_detected"),
    sourceType: text("source_type").$type<CvSourceType>().notNull().default("pdf"),
    presetKey: text("preset_key"),
    storagePath: text("storage_path"),
    fileName: text("file_name"),
    fileSizeBytes: integer("file_size_bytes"),
    fileSha256: text("file_sha256"),
    shareUnlockedAt: timestamp("share_unlocked_at", { withTimezone: true }),
    shareChannel: text("share_channel").$type<ShareChannel>(),
    rawText: text("raw_text").notNull(),
    parsedJson: jsonb("parsed_json").$type<CvParsedProfile>().notNull(),
    reviewJson: jsonb("review_json").$type<CvReviewResult>().notNull(),
    builderJson: jsonb("builder_json").$type<CvBuilderDocument | null>(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    embeddingModel: text("embedding_model").notNull().default(DEFAULT_EMBEDDING_MODEL),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_cv_profiles_target_role_source",
      sql`${table.targetRoleSource} IN ('user', 'auto_detected')`,
    ),
    check(
      "chk_cv_profiles_source_type",
      sql`${table.sourceType} IN ('pdf', 'text', 'preset', 'builder')`,
    ),
    check(
      "chk_cv_profiles_share_channel",
      sql`${table.shareChannel} IS NULL OR ${table.shareChannel} IN ('png_download', 'linkedin', 'x', 'copy_text')`,
    ),
    index("idx_cv_profiles_user_active_created").on(
      table.userId,
      table.isActive.desc(),
      table.createdAt.desc(),
    ),
    uniqueIndex("uq_cv_profiles_one_active_per_user")
      .on(table.userId)
      .where(sql`${table.isActive} = true`),
    index("idx_cv_profiles_user_file_hash")
      .on(table.userId, table.fileSha256)
      .where(sql`${table.fileSha256} IS NOT NULL`),
  ],
);

export const jobMatchReviews = pgTable(
  "job_match_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    cvProfileId: uuid("cv_profile_id")
      .notNull()
      .references(() => cvProfiles.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    overallScore: smallint("overall_score").notNull(),
    vectorScore: smallint("vector_score").notNull(),
    skillScore: smallint("skill_score").notNull(),
    fitScore: smallint("fit_score").notNull(),
    matchedSkills: text("matched_skills").array().notNull().default(sql`'{}'::text[]`),
    missingSkills: text("missing_skills").array().notNull().default(sql`'{}'::text[]`),
    deepAdviceJson: jsonb("deep_advice_json").$type<DeepMatchAdvice | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("uq_job_match_reviews_cv_job").on(table.cvProfileId, table.jobId),
    check("chk_job_match_reviews_overall_score", sql`${table.overallScore} BETWEEN 0 AND 100`),
    check("chk_job_match_reviews_vector_score", sql`${table.vectorScore} BETWEEN 0 AND 100`),
    check("chk_job_match_reviews_skill_score", sql`${table.skillScore} BETWEEN 0 AND 100`),
    check("chk_job_match_reviews_fit_score", sql`${table.fitScore} BETWEEN 0 AND 100`),
    index("idx_job_match_reviews_job_id").on(table.jobId),
    index("idx_job_match_reviews_user_created").on(table.userId, table.createdAt.desc()),
  ],
);

export const coverLetters = pgTable(
  "cover_letters",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    cvProfileId: uuid("cv_profile_id").references(() => cvProfiles.id, {
      onDelete: "set null",
    }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    tone: text("tone").$type<CoverLetterTone>().notNull().default("semi-formal"),
    language: text("language").$type<CoverLetterLanguage>().notNull().default("id"),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_cover_letters_tone", sql`${table.tone} IN ('formal', 'semi-formal', 'startup')`),
    check("chk_cover_letters_language", sql`${table.language} IN ('id', 'en')`),
    index("idx_cover_letters_user_created").on(table.userId, table.createdAt.desc()),
    index("idx_cover_letters_user_job").on(table.userId, table.jobId, table.createdAt.desc()),
    index("idx_cover_letters_job_id").on(table.jobId),
  ],
);

export const savedApplications = pgTable(
  "saved_applications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    status: text("status").$type<ApplicationStatus>().notNull().default("saved"),
    notes: text("notes").notNull().default(""),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("uq_saved_applications_user_job").on(table.userId, table.jobId),
    check(
      "chk_saved_applications_status",
      sql`${table.status} IN ('saved', 'applied', 'interview', 'offer', 'rejected')`,
    ),
    index("idx_saved_apps_user_board").on(table.userId, table.status, table.updatedAt.desc()),
    index("idx_saved_apps_user_updated_id").on(
      table.userId,
      table.updatedAt.desc(),
      table.id.desc(),
    ),
    index("idx_saved_apps_job_id").on(table.jobId),
  ],
);

export const aiUsageLogs = pgTable(
  "ai_usage_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    actionType: text("action_type").$type<AiActionType>().notNull(),
    status: text("status").$type<AiUsageStatus>().notNull(),
    latencyMs: integer("latency_ms"),
    metadataJson: jsonb("metadata_json").$type<AiUsageMetadata>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_ai_usage_logs_action_type",
      sql`${table.actionType} IN ('cv_review', 'nl_search', 'deep_match', 'cv_builder')`,
    ),
    check(
      "chk_ai_usage_logs_status",
      sql`${table.status} IN ('success', 'fallback', 'rate_limited', 'error')`,
    ),
    index("idx_ai_usage_quota_lookup").on(table.userId, table.actionType, table.createdAt.desc()),
    index("idx_ai_usage_logs_created_at").on(table.createdAt.desc()),
  ],
);

export const exhibitionFeedback = pgTable(
  "exhibition_feedback",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => profiles.id, { onDelete: "set null" }),
    visitorName: text("visitor_name").notNull(),
    visitorRole: text("visitor_role").notNull(),
    ratingUsability: smallint("rating_usability").notNull(),
    ratingUi: smallint("rating_ui").notNull(),
    ratingBusinessValue: smallint("rating_business_value").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_exhibition_feedback_usability", sql`${table.ratingUsability} BETWEEN 1 AND 5`),
    check("chk_exhibition_feedback_ui", sql`${table.ratingUi} BETWEEN 1 AND 5`),
    check(
      "chk_exhibition_feedback_business_value",
      sql`${table.ratingBusinessValue} BETWEEN 1 AND 5`,
    ),
    index("idx_exhibition_feedback_created").on(table.createdAt.desc(), table.id.desc()),
  ],
);

export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    bucketKey: text("bucket_key").primaryKey(),
    hits: integer("hits").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lockToken: text("lock_token"),
  },
  (table) => [index("idx_rate_limit_buckets_expires_at").on(table.expiresAt)],
);

export const queryEmbeddingCache = pgTable(
  "query_embedding_cache",
  {
    cacheKey: text("cache_key").primaryKey(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    embeddingModel: text("embedding_model").notNull().default(DEFAULT_EMBEDDING_MODEL),
    hitCount: integer("hit_count").notNull().default(0),
    lastHitAt: timestamp("last_hit_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("chk_query_embedding_cache_hit_count", sql`${table.hitCount} >= 0`),
    index("idx_query_embedding_cache_expires_at").on(table.expiresAt),
    index("idx_query_embedding_cache_lru").on(table.lastHitAt, table.createdAt),
  ],
);

export const geminiKeyEvents = pgTable(
  "gemini_key_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    keySha8: text("key_sha8").notNull(),
    eventType: text("event_type").$type<GeminiKeyEventType>().notNull(),
    model: text("model").notNull(),
    operation: text("operation").notNull().default("unknown"),
    httpStatus: smallint("http_status"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_gemini_key_events_key_sha8", sql`${table.keySha8} ~ '^[0-9a-f]{8}$'`),
    check(
      "chk_gemini_key_events_event_type",
      sql`${table.eventType} IN ('ok', '429_daily', '429_rate', 'auth_error', 'error')`,
    ),
    index("idx_gemini_key_events_created_at").on(table.createdAt.desc()),
    index("idx_gemini_key_events_key_created").on(table.keySha8, table.createdAt.desc()),
  ],
);

export const creditWallets = pgTable(
  "credit_wallets",
  {
    userId: uuid("user_id")
      .primaryKey()
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    balance: integer("balance").notNull().default(0),
    lifetimeEarned: integer("lifetime_earned").notNull().default(0),
    lifetimeSpent: integer("lifetime_spent").notNull().default(0),
    referralCode: text("referral_code").notNull().unique(),
    currentCheckinStreak: integer("current_checkin_streak").notNull().default(0),
    lastCheckinDate: date("last_checkin_date", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_credit_wallets_balance", sql`${table.balance} >= 0`),
    check("chk_credit_wallets_lifetime_earned", sql`${table.lifetimeEarned} >= 0`),
    check("chk_credit_wallets_lifetime_spent", sql`${table.lifetimeSpent} >= 0`),
    check("chk_credit_wallets_streak", sql`${table.currentCheckinStreak} >= 0`),
    check("chk_credit_wallets_referral_code", sql`${table.referralCode} ~ '^LMR-[A-Z0-9]{6,10}$'`),
  ],
);

export const creditTransactions = pgTable(
  "credit_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    txType: text("tx_type").$type<CreditTxType>().notNull(),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    description: text("description").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    referenceType: text("reference_type").$type<CreditReferenceType>(),
    referenceId: text("reference_id"),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_credit_transactions_type",
      sql`${table.txType} IN ('mission_reward', 'daily_checkin', 'referral_inviter', 'referral_invitee', 'topup_purchase', 'topup_refund', 'ai_spend', 'ai_refund', 'admin_adjustment')`,
    ),
    check("chk_credit_transactions_amount", sql`${table.amount} <> 0`),
    check("chk_credit_transactions_balance_after", sql`${table.balanceAfter} >= 0`),
    check(
      "chk_credit_transactions_ref_type",
      sql`${table.referenceType} IS NULL OR ${table.referenceType} IN ('ai_action', 'mission', 'checkin', 'referral', 'credit_order', 'mission_submission', 'admin')`,
    ),
    index("idx_credit_transactions_user_created").on(
      table.userId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
  ],
);

export const missionClaims = pgTable(
  "mission_claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    missionKey: text("mission_key").$type<MissionKey>().notNull(),
    periodKey: text("period_key").notNull().default("once"),
    creditsAwarded: integer("credits_awarded").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("uq_mission_claims_user_key_period").on(table.userId, table.missionKey, table.periodKey),
    check(
      "chk_mission_claims_key",
      sql`${table.missionKey} IN ('signup_verified', 'complete_profile', 'share_cv_score', 'youtube_engagement', 'daily_checkin', 'referral_invitee')`,
    ),
    check("chk_mission_claims_credits", sql`${table.creditsAwarded} > 0`),
    index("idx_mission_claims_user_created").on(table.userId, table.createdAt.desc()),
  ],
);

export const missionSubmissions = pgTable(
  "mission_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    missionKey: text("mission_key").$type<ManualMissionKey>().notNull(),
    status: text("status").$type<MissionSubmissionStatus>().notNull().default("pending"),
    proofStoragePath: text("proof_storage_path").notNull(),
    proofMimeType: text("proof_mime_type").notNull(),
    proofSizeBytes: integer("proof_size_bytes").notNull(),
    proofSha256: text("proof_sha256").notNull(),
    userNote: text("user_note"),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    creditsAwarded: integer("credits_awarded").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_mission_submissions_key", sql`${table.missionKey} IN ('youtube_engagement')`),
    check(
      "chk_mission_submissions_status",
      sql`${table.status} IN ('pending', 'approved', 'rejected')`,
    ),
    check(
      "chk_mission_submissions_mime",
      sql`${table.proofMimeType} IN ('image/png', 'image/jpeg', 'image/webp')`,
    ),
    check(
      "chk_mission_submissions_size",
      sql`${table.proofSizeBytes} > 0 AND ${table.proofSizeBytes} <= 3145728`,
    ),
    check("chk_mission_submissions_sha256", sql`${table.proofSha256} ~ '^[0-9a-f]{64}$'`),
    check("chk_mission_submissions_credits", sql`${table.creditsAwarded} >= 0`),
    uniqueIndex("uq_mission_submissions_active_user_mission")
      .on(table.userId, table.missionKey)
      .where(sql`${table.status} IN ('pending', 'approved')`),
    uniqueIndex("uq_mission_submissions_active_proof_sha256")
      .on(table.missionKey, table.proofSha256)
      .where(sql`${table.status} IN ('pending', 'approved')`),
    index("idx_mission_submissions_admin_queue").on(table.status, table.createdAt),
  ],
);

export const creditReferrals = pgTable(
  "credit_referrals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inviterUserId: uuid("inviter_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    inviteeUserId: uuid("invitee_user_id")
      .notNull()
      .unique()
      .references(() => profiles.id, { onDelete: "cascade" }),
    inviteeCanonicalEmail: text("invitee_canonical_email").notNull(),
    referralCodeUsed: text("referral_code_used").notNull(),
    status: text("status").$type<CreditReferralStatus>().notNull().default("pending"),
    inviterCredits: integer("inviter_credits").notNull().default(15),
    inviteeCredits: integer("invitee_credits").notNull().default(5),
    rewardedAt: timestamp("rewarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("chk_credit_referrals_not_self", sql`${table.inviterUserId} <> ${table.inviteeUserId}`),
    check(
      "chk_credit_referrals_status",
      sql`${table.status} IN ('pending', 'rewarded', 'rejected')`,
    ),
    check("chk_credit_referrals_inviter_credits", sql`${table.inviterCredits} >= 0`),
    check("chk_credit_referrals_invitee_credits", sql`${table.inviteeCredits} >= 0`),
    uniqueIndex("uq_credit_referrals_canonical_email_rewarded")
      .on(table.inviteeCanonicalEmail)
      .where(sql`${table.status} = 'rewarded'`),
    index("idx_credit_referrals_inviter_status").on(
      table.inviterUserId,
      table.status,
      table.createdAt.desc(),
    ),
  ],
);

export const creditOrders = pgTable(
  "credit_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: text("order_id").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    packageKey: text("package_key").$type<CreditPackageKey>().notNull(),
    creditsAmount: integer("credits_amount").notNull(),
    grossAmountIdr: integer("gross_amount_idr").notNull(),
    status: text("status").$type<CreditOrderStatus>().notNull().default("created"),
    midtransSnapToken: text("midtrans_snap_token"),
    midtransRedirectUrl: text("midtrans_redirect_url"),
    midtransTransactionId: text("midtrans_transaction_id"),
    paymentType: text("payment_type"),
    rawNotificationJson: jsonb("raw_notification_json").$type<Record<string, unknown>>(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_credit_orders_package",
      sql`${table.packageKey} IN ('mini', 'starter', 'pejuang', 'allout')`,
    ),
    check("chk_credit_orders_credits", sql`${table.creditsAmount} > 0`),
    check("chk_credit_orders_gross", sql`${table.grossAmountIdr} > 0`),
    check(
      "chk_credit_orders_status",
      sql`${table.status} IN ('created', 'pending', 'paid', 'failed', 'expired', 'canceled', 'refunded')`,
    ),
    index("idx_credit_orders_user_created").on(table.userId, table.createdAt.desc()),
    index("idx_credit_orders_status_created").on(table.status, table.createdAt.desc()),
  ],
);

export const aiFeatureConfigs = pgTable(
  "ai_feature_configs",
  {
    featureKey: text("feature_key").$type<AiActionType>().primaryKey().notNull(),
    isEnabled: boolean("is_enabled").notNull().default(true),
    creditCost: integer("credit_cost").notNull(),
    geminiModel: text("gemini_model"),
    temperature: doublePrecision("temperature"),
    maxOutputTokens: integer("max_output_tokens"),
    burstLimitPerMin: integer("burst_limit_per_min").notNull(),
    dailyQuotaLimit: integer("daily_quota_limit"),
    maintenanceMessage: text("maintenance_message"),
    customGuidance: text("custom_guidance"),
    updatedByUserId: uuid("updated_by_user_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_ai_feature_configs_key",
      sql`${table.featureKey} IN ('cv_review', 'deep_match', 'nl_search', 'cv_builder')`,
    ),
    check("chk_ai_feature_configs_credit_cost", sql`${table.creditCost} BETWEEN 0 AND 1000`),
    check(
      "chk_ai_feature_configs_temperature",
      sql`${table.temperature} IS NULL OR (${table.temperature} >= 0 AND ${table.temperature} <= 2)`,
    ),
    check(
      "chk_ai_feature_configs_max_tokens",
      sql`${table.maxOutputTokens} IS NULL OR (${table.maxOutputTokens} BETWEEN 256 AND 8192)`,
    ),
    check("chk_ai_feature_configs_burst_limit", sql`${table.burstLimitPerMin} BETWEEN 1 AND 120`),
    check(
      "chk_ai_feature_configs_daily_limit",
      sql`${table.dailyQuotaLimit} IS NULL OR (${table.dailyQuotaLimit} BETWEEN 1 AND 5000)`,
    ),
  ],
);

export const adminAuditLogs = pgTable(
  "admin_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    adminUserId: uuid("admin_user_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    adminEmail: text("admin_email").notNull(),
    action: text("action").$type<AdminAuditAction>().notNull(),
    targetType: text("target_type").$type<AdminAuditTargetType>().notNull(),
    targetId: text("target_id").notNull(),
    targetLabel: text("target_label").notNull(),
    summary: text("summary").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_admin_audit_logs_action",
      sql`${table.action} IN ('job.create', 'job.update', 'job.delete', 'job.bulk_update', 'job.bulk_delete', 'job.reembed', 'user.credit_adjust', 'user.role_change', 'user.auth_moderate', 'mission.approve', 'mission.reject', 'feedback.delete', 'scraper.trigger', 'ai.config_update', 'ai.cache_cleanup', 'ai.cache_delete', 'ai.key_events_cleanup', 'ai.cv_reembed', 'ai.cv_unlock_share', 'ai.cv_delete', 'ai.deep_match_reset')`,
    ),
    check(
      "chk_admin_audit_logs_target_type",
      sql`${table.targetType} IN ('job', 'user', 'mission_submission', 'feedback', 'scraper', 'ai_config', 'ai_cache', 'cv_profile', 'job_match_review')`,
    ),
    index("idx_admin_audit_logs_created").on(table.createdAt.desc(), table.id.desc()),
    index("idx_admin_audit_logs_action_created").on(table.action, table.createdAt.desc()),
    index("idx_admin_audit_logs_target").on(
      table.targetType,
      table.targetId,
      table.createdAt.desc(),
    ),
  ],
);

export const jobClosureReports = pgTable(
  "job_closure_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    reporterUserId: uuid("reporter_user_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    reporterFingerprint: text("reporter_fingerprint").notNull(),
    reason: text("reason").$type<JobClosureReportReason>().notNull().default("closed_on_portal"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "chk_job_closure_reports_reason",
      sql`${table.reason} IN ('closed_on_portal', 'broken_link', 'duplicate', 'other')`,
    ),
    check(
      "chk_job_closure_reports_fingerprint",
      sql`length(btrim(${table.reporterFingerprint})) > 0`,
    ),
    check(
      "chk_job_closure_reports_note_len",
      sql`${table.note} IS NULL OR length(${table.note}) <= 300`,
    ),
    uniqueIndex("uq_job_closure_reports_job_fingerprint").on(
      table.jobId,
      table.reporterFingerprint,
    ),
    index("idx_job_closure_reports_job_created").on(table.jobId, table.createdAt.desc()),
  ],
);

export const schema = {
  profiles,
  jobs,
  scrapeRuns,
  cvProfiles,
  jobMatchReviews,
  coverLetters,
  savedApplications,
  aiUsageLogs,
  exhibitionFeedback,
  rateLimitBuckets,
  queryEmbeddingCache,
  geminiKeyEvents,
  creditWallets,
  creditTransactions,
  missionClaims,
  missionSubmissions,
  creditReferrals,
  creditOrders,
  aiFeatureConfigs,
  adminAuditLogs,
  jobClosureReports,
};

export type Profile = typeof profiles.$inferSelect;
export type NewProfile = typeof profiles.$inferInsert;
export type Job = typeof jobs.$inferSelect;
export type NewJob = typeof jobs.$inferInsert;
export type ScrapeRun = typeof scrapeRuns.$inferSelect;
export type NewScrapeRun = typeof scrapeRuns.$inferInsert;
export type CvProfile = typeof cvProfiles.$inferSelect;
export type NewCvProfile = typeof cvProfiles.$inferInsert;
export type JobMatchReview = typeof jobMatchReviews.$inferSelect;
export type NewJobMatchReview = typeof jobMatchReviews.$inferInsert;
export type CoverLetter = typeof coverLetters.$inferSelect;
export type NewCoverLetter = typeof coverLetters.$inferInsert;
export type SavedApplication = typeof savedApplications.$inferSelect;
export type NewSavedApplication = typeof savedApplications.$inferInsert;
export type AiUsageLog = typeof aiUsageLogs.$inferSelect;
export type NewAiUsageLog = typeof aiUsageLogs.$inferInsert;
export type ExhibitionFeedback = typeof exhibitionFeedback.$inferSelect;
export type NewExhibitionFeedback = typeof exhibitionFeedback.$inferInsert;
export type RateLimitBucket = typeof rateLimitBuckets.$inferSelect;
export type NewRateLimitBucket = typeof rateLimitBuckets.$inferInsert;
export type QueryEmbeddingCacheRow = typeof queryEmbeddingCache.$inferSelect;
export type NewQueryEmbeddingCacheRow = typeof queryEmbeddingCache.$inferInsert;
export type GeminiKeyEvent = typeof geminiKeyEvents.$inferSelect;
export type NewGeminiKeyEvent = typeof geminiKeyEvents.$inferInsert;
export type CreditWallet = typeof creditWallets.$inferSelect;
export type NewCreditWallet = typeof creditWallets.$inferInsert;
export type CreditTransaction = typeof creditTransactions.$inferSelect;
export type NewCreditTransaction = typeof creditTransactions.$inferInsert;
export type MissionClaim = typeof missionClaims.$inferSelect;
export type NewMissionClaim = typeof missionClaims.$inferInsert;
export type MissionSubmission = typeof missionSubmissions.$inferSelect;
export type NewMissionSubmission = typeof missionSubmissions.$inferInsert;
export type CreditReferral = typeof creditReferrals.$inferSelect;
export type NewCreditReferral = typeof creditReferrals.$inferInsert;
export type CreditOrder = typeof creditOrders.$inferSelect;
export type NewCreditOrder = typeof creditOrders.$inferInsert;
export type AiFeatureConfig = typeof aiFeatureConfigs.$inferSelect;
export type NewAiFeatureConfig = typeof aiFeatureConfigs.$inferInsert;
export type AdminAuditLog = typeof adminAuditLogs.$inferSelect;
export type NewAdminAuditLog = typeof adminAuditLogs.$inferInsert;
export type JobClosureReport = typeof jobClosureReports.$inferSelect;
export type NewJobClosureReport = typeof jobClosureReports.$inferInsert;
