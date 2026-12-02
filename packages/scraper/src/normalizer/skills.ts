import type { CategoryCluster } from "@lamarin/db";

export interface SkillDefinition {
  canonical: string;
  cluster: CategoryCluster;
  aliases: readonly string[];
  /**
   * Short tokens (like "go", "pg", "r") that need extra disambiguation in free text.
   */
  strictAliases?: readonly string[];
}

export const SKILL_DEFINITIONS: readonly SkillDefinition[] = [
  // Software & IT
  { canonical: "TypeScript", cluster: "software-it", aliases: ["typescript", "ts"] },
  {
    canonical: "JavaScript",
    cluster: "software-it",
    aliases: ["javascript", "ecmascript", "es6", "js"],
  },
  { canonical: "React", cluster: "software-it", aliases: ["react", "reactjs", "react.js"] },
  { canonical: "Next.js", cluster: "software-it", aliases: ["next.js", "nextjs", "next js"] },
  { canonical: "Node.js", cluster: "software-it", aliases: ["node.js", "nodejs", "node js"] },
  {
    canonical: "Golang",
    cluster: "software-it",
    aliases: [
      "golang",
      "go fiber",
      "gofiber",
      "gin-gonic",
      "go-gin",
      "go/golang",
      "golang/go",
      "bahasa go",
      "go language",
      "go developer",
      "go engineer",
      "go backend",
    ],
    strictAliases: ["go"],
  },
  { canonical: "Python", cluster: "software-it", aliases: ["python", "python3"] },
  { canonical: "Java", cluster: "software-it", aliases: ["java", "jdk", "j2ee"] },
  {
    canonical: "Spring Boot",
    cluster: "software-it",
    aliases: ["spring boot", "springboot", "spring framework"],
  },
  { canonical: "PHP", cluster: "software-it", aliases: ["php", "php8"] },
  { canonical: "Laravel", cluster: "software-it", aliases: ["laravel"] },
  {
    canonical: "PostgreSQL",
    cluster: "software-it",
    aliases: ["postgresql", "postgres", "psql", "pgadmin", "pgvector", "pgsql"],
    strictAliases: ["pg"],
  },
  { canonical: "MySQL", cluster: "software-it", aliases: ["mysql", "mariadb"] },
  { canonical: "MongoDB", cluster: "software-it", aliases: ["mongodb", "mongo"] },
  { canonical: "Redis", cluster: "software-it", aliases: ["redis"] },
  {
    canonical: "Docker",
    cluster: "software-it",
    aliases: ["docker", "dockerfile", "containerization"],
  },
  { canonical: "Kubernetes", cluster: "software-it", aliases: ["kubernetes", "k8s"] },
  {
    canonical: "AWS",
    cluster: "software-it",
    aliases: ["aws", "amazon web services", "ec2", "s3", "lambda"],
  },
  {
    canonical: "GCP",
    cluster: "software-it",
    aliases: ["gcp", "google cloud", "google cloud platform"],
  },
  {
    canonical: "REST API",
    cluster: "software-it",
    aliases: ["rest api", "restful api", "restful", "rest apis", "openapi", "swagger"],
  },
  { canonical: "GraphQL", cluster: "software-it", aliases: ["graphql", "apollo graphql"] },
  { canonical: "Git", cluster: "software-it", aliases: ["git", "github", "gitlab", "bitbucket"] },
  { canonical: "Linux", cluster: "software-it", aliases: ["linux", "ubuntu", "debian", "bash"] },
  { canonical: "Flutter", cluster: "software-it", aliases: ["flutter", "dart"] },
  { canonical: "Kotlin", cluster: "software-it", aliases: ["kotlin", "jetpack compose"] },
  { canonical: "Swift", cluster: "software-it", aliases: ["swift", "swiftui", "ios sdk"] },
  {
    canonical: "QA Testing",
    cluster: "software-it",
    aliases: [
      "qa testing",
      "quality assurance",
      "software testing",
      "manual testing",
      "automation testing",
      "automated testing",
      "test automation",
      "qa automation",
    ],
  },
  { canonical: "Playwright", cluster: "software-it", aliases: ["playwright"] },
  {
    canonical: "CI/CD",
    cluster: "software-it",
    aliases: ["ci/cd", "cicd", "github actions", "gitlab ci", "jenkins"],
  },
  {
    canonical: "Vue.js",
    cluster: "software-it",
    aliases: ["vue", "vue.js", "vuejs", "nuxt", "nuxt.js"],
  },
  { canonical: "Angular", cluster: "software-it", aliases: ["angular", "angularjs"] },
  {
    canonical: "Tailwind CSS",
    cluster: "software-it",
    aliases: ["tailwind", "tailwindcss", "tailwind css"],
  },
  { canonical: "Express.js", cluster: "software-it", aliases: ["express.js", "expressjs"] },
  { canonical: "NestJS", cluster: "software-it", aliases: ["nestjs", "nest.js"] },
  { canonical: "FastAPI", cluster: "software-it", aliases: ["fastapi"] },
  { canonical: "Django", cluster: "software-it", aliases: ["django"] },
  { canonical: "React Native", cluster: "software-it", aliases: ["react native"] },
  { canonical: "Terraform", cluster: "software-it", aliases: ["terraform", "iac"] },
  { canonical: "Azure", cluster: "software-it", aliases: ["azure", "microsoft azure"] },
  { canonical: "Cypress", cluster: "software-it", aliases: ["cypress"] },
  { canonical: "Selenium", cluster: "software-it", aliases: ["selenium"] },
  {
    canonical: "Microservices",
    cluster: "software-it",
    aliases: ["microservices", "microservice"],
  },
  { canonical: "C#", cluster: "software-it", aliases: ["c#", "csharp"] },
  { canonical: ".NET", cluster: "software-it", aliases: [".net", "dotnet", "asp.net"] },

  // Data & Analytics
  {
    canonical: "SQL",
    cluster: "data-analytics",
    aliases: ["sql", "t-sql", "pl/sql", "sql server", "sqlite", "sql query"],
  },
  { canonical: "BigQuery", cluster: "data-analytics", aliases: ["bigquery", "big query"] },
  { canonical: "Tableau", cluster: "data-analytics", aliases: ["tableau"] },
  { canonical: "Power BI", cluster: "data-analytics", aliases: ["power bi", "powerbi"] },
  {
    canonical: "Looker",
    cluster: "data-analytics",
    aliases: ["looker", "looker studio", "google data studio", "data studio"],
  },
  { canonical: "Pandas", cluster: "data-analytics", aliases: ["pandas"] },
  { canonical: "NumPy", cluster: "data-analytics", aliases: ["numpy"] },
  { canonical: "Scikit-learn", cluster: "data-analytics", aliases: ["scikit-learn", "sklearn"] },
  {
    canonical: "Apache Airflow",
    cluster: "data-analytics",
    aliases: ["apache airflow", "airflow"],
  },
  { canonical: "Spark", cluster: "data-analytics", aliases: ["apache spark", "pyspark", "spark"] },
  {
    canonical: "Excel",
    cluster: "data-analytics",
    aliases: ["excel", "microsoft excel", "ms excel", "vlookup", "pivot table", "spreadsheet"],
  },
  {
    canonical: "Statistics",
    cluster: "data-analytics",
    aliases: ["statistics", "statistik", "statistika", "statistical analysis", "a/b testing"],
  },
  {
    canonical: "ETL",
    cluster: "data-analytics",
    aliases: ["etl", "elt", "data pipeline", "data warehousing", "data warehouse"],
  },
  { canonical: "dbt", cluster: "data-analytics", aliases: ["dbt", "data build tool"] },
  {
    canonical: "Machine Learning",
    cluster: "data-analytics",
    aliases: ["machine learning", "deep learning", "tensorflow", "pytorch", "nlp"],
  },

  // UI/UX & Desain
  { canonical: "Figma", cluster: "uiux-design", aliases: ["figma", "figjam"] },
  { canonical: "Adobe XD", cluster: "uiux-design", aliases: ["adobe xd"] },
  {
    canonical: "User Research",
    cluster: "uiux-design",
    aliases: ["user research", "ux research", "riset pengguna", "user interview"],
  },
  {
    canonical: "Wireframing",
    cluster: "uiux-design",
    aliases: ["wireframing", "wireframe", "wireframes"],
  },
  {
    canonical: "Prototyping",
    cluster: "uiux-design",
    aliases: ["prototyping", "prototype", "interactive prototype"],
  },
  {
    canonical: "Design System",
    cluster: "uiux-design",
    aliases: ["design system", "design systems"],
  },
  {
    canonical: "Usability Testing",
    cluster: "uiux-design",
    aliases: ["usability testing", "usability test"],
  },
  {
    canonical: "Adobe Illustrator",
    cluster: "uiux-design",
    aliases: ["adobe illustrator", "illustrator"],
  },
  {
    canonical: "Photoshop",
    cluster: "uiux-design",
    aliases: ["adobe photoshop", "photoshop"],
  },
  { canonical: "Canva", cluster: "uiux-design", aliases: ["canva"] },
  {
    canonical: "Motion Design",
    cluster: "uiux-design",
    aliases: [
      "motion design",
      "motion graphic",
      "motion graphics",
      "after effects",
      "premiere pro",
    ],
  },

  // Digital Marketing
  {
    canonical: "SEO",
    cluster: "digital-marketing",
    aliases: ["seo", "search engine optimization", "on-page seo", "off-page seo"],
  },
  {
    canonical: "SEM",
    cluster: "digital-marketing",
    aliases: ["sem", "search engine marketing"],
  },
  { canonical: "Google Ads", cluster: "digital-marketing", aliases: ["google ads", "adwords"] },
  {
    canonical: "Meta Ads",
    cluster: "digital-marketing",
    aliases: ["meta ads", "facebook ads", "instagram ads", "fb ads", "ig ads"],
  },
  {
    canonical: "Google Analytics",
    cluster: "digital-marketing",
    aliases: ["google analytics", "ga4", "google tag manager"],
  },
  {
    canonical: "Copywriting",
    cluster: "digital-marketing",
    aliases: ["copywriting", "copywriter", "ux writing"],
  },
  {
    canonical: "Content Marketing",
    cluster: "digital-marketing",
    aliases: ["content marketing", "content strategy", "content creation", "content planning"],
  },
  {
    canonical: "Social Media",
    cluster: "digital-marketing",
    aliases: ["social media", "social media management", "media sosial", "instagram", "tiktok"],
  },
  { canonical: "TikTok Ads", cluster: "digital-marketing", aliases: ["tiktok ads", "tiktok shop"] },
  {
    canonical: "CRM",
    cluster: "digital-marketing",
    aliases: ["crm", "salesforce", "customer retention"],
  },
  {
    canonical: "Email Marketing",
    cluster: "digital-marketing",
    aliases: ["email marketing", "mailchimp", "newsletter"],
  },
  { canonical: "HubSpot", cluster: "digital-marketing", aliases: ["hubspot"] },

  // Product & Ops
  {
    canonical: "Product Management",
    cluster: "product-ops",
    aliases: ["product management", "product roadmap", "product strategy", "product lifecycle"],
  },
  { canonical: "Agile", cluster: "product-ops", aliases: ["agile", "kanban"] },
  { canonical: "Scrum", cluster: "product-ops", aliases: ["scrum", "sprint planning"] },
  { canonical: "Jira", cluster: "product-ops", aliases: ["jira", "confluence"] },
  { canonical: "Notion", cluster: "product-ops", aliases: ["notion"] },
  {
    canonical: "PRD",
    cluster: "product-ops",
    aliases: ["prd", "product requirement document", "product requirements document"],
  },
  { canonical: "OKR", cluster: "product-ops", aliases: ["okr", "kpi tracking"] },
  {
    canonical: "Supply Chain",
    cluster: "product-ops",
    aliases: ["supply chain", "rantai pasok", "inventory management", "warehouse operations"],
  },
  {
    canonical: "Operations",
    cluster: "product-ops",
    aliases: ["operations", "operasional", "business operations", "process improvement"],
  },
  {
    canonical: "Project Management",
    cluster: "product-ops",
    aliases: ["project management", "manajemen proyek", "trello", "asana"],
  },
  {
    canonical: "Vendor Management",
    cluster: "product-ops",
    aliases: ["vendor management", "procurement", "purchasing"],
  },
  {
    canonical: "SOP",
    cluster: "product-ops",
    aliases: ["sop", "standard operating procedure"],
  },

  // Finance & Admin
  {
    canonical: "Accounting",
    cluster: "finance-admin",
    aliases: [
      "accounting",
      "akuntansi",
      "general ledger",
      "journal entry",
      "financial reporting",
      "laporan keuangan",
      "jurnal.id",
    ],
  },
  {
    canonical: "Taxation",
    cluster: "finance-admin",
    aliases: ["taxation", "perpajakan", "tax", "pajak", "pph", "ppn", "e-faktur", "efaktur"],
  },
  {
    canonical: "Brevet A/B",
    cluster: "finance-admin",
    aliases: ["brevet a/b", "brevet ab", "brevet a & b", "brevet a dan b", "brevet a"],
  },
  { canonical: "SAP", cluster: "finance-admin", aliases: ["sap", "sap fico", "sap erp"] },
  {
    canonical: "Accurate",
    cluster: "finance-admin",
    aliases: ["accurate", "accurate online", "accurate accounting"],
  },
  {
    canonical: "Financial Modeling",
    cluster: "finance-admin",
    aliases: [
      "financial modeling",
      "financial modelling",
      "financial analysis",
      "analisis keuangan",
    ],
  },
  {
    canonical: "Audit",
    cluster: "finance-admin",
    aliases: ["audit", "internal audit", "external audit", "auditing"],
  },
  {
    canonical: "Bookkeeping",
    cluster: "finance-admin",
    aliases: ["bookkeeping", "pembukuan", "reconciliation", "rekonsiliasi"],
  },
  {
    canonical: "Payroll",
    cluster: "finance-admin",
    aliases: ["payroll", "penggajian", "bpjs"],
  },
  {
    canonical: "Budgeting",
    cluster: "finance-admin",
    aliases: ["budgeting", "anggaran", "forecasting", "cash flow"],
  },
  {
    canonical: "Microsoft Office",
    cluster: "finance-admin",
    aliases: [
      "microsoft office",
      "ms office",
      "ms. office",
      "microsoft word",
      "powerpoint",
      "google workspace",
    ],
  },
];

