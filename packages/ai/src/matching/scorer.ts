import type { CategoryCluster, EmploymentType, ExperienceLevel, WorkMode } from "@lamarin/db";

export type JobMatchLabel = "Sangat Cocok" | "Cocok" | "Cukup Cocok" | "Kurang Cocok";

export interface ComputeJobMatchInput {
  vectorDistance?: number | null;
  vectorSimilarity?: number | null;
  cvSkills: readonly string[];
  jobRequiredSkills: readonly string[];
  jobPreferredSkills?: readonly string[];
  cvCluster?: CategoryCluster | null;
  cvClusters?: readonly CategoryCluster[];
  jobCluster?: CategoryCluster;
  cvCity?: string | null;
  jobCity?: string | null;
  jobWorkMode?: WorkMode;
  cvPreferredWorkMode?: WorkMode | null;
  cvYearsOfExperience?: number | null;
  jobExperienceLevel?: ExperienceLevel;
  cvPreferredRoles?: readonly string[];
  cvPreferredEmploymentTypes?: readonly EmploymentType[];
  cvPreferredExperienceLevels?: readonly ExperienceLevel[];
  jobTitle?: string | null;
  jobEmploymentType?: EmploymentType;
}

export interface ComputedJobMatch {
  overallScore: number;
  vectorScore: number;
  skillScore: number;
  fitScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  matchLabel: JobMatchLabel;
}

const SKILL_ALIASES: Readonly<Record<string, string>> = {
  go: "golang",
  golang: "golang",
  postgres: "postgresql",
  postgresql: "postgresql",
  psql: "postgresql",
  js: "javascript",
  javascript: "javascript",
  ecmascript: "javascript",
  ts: "typescript",
  typescript: "typescript",
  nextjs: "nextjs",
  "next.js": "nextjs",
  "next js": "nextjs",
  nodejs: "nodejs",
  "node.js": "nodejs",
  "node js": "nodejs",
  node: "nodejs",
  reactjs: "react",
  "react.js": "react",
  "react js": "react",
  react: "react",
  vuejs: "vue",
  "vue.js": "vue",
  "vue js": "vue",
  vue: "vue",
  uiux: "uiux",
  "ui/ux": "uiux",
  "ui ux": "uiux",
  "ui-ux": "uiux",
  "ui/ux design": "uiux",
  "ui ux design": "uiux",
  tailwind: "tailwindcss",
  tailwindcss: "tailwindcss",
  "tailwind css": "tailwindcss",
  k8s: "kubernetes",
  kubernetes: "kubernetes",
  py: "python",
  python: "python",
  "c#": "csharp",
  csharp: "csharp",
  "c++": "cpp",
  cpp: "cpp",
  "ms excel": "excel",
  "microsoft excel": "excel",
  excel: "excel",
  powerbi: "powerbi",
  "power bi": "powerbi",
  gcp: "gcp",
  "google cloud": "gcp",
  "google cloud platform": "gcp",
  aws: "aws",
  "amazon web services": "aws",
  "rest api": "restapi",
  "restful api": "restapi",
  rest: "restapi",
  graphql: "graphql",
  "graph ql": "graphql",
  mysql: "mysql",
  mongo: "mongodb",
  mongodb: "mongodb",
  scrum: "scrum",
  "agile/scrum": "scrum",
  pm: "productmanagement",
  "product management": "productmanagement",
  "product manager": "productmanagement",
  akuntansi: "accounting",
  accounting: "accounting",
  perpajakan: "taxation",
  pajak: "taxation",
  tax: "taxation",
  taxation: "taxation",
  statistika: "statistics",
  statistik: "statistics",
  statistics: "statistics",
  "media sosial": "socialmedia",
  mediasosial: "socialmedia",
  "social media": "socialmedia",
  socialmedia: "socialmedia",
  "manajemen proyek": "projectmanagement",
  manajemenproyek: "projectmanagement",
  "project management": "projectmanagement",
  projectmanagement: "projectmanagement",
  "rantai pasok": "supplychain",
  rantaipasok: "supplychain",
  "supply chain": "supplychain",
  supplychain: "supplychain",
  operasional: "operations",
  operations: "operations",
  administrasi: "administration",
  administration: "administration",
};

const RELATED_CLUSTERS: Readonly<Record<CategoryCluster, readonly CategoryCluster[]>> = {
  "software-it": ["data-analytics", "product-ops", "uiux-design"],
  "data-analytics": ["software-it", "finance-admin", "product-ops"],
  "uiux-design": ["product-ops", "digital-marketing", "software-it"],
  "digital-marketing": ["product-ops", "uiux-design", "data-analytics"],
  "product-ops": ["software-it", "uiux-design", "data-analytics", "digital-marketing"],
  "finance-admin": ["data-analytics", "product-ops"],
};

