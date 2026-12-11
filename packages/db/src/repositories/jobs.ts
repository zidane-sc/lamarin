import { and, asc, desc, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { db, getPgClient } from "../client";
import { coercePortalLinks, coerceSourcePortals, type JobPortalLink } from "../jobs/canonical";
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
  JOB_CLOSURE_AUTO_ARCHIVE_THRESHOLD,
  type JobClosureReportReason,
  type JobRequirementsJson,
  type JobStatus,
  jobClosureReports,
  jobMatchReviews,
  jobPortalListings,
  jobs,
  type SavedApplication,
  savedApplications,
  type WorkMode,
} from "../schema/index";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const DEFAULT_CATALOG_PAGE_SIZE = 12 as const;
export const MAX_CATALOG_PAGE_SIZE = 40 as const;

export const CATALOG_SORT_OPTIONS = [
  "featured_recent",
  "newest",
  "oldest",
  "match_desc",
  "salary_desc",
  "salary_asc",
  "salary_disclosed_recent",
  "info_richest",
  "skills_most",
  "title_asc",
  "company_asc",
  "city_asc",
] as const;

export type CatalogSortOption = (typeof CATALOG_SORT_OPTIONS)[number];

export interface ListActiveJobsInput {
  q?: string | null;
  roles?: readonly string[];
  cluster?: CategoryCluster | "all" | null;
  employmentTypes?: readonly EmploymentType[];
  experienceLevels?: readonly ExperienceLevel[];
  workModes?: readonly WorkMode[];
  sourcePortals?: readonly string[];
  city?: string | null;
  featuredOnly?: boolean;
  hasSalaryOnly?: boolean;
  postedWithinDays?: 7 | 30 | null;
  sort?: CatalogSortOption;
  cursor?: string | null;
  limit?: number;
  diversifyCompanies?: boolean;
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
  sourcePortals?: string[];
  portalLinks?: JobPortalLink[];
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
  expiresAt?: Date | null;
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
  experienceLevels?: Record<ExperienceLevel, number>;
  workModes: Record<WorkMode, number>;
  sourcePortals: Record<string, number>;
  withSalaryCount?: number;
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
  sourcePortals?: string[];
  portalLinks?: JobPortalLink[];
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
  expiresAt?: Date | null;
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
  r: ["R"],
  "bahasa r": ["R"],
  "r programming": ["R"],
  "r studio": ["R"],
  rstudio: ["R"],
  "data analysis": ["Data Analysis"],
  "analisis data": ["Data Analysis"],
  "data analytics": ["Data Analysis"],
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
  "ui/ux": ["UI/UX", "Figma", "User Research", "Wireframing", "Prototyping", "Design System"],
  "ui ux": ["UI/UX", "Figma", "User Research", "Wireframing", "Prototyping", "Design System"],
  uiux: ["UI/UX", "Figma", "User Research", "Wireframing", "Prototyping", "Design System"],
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
  "content writing": ["Content Writing"],
  "penulis konten": ["Content Writing"],
  "content marketing": ["Content Marketing"],
  "content strategy": ["Content Marketing"],
  "social media": ["Social Media"],
  "media sosial": ["Social Media"],
  "sosial media": ["Social Media"],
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
  "business development": ["Business Development"],
  bizdev: ["Business Development"],
  busdev: ["Business Development"],
  sales: ["Sales"],
  "b2b sales": ["Sales"],
  "account executive": ["Sales"],
  "sales pipeline": ["Sales"],
  penjualan: ["Sales"],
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
  hr: ["HR"],
  hrd: ["HR"],
  hrga: ["HR"],
  "human resources": ["HR"],
  "human resource": ["HR"],
  "people ops": ["HR"],
  "talent acquisition": ["HR"],
  rekrutmen: ["HR"],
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

const MAX_ROLE_FILTER_ITEMS = 5;
const MAX_ROLE_FILTER_LENGTH = 60;

export function normalizeRoleFilterList(roles?: readonly string[] | null): string[] {
  if (!roles || roles.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const rawRole of roles) {
    if (typeof rawRole !== "string") {
      continue;
    }
    const cleaned = rawRole.trim().replace(/\s+/g, " ").slice(0, MAX_ROLE_FILTER_LENGTH);
    if (cleaned.length === 0) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(cleaned);
    if (normalized.length >= MAX_ROLE_FILTER_ITEMS) {
      break;
    }
  }

  return normalized;
}

const ROLE_PHRASE_CONNECTOR_STOPWORDS: Readonly<Record<string, true>> = {
  "&": true,
  and: true,
  dan: true,
  or: true,
  atau: true,
  of: true,
  for: true,
  untuk: true,
  in: true,
  di: true,
  the: true,
};

const ROLE_LIKE_SEARCH_SUFFIX_REGEX =
  /\b(?:engineer(?:ing)?|developer|programmer|designer|desainer|analyst|manager|specialist|coordinator|tester|architect|researcher|marketer|writer|creator|accountant|auditor|administrator|consultant|officer|intern)\b/i;

const CURATED_ROLE_REGEX_RULES: ReadonlyArray<{
  test: RegExp;
  pgRegex: string;
}> = [
  {
    test: /^(?:back[- ]?end(?:\s+(?:software|web|api|service|systems?)?)?(?:\s+(?:engineer|dev(?:eloper)?|programmer|architect|intern|staff))?|be\s+(?:engineer|dev(?:eloper)?))$/i,
    pgRegex:
      "(\\mbackend\\M|\\mback-end\\M|\\mback\\s+end\\s+(?:developer|dev|engineer|eng|software|programmer|intern|staff|lead|architect)\\M|\\m(?:golang|java|node\\.?js|php|python|ruby|\\.net|api|software)\\s+back\\s+end\\M)",
  },
  {
    test: /^(?:front[- ]?end(?:\s+(?:software|web|mobile)?)?(?:\s+(?:engineer|dev(?:eloper)?|programmer|intern|staff))?|fe\s+(?:engineer|dev(?:eloper)?))$/i,
    pgRegex:
      "(\\mfrontend\\M|\\mfront-end\\M|\\mfront\\s+end\\s+(?:developer|dev|engineer|eng|software|programmer|web|mobile|intern|staff|lead)\\M)",
  },
  {
    test: /^(?:full[- ]?stack(?:\s+(?:software|web)?)?(?:\s+(?:engineer|dev(?:eloper)?|programmer|intern|staff))?)$/i,
    pgRegex: "(\\mfullstack\\M|\\mfull-stack\\M|\\mfull\\s+stack\\M)",
  },
  {
    test: /^(?:qa|quality\s+assurance|software\s+test(?:er|ing)?|sdet|test\s+engineer)(?:\s+(?:engineer|analyst|specialist|automation|manual|intern|staff|tester))?$/i,
    pgRegex:
      "(\\mqa\\M|\\mquality\\s+assurance\\M|\\msdet\\M|\\msoftware\\s+test(?:er|ing)?\\M|\\mtest\\s+engineer\\M)",
  },
  {
    test: /^mobile(?:\s+(?:app(?:lication)?|software))?\s+(?:dev(?:eloper)?|eng(?:ineer)?|programmer)$/i,
    pgRegex:
      "(\\mmobile\\s+(?:app(?:lication)?\\s+)?(?:dev(?:eloper)?|eng(?:ineer)?|programmer)\\M|\\mandroid\\s+(?:dev(?:eloper)?|eng(?:ineer)?)\\M|\\mios\\s+(?:dev(?:eloper)?|eng(?:ineer)?)\\M|\\mflutter\\s+(?:dev(?:eloper)?|eng(?:ineer)?)\\M|\\mreact\\s+native\\s+(?:dev(?:eloper)?|eng(?:ineer)?)\\M)",
  },
  {
    test: /^software\s+(?:engineer(?:ing)?|developer|programmer)$/i,
    pgRegex: "(\\msoftware\\s+(?:engineer(?:ing)?|developer|programmer)\\M)",
  },
  {
    test: /^(?:devops|dev\s*ops|sre|site\s+reliability(?:\s+engineer)?)(?:\s+(?:engineer|specialist))?$/i,
    pgRegex:
      "(\\mdevops\\M|\\mdev\\s+ops\\M|\\msite\\s+reliability\\M|\\msre\\M|\\mplatform\\s+engineer\\M)",
  },
  {
    test: /^cloud\s+(?:engineer|architect|developer|infrastructure)$/i,
    pgRegex: "(\\mcloud\\s+(?:engineer|architect|developer|infrastructure)\\M)",
  },
  {
    test: /^(?:(?:desainer|designer)\s+ui\s*[/\-&]?\s*ux|ui\s*[/\-&]?\s*ux(?:\s+(?:design(?:er)?|desainer|specialist|intern))?)$/i,
    pgRegex:
      "(\\mui\\s*[/\\-&]?\\s*ux\\M|\\mux\\s*[/\\-&]?\\s*ui\\M|\\mui\\s+design(?:er|ing)?\\M|\\mux\\s+design(?:er|ing)?\\M)",
  },
  {
    test: /^(?:digital\s+)?product\s+design(?:er)?$/i,
    pgRegex: "(\\mproduct\\s+design(?:er|ing)?\\M)",
  },
  {
    test: /^(?:ux|user|ui\s*[/\-&]?\s*ux)\s+research(?:er)?$/i,
    pgRegex:
      "(\\mux\\s+research(?:er)?\\M|\\muser\\s+research(?:er)?\\M|\\mui\\s*[/\\-&]?\\s*ux\\s+research(?:er)?\\M)",
  },
  {
    test: /^(?:graphic\s+design(?:er)?|desainer\s+grafis|visual\s+design(?:er)?)$/i,
    pgRegex:
      "(\\mgraphic\\s+design(?:er)?\\M|\\mdesainer\\s+grafis\\M|\\mvisual\\s+design(?:er)?\\M)",
  },
  {
    test: /^(?:data\s+analy(?:st|tics)|analis\s+data)$/i,
    pgRegex: "(\\mdata\\s+analy(?:st|tics)\\M|\\manalis\\s+data\\M)",
  },
  {
    test: /^(?:business\s+intelligence|bi(?:\s+(?:analyst|developer|engineer))?)$/i,
    pgRegex:
      "(\\mbusiness\\s+intelligence\\M|\\mbi\\s+(?:analyst|developer|engineer|specialist)\\M)",
  },
  {
    test: /^data\s+scien(?:tist|ce)$/i,
    pgRegex: "(\\mdata\\s+scien(?:tist|ce)\\M)",
  },
  {
    test: /^data\s+engineer(?:ing)?$/i,
    pgRegex: "(\\mdata\\s+engineer(?:ing)?\\M|\\manalytics\\s+engineer\\M|\\metl\\s+developer\\M)",
  },
  {
    test: /^digital\s+market(?:ing|er)$/i,
    pgRegex:
      "(\\mdigital\\s+market(?:ing|er)\\M|\\mperformance\\s+market(?:ing|er)\\M|\\mgrowth\\s+market(?:ing|er)\\M)",
  },
  {
    test: /^social\s+media(?:\s+(?:specialist|officer|manager|strategist|admin|intern))?$/i,
    pgRegex: "(\\msocial\\s+media\\M)",
  },
  {
    test: /^(?:seo|sem)(?:\s+(?:specialist|spesialis|analyst|strategist|intern))?$/i,
    pgRegex: "(\\mseo\\M|\\msearch\\s+engine\\s+optimization\\M)",
  },
  {
    test: /^(?:content\s+(?:creator|writer|specialist|strategist)|copy\s*writer)$/i,
    pgRegex:
      "(\\mcontent\\s+(?:creator|writer|specialist|strategist|marketing)\\M|\\mcopy\\s*writer\\M)",
  },
  {
    test: /^product\s+manag(?:er|ement)$/i,
    pgRegex: "(\\mproduct\\s+manag(?:er|ement)\\M|\\mproduct\\s+owner\\M)",
  },
  {
    test: /^business\s+op(?:eration|s)s?$/i,
    pgRegex:
      "(\\mbusiness\\s+op(?:eration|s)s?\\M|\\moperations\\s+(?:specialist|analyst|staff|officer|intern|associate|coordinator|manager)\\M)",
  },
  {
    test: /^project\s+(?:coordinator|manager|officer)$/i,
    pgRegex: "(\\mproject\\s+(?:coordinator|manager|officer|management)\\M)",
  },
  {
    test: /^(?:business|system)\s+analyst$/i,
    pgRegex: "(\\mbusiness\\s+analyst\\M|\\bsystem\\s+analyst\\M|\\bit\\s+analyst\\M)",
  },
  {
    test: /^(?:accounting(?:\s+staff)?|finance\s*(?:&|dan)\s*accounting|akuntan(?:si)?)$/i,
    pgRegex: "(\\maccount(?:ing|ant)\\M|\\makuntan(?:si)?\\M)",
  },
  {
    test: /^finance\s*(?:&|dan)\s*tax(?:ation)?$/i,
    pgRegex: "(\\mfinance\\M|\\mtax(?:ation)?\\M|\\mperpajakan\\M|\\bpajak\\M)",
  },
  {
    test: /^financ(?:ial|e)\s+analy(?:st|sis)$/i,
    pgRegex: "(\\mfinancial\\s+analy(?:st|sis)\\M|\\mfinance\\s+analyst\\M)",
  },
  {
    test: /^admin(?:\s+operasional|\s+staff|\s+umum)?$/i,
    pgRegex: "(\\madmin(?:istrasi|istration|istrative)?\\M)",
  },
];

function expandCustomRoleTokenPgPattern(rawToken: string, hasMultipleTokens: boolean): string {
  const token = rawToken.toLowerCase();
  if (
    hasMultipleTokens &&
    (token === "developer" || token === "dev" || token === "engineer" || token === "programmer")
  ) {
    return "\\m(?:developer|dev|engineer|eng|programmer)\\M";
  }
  if (hasMultipleTokens && (token === "designer" || token === "desainer")) {
    return "\\m(?:designer|desainer)\\M";
  }
  if (token === "golang" || (hasMultipleTokens && token === "go")) {
    return "\\m(?:golang|go)\\M";
  }
  if (token === "ui/ux" || token === "uiux") {
    return "(?:\\mui\\s*[/\\-&]?\\s*ux\\M|\\mux\\s*[/\\-&]?\\s*ui\\M)";
  }
  if (token === "fullstack" || token === "full-stack") {
    return "(?:\\mfullstack\\M|\\mfull-stack\\M|\\mfull\\s+stack\\M)";
  }
  if (token === "frontend" || token === "front-end") {
    return "(?:\\mfrontend\\M|\\mfront-end\\M|\\mfront\\s+end\\M)";
  }
  if (token === "backend" || token === "back-end") {
    return "(?:\\mbackend\\M|\\mback-end\\M|\\mback\\s+end\\M)";
  }
  if (token === "nextjs" || token === "next.js") {
    return "\\mnext(?:\\.?js)?\\M";
  }
  if (token === "nodejs" || token === "node.js") {
    return "\\mnode(?:\\.?js)?\\M";
  }
  if (token === "reactjs" || token === "react.js") {
    return "\\mreact(?:\\.?js)?\\M";
  }
  if (token === "cybersecurity") {
    return "(?:\\mcybersecurity\\M|\\mcyber\\s+security\\M)";
  }
  return `\\m${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\M`;
}

function findCuratedRolePgRegex(role: string): string | null {
  const normalized = role.trim().replace(/\s+/g, " ");
  if (!normalized) {
    return null;
  }
  for (const rule of CURATED_ROLE_REGEX_RULES) {
    if (rule.test.test(normalized)) {
      return rule.pgRegex;
    }
  }
  return null;
}

export function isRoleLikeSearchQuery(query: string): boolean {
  const normalized = query.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return false;
  }
  if (findCuratedRolePgRegex(normalized) !== null) {
    return true;
  }
  return ROLE_LIKE_SEARCH_SUFFIX_REGEX.test(normalized);
}