const PREFERRED_HEADER_REGEX =
  /^(?:preferred(?:\s+qualifications?|\s+skills?|\s+requirements?)?|nice\s+to\s+have|good\s+to\s+have|bonus(?:\s+points?)?|plus\s+points?|nilai\s+(?:tambah|plus)|diutamakan(?:\s+memiliki)?|kriteria\s+tambahan|kualifikasi\s+tambahan)\b/i;

const REQUIRED_HEADER_REGEX =
  /^(?:required(?:\s+qualifications?|\s+skills?|\s+requirements?)?|minimum\s+qualifications?|requirements?|qualifications?|kualifikasi(?:\s+minimum|\s+umum)?|persyaratan(?:\s+umum)?|responsibilities|tanggung\s+jawab|job\s+description|deskripsi\s+pekerjaan)\b/i;

const GO_FALSE_POSITIVE_PHRASE_REGEX =
  /\b(?:go\s+(?:to|live|ahead|through|into|beyond|for|on|up|down|out|back)|go-to|to\s+go|on\s+the\s+go|way\s+to\s+go|willing\s+to\s+go|able\s+to\s+go|ready\s+to\s+go|let'?s\s+go|must\s+go|will\s+go)\b/gi;

const PG_FALSE_POSITIVE_PHRASE_REGEX =
  /\b(?:pg\s+diploma|post\s*graduate\s*\(?pg\)?|p\.g\.|pg\.?\s+\d+)\b/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTokenBoundaryRegex(alias: string): RegExp {
  const trimmed = alias.trim();
  const escaped = escapeRegExp(trimmed);
  const leftLookbehind = trimmed.startsWith(".") ? "(?<![a-z0-9_+#])" : "(?<![a-z0-9_+#.])";
  const rightLookahead = "(?![a-z0-9_+#]|\\.[a-z0-9_])";
  return new RegExp(`${leftLookbehind}${escaped}${rightLookahead}`, "i");
}

interface CompiledSkillEntry {
  canonical: string;
  cluster: CategoryCluster;
  exactLookup: ReadonlySet<string>;
  patterns: readonly RegExp[];
  strictPatterns: readonly RegExp[];
}

const COMPILED_SKILLS: readonly CompiledSkillEntry[] = SKILL_DEFINITIONS.map((def) => {
  const exactSet = new Set<string>();
  exactSet.add(def.canonical.toLowerCase());
  for (const alias of def.aliases) {
    exactSet.add(alias.toLowerCase());
  }
  for (const strictAlias of def.strictAliases ?? []) {
    exactSet.add(strictAlias.toLowerCase());
  }

  return {
    canonical: def.canonical,
    cluster: def.cluster,
    exactLookup: exactSet,
    patterns: def.aliases.map(buildTokenBoundaryRegex),
    strictPatterns: (def.strictAliases ?? []).map(buildTokenBoundaryRegex),
  };
});

const EXACT_TAG_TO_CANONICAL: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const entry of COMPILED_SKILLS) {
    for (const token of entry.exactLookup) {
      if (!map.has(token)) {
        map.set(token, entry.canonical);
      }
    }
  }
  return map;
})();

