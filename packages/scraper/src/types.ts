import type {
  CategoryCluster,
  EmploymentType,
  ExperienceLevel,
  JobRequirementsJson,
  ScrapeLogEntry,
  ScrapeRunStatus,
  ScrapeTriggerSource,
  WorkMode,
} from "@lamarin/db";

export type {
  CategoryCluster,
  EmploymentType,
  ExperienceLevel,
  JobRequirementsJson,
  ScrapeLogEntry,
  ScrapeRunStatus,
  ScrapeTriggerSource,
  WorkMode,
};

export type PortalKey =
  | "glints"
  | "karirhub"
  | "techinasia"
  | "kalibrr"
  | "dealls"
  | "foundit"
  | "pintarnya"
  | "kitalulus"
  | "jobstreet";

export const PORTAL_KEYS: readonly PortalKey[] = [
  "karirhub",
  "kalibrr",
  "dealls",
  "glints",
  "techinasia",
  "foundit",
  "pintarnya",
  "kitalulus",
  "jobstreet",
] as const;

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface RawScrapedJob {
  sourcePortal: PortalKey;
  externalId: string;
  sourceUrl: string;
  title: string;
  companyName: string;
  companyLogoUrl?: string | null;
  locationRaw?: string | null;
  descriptionRaw: string;
  qualificationsText?: string | null;
  rawSkills?: string[];
  workModeHint?: string | null;
  employmentTypeHint?: string | null;
  categoryHint?: string | null;
  salaryText?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  postedAt?: Date | string | null;
  expiresAt?: Date | string | null;
  isFeatured?: boolean;
  rawMeta?: Record<string, unknown>;
}

export interface NormalizedJobRecord {
  sourcePortal: PortalKey;
  externalId: string;
  sourceUrl: string;
  contentHash: string;
  title: string;
  companyName: string;
  companyLogoUrl: string | null;
  locationRaw: string | null;
  city: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  descriptionRaw: string;
  summaryShort: string;
  requiredSkills: string[];
  preferredSkills: string[];
  requirementsJson: JobRequirementsJson;
  postedAt: Date | null;
  expiresAt: Date | null;
  isFeatured: boolean;
  embedding?: number[] | null;
  embeddingModel: string;
}

export interface AdapterFetchResult {
  jobs: RawScrapedJob[];
  warnings: string[];
  status: "success" | "partial" | "failed";
  errorSummary?: string;
}

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string, options: { all: true }) => Promise<DnsAddressRecord[]>;

export interface AdapterFetchOptions {
  limit: number;
  logger?: Logger;
  requestDelayMs?: number | readonly [number, number];
  timeoutMs?: number;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
}

export interface JobScraperAdapter {
  portal: PortalKey;
  displayName: string;
  allowedHosts: readonly string[];
  fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult>;
}

export interface PortalSyncSummary {
  portal: PortalKey;
  runId: string | null;
  status: ScrapeRunStatus;
  jobsFound: number;
  jobsInserted: number;
  jobsUpdated: number;
  jobsArchived: number;
  vectorIndexedCount: number;
  skippedUnchangedCount: number;
  deduplicatedCount: number;
  warnings: string[];
  errorSummary: string | null;
  logs: ScrapeLogEntry[];
}

export interface PipelineRunSummary {
  portals: PortalSyncSummary[];
  totalFound: number;
  totalInserted: number;
  totalUpdated: number;
  totalArchived: number;
  totalVectorIndexed: number;
  rateLimitsCleaned: number;
  orphanCvsDeleted: number;
  revalidated: boolean;
  dryRun: boolean;
}

export interface PipelineRunOptions {
  portals?: readonly PortalKey[];
  limit?: number;
  dryRun?: boolean;
  skipEmbedding?: boolean;
  triggeredBy?: ScrapeTriggerSource;
  triggeredByUserId?: string | null;
  githubRunId?: string | null;
  requestDelayMs?: number | readonly [number, number];
  concurrency?: number;
  shufflePortals?: boolean;
  staggerStartMs?: number | readonly [number, number];
  logger?: Logger;
}

export interface ReembedOptions {
  limit?: number;
  force?: boolean;
  dryRun?: boolean;
  portal?: PortalKey;
  portals?: readonly PortalKey[];
  logger?: Logger;
}

export interface ReembedResult {
  scanned: number;
  updated: number;
  failed: number;
}