export function buildSingleRoleTitleCondition(role: string): SQL | null {
  const normalized = role.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return null;
  }

  const curatedRegex = findCuratedRolePgRegex(normalized);
  if (curatedRegex) {
    return sql`${jobs.title} ~* ${curatedRegex}`;
  }

  const normalizedPhrase = normalized
    .toLowerCase()
    .replace(/\bcyber\s+security\b/g, "cybersecurity");

  const tokens = normalizedPhrase
    .split(/[\s,;()]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !Object.hasOwn(ROLE_PHRASE_CONNECTOR_STOPWORDS, part));

  if (tokens.length === 0) {
    const pattern = `%${escapeLikePattern(normalized)}%`;
    return sql`${jobs.title} ILIKE ${pattern} ESCAPE '\\'`;
  }

  const hasMultipleTokens = tokens.length > 1;
  const tokenConditions = tokens.map((token) => {
    const pgPattern = expandCustomRoleTokenPgPattern(token, hasMultipleTokens);
    return sql`${jobs.title} ~* ${pgPattern}`;
  });

  if (tokenConditions.length === 1) {
    return tokenConditions[0] ?? null;
  }
  return sql`(${sql.join(tokenConditions, sql` AND `)})`;
}

export function buildRolesFilterCondition(roles?: readonly string[] | null): SQL | null {
  const normalizedRoles = normalizeRoleFilterList(roles);
  if (normalizedRoles.length === 0) {
    return null;
  }

  const roleConditions: SQL[] = [];
  for (const role of normalizedRoles) {
    const cond = buildSingleRoleTitleCondition(role);
    if (cond) {
      roleConditions.push(cond);
    }
  }

  if (roleConditions.length === 0) {
    return null;
  }
  if (roleConditions.length === 1) {
    return roleConditions[0] ?? null;
  }
  return sql`(${sql.join(roleConditions, sql` OR `)})`;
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
  const portalLinks = coercePortalLinks(row.portalLinks, {
    sourcePortal: row.sourcePortal,
    sourceUrl: row.sourceUrl,
    lastSeenAt: row.lastSeenAt,
    postedAt: row.postedAt,
  });
  const sourcePortals = coerceSourcePortals(row.sourcePortals, row.sourcePortal, portalLinks);
  return {
    id: row.id,
    sourcePortal: row.sourcePortal,
    sourceUrl: row.sourceUrl,
    sourcePortals,
    portalLinks,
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
    expiresAt: row.expiresAt ?? null,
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

const CATALOG_SCOPE_OUT_REGEX_PG =
  "\\m(?:cleaning\\s+service|janitor|office\\s+boy|office\\s+girl|pramubakti|driver|supir|sopir|kurir|courier|satpam|security\\s+guard|housekeeping|maid|terapis|therapist|beautician|nail\\s+artist|capster|barberman|hair\\s*stylist|dokter|doctor|perawat|bidan|apoteker|pharmacist|fisioterap(?:is|i)|nurse|penjahit|field\\s+collection|field\\s+collector|penagihan\\s+lapangan|debt\\s+collector|tukang|kuli|juru\\s+parkir|steward|dishwasher|pramusaji|waiter|waitress|room\\s+boy|helper\\s+gudang|barback|bartender|barista|cook|chef|kasir|cashier|kepala\\s+shift|call\\s+center|community\\s+officer|gold\\s+officer|customer\\s+service|greeter|crew\\s+outlet|bcrew|fitness\\s+consultant|sales\\s+motoris|canvasser|sales\\s+generalis|sales\\s+mikro|sales\\s+fmcg|sales\\s+mala|sales\\s+pla|sales\\s+area|sales\\s+supervisor|credit\\s+marketing\\s+officer|field\\s+sales|direct\\s+sales|telesales|telemarketing|bar\\s+captain|spg|spb|promotor|tentor|guru|teacher\\s+for\\s+kids|lecturer|dosen|welder|mekanik|montir|teknisi\\s+(?:ac|listrik|mesin|otomotif|motor|mobil|bengkel)|operator\\s+(?:mesin|produksi|forklift|crane|cnc|lathe|bubut|cutting|packing|filling|sealing)|chief\\s+financial\\s+officer|chief\\s+executive\\s+officer|chief\\s+operating\\s+officer|cfo|ceo|coo)\\M";
const CATALOG_SCOPE_IN_REGEX_PG =
  "\\m(?:software|developer|engineer|programmer|analyst|data|ui\\s*/?\\s*ux|design(?:er)?|marketing|seo|sem|content|product|project|finance|accounting|akuntansi|audit|tax|pajak|hr|human\\s+resources|it\\s+support|helpdesk|coding\\s+(?:mentor|instructor|teacher))\\M";
const CATALOG_SCOPE_HARD_OUT_REGEX_PG =
  "\\m(?:field\\s+collect(?:or|ion)|debt\\s+collect(?:or)?|credit\\s+marketing\\s+officer|penagihan\\s+lapangan)\\M";

const CATALOG_SCOPE_OUT_RE = new RegExp(CATALOG_SCOPE_OUT_REGEX_PG.replace(/\\m|\\M/g, "\\b"), "i");
const CATALOG_SCOPE_IN_RE = new RegExp(CATALOG_SCOPE_IN_REGEX_PG.replace(/\\m|\\M/g, "\\b"), "i");
const CATALOG_SCOPE_HARD_OUT_RE = new RegExp(
  CATALOG_SCOPE_HARD_OUT_REGEX_PG.replace(/\\m|\\M/g, "\\b"),
  "i",
);

function getCatalogScopeTier(title: string): 0 | 1 {
  if (
    CATALOG_SCOPE_OUT_RE.test(title) &&
    (!CATALOG_SCOPE_IN_RE.test(title) || CATALOG_SCOPE_HARD_OUT_RE.test(title))
  ) {
    return 1;
  }
  return 0;
}

interface DiversifiedRawRow {
  id: string;
  sourcePortal: string;
  sourceUrl: string;
  sourcePortals?: unknown;
  portalLinks?: unknown;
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
  requiredSkills: string[] | null;
  preferredSkills: string[] | null;
  isFeatured: boolean;
  status: JobStatus;
  postedAt: Date | string | null;
  expiresAt?: Date | string | null;
  lastSeenAt: Date | string;
  lastSeenAtExact: string;
  scopeTier: number;
  companyRank: number;
  matchOverallScore?: number | null;
  matchMatchedSkills?: string[] | null;
  matchMissingSkills?: string[] | null;
}

function extractExecutedJobRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return result as T[];
  }
  if (result && typeof result === "object" && "rows" in result && Array.isArray(result.rows)) {
    return result.rows as T[];
  }
  return [];
}

