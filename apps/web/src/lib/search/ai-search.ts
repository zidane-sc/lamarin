import type { DetectedFilterChip, DetectedFilterChipKey, ParsedNlFilters } from "@lamarin/ai";
import type {
  AiQuotaStatus,
  CategoryCluster,
  EmploymentType,
  ExperienceLevel,
  HybridSearchFilters,
  HybridSearchItemDto,
  RelaxedFilterKey,
  WorkMode,
} from "@lamarin/db";
import { z } from "zod";
import {
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  EMPLOYMENT_TYPES,
  WORK_MODE_LABELS,
  WORK_MODES,
} from "@/lib/catalog/format";

export const EXPERIENCE_LEVELS = [
  "intern",
  "fresh_grad",
  "junior",
  "mid",
  "senior",
] as const satisfies readonly ExperienceLevel[];

const AI_CHIP_EMPLOYMENT_TYPE_LABELS: Readonly<Record<EmploymentType, string>> = {
  internship: "Magang",
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Kontrak",
  freelance: "Freelance",
};

const AI_CHIP_EXPERIENCE_LEVEL_LABELS: Readonly<Record<ExperienceLevel, string>> = {
  intern: "Mahasiswa / Magang",
  fresh_grad: "Fresh Graduate",
  junior: "Junior",
  mid: "Menengah",
  senior: "Senior",
};

function hasDisallowedControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const safeSearchText = (min: number, max: number, minMsg?: string, maxMsg?: string) =>
  z
    .string()
    .trim()
    .min(min, minMsg)
    .max(max, maxMsg)
    .refine((value) => !hasDisallowedControlChars(value), {
      message: "Teks pencarian mengandung karakter tidak valid.",
    });

export const aiSearchOverridesSchema = z
  .object({
    cluster: z.enum(CATEGORY_CLUSTERS).nullable().optional(),
    workMode: z.enum(WORK_MODES).nullable().optional(),
    workModes: z.array(z.enum(WORK_MODES)).max(3).optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES).nullable().optional(),
    employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).max(5).optional(),
    experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable().optional(),
    city: safeSearchText(1, 80).nullable().optional(),
    salaryMin: z.number().int().min(0).max(500_000_000).nullable().optional(),
    skills: z.array(safeSearchText(1, 50)).max(10).optional(),
  })
  .strict();

export const AI_SEARCH_INITIAL_LIMIT = 24;
export const AI_SEARCH_LOAD_MORE_STEP = 12;
export const AI_SEARCH_MAX_RESULTS = 60;

export const aiSearchRequestSchema = z
  .object({
    query: safeSearchText(
      3,
      300,
      "Masukkan minimal 3 karakter pencarian.",
      "Pencarian maksimal 300 karakter.",
    ),
    overrides: aiSearchOverridesSchema.optional(),
    limit: z.number().int().min(1).max(AI_SEARCH_MAX_RESULTS).optional(),
    offset: z
      .number()
      .int()
      .min(0)
      .max(AI_SEARCH_MAX_RESULTS - 1)
      .optional(),
  })
  .strict();

export type AiSearchOverrides = z.infer<typeof aiSearchOverridesSchema>;
export type AiSearchRequestBody = z.infer<typeof aiSearchRequestSchema>;

export type AiSearchResultItem = Omit<
  HybridSearchItemDto,
  "postedAt" | "expiresAt" | "lastSeenAt"
> & {
  postedAt: Date | string | null;
  expiresAt?: Date | string | null;
  lastSeenAt: Date | string;
};

export interface AiSearchResponseData {
  query: string;
  detectedFilters: HybridSearchFilters;
  detectedChips: DetectedFilterChip[];
  items: AiSearchResultItem[];
  totalAvailable?: number;
  hasMore?: boolean;
  offset?: number;
  limit?: number;
  relaxed: boolean;
  relaxedFilters: RelaxedFilterKey[];
  relaxationMessage: string | null;
  usedVectorSearch: boolean;
  degradedMode: boolean;
  degradedNotice: string | null;
  quota?: AiQuotaStatus;
  creditsCharged?: number;
  creditsRefunded?: number;
  creditBalance?: number;
  isFreeSessionAction?: boolean;
}

