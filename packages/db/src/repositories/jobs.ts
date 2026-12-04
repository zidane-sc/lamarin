import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import {
  decodeCursorOrThrow,
  encodeCursor,
  InvalidCursorError,
  jobsKeysetCursorSchema,
} from "../pagination/cursor";
import { JOB_CARD_COLUMNS, JOB_DETAIL_COLUMNS } from "../projections/index";
import {
  type CategoryCluster,
  type CoverLetterLanguage,
  type CoverLetterTone,
  coverLetters,
  cvProfiles,
  type DeepMatchAdvice,
  type EmploymentType,
  type ExperienceLevel,
  type JobRequirementsJson,
  type JobStatus,
  jobMatchReviews,
  jobs,
  type SavedApplication,
  savedApplications,
  type WorkMode,
} from "../schema/index";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const DEFAULT_CATALOG_PAGE_SIZE = 20 as const;
export const MAX_CATALOG_PAGE_SIZE = 40 as const;

export type CatalogSortOption = "featured_recent" | "salary_desc" | "match_desc";

export interface ListActiveJobsInput {
  q?: string | null;
  cluster?: CategoryCluster | "all" | null;
  employmentTypes?: readonly EmploymentType[];
  workModes?: readonly WorkMode[];
  sourcePortals?: readonly string[];
  city?: string | null;
  featuredOnly?: boolean;
  sort?: CatalogSortOption;
  cursor?: string | null;
  limit?: number;
  activeCvId?: string | null;
  activeCvUserId?: string | null;
}

export interface JobMatchSummaryDto {
  overallScore: number;
  matchedSkills: string[];
  missingSkills: string[];
}

export interface JobCardDto {
  id: string;
  sourcePortal: string;
  sourceUrl: string;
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
  summaryShort: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  isFeatured: boolean;
  status: JobStatus;
  postedAt: Date | null;
  lastSeenAt: Date;
  matchSummary: JobMatchSummaryDto | null;
}

export interface ListActiveJobsResult {
  items: JobCardDto[];
  nextCursor: string | null;
  hasNextPage: boolean;
}

export interface CatalogFacetsDto {
  totalActive: number;
  clusters: Record<CategoryCluster, number>;
  employmentTypes: Record<EmploymentType, number>;
  workModes: Record<WorkMode, number>;
  sourcePortals: Record<string, number>;
  topCities: Array<{ city: string; count: number }>;
}

export interface JobDetailUserContext {
  userId: string;
  activeCvId?: string | null;
  isCvShareUnlocked?: boolean;
}

export interface JobDetailDto {
  id: string;
  sourcePortal: string;
  externalId: string;
  sourceUrl: string;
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
  summaryShort: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  requirementsJson: JobRequirementsJson;
  isFeatured: boolean;
  status: JobStatus;
  postedAt: Date | null;
  lastSeenAt: Date;
  scrapedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  userContext: {
    matchReview: {
      overallScore: number;
      vectorScore: number;
      skillScore: number;
      fitScore: number;
      matchedSkills: string[];
      missingSkills: string[];
      deepAdviceJson: DeepMatchAdvice | null;
    } | null;
    savedApplication: Pick<
      SavedApplication,
      "id" | "status" | "notes" | "appliedAt" | "updatedAt"
    > | null;
    latestCoverLetter: {
      id: string;
      tone: CoverLetterTone;
      language: CoverLetterLanguage;
      content: string;
      updatedAt: Date;
    } | null;
  } | null;
}

export interface ActiveUnlockedCvRef {
  id: string;
  shareUnlockedAt: Date | null;
  targetRole: string | null;
}

export function isValidUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function clampPageSize(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) {
    return DEFAULT_CATALOG_PAGE_SIZE;
  }
  return Math.max(1, Math.min(MAX_CATALOG_PAGE_SIZE, Math.trunc(limit)));
}

export async function getActiveCvRefForUser(userId: string): Promise<ActiveUnlockedCvRef | null> {
  if (!isValidUuid(userId)) {
    return null;
  }
  const rows = await db
    .select({
      id: cvProfiles.id,
      shareUnlockedAt: cvProfiles.shareUnlockedAt,
      targetRole: cvProfiles.targetRole,
    })
    .from(cvProfiles)
    .where(and(eq(cvProfiles.userId, userId), eq(cvProfiles.isActive, true)))
    .limit(1);

  return rows[0] ?? null;
}

