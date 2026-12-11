import { cvProfiles, jobs, profiles, savedApplications, scrapeRuns } from "../schema/index";

/**
 * Lightweight card projection for catalog lists, AI search, and match results.
 * Explicitly excludes heavy columns (`embedding`, `descriptionRaw`, `requirementsJson`).
 */
export const JOB_CARD_COLUMNS = {
  id: jobs.id,
  sourcePortal: jobs.sourcePortal,
  sourceUrl: jobs.sourceUrl,
  sourcePortals: jobs.sourcePortals,
  portalLinks: jobs.portalLinks,
  title: jobs.title,
  companyName: jobs.companyName,
  companyLogoUrl: jobs.companyLogoUrl,
  locationRaw: jobs.locationRaw,
  city: jobs.city,
  workMode: jobs.workMode,
  employmentType: jobs.employmentType,
  categoryCluster: jobs.categoryCluster,
  experienceLevel: jobs.experienceLevel,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  salaryCurrency: jobs.salaryCurrency,
  summaryShort: jobs.summaryShort,
  requiredSkills: jobs.requiredSkills,
  preferredSkills: jobs.preferredSkills,
  isFeatured: jobs.isFeatured,
  status: jobs.status,
  postedAt: jobs.postedAt,
  expiresAt: jobs.expiresAt,
  lastSeenAt: jobs.lastSeenAt,
} as const;

/**
 * Full detail projection for `/jobs/[id]`.
 * Still explicitly excludes `embedding` to avoid transferring 768 floats.
 */
export const JOB_DETAIL_COLUMNS = {
  ...JOB_CARD_COLUMNS,
  externalId: jobs.externalId,
  descriptionRaw: jobs.descriptionRaw,
  requirementsJson: jobs.requirementsJson,
  scrapedAt: jobs.scrapedAt,
  createdAt: jobs.createdAt,
  updatedAt: jobs.updatedAt,
} as const;

/**
 * Summary projection for unlocked CV profiles.
 * Explicitly excludes `embedding` and `rawText`.
 */
export const CV_SUMMARY_COLUMNS = {
  id: cvProfiles.id,
  userId: cvProfiles.userId,
  label: cvProfiles.label,
  targetRole: cvProfiles.targetRole,
  targetRoleSource: cvProfiles.targetRoleSource,
  sourceType: cvProfiles.sourceType,
  storagePath: cvProfiles.storagePath,
  fileName: cvProfiles.fileName,
  fileSizeBytes: cvProfiles.fileSizeBytes,
  fileSha256: cvProfiles.fileSha256,
  shareUnlockedAt: cvProfiles.shareUnlockedAt,
  shareChannel: cvProfiles.shareChannel,
  parsedJson: cvProfiles.parsedJson,
  reviewJson: cvProfiles.reviewJson,
  builderJson: cvProfiles.builderJson,
  embeddingModel: cvProfiles.embeddingModel,
  isActive: cvProfiles.isActive,
  createdAt: cvProfiles.createdAt,
  updatedAt: cvProfiles.updatedAt,
} as const;

/**
 * Locked preview projection prior to Share-to-Unlock completion.
 * Excludes `embedding`, `rawText`, `storagePath`, `parsedJson`, and full `reviewJson`
 * so locked review details cannot leak before `share_unlocked_at IS NOT NULL`.
 */
export const CV_LOCKED_PREVIEW_COLUMNS = {
  id: cvProfiles.id,
  userId: cvProfiles.userId,
  label: cvProfiles.label,
  targetRole: cvProfiles.targetRole,
  targetRoleSource: cvProfiles.targetRoleSource,
  sourceType: cvProfiles.sourceType,
  fileName: cvProfiles.fileName,
  fileSizeBytes: cvProfiles.fileSizeBytes,
  shareUnlockedAt: cvProfiles.shareUnlockedAt,
  shareChannel: cvProfiles.shareChannel,
  isActive: cvProfiles.isActive,
  createdAt: cvProfiles.createdAt,
  updatedAt: cvProfiles.updatedAt,
} as const;

/**
 * Single-query Kanban/List tracker projection joining `saved_applications` and `jobs`.
 * Excludes `jobs.embedding`, `jobs.descriptionRaw`, and `jobs.requirementsJson`.
 */