export interface AiSearchQuotaResponseData {
  quota?: AiQuotaStatus;
  creditBalance?: number;
  costPerQuery?: number;
}

export function deduplicateSkills(skills: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of skills) {
    const clean = raw.trim();
    if (!clean) {
      continue;
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(clean);
  }

  return result;
}

const SKILL_STRIP_ALIASES_BY_CANONICAL_LOWER: Readonly<Record<string, readonly string[]>> = {
  typescript: ["typescript", "ts"],
  javascript: ["javascript", "ecmascript", "es6", "js"],
  "react native": ["react native"],
  react: ["react", "reactjs", "react.js"],
  "next.js": ["next.js", "nextjs", "next js"],
  "node.js": ["node.js", "nodejs", "node js"],
  golang: ["golang", "go", "go fiber", "gofiber", "gin-gonic", "go-gin", "go/golang", "golang/go"],
  python: ["python", "python3"],
  java: ["java", "jdk", "j2ee"],
  "spring boot": ["spring boot", "springboot", "spring framework"],
  php: ["php", "php8"],
  laravel: ["laravel"],
  postgresql: ["postgresql", "postgres", "psql", "pgadmin", "pgvector", "pgsql", "pg"],
  mysql: ["mysql", "mariadb"],
  mongodb: ["mongodb", "mongo"],
  redis: ["redis"],
  docker: ["docker", "dockerfile", "containerization"],
  kubernetes: ["kubernetes", "k8s"],
  aws: ["aws", "amazon web services", "ec2", "s3", "lambda"],
  gcp: ["gcp", "google cloud", "google cloud platform"],
  "rest api": ["rest api", "restful api", "restful", "rest apis", "openapi", "swagger"],
  graphql: ["graphql", "apollo graphql"],
  git: ["git", "github", "gitlab", "bitbucket"],
  linux: ["linux", "ubuntu", "debian", "bash"],
  flutter: ["flutter", "dart"],
  kotlin: ["kotlin", "jetpack compose"],
  swift: ["swift", "swiftui", "ios sdk"],
  "qa testing": [
    "qa testing",
    "quality assurance",
    "software testing",
    "manual testing",
    "automation testing",
    "automated testing",
    "test automation",
    "qa automation",
    "qa",
  ],
  playwright: ["playwright"],
  "ci/cd": ["ci/cd", "cicd", "github actions", "gitlab ci", "jenkins"],
  "vue.js": ["vue", "vue.js", "vuejs", "nuxt", "nuxt.js", "nuxtjs"],
  angular: ["angular", "angularjs"],
  "tailwind css": ["tailwind", "tailwindcss", "tailwind css"],
  "express.js": ["express.js", "expressjs", "express js"],
  nestjs: ["nestjs", "nest.js"],
  fastapi: ["fastapi"],
  django: ["django"],
  terraform: ["terraform", "iac"],
  azure: ["azure", "microsoft azure"],
  cypress: ["cypress"],
  selenium: ["selenium"],
  microservices: ["microservices", "microservice"],
  "c#": ["c#", "csharp"],
  ".net": [".net", "dotnet", "asp.net"],
  sql: ["sql", "t-sql", "pl/sql", "sql server", "sqlite", "sql query"],
  bigquery: ["bigquery", "big query"],
  tableau: ["tableau"],
  "power bi": ["power bi", "powerbi"],
  looker: ["looker", "looker studio", "google data studio", "data studio"],
  r: ["r", "r studio", "rstudio", "r/python", "python/r"],
  pandas: ["pandas"],
  numpy: ["numpy"],
  "scikit-learn": ["scikit-learn", "sklearn"],
  "apache airflow": ["apache airflow", "airflow"],
  spark: ["apache spark", "pyspark", "spark"],
  excel: ["excel", "microsoft excel", "ms excel", "vlookup", "pivot table", "spreadsheet"],
  statistics: ["statistics", "statistik", "statistika", "statistical analysis", "a/b testing"],
  etl: ["etl", "elt", "data pipeline", "data warehousing", "data warehouse"],
  dbt: ["dbt", "data build tool"],
  "machine learning": ["machine learning", "deep learning", "tensorflow", "pytorch", "nlp"],
  "data analysis": ["data analysis", "analisis data", "data analytics"],
  figma: ["figma", "figjam"],
  "ui/ux": ["ui/ux", "ui ux", "uiux"],
  "adobe xd": ["adobe xd"],
  "user research": ["user research", "ux research", "riset pengguna", "user interview"],
  wireframing: ["wireframing", "wireframe", "wireframes"],
  prototyping: ["prototyping", "prototype", "interactive prototype"],
  "design system": ["design system", "design systems"],
  "usability testing": ["usability testing", "usability test"],
  "adobe illustrator": ["adobe illustrator", "illustrator"],
  photoshop: ["adobe photoshop", "photoshop"],
  canva: ["canva"],
  "motion design": [
    "motion design",
    "motion graphic",
    "motion graphics",
    "after effects",
    "premiere pro",
  ],
  seo: ["seo", "search engine optimization", "on-page seo", "off-page seo"],
  sem: ["sem", "search engine marketing"],
  "google ads": ["google ads", "adwords"],
  "meta ads": ["meta ads", "facebook ads", "instagram ads", "fb ads", "ig ads"],
  "google analytics": ["google analytics", "ga4", "google tag manager"],
  copywriting: ["copywriting", "copywriter", "ux writing"],
  "content writing": ["content writing", "penulis konten"],
  "content marketing": [
    "content marketing",
    "content strategy",
    "content creation",
    "content planning",
  ],
  "social media": [
    "social media",
    "social media management",
    "media sosial",
    "sosial media",
    "instagram",
    "tiktok",
  ],
  "tiktok ads": ["tiktok ads", "tiktok shop"],
  crm: ["crm", "salesforce", "customer retention"],
  "email marketing": ["email marketing", "mailchimp", "newsletter"],
  hubspot: ["hubspot"],
  "product management": [
    "product management",
    "product roadmap",
    "product strategy",
    "product lifecycle",
  ],
  agile: ["agile", "kanban"],
  scrum: ["scrum", "sprint planning"],
  jira: ["jira", "confluence"],
  notion: ["notion"],
  prd: ["prd", "product requirement document", "product requirements document"],
  okr: ["okr", "kpi tracking"],
  "supply chain": ["supply chain", "rantai pasok", "inventory management", "warehouse operations"],
  operations: ["operations", "operasional", "business operations", "process improvement"],
  "project management": ["project management", "manajemen proyek", "trello", "asana"],
  "vendor management": ["vendor management", "procurement", "purchasing"],
  sop: ["sop", "standard operating procedure"],
  "business development": ["business development", "bizdev", "busdev"],
  sales: ["sales", "b2b sales", "account executive", "penjualan"],
  accounting: [
    "accounting",
    "akuntansi",
    "general ledger",
    "journal entry",
    "financial reporting",
    "laporan keuangan",
    "jurnal.id",
  ],
  taxation: ["taxation", "perpajakan", "tax", "pajak", "pph", "ppn", "e-faktur", "efaktur"],
  "brevet a/b": ["brevet a/b", "brevet ab", "brevet a & b", "brevet a dan b", "brevet a"],
  sap: ["sap", "sap fico", "sap erp"],
  accurate: ["accurate", "accurate online", "accurate accounting"],
  "financial modeling": [
    "financial modeling",
    "financial modelling",
    "financial analysis",
    "analisis keuangan",
  ],
  audit: ["audit", "internal audit", "external audit", "auditing"],
  bookkeeping: ["bookkeeping", "pembukuan", "reconciliation", "rekonsiliasi"],
  payroll: ["payroll", "penggajian", "bpjs"],
  budgeting: ["budgeting", "anggaran", "forecasting", "cash flow"],
  "microsoft office": [
    "microsoft office",
    "ms office",
    "ms. office",
    "microsoft word",
    "powerpoint",
    "google workspace",
  ],
  hr: [
    "hr",
    "hrd",
    "hrga",
    "human resources",
    "human resource",
    "people ops",
    "talent acquisition",
    "rekrutmen",
    "recruitment",
  ],
};