function coerceDateOrNull(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const ms = Date.parse(String(value));
  return Number.isNaN(ms) ? null : new Date(ms);
}

function coerceStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function coerceNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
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

  const conditions = [
    eq(jobs.status, "active"),
    sql`(${jobs.expiresAt} IS NULL OR ${jobs.expiresAt} > now())`,
  ];

  if (input.cluster && input.cluster !== "all") {
    conditions.push(eq(jobs.categoryCluster, input.cluster));
  }

  const requestedTypes = input.employmentTypes ?? [];
  const requestedLevels = input.experienceLevels ?? [];

  if (
    requestedTypes.length > 0 &&
    requestedLevels.length > 0 &&
    requestedTypes.includes("internship") &&
    !requestedLevels.includes("intern")
  ) {
    const nonInternshipTypes = requestedTypes.filter((type) => type !== "internship");
    if (nonInternshipTypes.length > 0) {
      conditions.push(
        sql`(${eq(jobs.employmentType, "internship")} OR (${inArray(jobs.employmentType, nonInternshipTypes)} AND ${inArray(jobs.experienceLevel, [...requestedLevels])}))`,
      );
    } else {
      conditions.push(eq(jobs.employmentType, "internship"));
    }
  } else {
    if (requestedTypes.length > 0) {
      conditions.push(inArray(jobs.employmentType, [...requestedTypes]));
    }

    if (requestedLevels.length > 0) {
      conditions.push(inArray(jobs.experienceLevel, [...requestedLevels]));
    }
  }

  if (input.workModes && input.workModes.length > 0) {
    conditions.push(inArray(jobs.workMode, [...input.workModes]));
  }

  if (input.sourcePortals && input.sourcePortals.length > 0) {
    const normalizedPortals = Array.from(
      new Set(input.sourcePortals.map((p) => p.trim().toLowerCase()).filter(Boolean)),
    );
    if (normalizedPortals.length > 0) {
      const portalArraySql = sql`ARRAY[${sql.join(
        normalizedPortals.map((p) => sql`${p}`),
        sql`, `,
      )}]::text[]`;
      conditions.push(sql`${jobs.sourcePortals} && ${portalArraySql}`);
    }
  }

  if (input.featuredOnly) {
    conditions.push(eq(jobs.isFeatured, true));
  }

  if (input.hasSalaryOnly) {
    conditions.push(
      sql`((${jobs.salaryMin} IS NOT NULL OR ${jobs.salaryMax} IS NOT NULL) AND NOT (${jobs.sourcePortal} = 'kalibrr' AND upper(${jobs.salaryCurrency}) = 'PHP') AND NOT (upper(${jobs.salaryCurrency}) = 'IDR' AND COALESCE(${jobs.salaryMax}, ${jobs.salaryMin}, 0) < 100000))`,
    );
  }

  if (input.postedWithinDays === 7 || input.postedWithinDays === 30) {
    const days = input.postedWithinDays;
    conditions.push(
      sql`COALESCE(${jobs.postedAt}, ${jobs.lastSeenAt}) >= now() - make_interval(days => ${days})`,
    );
  }

  const normalizedCity = input.city?.trim();
  if (normalizedCity && normalizedCity.length > 0) {
    const cityPattern = `%${escapeLikePattern(normalizedCity)}%`;
    conditions.push(sql`${jobs.city} ILIKE ${cityPattern} ESCAPE '\\'`);
  }

  const rolesCondition = buildRolesFilterCondition(input.roles);
  if (rolesCondition) {
    conditions.push(rolesCondition);
  }

  const normalizedQuery = input.q?.trim();
  if (normalizedQuery && normalizedQuery.length > 0) {
    const qPattern = `%${escapeLikePattern(normalizedQuery)}%`;
    const titleCompanyCondition = sql`(${jobs.title} || ' ' || ${jobs.companyName}) ILIKE ${qPattern} ESCAPE '\\'`;
    if (isRoleLikeSearchQuery(normalizedQuery)) {
      const roleQueryCondition = buildSingleRoleTitleCondition(normalizedQuery);
      if (roleQueryCondition) {
        conditions.push(sql`(${roleQueryCondition} OR ${titleCompanyCondition})`);
      } else {
        conditions.push(titleCompanyCondition);
      }
    } else {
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
  }

  if (input.diversifyCompanies && effectiveSort === "featured_recent") {
    const scopeTierExpr = sql`CASE
      WHEN ${jobs.title} ~* ${CATALOG_SCOPE_OUT_REGEX_PG}
        AND (${jobs.title} !~* ${CATALOG_SCOPE_IN_REGEX_PG} OR ${jobs.title} ~* ${CATALOG_SCOPE_HARD_OUT_REGEX_PG})
      THEN 1
      ELSE 0
    END`;

    const cursorConditionSql =
      decodedCursor && decodedCursor.sort === "featured_recent"
        ? (() => {
            const cursorScopeTier = decodedCursor.scopeTier ?? 0;
            const cursorCompanyRank = decodedCursor.companyRank ?? 1;
            return sql`WHERE (
              r."scopeTier" > ${cursorScopeTier}
              OR (
                r."scopeTier" = ${cursorScopeTier}
                AND (
                  r."companyRank" > ${cursorCompanyRank}
                  OR (
                    r."companyRank" = ${cursorCompanyRank}
                    AND (r."isFeatured", r."lastSeenAt", r."id") < (${decodedCursor.isFeatured}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)
                  )
                )
              )
            )`;
          })()
        : sql``;

    const matchSelectSql = normalizedActiveCvId
      ? sql`,
          jmr."overall_score" AS "matchOverallScore",
          jmr."matched_skills" AS "matchMatchedSkills",
          jmr."missing_skills" AS "matchMissingSkills"`
      : sql``;

    const matchJoinSql = normalizedActiveCvId
      ? sql`
          LEFT JOIN "cv_profiles" cp
            ON cp."id" = ${normalizedActiveCvId}::uuid
            ${normalizedActiveCvUserId !== null ? sql`AND cp."user_id" = ${normalizedActiveCvUserId}::uuid` : sql``}
          LEFT JOIN "job_match_reviews" jmr
            ON jmr."job_id" = r."id"
            AND jmr."cv_profile_id" = cp."id"`
      : sql``;

    const candidatePoolCap = Math.max(1000, pageSize * 30);
    const basePoolLimitSql = decodedCursor
      ? sql``
      : sql`ORDER BY ${jobs.isFeatured} DESC, ${jobs.lastSeenAt} DESC, ${jobs.id} DESC LIMIT ${candidatePoolCap}`;

    const diversifiedQuery = sql`
      WITH base AS (
        SELECT
          ${jobs.id} AS "id",
          ${jobs.sourcePortal} AS "sourcePortal",
          ${jobs.sourceUrl} AS "sourceUrl",
          ${jobs.sourcePortals} AS "sourcePortals",
          ${jobs.portalLinks} AS "portalLinks",
          ${jobs.title} AS "title",
          ${jobs.companyName} AS "companyName",
          ${jobs.companyLogoUrl} AS "companyLogoUrl",
          ${jobs.locationRaw} AS "locationRaw",
          ${jobs.city} AS "city",
          ${jobs.workMode} AS "workMode",
          ${jobs.employmentType} AS "employmentType",
          ${jobs.categoryCluster} AS "categoryCluster",
          ${jobs.experienceLevel} AS "experienceLevel",
          ${jobs.salaryMin} AS "salaryMin",
          ${jobs.salaryMax} AS "salaryMax",
          ${jobs.salaryCurrency} AS "salaryCurrency",
          ${jobs.summaryShort} AS "summaryShort",
          ${jobs.requiredSkills} AS "requiredSkills",
          ${jobs.preferredSkills} AS "preferredSkills",
          ${jobs.isFeatured} AS "isFeatured",
          ${jobs.status} AS "status",
          ${jobs.postedAt} AS "postedAt",
          ${jobs.expiresAt} AS "expiresAt",
          ${jobs.lastSeenAt} AS "lastSeenAt",
          to_char(${jobs.lastSeenAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lastSeenAtExact",
          (${scopeTierExpr})::int AS "scopeTier"
        FROM ${jobs}
        WHERE ${and(...conditions)}
        ${basePoolLimitSql}
      ),
      ranked AS (
        SELECT
          b.*,
          ROW_NUMBER() OVER (
            PARTITION BY lower(trim(b."companyName"))
            ORDER BY
              b."scopeTier" ASC,
              b."isFeatured" DESC,
              b."lastSeenAt" DESC,
              b."id" DESC
          )::int AS "companyRank"
        FROM base b
      )
      SELECT
        r.*${matchSelectSql}
      FROM ranked r
      ${matchJoinSql}
      ${cursorConditionSql}
      ORDER BY r."scopeTier" ASC, r."companyRank" ASC, r."isFeatured" DESC, r."lastSeenAt" DESC, r."id" DESC
      LIMIT ${pageSize + 1}
    `;

    const executed = await db.execute(diversifiedQuery);
    const rawRows = extractExecutedJobRows<DiversifiedRawRow>(executed);
    const hasNextPage = rawRows.length > pageSize;
    const sliced = hasNextPage ? rawRows.slice(0, pageSize) : rawRows;

    const items: JobCardDto[] = sliced.map((row) => {
      const matchOverall = coerceNullableNumber(row.matchOverallScore);
      const lastSeenAt = coerceDateOrNull(row.lastSeenAt) ?? new Date(0);
      const postedAt = coerceDateOrNull(row.postedAt);
      const portalLinks = coercePortalLinks(row.portalLinks, {
        sourcePortal: row.sourcePortal,
        sourceUrl: row.sourceUrl,
        lastSeenAt,
        postedAt,
      });
      const sourcePortals = coerceSourcePortals(row.sourcePortals, row.sourcePortal, portalLinks);
      return {
        id: row.id,
        sourcePortal: row.sourcePortal,
        sourceUrl: row.sourceUrl,
        sourcePortals,
        portalLinks,
        title: row.title,
        companyName: row.companyName,
        companyLogoUrl: row.companyLogoUrl ?? null,
        locationRaw: row.locationRaw ?? null,
        city: row.city ?? null,
        workMode: row.workMode,
        employmentType: row.employmentType,
        categoryCluster: row.categoryCluster,
        experienceLevel: row.experienceLevel,
        salaryMin: coerceNullableNumber(row.salaryMin),
        salaryMax: coerceNullableNumber(row.salaryMax),
        salaryCurrency: row.salaryCurrency,
        summaryShort: row.summaryShort ?? null,
        requiredSkills: coerceStringArray(row.requiredSkills),
        preferredSkills: coerceStringArray(row.preferredSkills),
        isFeatured: Boolean(row.isFeatured),
        status: row.status,
        postedAt,
        expiresAt: coerceDateOrNull(row.expiresAt),
        lastSeenAt,
        matchSummary:
          normalizedActiveCvId && matchOverall !== null
            ? {
                overallScore: matchOverall,
                matchedSkills: coerceStringArray(row.matchMatchedSkills),
                missingSkills: coerceStringArray(row.matchMissingSkills),
              }
            : null,
      };
    });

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
        lastRow
          ? {
              scopeTier: Number(lastRow.scopeTier ?? 0),
              companyRank: Number(lastRow.companyRank ?? 1),
            }
          : undefined,
      ),
    };
  }

  const effectivePostedAtExpr = sql`COALESCE(${jobs.postedAt}, ${jobs.lastSeenAt})`;
  const effectivePostedAtExactExpr = sql<string>`to_char(COALESCE(${jobs.postedAt}, ${jobs.lastSeenAt}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
  const isValidSalarySql = sql`(
    (${jobs.salaryMin} IS NOT NULL OR ${jobs.salaryMax} IS NOT NULL)
    AND GREATEST(COALESCE(${jobs.salaryMin}, 0), COALESCE(${jobs.salaryMax}, 0)) > 0
    AND NOT (${jobs.sourcePortal} = 'kalibrr' AND upper(COALESCE(${jobs.salaryCurrency}, 'IDR')) = 'PHP')
    AND NOT (
      upper(COALESCE(${jobs.salaryCurrency}, 'IDR')) = 'IDR'
      AND GREATEST(COALESCE(${jobs.salaryMin}, 0), COALESCE(${jobs.salaryMax}, 0)) < 100000
    )
  )`;
  const salaryCurrencyMultiplierSql = sql`CASE upper(COALESCE(${jobs.salaryCurrency}, 'IDR'))
    WHEN 'IDR' THEN 1::bigint
    WHEN 'USD' THEN 16000::bigint
    WHEN 'SGD' THEN 12000::bigint
    WHEN 'EUR' THEN 17500::bigint
    WHEN 'GBP' THEN 20500::bigint
    WHEN 'AUD' THEN 10500::bigint
    WHEN 'MYR' THEN 3600::bigint
    WHEN 'JPY' THEN 105::bigint
    WHEN 'PHP' THEN 280::bigint
    ELSE 1::bigint
  END`;
  const rawMaxSalaryAmountSql = sql`GREATEST(COALESCE(${jobs.salaryMax}, 0), COALESCE(${jobs.salaryMin}, 0))::bigint`;
  const rawMinSalaryAmountSql = sql`(CASE
    WHEN COALESCE(${jobs.salaryMin}, 0) > 0 AND COALESCE(${jobs.salaryMax}, 0) > 0
      THEN LEAST(${jobs.salaryMin}, ${jobs.salaryMax})::bigint
    WHEN COALESCE(${jobs.salaryMin}, 0) > 0
      THEN ${jobs.salaryMin}::bigint
    ELSE GREATEST(COALESCE(${jobs.salaryMax}, 0), 0)::bigint
  END)`;
  const salaryMaxRankExpr = sql<number>`CASE
    WHEN ${isValidSalarySql} THEN LEAST(2000000000000::bigint, ${rawMaxSalaryAmountSql} * ${salaryCurrencyMultiplierSql})
    ELSE 0::bigint
  END`;
  const salaryMinRankExpr = sql<number>`CASE
    WHEN ${isValidSalarySql} THEN LEAST(2000000000000::bigint, ${rawMinSalaryAmountSql} * ${salaryCurrencyMultiplierSql})
    ELSE 0::bigint
  END`;
  const hasSalaryTierExpr = sql<number>`CASE WHEN ${isValidSalarySql} THEN 0 ELSE 1 END`;
  const skillsCountExpr = sql<number>`COALESCE(cardinality(${jobs.requiredSkills}), 0)::int`;
  const completenessScoreExpr = sql<number>`(
    (CASE WHEN ${isValidSalarySql} THEN 3 ELSE 0 END)
    + (CASE
        WHEN COALESCE(cardinality(${jobs.requiredSkills}), 0) >= 2 THEN 2
        WHEN COALESCE(cardinality(${jobs.requiredSkills}), 0) = 1 THEN 1
        ELSE 0
      END)
    + (CASE WHEN NULLIF(btrim(COALESCE(${jobs.summaryShort}, '')), '') IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN NULLIF(btrim(COALESCE(${jobs.city}, '')), '') IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN ${jobs.postedAt} IS NOT NULL THEN 1 ELSE 0 END)
  )::int`;
  const titleKeyExpr = sql<string>`left(lower(btrim(${jobs.title})), 60)`;
  const companyKeyExpr = sql<string>`left(lower(btrim(${jobs.companyName})), 60)`;
  const hasCityTierExpr = sql<number>`CASE WHEN NULLIF(btrim(COALESCE(${jobs.city}, '')), '') IS NOT NULL THEN 0 ELSE 1 END`;
  const cityKeyExpr = sql<string>`left(lower(btrim(COALESCE(${jobs.city}, ''))), 60)`;
  const matchScoreOrderExpr = sql<number>`COALESCE(${jobMatchReviews.overallScore}, 0)`;
  const lastSeenAtExactExpr = sql<string>`to_char(${jobs.lastSeenAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

  if (decodedCursor) {
    switch (decodedCursor.sort) {
      case "featured_recent":
        conditions.push(
          sql`(${jobs.isFeatured}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.isFeatured}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "newest":
        conditions.push(
          sql`(${effectivePostedAtExpr}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.effectivePostedAt}::timestamptz, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "oldest":
        conditions.push(
          sql`(${effectivePostedAtExpr}, ${jobs.lastSeenAt}, ${jobs.id}) > (${decodedCursor.effectivePostedAt}::timestamptz, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "salary_desc":
        conditions.push(
          sql`(${salaryMaxRankExpr}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.salaryRank}::bigint, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "salary_asc":
        conditions.push(
          sql`(
            ${hasSalaryTierExpr} > ${decodedCursor.hasSalaryTier}
            OR (
              ${hasSalaryTierExpr} = ${decodedCursor.hasSalaryTier}
              AND (
                ${salaryMinRankExpr} > ${decodedCursor.salaryRank}::bigint
                OR (
                  ${salaryMinRankExpr} = ${decodedCursor.salaryRank}::bigint
                  AND (${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)
                )
              )
            )
          )`,
        );
        break;
      case "salary_disclosed_recent":
        conditions.push(
          sql`(
            ${hasSalaryTierExpr} > ${decodedCursor.hasSalaryTier}
            OR (
              ${hasSalaryTierExpr} = ${decodedCursor.hasSalaryTier}
              AND (${jobs.isFeatured}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.isFeatured}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)
            )
          )`,
        );
        break;
      case "match_desc":
        conditions.push(
          sql`(COALESCE(${jobMatchReviews.overallScore}, 0), ${jobs.id}) < (${decodedCursor.overallScore}, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "info_richest":
        conditions.push(
          sql`(${completenessScoreExpr}, ${jobs.isFeatured}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.completenessScore}, ${decodedCursor.isFeatured}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "skills_most":
        conditions.push(
          sql`(${skillsCountExpr}, ${jobs.isFeatured}, ${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.skillsCount}, ${decodedCursor.isFeatured}, ${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)`,
        );
        break;
      case "title_asc":
        conditions.push(
          sql`(
            ${titleKeyExpr} > ${decodedCursor.titleKey}
            OR (
              ${titleKeyExpr} = ${decodedCursor.titleKey}
              AND (${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)
            )
          )`,
        );
        break;
      case "company_asc":
        conditions.push(
          sql`(
            ${companyKeyExpr} > ${decodedCursor.companyKey}
            OR (
              ${companyKeyExpr} = ${decodedCursor.companyKey}
              AND (${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)
            )
          )`,
        );
        break;
      case "city_asc":
        conditions.push(
          sql`(
            ${hasCityTierExpr} > ${decodedCursor.hasCityTier}
            OR (
              ${hasCityTierExpr} = ${decodedCursor.hasCityTier}
              AND (
                ${cityKeyExpr} > ${decodedCursor.cityKey}
                OR (
                  ${cityKeyExpr} = ${decodedCursor.cityKey}
                  AND (${jobs.lastSeenAt}, ${jobs.id}) < (${decodedCursor.lastSeenAt}::timestamptz, ${decodedCursor.id}::uuid)
                )
              )
            )
          )`,
        );
        break;
    }
  }

  const orderByClauses = (() => {
    switch (effectiveSort) {
      case "newest":
        return [desc(effectivePostedAtExpr), desc(jobs.lastSeenAt), desc(jobs.id)];
      case "oldest":
        return [asc(effectivePostedAtExpr), asc(jobs.lastSeenAt), asc(jobs.id)];
      case "salary_desc":
        return [desc(salaryMaxRankExpr), desc(jobs.lastSeenAt), desc(jobs.id)];
      case "salary_asc":
        return [
          asc(hasSalaryTierExpr),
          asc(salaryMinRankExpr),
          desc(jobs.lastSeenAt),
          desc(jobs.id),
        ];
      case "salary_disclosed_recent":
        return [
          asc(hasSalaryTierExpr),
          desc(jobs.isFeatured),
          desc(jobs.lastSeenAt),
          desc(jobs.id),
        ];
      case "match_desc":
        return [desc(matchScoreOrderExpr), desc(jobs.id)];
      case "info_richest":
        return [
          desc(completenessScoreExpr),
          desc(jobs.isFeatured),
          desc(jobs.lastSeenAt),
          desc(jobs.id),
        ];
      case "skills_most":
        return [desc(skillsCountExpr), desc(jobs.isFeatured), desc(jobs.lastSeenAt), desc(jobs.id)];
      case "title_asc":
        return [asc(titleKeyExpr), desc(jobs.lastSeenAt), desc(jobs.id)];
      case "company_asc":
        return [asc(companyKeyExpr), desc(jobs.lastSeenAt), desc(jobs.id)];
      case "city_asc":
        return [asc(hasCityTierExpr), asc(cityKeyExpr), desc(jobs.lastSeenAt), desc(jobs.id)];
      case "featured_recent":
        return [desc(jobs.isFeatured), desc(jobs.lastSeenAt), desc(jobs.id)];
    }
  })();

  const extraSortSelectColumns: Record<string, SQL> = {};
  switch (effectiveSort) {
    case "newest":
    case "oldest":
      extraSortSelectColumns.sortEffectivePostedAtExact = effectivePostedAtExactExpr;
      break;
    case "salary_desc":
      extraSortSelectColumns.sortSalaryRank = salaryMaxRankExpr;
      break;
    case "salary_asc":
      extraSortSelectColumns.sortHasSalaryTier = hasSalaryTierExpr;
      extraSortSelectColumns.sortSalaryRank = salaryMinRankExpr;
      break;
    case "salary_disclosed_recent":
      extraSortSelectColumns.sortHasSalaryTier = hasSalaryTierExpr;
      break;
    case "info_richest":
      extraSortSelectColumns.sortCompletenessScore = completenessScoreExpr;
      break;
    case "skills_most":
      extraSortSelectColumns.sortSkillsCount = skillsCountExpr;
      break;
    case "title_asc":
    case "company_asc":
      extraSortSelectColumns.sortKey =
        effectiveSort === "title_asc" ? titleKeyExpr : companyKeyExpr;
      break;
    case "city_asc":
      extraSortSelectColumns.sortHasCityTier = hasCityTierExpr;
      extraSortSelectColumns.sortKey = cityKeyExpr;
      break;
    case "featured_recent":
    case "match_desc":
      break;
  }

  if (normalizedActiveCvId) {
    const cvJoinConditions = [
      eq(cvProfiles.id, normalizedActiveCvId),
      ...(normalizedActiveCvUserId !== null
        ? [eq(cvProfiles.userId, normalizedActiveCvUserId)]
        : []),
    ];

    const rows = await db
      .select({
        ...JOB_CARD_COLUMNS,
        lastSeenAtExact: lastSeenAtExactExpr,
        ...(extraSortSelectColumns as Record<never, never>),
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

    const lastRow = sliced[sliced.length - 1] as SelectedSortCursorMeta | undefined;
    const lastItem = items[items.length - 1];

    return {
      items,
      hasNextPage,
      nextCursor: buildNextJobsCursor(
        lastItem,
        lastRow?.lastSeenAtExact,
        hasNextPage,
        effectiveSort,
        undefined,
        lastRow,
      ),
    };
  }

  const rows = await db
    .select({
      ...JOB_CARD_COLUMNS,
      lastSeenAtExact: lastSeenAtExactExpr,
      ...(extraSortSelectColumns as Record<never, never>),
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

  const lastRow = sliced[sliced.length - 1] as SelectedSortCursorMeta | undefined;
  const lastItem = items[items.length - 1];

  return {
    items,
    hasNextPage,
    nextCursor: buildNextJobsCursor(
      lastItem,
      lastRow?.lastSeenAtExact,
      hasNextPage,
      effectiveSort,
      undefined,
      lastRow,
    ),
  };
}

interface SelectedSortCursorMeta {
  lastSeenAtExact?: string;
  sortEffectivePostedAtExact?: string;
  sortSalaryRank?: number | string | null;
  sortHasSalaryTier?: number | string | null;
  sortCompletenessScore?: number | string | null;
  sortSkillsCount?: number | string | null;
  sortKey?: string | null;
  sortHasCityTier?: number | string | null;
}

const SALARY_CURRENCY_IDR_MULTIPLIER: Readonly<Record<string, number>> = {
  IDR: 1,
  USD: 16000,
  SGD: 12000,
  EUR: 17500,
  GBP: 20500,
  AUD: 10500,
  MYR: 3600,
  JPY: 105,
  PHP: 280,
};

function computeFallbackSalaryStats(item: JobCardDto): {
  hasSalaryTier: 0 | 1;
  salaryMaxRank: number;
  salaryMinRank: number;
} {
  const upperCurrency = (item.salaryCurrency || "IDR").toUpperCase();
  const portalLower = item.sourcePortal.toLowerCase();
  const rawMin = item.salaryMin !== null && item.salaryMin > 0 ? item.salaryMin : 0;
  const rawMax = item.salaryMax !== null && item.salaryMax > 0 ? item.salaryMax : 0;
  const maxVal = Math.max(rawMin, rawMax);
  const minVal = rawMin > 0 && rawMax > 0 ? Math.min(rawMin, rawMax) : rawMin > 0 ? rawMin : rawMax;

  const isUntrustedKalibrrPhp = portalLower === "kalibrr" && upperCurrency === "PHP";
  const isImplausibleIdr = upperCurrency === "IDR" && maxVal < 100_000;

  if (maxVal <= 0 || isUntrustedKalibrrPhp || isImplausibleIdr) {
    return { hasSalaryTier: 1, salaryMaxRank: 0, salaryMinRank: 0 };
  }

  const multiplier = SALARY_CURRENCY_IDR_MULTIPLIER[upperCurrency] ?? 1;
  return {
    hasSalaryTier: 0,
    salaryMaxRank: Math.min(2_000_000_000_000, Math.trunc(maxVal * multiplier)),
    salaryMinRank: Math.min(2_000_000_000_000, Math.trunc(minVal * multiplier)),
  };
}

function buildNextJobsCursor(
  lastItem: JobCardDto | undefined,
  lastSeenAtExact: string | undefined,
  hasNextPage: boolean,
  sort: CatalogSortOption,
  diversityCursor?: { scopeTier: number; companyRank: number },
  sortMeta?: SelectedSortCursorMeta,
): string | null {
  if (!hasNextPage || !lastItem) {
    return null;
  }

  const cursorLastSeenAt =
    typeof lastSeenAtExact === "string" && lastSeenAtExact.length > 0
      ? lastSeenAtExact
      : lastItem.lastSeenAt.toISOString();

  switch (sort) {
    case "newest":
    case "oldest": {
      const effectivePostedAt =
        typeof sortMeta?.sortEffectivePostedAtExact === "string" &&
        sortMeta.sortEffectivePostedAtExact.length > 0
          ? sortMeta.sortEffectivePostedAtExact
          : (lastItem.postedAt ?? lastItem.lastSeenAt).toISOString();
      return encodeCursor(
        {
          sort,
          effectivePostedAt,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "salary_desc": {
      const sqlSalaryRank = coerceNullableNumber(sortMeta?.sortSalaryRank);
      const salaryRank =
        sqlSalaryRank !== null
          ? Math.max(0, Math.trunc(sqlSalaryRank))
          : computeFallbackSalaryStats(lastItem).salaryMaxRank;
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

    case "salary_asc": {
      const fallbackStats = computeFallbackSalaryStats(lastItem);
      const sqlTier = coerceNullableNumber(sortMeta?.sortHasSalaryTier);
      const hasSalaryTier =
        sqlTier !== null ? (sqlTier === 0 ? 0 : 1) : fallbackStats.hasSalaryTier;
      const sqlSalaryRank = coerceNullableNumber(sortMeta?.sortSalaryRank);
      const salaryRank =
        sqlSalaryRank !== null
          ? Math.max(0, Math.trunc(sqlSalaryRank))
          : fallbackStats.salaryMinRank;
      return encodeCursor(
        {
          sort: "salary_asc",
          hasSalaryTier,
          salaryRank,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "salary_disclosed_recent": {
      const sqlTier = coerceNullableNumber(sortMeta?.sortHasSalaryTier);
      const hasSalaryTier =
        sqlTier !== null
          ? sqlTier === 0
            ? 0
            : 1
          : computeFallbackSalaryStats(lastItem).hasSalaryTier;
      return encodeCursor(
        {
          sort: "salary_disclosed_recent",
          hasSalaryTier,
          isFeatured: lastItem.isFeatured,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "match_desc":
      return encodeCursor(
        {
          sort: "match_desc",
          overallScore: Math.max(0, Math.min(100, lastItem.matchSummary?.overallScore ?? 0)),
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );

    case "info_richest": {
      const sqlScore = coerceNullableNumber(sortMeta?.sortCompletenessScore);
      const fallbackScore =
        (computeFallbackSalaryStats(lastItem).hasSalaryTier === 0 ? 3 : 0) +
        (lastItem.requiredSkills.length >= 2 ? 2 : lastItem.requiredSkills.length === 1 ? 1 : 0) +
        (lastItem.summaryShort && lastItem.summaryShort.trim().length > 0 ? 1 : 0) +
        (lastItem.city && lastItem.city.trim().length > 0 ? 1 : 0) +
        (lastItem.postedAt !== null ? 1 : 0);
      const completenessScore =
        sqlScore !== null ? Math.max(0, Math.min(8, Math.trunc(sqlScore))) : fallbackScore;
      return encodeCursor(
        {
          sort: "info_richest",
          completenessScore,
          isFeatured: lastItem.isFeatured,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "skills_most": {
      const sqlSkillsCount = coerceNullableNumber(sortMeta?.sortSkillsCount);
      const skillsCount =
        sqlSkillsCount !== null
          ? Math.max(0, Math.trunc(sqlSkillsCount))
          : lastItem.requiredSkills.length;
      return encodeCursor(
        {
          sort: "skills_most",
          skillsCount,
          isFeatured: lastItem.isFeatured,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "title_asc": {
      const titleKey =
        typeof sortMeta?.sortKey === "string"
          ? sortMeta.sortKey.slice(0, 60)
          : lastItem.title.trim().toLowerCase().slice(0, 60);
      return encodeCursor(
        {
          sort: "title_asc",
          titleKey,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "company_asc": {
      const companyKey =
        typeof sortMeta?.sortKey === "string"
          ? sortMeta.sortKey.slice(0, 60)
          : lastItem.companyName.trim().toLowerCase().slice(0, 60);
      return encodeCursor(
        {
          sort: "company_asc",
          companyKey,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "city_asc": {
      const sqlHasCityTier = coerceNullableNumber(sortMeta?.sortHasCityTier);
      const trimmedCity = (lastItem.city ?? "").trim();
      const hasCityTier =
        sqlHasCityTier !== null ? (sqlHasCityTier === 0 ? 0 : 1) : trimmedCity.length > 0 ? 0 : 1;
      const cityKey =
        typeof sortMeta?.sortKey === "string"
          ? sortMeta.sortKey.slice(0, 60)
          : trimmedCity.toLowerCase().slice(0, 60);
      return encodeCursor(
        {
          sort: "city_asc",
          hasCityTier,
          cityKey,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
    }

    case "featured_recent":
      return encodeCursor(
        {
          sort: "featured_recent",
          ...(diversityCursor
            ? {
                scopeTier: diversityCursor.scopeTier,
                companyRank: diversityCursor.companyRank,
              }
            : {}),
          isFeatured: lastItem.isFeatured,
          lastSeenAt: cursorLastSeenAt,
          id: lastItem.id,
        },
        jobsKeysetCursorSchema,
      );
  }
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
  expIntern?: number;
  expFreshGrad?: number;
  expJunior?: number;
  expMid?: number;
  expSenior?: number;
  remote: number;
  hybrid: number;
  onsite: number;
  glints: number;
  karirhub: number;
  techinasia: number;
  kalibrr: number;
  dealls: number;
  foundit: number;
  pintarnya: number;
  kitalulus: number;
  jobstreet: number;
  withSalaryCount?: number;
  topCitiesJson: Array<{ city: string; count: number }> | string;
}

export async function getCatalogFacets(): Promise<CatalogFacetsDto> {
  const client = getPgClient("pooler");
  const rows = await client<RawFacetRow[]>`
    WITH base_active AS MATERIALIZED (
      SELECT
        category_cluster,
        employment_type,
        experience_level,
        work_mode,
        source_portal,
        source_portals,
        salary_min,
        salary_max,
        salary_currency,
        city
      FROM public.jobs
      WHERE status = 'active'
        AND (expires_at IS NULL OR expires_at > now())
    ),
    agg AS (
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
        count(*) FILTER (WHERE experience_level = 'intern')::int AS "expIntern",
        count(*) FILTER (WHERE experience_level = 'fresh_grad')::int AS "expFreshGrad",
        count(*) FILTER (WHERE experience_level = 'junior')::int AS "expJunior",
        count(*) FILTER (WHERE experience_level = 'mid')::int AS "expMid",
        count(*) FILTER (WHERE experience_level = 'senior')::int AS "expSenior",
        count(*) FILTER (WHERE work_mode = 'remote')::int AS "remote",
        count(*) FILTER (WHERE work_mode = 'hybrid')::int AS "hybrid",
        count(*) FILTER (WHERE work_mode = 'onsite')::int AS "onsite",
        count(*) FILTER (WHERE 'glints' = ANY(source_portals))::int AS "glints",
        count(*) FILTER (WHERE 'karirhub' = ANY(source_portals))::int AS "karirhub",
        count(*) FILTER (WHERE 'techinasia' = ANY(source_portals))::int AS "techinasia",
        count(*) FILTER (WHERE 'kalibrr' = ANY(source_portals))::int AS "kalibrr",
        count(*) FILTER (WHERE 'dealls' = ANY(source_portals))::int AS "dealls",
        count(*) FILTER (WHERE 'foundit' = ANY(source_portals))::int AS "foundit",
        count(*) FILTER (WHERE 'pintarnya' = ANY(source_portals))::int AS "pintarnya",
        count(*) FILTER (WHERE 'kitalulus' = ANY(source_portals))::int AS "kitalulus",
        count(*) FILTER (WHERE 'jobstreet' = ANY(source_portals))::int AS "jobstreet",
        count(*) FILTER (WHERE (salary_min IS NOT NULL OR salary_max IS NOT NULL) AND NOT (source_portal = 'kalibrr' AND upper(salary_currency) = 'PHP') AND NOT (upper(salary_currency) = 'IDR' AND COALESCE(salary_max, salary_min, 0) < 100000))::int AS "withSalaryCount"
      FROM base_active
    ),
    top_cities AS (
      SELECT COALESCE(
        jsonb_agg(jsonb_build_object('city', city, 'count', cnt) ORDER BY cnt DESC, city ASC),
        '[]'::jsonb
      ) AS cities
      FROM (
        SELECT city, count(*)::int AS cnt
        FROM base_active
        WHERE city IS NOT NULL
          AND length(trim(city)) > 0
          AND lower(trim(city)) NOT IN ('indonesia', 'usa', 'united states', 'worldwide', 'anywhere', 'anywhere in the world', 'global', 'remote', 'remote global', 'americas', 'latam', 'europe', 'asia', 'apac')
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
      experienceLevels: {
        intern: 0,
        fresh_grad: 0,
        junior: 0,
        mid: 0,
        senior: 0,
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
        foundit: 0,
        pintarnya: 0,
        kitalulus: 0,
        jobstreet: 0,
      },
      withSalaryCount: 0,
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
    experienceLevels: {
      intern: row.expIntern ?? 0,
      fresh_grad: row.expFreshGrad ?? 0,
      junior: row.expJunior ?? 0,
      mid: row.expMid ?? 0,
      senior: row.expSenior ?? 0,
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
      foundit: row.foundit,
      pintarnya: row.pintarnya,
      kitalulus: row.kitalulus,
      jobstreet: row.jobstreet,
    },
    withSalaryCount: row.withSalaryCount ?? 0,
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
  const activeCvId = isValidUuid(userCtx.activeCvId) ? userCtx.activeCvId.trim() : null;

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

  if (activeCvId) {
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
      .leftJoin(cvProfiles, and(eq(cvProfiles.id, activeCvId), eq(cvProfiles.userId, userId)))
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

export interface ListSimilarJobsInput {
  jobId: string;
  categoryCluster: CategoryCluster;
  companyName?: string | null;
  limit?: number;
}

export async function listSimilarJobs(input: ListSimilarJobsInput): Promise<JobCardDto[]> {
  if (!isValidUuid(input.jobId)) {
    return [];
  }

  const trimmedJobId = input.jobId.trim();
  const limit = Math.max(1, Math.min(6, Math.trunc(input.limit ?? 4)));
  const normalizedCompany = input.companyName?.trim().toLowerCase() ?? "";
  const candidateLimit = Math.min(60, Math.max(40, limit * 10));

  // Query recent/featured cluster candidates strictly via `idx_jobs_active_cluster_keyset`
  // and rank scope/company diversity in JS to avoid full-cluster regex table scans.
  const rawRows = await db
    .select(JOB_CARD_COLUMNS)
    .from(jobs)
    .where(
      and(
        eq(jobs.status, "active"),
        sql`(${jobs.expiresAt} IS NULL OR ${jobs.expiresAt} > now())`,
        eq(jobs.categoryCluster, input.categoryCluster),
        ne(jobs.id, trimmedJobId),
      ),
    )
    .orderBy(desc(jobs.isFeatured), desc(jobs.lastSeenAt), desc(jobs.id))
    .limit(candidateLimit);

  const rows = [...rawRows].sort((a, b) => {
    const scopeDiff = getCatalogScopeTier(a.title) - getCatalogScopeTier(b.title);
    if (scopeDiff !== 0) {
      return scopeDiff;
    }
    if (normalizedCompany) {
      const aSame = a.companyName.trim().toLowerCase() === normalizedCompany ? 1 : 0;
      const bSame = b.companyName.trim().toLowerCase() === normalizedCompany ? 1 : 0;
      if (aSame !== bSame) {
        return aSame - bSame;
      }
    }
    return 0;
  });

  const distinctPicks: typeof rows = [];
  const seenCompanies = new Set<string>();
  const fallbackPicks: typeof rows = [];

  for (const row of rows) {
    const companyKey = row.companyName.trim().toLowerCase();
    if (!seenCompanies.has(companyKey)) {
      seenCompanies.add(companyKey);
      distinctPicks.push(row);
      if (distinctPicks.length >= limit) {
        break;
      }
    } else {
      fallbackPicks.push(row);
    }
  }

  const selected =
    distinctPicks.length >= limit
      ? distinctPicks
      : [...distinctPicks, ...fallbackPicks].slice(0, limit);

  return selected.map((row) => ({
    ...pickBaseJobCardFields(row),
    matchSummary: null,
  }));
}

export interface SubmitJobClosureReportInput {
  jobId: string;
  reporterUserId?: string | null;
  reporterFingerprint: string;
  reason?: JobClosureReportReason;
  note?: string | null;
}

export interface SubmitJobClosureReportResult {
  jobFound: boolean;
  jobStatus: JobStatus | null;
  alreadyReported: boolean;
  reportCount: number;
  autoArchived: boolean;
}

export async function submitJobClosureReport(
  input: SubmitJobClosureReportInput,
): Promise<SubmitJobClosureReportResult> {
  if (!isValidUuid(input.jobId)) {
    return {
      jobFound: false,
      jobStatus: null,
      alreadyReported: false,
      reportCount: 0,
      autoArchived: false,
    };
  }

  const trimmedJobId = input.jobId.trim();
  const trimmedFingerprint = input.reporterFingerprint.trim();
  if (!trimmedFingerprint) {
    throw new Error("reporterFingerprint is required");
  }
  const reporterUserId =
    input.reporterUserId && isValidUuid(input.reporterUserId) ? input.reporterUserId.trim() : null;
  const reason: JobClosureReportReason = input.reason ?? "closed_on_portal";
  const normalizedNote = input.note?.trim().slice(0, 300) || null;

  return db.transaction(async (tx) => {
    const existingJobs = await tx
      .select({ id: jobs.id, status: jobs.status })
      .from(jobs)
      .where(eq(jobs.id, trimmedJobId))
      .limit(1);

    const jobRow = existingJobs[0];
    if (!jobRow) {
      return {
        jobFound: false,
        jobStatus: null,
        alreadyReported: false,
        reportCount: 0,
        autoArchived: false,
      };
    }

    const insertedRows = await tx
      .insert(jobClosureReports)
      .values({
        jobId: trimmedJobId,
        reporterUserId,
        reporterFingerprint: trimmedFingerprint,
        reason,
        note: normalizedNote,
      })
      .onConflictDoNothing({
        target: [jobClosureReports.jobId, jobClosureReports.reporterFingerprint],
      })
      .returning({ id: jobClosureReports.id });

    const countRows = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(jobClosureReports)
      .where(eq(jobClosureReports.jobId, trimmedJobId));

    const reportCount = Math.max(0, Math.trunc(Number(countRows[0]?.count ?? 0) || 0));
    const alreadyReported = insertedRows.length === 0;

    let jobStatus: JobStatus = jobRow.status;
    let autoArchived = false;

    if (jobStatus === "active" && reportCount >= JOB_CLOSURE_AUTO_ARCHIVE_THRESHOLD) {
      const archivedRows = await tx
        .update(jobs)
        .set({ status: "archived", updatedAt: new Date() })
        .where(and(eq(jobs.id, trimmedJobId), eq(jobs.status, "active")))
        .returning({ id: jobs.id });
      if (archivedRows.length > 0) {
        await tx
          .update(jobPortalListings)
          .set({ status: "archived", updatedAt: new Date() })
          .where(
            and(eq(jobPortalListings.jobId, trimmedJobId), eq(jobPortalListings.status, "active")),
          );
        jobStatus = "archived";
        autoArchived = true;
      }
    }

    return {
      jobFound: true,
      jobStatus,
      alreadyReported,
      reportCount,
      autoArchived,
    };
  });
}