const SKILL_ALIAS_TO_CANONICAL: Readonly<Record<string, readonly string[]>> = {
  // Software & IT
  typescript: ["TypeScript"],
  ts: ["TypeScript"],
  javascript: ["JavaScript"],
  ecmascript: ["JavaScript"],
  es6: ["JavaScript"],
  js: ["JavaScript"],
  react: ["React"],
  reactjs: ["React"],
  "react.js": ["React"],
  "next.js": ["Next.js"],
  nextjs: ["Next.js"],
  "next js": ["Next.js"],
  "node.js": ["Node.js"],
  nodejs: ["Node.js"],
  "node js": ["Node.js"],
  golang: ["Golang"],
  go: ["Golang"],
  "go fiber": ["Golang"],
  gofiber: ["Golang"],
  "gin-gonic": ["Golang"],
  "go-gin": ["Golang"],
  "go/golang": ["Golang"],
  "golang/go": ["Golang"],
  python: ["Python"],
  python3: ["Python"],
  java: ["Java"],
  jdk: ["Java"],
  j2ee: ["Java"],
  "spring boot": ["Spring Boot"],
  springboot: ["Spring Boot"],
  "spring framework": ["Spring Boot"],
  php: ["PHP"],
  php8: ["PHP"],
  laravel: ["Laravel"],
  postgresql: ["PostgreSQL"],
  postgres: ["PostgreSQL"],
  psql: ["PostgreSQL"],
  pgadmin: ["PostgreSQL"],
  pgvector: ["PostgreSQL"],
  pgsql: ["PostgreSQL"],
  pg: ["PostgreSQL"],
  mysql: ["MySQL"],
  mariadb: ["MySQL"],
  mongodb: ["MongoDB"],
  mongo: ["MongoDB"],
  redis: ["Redis"],
  docker: ["Docker"],
  dockerfile: ["Docker"],
  containerization: ["Docker"],
  kubernetes: ["Kubernetes"],
  k8s: ["Kubernetes"],
  aws: ["AWS"],
  "amazon web services": ["AWS"],
  gcp: ["GCP"],
  "google cloud": ["GCP"],
  "google cloud platform": ["GCP"],
  "rest api": ["REST API"],
  "restful api": ["REST API"],
  restful: ["REST API"],
  openapi: ["REST API"],
  swagger: ["REST API"],
  graphql: ["GraphQL"],
  "apollo graphql": ["GraphQL"],
  git: ["Git"],
  github: ["Git"],
  gitlab: ["Git"],
  bitbucket: ["Git"],
  linux: ["Linux"],
  ubuntu: ["Linux"],
  debian: ["Linux"],
  bash: ["Linux"],
  flutter: ["Flutter"],
  dart: ["Flutter"],
  kotlin: ["Kotlin"],
  "jetpack compose": ["Kotlin"],
  swift: ["Swift"],
  swiftui: ["Swift"],
  "ios sdk": ["Swift"],
  "qa testing": ["QA Testing"],
  qa: ["QA Testing"],
  "quality assurance": ["QA Testing"],
  "software testing": ["QA Testing"],
  "manual testing": ["QA Testing"],
  "automation testing": ["QA Testing"],
  "automated testing": ["QA Testing"],
  "test automation": ["QA Testing"],
  "qa automation": ["QA Testing"],
  playwright: ["Playwright"],
  "ci/cd": ["CI/CD"],
  cicd: ["CI/CD"],
  "github actions": ["CI/CD"],
  "gitlab ci": ["CI/CD"],
  jenkins: ["CI/CD"],
  vue: ["Vue.js"],
  "vue.js": ["Vue.js"],
  vuejs: ["Vue.js"],
  nuxt: ["Vue.js"],
  "nuxt.js": ["Vue.js"],
  angular: ["Angular"],
  angularjs: ["Angular"],
  tailwind: ["Tailwind CSS"],
  tailwindcss: ["Tailwind CSS"],
  "tailwind css": ["Tailwind CSS"],
  express: ["Express.js"],
  "express.js": ["Express.js"],
  expressjs: ["Express.js"],
  nestjs: ["NestJS"],
  "nest.js": ["NestJS"],
  fastapi: ["FastAPI"],
  django: ["Django"],
  "react native": ["React Native"],
  terraform: ["Terraform"],
  iac: ["Terraform"],
  azure: ["Azure"],
  "microsoft azure": ["Azure"],
  cypress: ["Cypress"],
  selenium: ["Selenium"],
  microservices: ["Microservices"],
  microservice: ["Microservices"],
  "c#": ["C#"],
  csharp: ["C#"],
  ".net": [".NET"],
  dotnet: [".NET"],
  "asp.net": [".NET"],
  // Data & Analytics
  sql: ["SQL"],
  "t-sql": ["SQL"],
  "pl/sql": ["SQL"],
  "sql server": ["SQL"],
  sqlite: ["SQL"],
  bigquery: ["BigQuery"],
  "big query": ["BigQuery"],
  tableau: ["Tableau"],
  "power bi": ["Power BI"],
  powerbi: ["Power BI"],
  looker: ["Looker"],
  "looker studio": ["Looker"],
  "google data studio": ["Looker"],
  "data studio": ["Looker"],
  pandas: ["Pandas"],
  numpy: ["NumPy"],
  "scikit-learn": ["Scikit-learn"],
  sklearn: ["Scikit-learn"],
  "apache airflow": ["Apache Airflow"],
  airflow: ["Apache Airflow"],
  "apache spark": ["Spark"],
  pyspark: ["Spark"],
  spark: ["Spark"],
  excel: ["Excel"],
  "microsoft excel": ["Excel"],
  "ms excel": ["Excel"],
  vlookup: ["Excel"],
  spreadsheet: ["Excel"],
  statistics: ["Statistics"],
  statistik: ["Statistics"],
  statistika: ["Statistics"],
  "statistical analysis": ["Statistics"],
  "a/b testing": ["Statistics"],
  etl: ["ETL"],
  elt: ["ETL"],
  "data pipeline": ["ETL"],
  "data warehouse": ["ETL"],
  dbt: ["dbt"],
  "machine learning": ["Machine Learning"],
  ml: ["Machine Learning"],
  "deep learning": ["Machine Learning"],
  tensorflow: ["Machine Learning"],
  pytorch: ["Machine Learning"],
  nlp: ["Machine Learning"],
  // UI/UX & Design
  figma: ["Figma"],
  figjam: ["Figma"],
  "adobe xd": ["Adobe XD"],
  "user research": ["User Research"],
  "ux research": ["User Research"],
  wireframing: ["Wireframing"],
  wireframe: ["Wireframing"],
  prototyping: ["Prototyping"],
  prototype: ["Prototyping"],
  "design system": ["Design System"],
  "design systems": ["Design System"],
  "usability testing": ["Usability Testing"],
  "usability test": ["Usability Testing"],
  "adobe illustrator": ["Adobe Illustrator"],
  illustrator: ["Adobe Illustrator"],
  "adobe photoshop": ["Photoshop"],
  photoshop: ["Photoshop"],
  canva: ["Canva"],
  "motion design": ["Motion Design"],
  "motion graphic": ["Motion Design"],
  "motion graphics": ["Motion Design"],
  "after effects": ["Motion Design"],
  "premiere pro": ["Motion Design"],
  "ui/ux": ["Figma", "User Research", "Wireframing", "Prototyping", "Design System"],
  "ui ux": ["Figma", "User Research", "Wireframing", "Prototyping", "Design System"],
  uiux: ["Figma", "User Research", "Wireframing", "Prototyping", "Design System"],
  // Digital Marketing
  seo: ["SEO"],
  "search engine optimization": ["SEO"],
  sem: ["SEM"],
  "search engine marketing": ["SEM"],
  "google ads": ["Google Ads"],
  adwords: ["Google Ads"],
  "meta ads": ["Meta Ads"],
  "facebook ads": ["Meta Ads"],
  "instagram ads": ["Meta Ads"],
  "fb ads": ["Meta Ads"],
  "ig ads": ["Meta Ads"],
  "google analytics": ["Google Analytics"],
  ga4: ["Google Analytics"],
  "google tag manager": ["Google Analytics"],
  copywriting: ["Copywriting"],
  copywriter: ["Copywriting"],
  "ux writing": ["Copywriting"],
  "content marketing": ["Content Marketing"],
  "content strategy": ["Content Marketing"],
  "social media": ["Social Media"],
  "media sosial": ["Social Media"],
  instagram: ["Social Media"],
  tiktok: ["Social Media"],
  "tiktok ads": ["TikTok Ads"],
  "tiktok shop": ["TikTok Ads"],
  crm: ["CRM"],
  salesforce: ["CRM"],
  "email marketing": ["Email Marketing"],
  mailchimp: ["Email Marketing"],
  hubspot: ["HubSpot"],
  // Product & Ops
  "product management": ["Product Management"],
  "product roadmap": ["Product Management"],
  "product strategy": ["Product Management"],
  agile: ["Agile"],
  kanban: ["Agile"],
  scrum: ["Scrum"],
  "sprint planning": ["Scrum"],
  jira: ["Jira"],
  confluence: ["Jira"],
  notion: ["Notion"],
  prd: ["PRD"],
  okr: ["OKR"],
  "supply chain": ["Supply Chain"],
  "rantai pasok": ["Supply Chain"],
  "inventory management": ["Supply Chain"],
  operations: ["Operations"],
  operasional: ["Operations"],
  "project management": ["Project Management"],
  "manajemen proyek": ["Project Management"],
  trello: ["Project Management"],
  asana: ["Project Management"],
  "vendor management": ["Vendor Management"],
  procurement: ["Vendor Management"],
  purchasing: ["Vendor Management"],
  sop: ["SOP"],
  // Finance & Admin
  accounting: ["Accounting"],
  akuntansi: ["Accounting"],
  "general ledger": ["Accounting"],
  "financial reporting": ["Accounting"],
  "laporan keuangan": ["Accounting"],
  "jurnal.id": ["Accounting"],
  taxation: ["Taxation"],
  perpajakan: ["Taxation"],
  tax: ["Taxation"],
  pajak: ["Taxation"],
  pph: ["Taxation"],
  ppn: ["Taxation"],
  "e-faktur": ["Taxation"],
  efaktur: ["Taxation"],
  "brevet a/b": ["Brevet A/B"],
  "brevet ab": ["Brevet A/B"],
  "brevet a": ["Brevet A/B"],
  sap: ["SAP"],
  "sap fico": ["SAP"],
  "sap erp": ["SAP"],
  accurate: ["Accurate"],
  "accurate online": ["Accurate"],
  "financial modeling": ["Financial Modeling"],
  "financial modelling": ["Financial Modeling"],
  "financial analysis": ["Financial Modeling"],
  audit: ["Audit"],
  "internal audit": ["Audit"],
  "external audit": ["Audit"],
  auditing: ["Audit"],
  bookkeeping: ["Bookkeeping"],
  pembukuan: ["Bookkeeping"],
  reconciliation: ["Bookkeeping"],
  payroll: ["Payroll"],
  penggajian: ["Payroll"],
  bpjs: ["Payroll"],
  budgeting: ["Budgeting"],
  anggaran: ["Budgeting"],
  forecasting: ["Budgeting"],
  "cash flow": ["Budgeting"],
  "microsoft office": ["Microsoft Office"],
  "ms office": ["Microsoft Office"],
  "ms. office": ["Microsoft Office"],
  "microsoft word": ["Microsoft Office"],
  powerpoint: ["Microsoft Office"],
  "google workspace": ["Microsoft Office"],
};