const ROLE_DEFINING_SKILL_LOWERS: Readonly<Record<string, true>> = {
  "ui/ux": true,
  "data analysis": true,
  "product management": true,
  "project management": true,
  "content marketing": true,
  "content writing": true,
  "social media": true,
  copywriting: true,
  "user research": true,
  "motion design": true,
  "email marketing": true,
  "supply chain": true,
  "vendor management": true,
  operations: true,
  "business development": true,
  sales: true,
  accounting: true,
  taxation: true,
  audit: true,
  bookkeeping: true,
  payroll: true,
  budgeting: true,
  hr: true,
  "qa testing": true,
};

function stripRemovedSkillsFromRoleTerms(
  parsedRoleTerms: readonly string[],
  parsedSkills: readonly string[],
  effectiveSkills: readonly string[],
): string[] {
  if (parsedRoleTerms.length === 0) {
    return [];
  }

  const effectiveSkillLowers = new Set(effectiveSkills.map((skill) => skill.trim().toLowerCase()));
  const removedSkills = parsedSkills.filter((skill) => {
    const lower = skill.trim().toLowerCase();
    return (
      lower.length > 0 &&
      !effectiveSkillLowers.has(lower) &&
      !Object.hasOwn(ROLE_DEFINING_SKILL_LOWERS, lower)
    );
  });

  if (removedSkills.length === 0) {
    return [...parsedRoleTerms];
  }

  const activeSingleTokens = new Set<string>();
  const activePhrases = new Set<string>();
  for (const activeLower of effectiveSkillLowers) {
    const aliases = Object.hasOwn(SKILL_STRIP_ALIASES_BY_CANONICAL_LOWER, activeLower)
      ? (SKILL_STRIP_ALIASES_BY_CANONICAL_LOWER[activeLower] ?? [activeLower])
      : [activeLower];
    for (const alias of aliases) {
      const tokens = alias.split(/\s+/).filter((token) => token.length > 0);
      if (tokens.length === 1 && tokens[0]) {
        activeSingleTokens.add(tokens[0]);
      } else if (tokens.length > 1) {
        activePhrases.add(tokens.join(" "));
      }
    }
    if (!activeLower.includes(" ")) {
      activeSingleTokens.add(activeLower);
    }
  }

  const removedSingleTokens = new Set<string>();
  const removedPhraseTokenLists: string[][] = [];
  const seenPhraseKeys = new Set<string>();

  for (const removedSkill of removedSkills) {
    const removedLower = removedSkill.trim().toLowerCase();
    const removedAliases = Object.hasOwn(SKILL_STRIP_ALIASES_BY_CANONICAL_LOWER, removedLower)
      ? (SKILL_STRIP_ALIASES_BY_CANONICAL_LOWER[removedLower] ?? [])
      : [];
    const candidates = [removedLower, ...removedAliases];

    for (const candidate of candidates) {
      const tokens = candidate.split(/\s+/).filter((token) => token.length > 0);
      if (tokens.length === 1 && tokens[0]) {
        if (!activeSingleTokens.has(tokens[0])) {
          removedSingleTokens.add(tokens[0]);
        }
      } else if (tokens.length > 1) {
        const key = tokens.join(" ");
        if (!activePhrases.has(key) && !seenPhraseKeys.has(key)) {
          seenPhraseKeys.add(key);
          removedPhraseTokenLists.push(tokens);
        }
      }
    }
  }

  removedPhraseTokenLists.sort((a, b) => b.length - a.length);

  const lowerTerms = parsedRoleTerms.map((term) => term.trim().toLowerCase());
  const filtered: string[] = [];

  for (let i = 0; i < parsedRoleTerms.length; ) {
    let matchedPhraseLength = 0;
    for (const phraseTokens of removedPhraseTokenLists) {
      if (i + phraseTokens.length > lowerTerms.length) {
        continue;
      }
      let allMatch = true;
      for (let offset = 0; offset < phraseTokens.length; offset += 1) {
        if (lowerTerms[i + offset] !== phraseTokens[offset]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        matchedPhraseLength = phraseTokens.length;
        break;
      }
    }

    if (matchedPhraseLength > 0) {
      i += matchedPhraseLength;
      continue;
    }

    const currentTerm = parsedRoleTerms[i];
    const currentLower = lowerTerms[i];
    if (currentLower && removedSingleTokens.has(currentLower)) {
      i += 1;
      continue;
    }

    if (currentTerm) {
      filtered.push(currentTerm);
    }
    i += 1;
  }

  return filtered.length > 0 ? filtered : [...parsedRoleTerms];
}

function formatSalaryChipLabel(salaryMin: number): string {
  if (salaryMin >= 1_000_000) {
    const millions = salaryMin / 1_000_000;
    const formatted = Number.isInteger(millions)
      ? String(millions)
      : millions
          .toFixed(2)
          .replace(/\.?0+$/, "")
          .replace(".", ",");
    return `Min. Rp ${formatted} jt`;
  }
  if (salaryMin >= 1_000) {
    return `Min. Rp ${Math.round(salaryMin / 1_000)} rb`;
  }
  return `Min. Rp ${salaryMin}`;
}

function formatScalarChip(
  key: Exclude<DetectedFilterChipKey, "skill">,
  rawValue: string,
): DetectedFilterChip {
  switch (key) {
    case "cluster": {
      const label = CLUSTER_META[rawValue as CategoryCluster]?.label ?? rawValue;
      return { key, value: rawValue, label };
    }
    case "workMode": {
      const label = WORK_MODE_LABELS[rawValue as WorkMode] ?? rawValue;
      return { key, value: rawValue, label };
    }
    case "employmentType": {
      const label = AI_CHIP_EMPLOYMENT_TYPE_LABELS[rawValue as EmploymentType] ?? rawValue;
      return { key, value: rawValue, label };
    }
    case "experienceLevel": {
      const label = AI_CHIP_EXPERIENCE_LEVEL_LABELS[rawValue as ExperienceLevel] ?? rawValue;
      return { key, value: rawValue, label };
    }
    case "city": {
      return { key, value: rawValue, label: rawValue };
    }
    case "salaryMin": {
      const numeric = Number(rawValue);
      return {
        key,
        value: rawValue,
        label: Number.isFinite(numeric) ? formatSalaryChipLabel(numeric) : rawValue,
      };
    }
  }
}

export function mergeNlFiltersWithOverrides(
  parsed: ParsedNlFilters,
  overrides?: AiSearchOverrides,
): { filters: HybridSearchFilters; detectedChips: DetectedFilterChip[]; roleTerms: string[] } {
  const effectiveCluster = overrides?.cluster !== undefined ? overrides.cluster : parsed.cluster;

  const parsedWorkModes: WorkMode[] =
    parsed.workModes && parsed.workModes.length > 0
      ? [...parsed.workModes]
      : parsed.workMode
        ? [parsed.workMode]
        : [];
  const rawWorkModes: readonly WorkMode[] =
    overrides?.workModes !== undefined
      ? overrides.workModes
      : overrides?.workMode !== undefined
        ? overrides.workMode
          ? [overrides.workMode]
          : []
        : parsedWorkModes;
  const effectiveWorkModes: WorkMode[] = [];
  for (const mode of rawWorkModes) {
    if (!effectiveWorkModes.includes(mode)) {
      effectiveWorkModes.push(mode);
    }
  }
  const effectiveWorkMode: WorkMode | null =
    effectiveWorkModes.length === 1 ? (effectiveWorkModes[0] ?? null) : null;

  const parsedEmploymentTypes: EmploymentType[] =
    parsed.employmentTypes && parsed.employmentTypes.length > 0
      ? [...parsed.employmentTypes]
      : parsed.employmentType
        ? [parsed.employmentType]
        : [];
  const rawEmploymentTypes: readonly EmploymentType[] =
    overrides?.employmentTypes !== undefined
      ? overrides.employmentTypes
      : overrides?.employmentType !== undefined
        ? overrides.employmentType
          ? [overrides.employmentType]
          : []
        : parsedEmploymentTypes;
  const effectiveEmploymentTypes: EmploymentType[] = [];
  for (const empType of rawEmploymentTypes) {
    if (!effectiveEmploymentTypes.includes(empType)) {
      effectiveEmploymentTypes.push(empType);
    }
  }
  const effectiveEmploymentType: EmploymentType | null =
    effectiveEmploymentTypes.length === 1 ? (effectiveEmploymentTypes[0] ?? null) : null;

  const effectiveExperienceLevel =
    overrides?.experienceLevel !== undefined ? overrides.experienceLevel : parsed.experienceLevel;

  const rawCity = overrides?.city !== undefined ? overrides.city : parsed.city;
  const effectiveCity = rawCity && rawCity.trim().length > 0 ? rawCity.trim() : null;

  const rawSalaryMin = overrides?.salaryMin !== undefined ? overrides.salaryMin : parsed.salaryMin;
  const effectiveSalaryMin =
    typeof rawSalaryMin === "number" && Number.isFinite(rawSalaryMin) && rawSalaryMin > 0
      ? Math.trunc(rawSalaryMin)
      : null;

  const effectiveSkills = deduplicateSkills(
    overrides?.skills !== undefined ? overrides.skills : parsed.skills,
  );

  const effectiveRoleTerms =
    overrides?.skills !== undefined
      ? stripRemovedSkillsFromRoleTerms(parsed.roleTerms, parsed.skills, effectiveSkills)
      : [...parsed.roleTerms];

  const filters: HybridSearchFilters = {
    cluster: effectiveCluster,
    workMode: effectiveWorkMode,
    ...(effectiveWorkModes.length > 1 ? { workModes: effectiveWorkModes } : {}),
    employmentType: effectiveEmploymentType,
    ...(effectiveEmploymentTypes.length > 1 ? { employmentTypes: effectiveEmploymentTypes } : {}),
    experienceLevel: effectiveExperienceLevel,
    city: effectiveCity,
    salaryMin: effectiveSalaryMin,
    skills: effectiveSkills,
  };

  if (!overrides) {
    return {
      filters,
      detectedChips: [...parsed.detectedChips],
      roleTerms: effectiveRoleTerms,
    };
  }

  const scalarValues: Record<
    Exclude<DetectedFilterChipKey, "skill" | "workMode" | "employmentType">,
    string | null
  > = {
    cluster: effectiveCluster,
    experienceLevel: effectiveExperienceLevel,
    city: effectiveCity,
    salaryMin: effectiveSalaryMin !== null ? String(effectiveSalaryMin) : null,
  };

  const effectiveWorkModeSet = new Set<string>(effectiveWorkModes);
  const effectiveEmploymentTypeSet = new Set<string>(effectiveEmploymentTypes);
  const skillByLower = new Map<string, string>();
  for (const skill of effectiveSkills) {
    skillByLower.set(skill.toLowerCase(), skill);
  }

  const emittedScalars = new Set<Exclude<DetectedFilterChipKey, "skill">>();
  const emittedWorkModes = new Set<string>();
  const emittedEmploymentTypes = new Set<string>();
  const emittedSkills = new Set<string>();
  const rebuiltChips: DetectedFilterChip[] = [];

  for (const chip of parsed.detectedChips) {
    if (chip.key === "skill") {
      const normalized = chip.value.trim().toLowerCase();
      if (skillByLower.has(normalized) && !emittedSkills.has(normalized)) {
        emittedSkills.add(normalized);
        rebuiltChips.push(chip);
      }
      continue;
    }

    if (chip.key === "workMode") {
      if (effectiveWorkModeSet.has(chip.value) && !emittedWorkModes.has(chip.value)) {
        emittedWorkModes.add(chip.value);
        emittedScalars.add("workMode");
        rebuiltChips.push(chip);
      }
      continue;
    }

    if (chip.key === "employmentType") {
      if (effectiveEmploymentTypeSet.has(chip.value) && !emittedEmploymentTypes.has(chip.value)) {
        emittedEmploymentTypes.add(chip.value);
        emittedScalars.add("employmentType");
        rebuiltChips.push(chip);
      }
      continue;
    }

    const expected = scalarValues[chip.key];
    if (expected === null || emittedScalars.has(chip.key)) {
      continue;
    }

    const matches =
      chip.key === "city"
        ? chip.value.trim().toLowerCase() === expected.toLowerCase()
        : chip.value === expected;

    if (matches) {
      emittedScalars.add(chip.key);
      rebuiltChips.push(chip);
    }
  }

  const hasEmploymentOverride =
    overrides.employmentTypes !== undefined ||
    (overrides.employmentType !== undefined && overrides.employmentType !== null);
  if (hasEmploymentOverride) {
    for (const empType of effectiveEmploymentTypes) {
      if (!emittedEmploymentTypes.has(empType)) {
        emittedEmploymentTypes.add(empType);
        rebuiltChips.push(formatScalarChip("employmentType", empType));
      }
    }
  }

  const scalarOrder: readonly Exclude<
    DetectedFilterChipKey,
    "skill" | "workMode" | "employmentType"
  >[] = ["cluster", "experienceLevel", "city", "salaryMin"];

  const overrideProvidedByKey: Record<
    Exclude<DetectedFilterChipKey, "skill" | "workMode" | "employmentType">,
    boolean
  > = {
    cluster: overrides.cluster !== undefined && overrides.cluster !== null,
    experienceLevel: overrides.experienceLevel !== undefined && overrides.experienceLevel !== null,
    city: overrides.city !== undefined && effectiveCity !== null,
    salaryMin: overrides.salaryMin !== undefined && effectiveSalaryMin !== null,
  };

  for (const key of scalarOrder) {
    const val = scalarValues[key];
    if (val !== null && !emittedScalars.has(key) && overrideProvidedByKey[key]) {
      emittedScalars.add(key);
      rebuiltChips.push(formatScalarChip(key, val));
    }
  }

  const hasWorkModeOverride =
    overrides.workModes !== undefined ||
    (overrides.workMode !== undefined && overrides.workMode !== null);
  if (hasWorkModeOverride) {
    for (const mode of effectiveWorkModes) {
      if (!emittedWorkModes.has(mode)) {
        emittedWorkModes.add(mode);
        rebuiltChips.push(formatScalarChip("workMode", mode));
      }
    }
  }

  for (const skill of effectiveSkills) {
    const normalized = skill.toLowerCase();
    if (!emittedSkills.has(normalized)) {
      emittedSkills.add(normalized);
      rebuiltChips.push({
        key: "skill",
        value: skill,
        label: skill,
      });
    }
  }

  return {
    filters,
    detectedChips: rebuiltChips,
    roleTerms: effectiveRoleTerms,
  };
}

export function buildOverridesAfterChipRemoval(
  currentFilters: HybridSearchFilters,
  currentOverrides: AiSearchOverrides | undefined,
  chipToRemove: DetectedFilterChip,
): AiSearchOverrides {
  const base: AiSearchOverrides = currentOverrides ? { ...currentOverrides } : {};

  if (chipToRemove.key === "skill") {
    const targetLower = chipToRemove.value.trim().toLowerCase();
    const remainingSkills = (currentFilters.skills ?? []).filter(
      (skill: string) => skill.trim().toLowerCase() !== targetLower,
    );
    return {
      ...base,
      skills: remainingSkills,
    };
  }

  if (chipToRemove.key === "workMode") {
    const currentModes =
      currentFilters.workModes && currentFilters.workModes.length > 0
        ? currentFilters.workModes
        : currentFilters.workMode
          ? [currentFilters.workMode]
          : [];
    const remainingModes = currentModes.filter((mode) => mode !== chipToRemove.value);
    if (currentModes.length > 1 || currentOverrides?.workModes !== undefined) {
      return {
        ...base,
        workMode: remainingModes.length === 1 ? (remainingModes[0] ?? null) : null,
        workModes: remainingModes,
      };
    }
    return {
      ...base,
      workMode: null,
    };
  }

  if (chipToRemove.key === "employmentType") {
    const currentTypes =
      currentFilters.employmentTypes && currentFilters.employmentTypes.length > 0
        ? currentFilters.employmentTypes
        : currentFilters.employmentType
          ? [currentFilters.employmentType]
          : [];
    const remainingTypes = currentTypes.filter((type) => type !== chipToRemove.value);
    if (currentTypes.length > 1 || currentOverrides?.employmentTypes !== undefined) {
      return {
        ...base,
        employmentType: remainingTypes.length === 1 ? (remainingTypes[0] ?? null) : null,
        employmentTypes: remainingTypes,
      };
    }
    return {
      ...base,
      employmentType: null,
    };
  }

  return {
    ...base,
    [chipToRemove.key]: null,
  };
}

export function buildClearAllFiltersOverrides(): AiSearchOverrides {
  return {
    cluster: null,
    workMode: null,
    workModes: [],
    employmentType: null,
    employmentTypes: [],
    experienceLevel: null,
    city: null,
    salaryMin: null,
    skills: [],
  };
}