const CITY_REGION_BY_NAME: Readonly<Record<string, string>> = {
  jakarta: "jabodetabek",
  "jakarta selatan": "jabodetabek",
  "jakarta pusat": "jabodetabek",
  "jakarta barat": "jabodetabek",
  "jakarta timur": "jabodetabek",
  "jakarta utara": "jabodetabek",
  bogor: "jabodetabek",
  depok: "jabodetabek",
  tangerang: "jabodetabek",
  "tangerang selatan": "jabodetabek",
  bekasi: "jabodetabek",
  jabodetabek: "jabodetabek",
  bandung: "bandung-raya",
  "bandung barat": "bandung-raya",
  cimahi: "bandung-raya",
  sumedang: "bandung-raya",
  surabaya: "surabaya-raya",
  sidoarjo: "surabaya-raya",
  gresik: "surabaya-raya",
  yogyakarta: "jogja-raya",
  jogja: "jogja-raya",
  sleman: "jogja-raya",
  bantul: "jogja-raya",
};

const MAX_MATCHED_SKILLS = 15;
const MAX_MISSING_SKILLS = 10;

export function normalizeSkillToken(skill: string): string {
  const lowered = skill.trim().toLowerCase().replace(/\s+/g, " ");
  if (!lowered) {
    return "";
  }

  if (Object.hasOwn(SKILL_ALIASES, lowered)) {
    return SKILL_ALIASES[lowered] ?? lowered;
  }

  const punctuationCollapsed = lowered
    .replace(/[._\-/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (Object.hasOwn(SKILL_ALIASES, punctuationCollapsed)) {
    return SKILL_ALIASES[punctuationCollapsed] ?? punctuationCollapsed;
  }

  const tight = punctuationCollapsed.replace(/\s+/g, "");
  return Object.hasOwn(SKILL_ALIASES, tight) ? (SKILL_ALIASES[tight] ?? tight) : tight;
}

function dedupeSkillEntries(skills: readonly string[]): Array<{ raw: string; key: string }> {
  const seen = new Set<string>();
  const result: Array<{ raw: string; key: string }> = [];

  for (const skill of skills) {
    const raw = skill.trim();
    const key = normalizeSkillToken(raw);
    if (!raw || !key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({ raw, key });
  }

  return result;
}

export function calibrateVectorSimilarity(similarity: number): number {
  if (!Number.isFinite(similarity)) {
    return 0;
  }
  const sim = Math.max(0, Math.min(1, similarity));

  const anchors: ReadonlyArray<readonly [number, number]> = [
    [0.0, 0],
    [0.4, 25],
    [0.65, 70],
    [0.8, 90],
    [0.9, 98],
    [1.0, 100],
  ];

  for (let i = 1; i < anchors.length; i++) {
    const prev = anchors[i - 1];
    const curr = anchors[i];
    if (!prev || !curr) {
      continue;
    }
    const [x0, y0] = prev;
    const [x1, y1] = curr;
    if (sim <= x1) {
      const ratio = (sim - x0) / (x1 - x0);
      return Math.round(y0 + ratio * (y1 - y0));
    }
  }

  return 100;
}

function normalizeCityName(city: string | null | undefined): string {
  if (!city) {
    return "";
  }
  const cleaned = city
    .trim()
    .toLowerCase()
    .replace(/^(?:kota|kabupaten|kab\.?)\s+/i, "")
    .replace(/\s+/g, " ");
  if (cleaned === "jogja" || cleaned === "d.i. yogyakarta" || cleaned === "diy") {
    return "yogyakarta";
  }
  return cleaned;
}

function resolveRegion(normalizedCity: string): string {
  if (!normalizedCity) {
    return "";
  }
  if (Object.hasOwn(CITY_REGION_BY_NAME, normalizedCity)) {
    return CITY_REGION_BY_NAME[normalizedCity] ?? normalizedCity;
  }
  if (normalizedCity.includes("jakarta")) {
    return "jabodetabek";
  }
  return normalizedCity;
}

function computeClusterPoints(
  cvClusters: readonly CategoryCluster[],
  jobCluster?: CategoryCluster,
): number {
  if (!jobCluster || cvClusters.length === 0) {
    return 28;
  }

  if (cvClusters.includes(jobCluster)) {
    return 45;
  }

  const related = Object.hasOwn(RELATED_CLUSTERS, jobCluster)
    ? (RELATED_CLUSTERS[jobCluster] ?? [])
    : [];
  for (const cluster of cvClusters) {
    if (related.includes(cluster)) {
      return 28;
    }
  }

  return 12;
}

function computeLocationAndWorkModePoints(
  cvCity: string | null | undefined,
  jobCity: string | null | undefined,
  jobWorkMode: WorkMode | undefined,
  cvPreferredWorkMode: WorkMode | null | undefined,
): number {
  if (jobWorkMode === "remote") {
    return 30;
  }

  const normCv = normalizeCityName(cvCity);
  const normJob = normalizeCityName(jobCity);

  if (!normCv || !normJob) {
    if (cvPreferredWorkMode && jobWorkMode && cvPreferredWorkMode === jobWorkMode) {
      return 26;
    }
    return jobWorkMode === "hybrid" ? 22 : 18;
  }

  if (
    normCv === normJob ||
    (normCv.startsWith("jakarta") && normJob === "jakarta") ||
    (normJob.startsWith("jakarta") && normCv === "jakarta")
  ) {
    return 30;
  }

  const cvRegion = resolveRegion(normCv);
  const jobRegion = resolveRegion(normJob);

  if (cvRegion && jobRegion && cvRegion === jobRegion) {
    return jobWorkMode === "hybrid" ? 25 : 22;
  }

  return jobWorkMode === "hybrid" ? 16 : 10;
}

const ROLE_MODIFIER_STOPWORDS: Readonly<Record<string, true>> = {
  dan: true,
  di: true,
  untuk: true,
  the: true,
  and: true,
  or: true,
  in: true,
  for: true,
  of: true,
  intern: true,
  internship: true,
  magang: true,
  junior: true,
  jr: true,
  senior: true,
  sr: true,
  mid: true,
  fresh: true,
  graduate: true,
  grad: true,
  staff: true,
  officer: true,
  associate: true,
  specialist: true,
};

const SHORT_ROLE_ACRONYMS: Readonly<Record<string, true>> = {
  qa: true,
  hr: true,
  bi: true,
  ml: true,
  ai: true,
  go: true,
  it: true,
  pr: true,
  ui: true,
  ux: true,
};

function normalizeRolePhrase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b(?:ui\s*[/\-&]?\s*ux|ux\s*[/\-&]?\s*ui)\b/g, "uiux")
    .replace(/\bfull[\s-]+stack\b/g, "fullstack")
    .replace(/\bfront[\s-]+end\b/g, "frontend")
    .replace(/\bback[\s-]+end\b/g, "backend")
    .replace(/\bquality\s+assurance\b/g, "qa")
    .replace(/\bbusiness\s+intelligence\b/g, "bi")
    .replace(/\bhuman\s+resources?\b/g, "hr")
    .replace(/\bfe\b/g, "frontend")
    .replace(/\bbe\b/g, "backend")
    .replace(/\b(?:developer|dev|programmer)\b/g, "engineer")
    .replace(/\bdesainer\b/g, "designer")
    .replace(/\b(?:android|ios|flutter|react\s+native)\b/g, "mobile")
    .replace(/\bakuntan(?:si)?\b/g, "accounting")
    .replace(/\bperpajakan\b/g, "tax")
    .replace(/\bpajak\b/g, "tax")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractCoreRoleTokens(normalizedPhrase: string): string[] {
  const allTokens = normalizedPhrase.split(" ").filter((token) => token.length > 0);
  const coreTokens = allTokens.filter(
    (token) =>
      !Object.hasOwn(ROLE_MODIFIER_STOPWORDS, token) &&
      (token.length >= 3 || Object.hasOwn(SHORT_ROLE_ACRONYMS, token)),
  );
  if (coreTokens.length > 0) {
    return coreTokens;
  }
  return allTokens.filter((token) => token.length >= 2);
}

function computeRoleTitleAdjustment(
  cvPreferredRoles: readonly string[] | undefined,
  jobTitle: string | null | undefined,
): number {
  if (!cvPreferredRoles || cvPreferredRoles.length === 0 || !jobTitle) {
    return 0;
  }

  const normalizedTitle = normalizeRolePhrase(jobTitle);
  if (!normalizedTitle) {
    return 0;
  }

  const titleTokenSet = new Set(normalizedTitle.split(" ").filter((token) => token.length > 0));
  let hasNonEmptyRole = false;
  let bestScore = -8;

  for (const rawRole of cvPreferredRoles) {
    const normalizedRole = normalizeRolePhrase(rawRole);
    if (!normalizedRole) {
      continue;
    }
    hasNonEmptyRole = true;

    const coreTokens = extractCoreRoleTokens(normalizedRole);
    if (
      normalizedTitle.includes(normalizedRole) ||
      (coreTokens.length > 0 && coreTokens.every((token) => titleTokenSet.has(token)))
    ) {
      return 8;
    }

    if (coreTokens.some((token) => titleTokenSet.has(token))) {
      bestScore = Math.max(bestScore, 4);
    }
  }

  return hasNonEmptyRole ? bestScore : 0;
}

function computeEmploymentTypeAdjustment(
  cvPreferredEmploymentTypes: readonly EmploymentType[] | undefined,
  jobEmploymentType: EmploymentType | undefined,
): number {
  if (
    !cvPreferredEmploymentTypes ||
    cvPreferredEmploymentTypes.length === 0 ||
    jobEmploymentType === undefined
  ) {
    return 0;
  }

  return cvPreferredEmploymentTypes.includes(jobEmploymentType) ? 4 : -20;
}

function computeExperiencePoints(
  cvYearsOfExperience: number | null | undefined,
  jobExperienceLevel: ExperienceLevel | undefined,
  cvPreferredExperienceLevels?: readonly ExperienceLevel[],
  jobEmploymentType?: EmploymentType,
  cvPreferredEmploymentTypes?: readonly EmploymentType[],
): number {
  const hasPreferredLevels = Boolean(
    cvPreferredExperienceLevels && cvPreferredExperienceLevels.length > 0,
  );

  let yoePoints = 18;
  if (
    jobExperienceLevel !== undefined &&
    cvYearsOfExperience !== null &&
    cvYearsOfExperience !== undefined &&
    Number.isFinite(cvYearsOfExperience)
  ) {
    const yoe = Math.max(0, cvYearsOfExperience);
    switch (jobExperienceLevel) {
      case "intern":
        yoePoints = yoe <= 1 ? 25 : yoe <= 2 ? 18 : 10;
        break;
      case "fresh_grad":
        yoePoints = yoe <= 1.5 ? 25 : yoe <= 3 ? 18 : 10;
        break;
      case "junior":
        yoePoints = yoe <= 3 ? 25 : yoe <= 5 ? 16 : 10;
        break;
      case "mid":
        yoePoints = yoe >= 1 && yoe <= 5 ? 25 : yoe >= 0.5 && yoe < 1 ? 17 : yoe > 5 ? 20 : 12;
        break;
      case "senior":
        yoePoints = yoe >= 4 ? 25 : yoe >= 1.5 ? 14 : 2;
        break;
    }
  }

  if (!hasPreferredLevels || jobExperienceLevel === undefined || !cvPreferredExperienceLevels) {
    return yoePoints;
  }

  const matchedInternshipViaEmploymentType =
    jobExperienceLevel === "intern" &&
    (jobEmploymentType === undefined || jobEmploymentType === "internship") &&
    Boolean(cvPreferredEmploymentTypes?.includes("internship"));

  if (
    cvPreferredExperienceLevels.includes(jobExperienceLevel) ||
    matchedInternshipViaEmploymentType
  ) {
    return 25;
  }

  return Math.max(2, yoePoints - 14);
}

export function deriveMatchLabel(overallScore: number): JobMatchLabel {
  if (overallScore >= 80) {
    return "Sangat Cocok";
  }
  if (overallScore >= 65) {
    return "Cocok";
  }
  if (overallScore >= 45) {
    return "Cukup Cocok";
  }
  return "Kurang Cocok";
}

export function computeJobMatchScore(input: ComputeJobMatchInput): ComputedJobMatch {
  const cvSkillEntries = dedupeSkillEntries(input.cvSkills);
  const cvSkillKeys = new Set(cvSkillEntries.map((entry) => entry.key));

  const requiredEntries = dedupeSkillEntries(input.jobRequiredSkills);
  const preferredEntries = dedupeSkillEntries(input.jobPreferredSkills ?? []).filter(
    (pref) => !requiredEntries.some((req) => req.key === pref.key),
  );

  const matchedSkills: string[] = [];
  const matchedKeys = new Set<string>();
  const missingSkills: string[] = [];

  for (const req of requiredEntries) {
    if (cvSkillKeys.has(req.key)) {
      matchedKeys.add(req.key);
      matchedSkills.push(req.raw);
    } else {
      missingSkills.push(req.raw);
    }
  }

  let preferredMatchedCount = 0;
  for (const pref of preferredEntries) {
    if (cvSkillKeys.has(pref.key)) {
      preferredMatchedCount++;
      if (!matchedKeys.has(pref.key)) {
        matchedKeys.add(pref.key);
        matchedSkills.push(pref.raw);
      }
    }
  }

  const requiredTotal = requiredEntries.length;
  const preferredTotal = preferredEntries.length;
  const requiredMatchedCount = requiredEntries.filter((req) => matchedKeys.has(req.key)).length;

  let skillScore: number;
  if (requiredTotal === 0 && preferredTotal === 0) {
    skillScore = 70;
  } else if (requiredTotal === 0 && preferredTotal > 0) {
    const preferredRatio = preferredMatchedCount / preferredTotal;
    skillScore = Math.round((0.8 * 0.7 + 0.2 * preferredRatio) * 100);
  } else if (preferredTotal === 0) {
    if (requiredTotal === 1) {
      skillScore = requiredMatchedCount === 1 ? 85 : 0;
    } else {
      skillScore = Math.round((requiredMatchedCount / requiredTotal) * 100);
    }
  } else {
    const requiredRatio = requiredMatchedCount / requiredTotal;
    const preferredRatio = preferredMatchedCount / preferredTotal;
    skillScore = Math.round((0.8 * requiredRatio + 0.2 * preferredRatio) * 100);
  }
  skillScore = Math.max(0, Math.min(100, skillScore));

  const resolvedCvClusters: CategoryCluster[] = [];
  if (input.cvCluster) {
    resolvedCvClusters.push(input.cvCluster);
  }
  for (const c of input.cvClusters ?? []) {
    if (!resolvedCvClusters.includes(c)) {
      resolvedCvClusters.push(c);
    }
  }

  const clusterPoints = computeClusterPoints(resolvedCvClusters, input.jobCluster);
  const locationPoints = computeLocationAndWorkModePoints(
    input.cvCity,
    input.jobCity,
    input.jobWorkMode,
    input.cvPreferredWorkMode,
  );
  const experiencePoints = computeExperiencePoints(
    input.cvYearsOfExperience,
    input.jobExperienceLevel,
    input.cvPreferredExperienceLevels,
    input.jobEmploymentType,
    input.cvPreferredEmploymentTypes,
  );
  const employmentAdjustment = computeEmploymentTypeAdjustment(
    input.cvPreferredEmploymentTypes,
    input.jobEmploymentType,
  );
  const roleAdjustment = computeRoleTitleAdjustment(input.cvPreferredRoles, input.jobTitle);
  const fitScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        clusterPoints + locationPoints + experiencePoints + employmentAdjustment + roleAdjustment,
      ),
    ),
  );

  let resolvedSimilarity: number | null = null;
  if (typeof input.vectorSimilarity === "number" && Number.isFinite(input.vectorSimilarity)) {
    resolvedSimilarity = input.vectorSimilarity;
  } else if (typeof input.vectorDistance === "number" && Number.isFinite(input.vectorDistance)) {
    resolvedSimilarity = 1 - input.vectorDistance;
  }

  const clusterNormalized = Math.round((clusterPoints / 45) * 100);
  const vectorScore =
    resolvedSimilarity !== null
      ? calibrateVectorSimilarity(resolvedSimilarity)
      : Math.max(25, Math.min(85, Math.round(0.65 * skillScore + 0.35 * clusterNormalized)));

  const explicitlyPrefersSenior = Boolean(input.cvPreferredExperienceLevels?.includes("senior"));
  const hasOverLevelSeniorMismatch =
    !explicitlyPrefersSenior &&
    input.jobExperienceLevel === "senior" &&
    input.cvYearsOfExperience !== null &&
    input.cvYearsOfExperience !== undefined &&
    Number.isFinite(input.cvYearsOfExperience) &&
    input.cvYearsOfExperience < 1.5;

  const rawOverall = Math.round(0.45 * vectorScore + 0.35 * skillScore + 0.2 * fitScore);
  const overallScore = Math.max(
    0,
    Math.min(100, hasOverLevelSeniorMismatch ? rawOverall - 12 : rawOverall),
  );

  return {
    overallScore,
    vectorScore,
    skillScore,
    fitScore,
    matchedSkills: matchedSkills.slice(0, MAX_MATCHED_SKILLS),
    missingSkills: missingSkills.slice(0, MAX_MISSING_SKILLS),
    matchLabel: deriveMatchLabel(overallScore),
  };
}