export function normalizeSkillTag(rawTag: string): string | null {
  const cleaned = rawTag.trim().toLowerCase().replace(/\s+/g, " ");
  if (!cleaned) {
    return null;
  }

  const exact = EXACT_TAG_TO_CANONICAL.get(cleaned);
  if (exact) {
    return exact;
  }

  for (const entry of COMPILED_SKILLS) {
    if (entry.patterns.some((pattern) => pattern.test(cleaned))) {
      return entry.canonical;
    }
  }

  return null;
}

const INLINE_PREFERRED_MARKER_REGEX =
  /(?:^|[.;]\s+)(?:nice\s+to\s+have|good\s+to\s+have|preferred(?:\s+(?:skills?|qualifications?|requirements?))?|bonus(?:\s+points?)?|plus\s+points?|nilai\s+(?:tambah|plus)|diutamakan(?:\s+memiliki)?)\s*[:\-–]?\s+/i;

function splitRequiredAndPreferredText(text: string): {
  requiredText: string;
  preferredText: string;
} {
  const lines = text.split(/\r?\n/);
  const requiredLines: string[] = [];
  const preferredLines: string[] = [];
  let inPreferred = false;

  for (const line of lines) {
    const trimmed = line.trim().replace(/^[-*•#\d.\s]+/, "");
    if (trimmed.length > 0 && trimmed.length <= 80) {
      if (PREFERRED_HEADER_REGEX.test(trimmed)) {
        inPreferred = true;
        preferredLines.push(line);
        continue;
      }
      if (REQUIRED_HEADER_REGEX.test(trimmed)) {
        inPreferred = false;
        requiredLines.push(line);
        continue;
      }
    }

    if (inPreferred) {
      preferredLines.push(line);
      continue;
    }

    const inlineMatch = INLINE_PREFERRED_MARKER_REGEX.exec(line);
    if (inlineMatch && inlineMatch.index !== undefined) {
      const splitIndex = inlineMatch.index;
      const before = line.slice(0, splitIndex).trim();
      const after = line.slice(splitIndex).trim();
      if (before) {
        requiredLines.push(before);
      }
      if (after) {
        preferredLines.push(after);
      }
      continue;
    }

    requiredLines.push(line);
  }

  return {
    requiredText: requiredLines.join("\n"),
    preferredText: preferredLines.join("\n"),
  };
}

function matchSkillsInText(text: string): string[] {
  if (!text.trim()) {
    return [];
  }

  const sanitizedForGo = text.replace(GO_FALSE_POSITIVE_PHRASE_REGEX, " ");
  const sanitizedForPg = text.replace(PG_FALSE_POSITIVE_PHRASE_REGEX, " ");
  const found: string[] = [];

  for (const entry of COMPILED_SKILLS) {
    if (entry.patterns.some((pattern) => pattern.test(text))) {
      found.push(entry.canonical);
      continue;
    }

    if (entry.strictPatterns.length > 0) {
      const targetText =
        entry.canonical === "Golang"
          ? sanitizedForGo
          : entry.canonical === "PostgreSQL"
            ? sanitizedForPg
            : text;
      if (entry.strictPatterns.some((pattern) => pattern.test(targetText))) {
        found.push(entry.canonical);
      }
    }
  }

  return found;
}

export interface ExtractedSkillsResult {
  requiredSkills: string[];
  preferredSkills: string[];
}

export function extractCanonicalSkills(
  text: string,
  rawSkills?: readonly string[],
): ExtractedSkillsResult {
  const requiredSet = new Set<string>();
  const preferredSet = new Set<string>();

  if (rawSkills) {
    for (const raw of rawSkills) {
      if (typeof raw !== "string") {
        continue;
      }
      // Split composite tags like "Go / PostgreSQL" or "React, TypeScript"
      const parts = raw.split(/[,/|]+/);
      for (const part of parts) {
        const canonical = normalizeSkillTag(part);
        if (canonical) {
          requiredSet.add(canonical);
        }
      }
    }
  }

  const { requiredText, preferredText } = splitRequiredAndPreferredText(text);

  for (const skill of matchSkillsInText(requiredText)) {
    requiredSet.add(skill);
  }

  for (const skill of matchSkillsInText(preferredText)) {
    if (!requiredSet.has(skill)) {
      preferredSet.add(skill);
    }
  }

  return {
    requiredSkills: Array.from(requiredSet).slice(0, 15),
    preferredSkills: Array.from(preferredSet).slice(0, 10),
  };
}

export function getSkillClusterMap(): ReadonlyMap<string, CategoryCluster> {
  const map = new Map<string, CategoryCluster>();
  for (const entry of COMPILED_SKILLS) {
    map.set(entry.canonical, entry.cluster);
  }
  return map;
}