const MAX_SKILL_CANDIDATES = 32;

function addSkillCandidateToken(candidates: Set<string>, rawToken: string): void {
  const token = rawToken.trim();
  if (token.length === 0) {
    return;
  }

  const lower = token.toLowerCase();
  const mappedCanonicals = Object.hasOwn(SKILL_ALIAS_TO_CANONICAL, lower)
    ? SKILL_ALIAS_TO_CANONICAL[lower]
    : undefined;
  if (mappedCanonicals) {
    for (const canonical of mappedCanonicals) {
      candidates.add(canonical);
    }
  }

  candidates.add(token);
  candidates.add(lower);
  candidates.add(lower.replace(/\b[a-z]/g, (char) => char.toUpperCase()));
  if (token.length <= 12) {
    candidates.add(token.toUpperCase());
  }
}

export function buildSkillSearchCandidates(query: string): string[] {
  const collapsed = query.trim().replace(/\s+/g, " ");
  if (collapsed.length === 0) {
    return [];
  }

  const candidates = new Set<string>();
  addSkillCandidateToken(candidates, collapsed);

  const tokens = collapsed
    .split(/[\s,;()]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }

    addSkillCandidateToken(candidates, token);

    if (token.includes("/") && !Object.hasOwn(SKILL_ALIAS_TO_CANONICAL, token.toLowerCase())) {
      for (const subToken of token.split("/")) {
        addSkillCandidateToken(candidates, subToken);
      }
    }

    const nextToken = tokens[i + 1];
    if (nextToken) {
      addSkillCandidateToken(candidates, `${token} ${nextToken}`);
    }
  }

  return Array.from(candidates).slice(0, MAX_SKILL_CANDIDATES);
}