export const TRACKER_BOARD_COLUMNS = {
  id: savedApplications.id,
  userId: savedApplications.userId,
  jobId: savedApplications.jobId,
  status: savedApplications.status,
  notes: savedApplications.notes,
  appliedAt: savedApplications.appliedAt,
  createdAt: savedApplications.createdAt,
  updatedAt: savedApplications.updatedAt,
  jobTitle: jobs.title,
  companyName: jobs.companyName,
  companyLogoUrl: jobs.companyLogoUrl,
  sourcePortal: jobs.sourcePortal,
  sourceUrl: jobs.sourceUrl,
  sourcePortals: jobs.sourcePortals,
  portalLinks: jobs.portalLinks,
  city: jobs.city,
  workMode: jobs.workMode,
  employmentType: jobs.employmentType,
  categoryCluster: jobs.categoryCluster,
  salaryMin: jobs.salaryMin,
  salaryMax: jobs.salaryMax,
  salaryCurrency: jobs.salaryCurrency,
  jobStatus: jobs.status,
} as const;

/**
 * Summary projection for `/status` and `/admin/scraper` run lists.
 * Explicitly excludes `logsJson`.
 */
export const SCRAPE_RUN_SUMMARY_COLUMNS = {
  id: scrapeRuns.id,
  triggeredBy: scrapeRuns.triggeredBy,
  triggeredByUserId: scrapeRuns.triggeredByUserId,
  githubRunId: scrapeRuns.githubRunId,
  sourcePortal: scrapeRuns.sourcePortal,
  status: scrapeRuns.status,
  jobsFound: scrapeRuns.jobsFound,
  jobsInserted: scrapeRuns.jobsInserted,
  jobsUpdated: scrapeRuns.jobsUpdated,
  jobsArchived: scrapeRuns.jobsArchived,
  vectorIndexedCount: scrapeRuns.vectorIndexedCount,
  errorSummary: scrapeRuns.errorSummary,
  startedAt: scrapeRuns.startedAt,
  finishedAt: scrapeRuns.finishedAt,
} as const;

/**
 * Public-safe projection for `/status` and `/api/status` run lists.
 * Explicitly excludes `triggeredByUserId`, `githubRunId`, `errorSummary`, and `logsJson`.
 */
export const PUBLIC_SCRAPE_RUN_COLUMNS = {
  id: scrapeRuns.id,
  triggeredBy: scrapeRuns.triggeredBy,
  sourcePortal: scrapeRuns.sourcePortal,
  status: scrapeRuns.status,
  jobsFound: scrapeRuns.jobsFound,
  jobsInserted: scrapeRuns.jobsInserted,
  jobsUpdated: scrapeRuns.jobsUpdated,
  jobsArchived: scrapeRuns.jobsArchived,
  vectorIndexedCount: scrapeRuns.vectorIndexedCount,
  startedAt: scrapeRuns.startedAt,
  finishedAt: scrapeRuns.finishedAt,
} as const;

/**
 * Minimal auth/role projection for server authorization guards.
 */
export const PROFILE_AUTH_COLUMNS = {
  id: profiles.id,
  email: profiles.email,
  fullName: profiles.fullName,
  avatarUrl: profiles.avatarUrl,
  emailVerifiedAt: profiles.emailVerifiedAt,
  role: profiles.role,
} as const;

/**
 * Full safe account & job preference projection for `/profile` and `/api/profile`.
 */
export const PROFILE_SETTINGS_COLUMNS = {
  id: profiles.id,
  email: profiles.email,
  fullName: profiles.fullName,
  avatarUrl: profiles.avatarUrl,
  emailVerifiedAt: profiles.emailVerifiedAt,
  role: profiles.role,
  preferredCity: profiles.preferredCity,
  preferredWorkMode: profiles.preferredWorkMode,
  preferredClusters: profiles.preferredClusters,
  preferredRoles: profiles.preferredRoles,
  preferredEmploymentTypes: profiles.preferredEmploymentTypes,
  preferredExperienceLevels: profiles.preferredExperienceLevels,
  preferredSalaryMin: profiles.preferredSalaryMin,
  preferSalaryDisclosed: profiles.preferSalaryDisclosed,
  createdAt: profiles.createdAt,
  updatedAt: profiles.updatedAt,
} as const;

/**
 * Lightweight user job preferences projection for match scoring and catalog personalization.
 */
export const USER_JOB_PREFERENCES_COLUMNS = {
  preferredCity: profiles.preferredCity,
  preferredWorkMode: profiles.preferredWorkMode,
  preferredClusters: profiles.preferredClusters,
  preferredRoles: profiles.preferredRoles,
  preferredEmploymentTypes: profiles.preferredEmploymentTypes,
  preferredExperienceLevels: profiles.preferredExperienceLevels,
  preferredSalaryMin: profiles.preferredSalaryMin,
  preferSalaryDisclosed: profiles.preferSalaryDisclosed,
} as const;