function pickBaseJobCardFields(
  row: Omit<JobCardDto, "matchSummary">,
): Omit<JobCardDto, "matchSummary"> {
  return {
    id: row.id,
    sourcePortal: row.sourcePortal,
    sourceUrl: row.sourceUrl,
    title: row.title,
    companyName: row.companyName,
    companyLogoUrl: row.companyLogoUrl,
    locationRaw: row.locationRaw,
    city: row.city,
    workMode: row.workMode,
    employmentType: row.employmentType,
    categoryCluster: row.categoryCluster,
    experienceLevel: row.experienceLevel,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    salaryCurrency: row.salaryCurrency,
    summaryShort: row.summaryShort,
    requiredSkills: row.requiredSkills,
    preferredSkills: row.preferredSkills,
    isFeatured: row.isFeatured,
    status: row.status,
    postedAt: row.postedAt,
    lastSeenAt: row.lastSeenAt,
  };
}

function pickBaseJobDetailFields(
  row: Omit<JobDetailDto, "userContext">,
): Omit<JobDetailDto, "userContext"> {
  return {
    ...pickBaseJobCardFields(row),
    externalId: row.externalId,
    descriptionRaw: row.descriptionRaw,
    requirementsJson: row.requirementsJson,
    scrapedAt: row.scrapedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listActiveJobs(
  input: ListActiveJobsInput = {},
): Promise<ListActiveJobsResult> {
  const pageSize = clampPageSize(input.limit);
  const hasActiveCvUserScope = input.activeCvUserId !== undefined;
  const normalizedActiveCvUserId = isValidUuid(input.activeCvUserId)
    ? input.activeCvUserId.trim()
    : null;
  const normalizedActiveCvId =
    isValidUuid(input.activeCvId) && (!hasActiveCvUserScope || normalizedActiveCvUserId !== null)
      ? input.activeCvId.trim()
      : null;
  const requestedSort: CatalogSortOption = input.sort ?? "featured_recent";
  const effectiveSort: CatalogSortOption =
    requestedSort === "match_desc" && !normalizedActiveCvId ? "featured_recent" : requestedSort;

  const decodedCursor = input.cursor
    ? decodeCursorOrThrow(input.cursor, jobsKeysetCursorSchema)
    : null;

  if (decodedCursor && decodedCursor.sort !== effectiveSort) {
    throw new InvalidCursorError("Cursor sort mode does not match requested sort");
  }

  const conditions = [eq(jobs.status, "active")];

  if (input.cluster && input.cluster !== "all") {
    conditions.push(eq(jobs.categoryCluster, input.cluster));
  }

  if (input.employmentTypes && input.employmentTypes.length > 0) {
    conditions.push(inArray(jobs.employmentType, [...input.employmentTypes]));
  }

  if (input.workModes && input.workModes.length > 0) {
    conditions.push(inArray(jobs.workMode, [...input.workModes]));
  }

  if (input.sourcePortals && input.sourcePortals.length > 0) {
    conditions.push(inArray(jobs.sourcePortal, [...input.sourcePortals]));
  }

  if (input.featuredOnly) {
    conditions.push(eq(jobs.isFeatured, true));
  }

  const normalizedCity = input.city?.trim();
  if (normalizedCity && normalizedCity.length > 0) {
    const cityPattern = `%${escapeLikePattern(normalizedCity)}%`;
    conditions.push(sql`${jobs.city} ILIKE ${cityPattern} ESCAPE '\\'`);
  }

  const normalizedQuery = input.q?.trim();
  if (normalizedQuery && normalizedQuery.length > 0) {
    const qPattern = `%${escapeLikePattern(normalizedQuery)}%`;
    const titleCompanyCondition = sql`(${jobs.title} || ' ' || ${jobs.companyName}) ILIKE ${qPattern} ESCAPE '\\'`;
    const skillCandidates = buildSkillSearchCandidates(normalizedQuery);
    if (skillCandidates.length > 0) {
      const skillArrayExpr = sql`ARRAY[${sql.join(
        skillCandidates.map((token) => sql`${token}`),
        sql`, `,
      )}]::text[]`;
      conditions.push(
        sql`(${titleCompanyCondition} OR ${jobs.requiredSkills} && ${skillArrayExpr})`,
      );
    } else {
      conditions.push(titleCompanyCondition);
    }
  }

  if (decodedCursor) {
    if (decodedCursor.sort === "featured_recent") {
      conditions.push(
        sql`(${jobs.isFeatured}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.isFeatured}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
      );
    } else if (decodedCursor.sort === "salary_desc") {
      conditions.push(
        sql`(COALESCE(${jobs.salaryMax}, ${jobs.salaryMin}, 0), ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.salaryRank}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
      );
    } else if (decodedCursor.sort === "match_desc") {
      conditions.push(
        sql`(COALESCE(${jobMatchReviews.overallScore}, 0), ${jobs.id}) < (${decodedCursor.overallScore}, ${decodedCursor.id}::uuid)`,
      );
    }
  }

  const salaryRankExpr = sql<number>`COALESCE(${jobs.salaryMax}, ${jobs.salaryMin}, 0)`;
  const matchScoreOrderExpr = sql<number>`COALESCE(${jobMatchReviews.overallScore}, 0)`;
  const lastSeenAtExactExpr = sql<string>`to_char(${jobs.lastSeenAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  const orderByClauses =
    effectiveSort === "salary_desc"
      ? [desc(salaryRankExpr), desc(jobs.lastSeenAt), desc(jobs.id)]
      : effectiveSort === "match_desc"
        ? [desc(matchScoreOrderExpr), desc(jobs.id)]
        : [desc(jobs.isFeatured), desc(jobs.lastSeenAt), desc(jobs.id)];

  if (normalizedActiveCvId) {
    const cvJoinConditions = [
      eq(cvProfiles.id, normalizedActiveCvId),
      ...(normalizedActiveCvUserId !== null
        ? [eq(cvProfiles.userId, normalizedActiveCvUserId)]
        : []),
      isNotNull(cvProfiles.shareUnlockedAt),
    ];

    const rows = await db
      .select({
        ...JOB_CARD_COLUMNS,
        lastSeenAtExact: lastSeenAtExactExpr,
        matchOverallScore: jobMatchReviews.overallScore,
        matchMatchedSkills: jobMatchReviews.matchedSkills,
        matchMissingSkills: jobMatchReviews.missingSkills,
      })
      .from(jobs)
      .leftJoin(cvProfiles, and(...cvJoinConditions))
      .leftJoin(
        jobMatchReviews,
        and(eq(jobMatchReviews.jobId, jobs.id), eq(jobMatchReviews.cvProfileId, cvProfiles.id)),
      )
      .where(and(...conditions))
      .orderBy(...orderByClauses)
      .limit(pageSize + 1);

    const hasNextPage = rows.length > pageSize;
    const sliced = hasNextPage ? rows.slice(0, pageSize) : rows;
    const items: JobCardDto[] = sliced.map((row) => ({
      ...pickBaseJobCardFields(row),
      matchSummary:
        row.matchOverallScore !== null
          ? {
              overallScore: row.matchOverallScore,
              matchedSkills: row.matchMatchedSkills ?? [],
              missingSkills: row.matchMissingSkills ?? [],
            }
          : null,
    }));

    const lastRow = sliced[sliced.length - 1];
    const lastItem = items[items.length - 1];

    return {
      items,
      hasNextPage,
      nextCursor: buildNextJobsCursor(
        lastItem,
        lastRow?.lastSeenAtExact,
        hasNextPage,
        effectiveSort,
      ),
    };
  }

  const rows = await db
    .select({
      ...JOB_CARD_COLUMNS,
      lastSeenAtExact: lastSeenAtExactExpr,
    })
    .from(jobs)
    .where(and(...conditions))
    .orderBy(...orderByClauses)
    .limit(pageSize + 1);

  const hasNextPage = rows.length > pageSize;
  const sliced = hasNextPage ? rows.slice(0, pageSize) : rows;
  const items: JobCardDto[] = sliced.map((row) => ({
    ...pickBaseJobCardFields(row),
    matchSummary: null,
  }));

  const lastRow = sliced[sliced.length - 1];
  const lastItem = items[items.length - 1];

  return {
    items,
    hasNextPage,
    nextCursor: buildNextJobsCursor(lastItem, lastRow?.lastSeenAtExact, hasNextPage, effectiveSort),
  };
}

function buildNextJobsCursor(
  lastItem: JobCardDto | undefined,
  lastSeenAtExact: string | undefined,
  hasNextPage: boolean,
  sort: CatalogSortOption,
): string | null {
  if (!hasNextPage || !lastItem) {
    return null;
  }

  const cursorLastSeenAt =
    typeof lastSeenAtExact === "string" && lastSeenAtExact.length > 0
      ? lastSeenAtExact
      : lastItem.lastSeenAt.toISOString();

  if (sort === "salary_desc") {
    const salaryRank = Math.max(0, lastItem.salaryMax ?? lastItem.salaryMin ?? 0);
    return encodeCursor(
      {
        sort: "salary_desc",
        salaryRank,
        lastSeenAt: cursorLastSeenAt,
        id: lastItem.id,
      },
      jobsKeysetCursorSchema,
    );
  }

  if (sort === "match_desc") {
    return encodeCursor(
      {
        sort: "match_desc",
        overallScore: Math.max(0, Math.min(100, lastItem.matchSummary?.overallScore ?? 0)),
        id: lastItem.id,
      },
      jobsKeysetCursorSchema,
    );
  }

  return encodeCursor(
    {
      sort: "featured_recent",
      isFeatured: lastItem.isFeatured,
      lastSeenAt: cursorLastSeenAt,
      id: lastItem.id,
    },
    jobsKeysetCursorSchema,
  );
}

interface RawFacetRow {
  totalActive: number;
  softwareIt: number;
  dataAnalytics: number;
  uiuxDesign: number;
  digitalMarketing: number;
  productOps: number;
  financeAdmin: number;
  internship: number;
  fullTime: number;
  partTime: number;
  contract: number;
  freelance: number;
  remote: number;
  hybrid: number;
  onsite: number;
  glints: number;
  karirhub: number;
  techinasia: number;
  kalibrr: number;
  dealls: number;
  remotive: number;
  topCitiesJson: Array<{ city: string; count: number }> | string;
}

export async function getCatalogFacets(): Promise<CatalogFacetsDto> {
  const client = getPgClient("pooler");
  const rows = await client<RawFacetRow[]>`
    WITH agg AS (
      SELECT
        count(*)::int AS "totalActive",
        count(*) FILTER (WHERE category_cluster = 'software-it')::int AS "softwareIt",
        count(*) FILTER (WHERE category_cluster = 'data-analytics')::int AS "dataAnalytics",
        count(*) FILTER (WHERE category_cluster = 'uiux-design')::int AS "uiuxDesign",
        count(*) FILTER (WHERE category_cluster = 'digital-marketing')::int AS "digitalMarketing",
        count(*) FILTER (WHERE category_cluster = 'product-ops')::int AS "productOps",
        count(*) FILTER (WHERE category_cluster = 'finance-admin')::int AS "financeAdmin",
        count(*) FILTER (WHERE employment_type = 'internship')::int AS "internship",
        count(*) FILTER (WHERE employment_type = 'full_time')::int AS "fullTime",
        count(*) FILTER (WHERE employment_type = 'part_time')::int AS "partTime",
        count(*) FILTER (WHERE employment_type = 'contract')::int AS "contract",
        count(*) FILTER (WHERE employment_type = 'freelance')::int AS "freelance",
        count(*) FILTER (WHERE work_mode = 'remote')::int AS "remote",
        count(*) FILTER (WHERE work_mode = 'hybrid')::int AS "hybrid",
        count(*) FILTER (WHERE work_mode = 'onsite')::int AS "onsite",
        count(*) FILTER (WHERE source_portal = 'glints')::int AS "glints",
        count(*) FILTER (WHERE source_portal = 'karirhub')::int AS "karirhub",
        count(*) FILTER (WHERE source_portal = 'techinasia')::int AS "techinasia",
        count(*) FILTER (WHERE source_portal = 'kalibrr')::int AS "kalibrr",
        count(*) FILTER (WHERE source_portal = 'dealls')::int AS "dealls",
        count(*) FILTER (WHERE source_portal = 'remotive')::int AS "remotive"
      FROM public.jobs
      WHERE status = 'active'
    ),
    top_cities AS (
      SELECT COALESCE(
        jsonb_agg(jsonb_build_object('city', city, 'count', cnt) ORDER BY cnt DESC, city ASC),
        '[]'::jsonb
      ) AS cities
      FROM (
        SELECT city, count(*)::int AS cnt
        FROM public.jobs
        WHERE status = 'active' AND city IS NOT NULL AND length(trim(city)) > 0
        GROUP BY city
        ORDER BY cnt DESC, city ASC
        LIMIT 8
      ) sub
    )
    SELECT agg.*, top_cities.cities AS "topCitiesJson"
    FROM agg, top_cities
  `;

  const row = rows[0];
  if (!row) {
    return {
      totalActive: 0,
      clusters: {
        "software-it": 0,
        "data-analytics": 0,
        "uiux-design": 0,
        "digital-marketing": 0,
        "product-ops": 0,
        "finance-admin": 0,
      },
      employmentTypes: {
        internship: 0,
        full_time: 0,
        part_time: 0,
        contract: 0,
        freelance: 0,
      },
      workModes: {
        remote: 0,
        hybrid: 0,
        onsite: 0,
      },
      sourcePortals: {
        glints: 0,
        karirhub: 0,
        techinasia: 0,
        kalibrr: 0,
        dealls: 0,
        remotive: 0,
      },
      topCities: [],
    };
  }

  let topCities: Array<{ city: string; count: number }> = [];
  if (Array.isArray(row.topCitiesJson)) {
    topCities = row.topCitiesJson;
  } else if (typeof row.topCitiesJson === "string") {
    try {
      const parsed: unknown = JSON.parse(row.topCitiesJson);
      if (Array.isArray(parsed)) {
        topCities = parsed as Array<{ city: string; count: number }>;
      }
    } catch {
      topCities = [];
    }
  }

  return {
    totalActive: row.totalActive,
    clusters: {
      "software-it": row.softwareIt,
      "data-analytics": row.dataAnalytics,
      "uiux-design": row.uiuxDesign,
      "digital-marketing": row.digitalMarketing,
      "product-ops": row.productOps,
      "finance-admin": row.financeAdmin,
    },
    employmentTypes: {
      internship: row.internship,
      full_time: row.fullTime,
      part_time: row.partTime,
      contract: row.contract,
      freelance: row.freelance,
    },
    workModes: {
      remote: row.remote,
      hybrid: row.hybrid,
      onsite: row.onsite,
    },
    sourcePortals: {
      glints: row.glints,
      karirhub: row.karirhub,
      techinasia: row.techinasia,
      kalibrr: row.kalibrr,
      dealls: row.dealls,
      remotive: row.remotive,
    },
    topCities,
  };
}

export async function getJobDetailById(
  jobId: string,
  userCtx?: JobDetailUserContext | null,
): Promise<JobDetailDto | null> {
  if (!isValidUuid(jobId)) {
    return null;
  }

  const trimmedJobId = jobId.trim();
  const hasValidUser = Boolean(userCtx && isValidUuid(userCtx.userId));

  if (!hasValidUser || !userCtx) {
    const rows = await db
      .select(JOB_DETAIL_COLUMNS)
      .from(jobs)
      .where(eq(jobs.id, trimmedJobId))
      .limit(1);
    const job = rows[0];
    if (!job) {
      return null;
    }
    return {
      ...pickBaseJobDetailFields(job),
      userContext: null,
    };
  }

  const userId = userCtx.userId.trim();
  const unlockedCvId =
    userCtx.isCvShareUnlocked && isValidUuid(userCtx.activeCvId) ? userCtx.activeCvId.trim() : null;

  const latestCoverLetter = db
    .select({
      jobId: coverLetters.jobId,
      id: coverLetters.id,
      tone: coverLetters.tone,
      language: coverLetters.language,
      content: coverLetters.content,
      updatedAt: coverLetters.updatedAt,
    })
    .from(coverLetters)
    .where(and(eq(coverLetters.userId, userId), eq(coverLetters.jobId, trimmedJobId)))
    .orderBy(desc(coverLetters.updatedAt), desc(coverLetters.createdAt))
    .limit(1)
    .as("latest_cover_letter");

  const baseDetailSelect = {
    ...JOB_DETAIL_COLUMNS,
    savedId: savedApplications.id,
    savedStatus: savedApplications.status,
    savedNotes: savedApplications.notes,
    savedAppliedAt: savedApplications.appliedAt,
    savedUpdatedAt: savedApplications.updatedAt,
    coverId: latestCoverLetter.id,
    coverTone: latestCoverLetter.tone,
    coverLanguage: latestCoverLetter.language,
    coverContent: latestCoverLetter.content,
    coverUpdatedAt: latestCoverLetter.updatedAt,
  };

  if (unlockedCvId) {
    const rows = await db
      .select({
        ...baseDetailSelect,
        matchOverallScore: jobMatchReviews.overallScore,
        matchVectorScore: jobMatchReviews.vectorScore,
        matchSkillScore: jobMatchReviews.skillScore,
        matchFitScore: jobMatchReviews.fitScore,
        matchMatchedSkills: jobMatchReviews.matchedSkills,
        matchMissingSkills: jobMatchReviews.missingSkills,
        matchDeepAdviceJson: jobMatchReviews.deepAdviceJson,
      })
      .from(jobs)
      .leftJoin(
        savedApplications,
        and(eq(savedApplications.jobId, jobs.id), eq(savedApplications.userId, userId)),
      )
      .leftJoin(latestCoverLetter, eq(latestCoverLetter.jobId, jobs.id))
      .leftJoin(
        cvProfiles,
        and(
          eq(cvProfiles.id, unlockedCvId),
          eq(cvProfiles.userId, userId),
          isNotNull(cvProfiles.shareUnlockedAt),
        ),
      )
      .leftJoin(
        jobMatchReviews,
        and(eq(jobMatchReviews.jobId, jobs.id), eq(jobMatchReviews.cvProfileId, cvProfiles.id)),
      )
      .where(eq(jobs.id, trimmedJobId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return null;
    }

    return buildVerifiedJobDetailDto(row);
  }

  const rows = await db
    .select(baseDetailSelect)
    .from(jobs)
    .leftJoin(
      savedApplications,
      and(eq(savedApplications.jobId, jobs.id), eq(savedApplications.userId, userId)),
    )
    .leftJoin(latestCoverLetter, eq(latestCoverLetter.jobId, jobs.id))
    .where(eq(jobs.id, trimmedJobId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return buildVerifiedJobDetailDto({
    ...row,
    matchOverallScore: null,
    matchVectorScore: null,
    matchSkillScore: null,
    matchFitScore: null,
    matchMatchedSkills: null,
    matchMissingSkills: null,
    matchDeepAdviceJson: null,
  });
}

interface VerifiedJobDetailRow extends Omit<JobDetailDto, "userContext"> {
  savedId: string | null;
  savedStatus: SavedApplication["status"] | null;
  savedNotes: string | null;
  savedAppliedAt: Date | null;
  savedUpdatedAt: Date | null;
  coverId: string | null;
  coverTone: CoverLetterTone | null;
  coverLanguage: CoverLetterLanguage | null;
  coverContent: string | null;
  coverUpdatedAt: Date | null;
  matchOverallScore: number | null;
  matchVectorScore: number | null;
  matchSkillScore: number | null;
  matchFitScore: number | null;
  matchMatchedSkills: string[] | null;
  matchMissingSkills: string[] | null;
  matchDeepAdviceJson: DeepMatchAdvice | null;
}

function buildVerifiedJobDetailDto(row: VerifiedJobDetailRow): JobDetailDto {
  return {
    ...pickBaseJobDetailFields(row),
    userContext: {
      matchReview:
        row.matchOverallScore !== null &&
        row.matchVectorScore !== null &&
        row.matchSkillScore !== null &&
        row.matchFitScore !== null
          ? {
              overallScore: row.matchOverallScore,
              vectorScore: row.matchVectorScore,
              skillScore: row.matchSkillScore,
              fitScore: row.matchFitScore,
              matchedSkills: row.matchMatchedSkills ?? [],
              missingSkills: row.matchMissingSkills ?? [],
              deepAdviceJson: row.matchDeepAdviceJson ?? null,
            }
          : null,
      savedApplication:
        row.savedId !== null && row.savedStatus !== null && row.savedUpdatedAt !== null
          ? {
              id: row.savedId,
              status: row.savedStatus,
              notes: row.savedNotes ?? "",
              appliedAt: row.savedAppliedAt ?? null,
              updatedAt: row.savedUpdatedAt,
            }
          : null,
      latestCoverLetter:
        row.coverId !== null &&
        row.coverTone !== null &&
        row.coverLanguage !== null &&
        row.coverContent !== null &&
        row.coverUpdatedAt !== null
          ? {
              id: row.coverId,
              tone: row.coverTone,
              language: row.coverLanguage,
              content: row.coverContent,
              updatedAt: row.coverUpdatedAt,
            }
          : null,
    },
  };
}
