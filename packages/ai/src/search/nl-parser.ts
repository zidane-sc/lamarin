import type { CategoryCluster, EmploymentType, ExperienceLevel, WorkMode } from "@lamarin/db";
import { normalizeSearchQueryText } from "./embedding-cache";

export type DetectedFilterChipKey =
  | "cluster"
  | "employmentType"
  | "workMode"
  | "city"
  | "experienceLevel"
  | "skill"
  | "salaryMin";

export interface DetectedFilterChip {
  key: DetectedFilterChipKey;
  value: string;
  label: string;
}

export interface ParsedNlFilters {
  rawQuery: string;
  normalizedQuery: string;
  roleTerms: string[];
  skills: string[];
  cluster: CategoryCluster | null;
  workMode: WorkMode | null;
  workModes?: WorkMode[];
  employmentType: EmploymentType | null;
  employmentTypes?: EmploymentType[];
  experienceLevel: ExperienceLevel | null;
  city: string | null;
  salaryMin: number | null;
  detectedChips: DetectedFilterChip[];
}

interface SkillDefinition {
  canonical: string;
  cluster: CategoryCluster;
  aliases: readonly string[];
  strictAliases?: readonly string[];
}

const SKILL_DEFINITIONS: readonly SkillDefinition[] = [
  // Software & IT
  { canonical: "TypeScript", cluster: "software-it", aliases: ["typescript", "ts"] },
  {
    canonical: "JavaScript",
    cluster: "software-it",
    aliases: ["javascript", "ecmascript", "es6", "js"],
  },
  {
    canonical: "React Native",
    cluster: "software-it",
    aliases: ["react native"],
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
      "go programming",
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
      "qa",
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
    aliases: ["vue", "vue.js", "vuejs", "nuxt", "nuxt.js", "nuxtjs"],
  },
  { canonical: "Angular", cluster: "software-it", aliases: ["angular", "angularjs"] },
  {
    canonical: "Tailwind CSS",
    cluster: "software-it",
    aliases: ["tailwind", "tailwindcss", "tailwind css"],
  },
  {
    canonical: "Express.js",
    cluster: "software-it",
    aliases: ["express.js", "expressjs", "express js"],
  },
  { canonical: "NestJS", cluster: "software-it", aliases: ["nestjs", "nest.js", "nest js"] },
  { canonical: "FastAPI", cluster: "software-it", aliases: ["fastapi"] },
  { canonical: "Django", cluster: "software-it", aliases: ["django"] },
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
  {
    canonical: "R",
    cluster: "data-analytics",
    aliases: [
      "bahasa r",
      "bahasa pemrograman r",
      "pemrograman r",
      "r studio",
      "rstudio",
      "r programming",
      "r language",
      "r stats",
      "r statistical",
      "r/python",
      "python/r",
      "python & r",
      "python dan r",
      "r & python",
      "r dan python",
      "r python",
      "python r",
      "sql & r",
      "r & sql",
    ],
    strictAliases: ["r"],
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
  {
    canonical: "Data Analysis",
    cluster: "data-analytics",
    aliases: ["data analysis", "analisis data", "data analytics"],
  },

  // UI/UX & Desain
  { canonical: "Figma", cluster: "uiux-design", aliases: ["figma", "figjam"] },
  { canonical: "UI/UX", cluster: "uiux-design", aliases: ["ui/ux", "ui ux", "uiux"] },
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
    canonical: "Content Writing",
    cluster: "digital-marketing",
    aliases: ["content writing", "penulis konten"],
  },
  {
    canonical: "Content Marketing",
    cluster: "digital-marketing",
    aliases: ["content marketing", "content strategy", "content creation", "content planning"],
  },
  {
    canonical: "Social Media",
    cluster: "digital-marketing",
    aliases: [
      "social media",
      "social media management",
      "media sosial",
      "sosial media",
      "instagram",
      "tiktok",
    ],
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
  {
    canonical: "Business Development",
    cluster: "product-ops",
    aliases: ["business development", "bizdev", "busdev"],
  },
  {
    canonical: "Sales",
    cluster: "product-ops",
    aliases: ["sales", "b2b sales", "account executive", "penjualan"],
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
    aliases: [
      "accurate online",
      "accurate accounting",
      "accurate 5",
      "software accurate",
      "aplikasi accurate",
    ],
    strictAliases: ["accurate"],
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
  {
    canonical: "HR",
    cluster: "finance-admin",
    aliases: [
      "hrd",
      "hrga",
      "human resources",
      "human resource",
      "people ops",
      "talent acquisition",
      "rekrutmen",
      "recruitment",
    ],
    strictAliases: ["hr"],
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTokenBoundaryRegex(alias: string, excludeHyphenBoundary = false): RegExp {
  const trimmed = alias.trim();
  const escaped = escapeRegExp(trimmed);
  const leftLookbehind = excludeHyphenBoundary
    ? trimmed.startsWith(".")
      ? "(?<![a-z0-9_+#-])"
      : "(?<![a-z0-9_+#.-])"
    : trimmed.startsWith(".")
      ? "(?<![a-z0-9_+#])"
      : "(?<![a-z0-9_+#.])";
  const rightLookahead = excludeHyphenBoundary
    ? "(?![a-z0-9_+#-]|\\.[a-z0-9_])"
    : "(?![a-z0-9_+#]|\\.[a-z0-9_])";
  return new RegExp(`${leftLookbehind}${escaped}${rightLookahead}`, "i");
}

interface CompiledSkillEntry {
  canonical: string;
  cluster: CategoryCluster;
  patterns: readonly RegExp[];
  strictPatterns: readonly RegExp[];
}

const COMPILED_SKILLS: readonly CompiledSkillEntry[] = SKILL_DEFINITIONS.map((def) => ({
  canonical: def.canonical,
  cluster: def.cluster,
  patterns: def.aliases.map((alias) => buildTokenBoundaryRegex(alias, false)),
  strictPatterns: (def.strictAliases ?? []).map((alias) => buildTokenBoundaryRegex(alias, true)),
}));

const GO_FALSE_POSITIVE_PHRASE_REGEX =
  /\b(?:go\s+(?:to|live|ahead|through|into|beyond|for|on|up|down|out|back|international|public|green)|go-to|to\s+go|on\s+the\s+go|way\s+to\s+go|willing\s+to\s+go|able\s+to\s+go|ready\s+to\s+go|let'?s\s+go|must\s+go|will\s+go)\b/gi;

const PG_FALSE_POSITIVE_PHRASE_REGEX =
  /\b(?:pg\s+diploma|post\s*graduate\s*\(?pg\)?|p\.g\.|pg\.?\s+\d+)\b/gi;

const HR_DURATION_FALSE_POSITIVE_REGEX = /\b\d+\s*hr\b/gi;
const R_FALSE_POSITIVE_REGEX = /\b(?:r\s*(?:&|\/|\+)\s*d|r&d|pt\.?\s*r\b|mr\.?|dr\.?)\b/gi;
const R_DATA_CONTEXT_REGEX =
  /\b(?:data\s+scien(?:tist|ce)|data\s+analy(?:st|tics|sis)|statisti[ck]a?|python|sql|tableau|power\s*bi|machine\s+learning|bi\s+analyst|big\s+data|sas|spss|stata|matlab)\b/i;
const REACT_NATIVE_SPAN_REGEX = /\breact\s+native\b/gi;
const JS_FRAMEWORK_SPAN_REGEX = /\b(?:next|node|express|vue|nuxt|nest|react)\s+js\b/gi;
const ACCURATE_FINANCE_CONTEXT_REGEX =
  /\b(?:akuntansi|akuntan|accounting|keuangan|finance|pajak|perpajakan|tax|taxation|pembukuan|bookkeeping|jurnal|journal|rekonsiliasi|reconciliation|laporan\s+keuangan|neraca|laba\s+rugi|payroll|penggajian|audit|brevet|sap|faktur|e-faktur|efaktur|invoicing|billing|admin\s+keuangan|staff\s+finance)\b/i;

function findEarliestPatternIndex(text: string, patterns: readonly RegExp[]): number | null {
  let earliest: number | null = null;
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match !== null && match.index !== undefined) {
      if (earliest === null || match.index < earliest) {
        earliest = match.index;
      }
    }
  }
  return earliest;
}

function extractSkillsFromText(text: string): {
  skills: string[];
  skillClusters: CategoryCluster[];
} {
  if (!text.trim()) {
    return { skills: [], skillClusters: [] };
  }

  const sanitizedForGo = text.replace(GO_FALSE_POSITIVE_PHRASE_REGEX, " ");
  const sanitizedForPg = text.replace(PG_FALSE_POSITIVE_PHRASE_REGEX, " ");
  const sanitizedForHr = text.replace(HR_DURATION_FALSE_POSITIVE_REGEX, " ");
  const sanitizedForR = text.replace(R_FALSE_POSITIVE_REGEX, " ");
  const sanitizedForReact = text.replace(REACT_NATIVE_SPAN_REGEX, " ");
  const sanitizedForJs = text.replace(JS_FRAMEWORK_SPAN_REGEX, " ");

  const matches: Array<{
    canonical: string;
    cluster: CategoryCluster;
    index: number;
    defOrder: number;
  }> = [];
  let hasReactNative = false;

  for (let i = 0; i < COMPILED_SKILLS.length; i += 1) {
    const entry = COMPILED_SKILLS[i];
    if (!entry) {
      continue;
    }

    const targetForNormal =
      entry.canonical === "React" && hasReactNative
        ? sanitizedForReact
        : entry.canonical === "JavaScript"
          ? sanitizedForJs
          : text;
    const normalIndex = findEarliestPatternIndex(targetForNormal, entry.patterns);
    if (normalIndex !== null) {
      matches.push({
        canonical: entry.canonical,
        cluster: entry.cluster,
        index: normalIndex,
        defOrder: i,
      });
      if (entry.canonical === "React Native") {
        hasReactNative = true;
      }
      continue;
    }

    if (entry.strictPatterns.length > 0) {
      if (entry.canonical === "Accurate" && !ACCURATE_FINANCE_CONTEXT_REGEX.test(text)) {
        continue;
      }
      if (entry.canonical === "R" && !R_DATA_CONTEXT_REGEX.test(sanitizedForR)) {
        continue;
      }

      const strictTarget =
        entry.canonical === "Golang"
          ? sanitizedForGo
          : entry.canonical === "PostgreSQL"
            ? sanitizedForPg
            : entry.canonical === "HR"
              ? sanitizedForHr
              : entry.canonical === "R"
                ? sanitizedForR
                : text;

      const strictIndex = findEarliestPatternIndex(strictTarget, entry.strictPatterns);
      if (strictIndex !== null) {
        matches.push({
          canonical: entry.canonical,
          cluster: entry.cluster,
          index: strictIndex,
          defOrder: i,
        });
      }
    }
  }

  matches.sort((a, b) => a.index - b.index || a.defOrder - b.defOrder);

  return {
    skills: matches.map((item) => item.canonical),
    skillClusters: matches.map((item) => item.cluster),
  };
}

interface CityRule {
  canonical: string;
  pattern: RegExp;
}

// More specific sub-cities MUST appear before generic city names (e.g., Jakarta Selatan before Jakarta).
const CITY_RULES: readonly CityRule[] = [
  { canonical: "Jakarta Selatan", pattern: /\b(?:jakarta\s+selatan|south\s+jakarta|jaksel)\b/i },
  { canonical: "Jakarta Pusat", pattern: /\b(?:jakarta\s+pusat|central\s+jakarta|jakpus)\b/i },
  { canonical: "Jakarta Barat", pattern: /\b(?:jakarta\s+barat|west\s+jakarta|jakbar)\b/i },
  { canonical: "Jakarta Timur", pattern: /\b(?:jakarta\s+timur|east\s+jakarta|jaktim)\b/i },
  { canonical: "Jakarta Utara", pattern: /\b(?:jakarta\s+utara|north\s+jakarta|jakut)\b/i },
  { canonical: "Jabodetabek", pattern: /\b(?:jabodetabek|greater\s+jakarta)\b/i },
  {
    canonical: "Tangerang",
    pattern:
      /\b(?:tangerang\s+selatan|tangsel|tangerang|bsd(?:\s+city)?|serpong|alam\s+sutera|karawaci|bintaro)\b/i,
  },
  { canonical: "Jakarta", pattern: /\b(?:dki\s+jakarta|jakarta|jkt)\b/i },
  { canonical: "Bandung", pattern: /\b(?:bandung|bdg|cimahi)\b/i },
  { canonical: "Surabaya", pattern: /\b(?:surabaya|sby|sidoarjo|gresik)\b/i },
  {
    canonical: "Yogyakarta",
    pattern: /\b(?:d\.?i\.?\s*yogyakarta|yogyakarta|jogjakarta|jogja|yogya|sleman|bantul)\b/i,
  },
  { canonical: "Semarang", pattern: /\bsemarang\b/i },
  { canonical: "Medan", pattern: /\bmedan\b/i },
  {
    canonical: "Bali",
    pattern: /\b(?:bali|denpasar|badung|ubud|canggu|kuta|seminyak)\b/i,
  },
  { canonical: "Bekasi", pattern: /\b(?:bekasi|cikarang)\b/i },
  { canonical: "Depok", pattern: /\bdepok\b/i },
  { canonical: "Bogor", pattern: /\b(?:bogor|sentul|cibinong)\b/i },
  { canonical: "Malang", pattern: /\bmalang\b/i },
  { canonical: "Makassar", pattern: /\bmakassar\b/i },
  {
    canonical: "Solo",
    pattern:
      /\b(?:surakarta|solo(?!\s+(?:developer|engineer|founder|project|worker|contributor)))\b/i,
  },
  { canonical: "Batam", pattern: /\bbatam\b/i },
  { canonical: "Palembang", pattern: /\bpalembang\b/i },
  { canonical: "Balikpapan", pattern: /\bbalikpapan\b/i },
  { canonical: "Pekanbaru", pattern: /\bpekanbaru\b/i },
  { canonical: "Bandar Lampung", pattern: /\b(?:bandar\s+lampung|lampung)\b/i },
  { canonical: "Padang", pattern: /\bpadang\b/i },
  { canonical: "Banjarmasin", pattern: /\bbanjarmasin\b/i },
  { canonical: "Samarinda", pattern: /\bsamarinda\b/i },
  { canonical: "Pontianak", pattern: /\bpontianak\b/i },
  { canonical: "Manado", pattern: /\bmanado\b/i },
];

function extractCity(text: string): string | null {
  for (const rule of CITY_RULES) {
    if (rule.pattern.test(text)) {
      return rule.canonical;
    }
  }
  return null;
}

const HYBRID_WORK_MODE_REGEX =
  /\b(?:hybrid|hibrida|semi[- ]?remote|kerja\s+fleksibel|flexible\s+work(?:ing)?|wfo\s*[-,&/+]\s*wfh|wfh\s*[-,&/+]\s*wfo)\b/i;
const NOT_REMOTE_WORK_MODE_REGEX =
  /\b(?:(?:bukan|non|not|no|tidak|tdk|nggak|gak|enggak|tanpa)\s*[- ]?\s*(?:remote|wfh|wfa|work\s+from\s+home|work\s+from\s+anywhere|kerja\s+dari\s+rumah))\b/i;
const REMOTE_WORK_MODE_REGEX =
  /\b(?:remote|remotely|wfh|wfa|work\s+from\s+home|work\s+from\s+anywhere|work\s+remotely|kerja\s+dari\s+rumah|(?:kerja\s+)?(?:dari|di)\s+mana\s+(?:saja|aja)|bebas\s+lokasi|jarak\s+jauh)\b/i;
const ONSITE_WORK_MODE_REGEX =
  /\b(?:onsite|on[- ]?site|on\s+site|wfo(?:\s+penuh)?|(?:full|penuh)\s+wfo|work\s+from\s+office|in[- ]?office|di\s+kantor|ngantor|tatap\s+muka|kerja\s+offline)\b/i;

function extractWorkModes(text: string): WorkMode[] {
  const found: Array<{ mode: WorkMode; index: number }> = [];

  const negMatch = NOT_REMOTE_WORK_MODE_REGEX.exec(text);
  const withoutNegRemote = text.replace(new RegExp(NOT_REMOTE_WORK_MODE_REGEX.source, "gi"), " ");
  if (negMatch) {
    found.push({ mode: "onsite", index: negMatch.index });
  }

  const hybridMatch = HYBRID_WORK_MODE_REGEX.exec(withoutNegRemote);
  const withoutHybrid = withoutNegRemote.replace(
    new RegExp(HYBRID_WORK_MODE_REGEX.source, "gi"),
    " ",
  );
  if (hybridMatch) {
    found.push({ mode: "hybrid", index: hybridMatch.index });
  }

  const remoteMatch = REMOTE_WORK_MODE_REGEX.exec(withoutHybrid);
  if (remoteMatch) {
    found.push({ mode: "remote", index: remoteMatch.index });
  }

  const onsiteMatch = ONSITE_WORK_MODE_REGEX.exec(withoutHybrid);
  if (onsiteMatch) {
    found.push({ mode: "onsite", index: onsiteMatch.index });
  }

  found.sort((a, b) => a.index - b.index);
  const deduped: WorkMode[] = [];
  for (const item of found) {
    if (!deduped.includes(item.mode)) {
      deduped.push(item.mode);
    }
  }
  return deduped;
}

const INTERNSHIP_EMP_REGEX =
  /\b(?:magang|internship|intern|pkl|kerja\s+prakt[ei]k|prakt[ei]k\s+kerja|pemagangan|msib|kampus\s+merdeka|co[- ]?op)\b/i;
const PART_TIME_EMP_REGEX = /\b(?:part[- ]?time|parttime|partime|part[- ]?timer|paruh\s+waktu)\b/i;
const FREELANCE_EMP_REGEX =
  /\b(?:freelance|freelancer|pekerja\s+lepas|project[- ]?based|proyekan|per\s+pro[jy]ek|per\s+project)\b/i;
const CONTRACT_EMP_REGEX = /\b(?:kontrak|contract|pkwt|fixed[- ]?term|outsourcing)\b/i;
const FULL_TIME_EMP_REGEX =
  /\b(?:full[- ]?time|fulltime|full[- ]?timer?|penuh\s+waktu|purna\s+waktu|karyawan\s+tetap|pegawai\s+tetap|pekerja\s+tetap|pkwtt|permanent)\b/i;

const EMPLOYMENT_DISJUNCTION_BETWEEN_REGEX = /^\s*(?:atau|or|maupun|\/|,)\s*$/i;

function extractEmploymentTypes(text: string): EmploymentType[] {
  const candidates: Array<{ type: EmploymentType; priority: number; pattern: RegExp }> = [
    { type: "internship", priority: 0, pattern: INTERNSHIP_EMP_REGEX },
    { type: "part_time", priority: 1, pattern: PART_TIME_EMP_REGEX },
    { type: "freelance", priority: 2, pattern: FREELANCE_EMP_REGEX },
    { type: "contract", priority: 3, pattern: CONTRACT_EMP_REGEX },
    { type: "full_time", priority: 4, pattern: FULL_TIME_EMP_REGEX },
  ];

  const matched: Array<{
    type: EmploymentType;
    priority: number;
    start: number;
    end: number;
  }> = [];

  for (const candidate of candidates) {
    const execResult = candidate.pattern.exec(text);
    if (execResult && execResult.index !== undefined) {
      matched.push({
        type: candidate.type,
        priority: candidate.priority,
        start: execResult.index,
        end: execResult.index + execResult[0].length,
      });
    }
  }

  if (matched.length === 0) {
    return [];
  }
  if (matched.length === 1 && matched[0]) {
    return [matched[0].type];
  }

  const byPosition = [...matched].sort((a, b) => a.start - b.start);
  const firstByPosition = byPosition[0];
  if (!firstByPosition) {
    return [];
  }
  const disjoined = [firstByPosition];
  for (let i = 1; i < byPosition.length; i += 1) {
    const prev = byPosition[i - 1];
    const curr = byPosition[i];
    if (!prev || !curr) {
      continue;
    }
    const between = text.slice(prev.end, curr.start);
    if (EMPLOYMENT_DISJUNCTION_BETWEEN_REGEX.test(between)) {
      disjoined.push(curr);
    }
  }

  if (disjoined.length > 1) {
    return disjoined.map((item) => item.type);
  }

  matched.sort((a, b) => a.priority - b.priority);
  return matched[0] ? [matched[0].type] : [];
}

const FRESH_GRAD_LEVEL_REGEX =
  /\b(?:fresh\s*grad(?:uate)?|freshgrad|lulusan\s+baru|baru\s+lulus|entry[- ]?level|pemula|tanpa\s+pengalaman|no\s+experience|0\s*(?:-\s*1\s*)?(?:tahun|thn|years?|yrs?))\b/i;
const STUDENT_LEVEL_REGEX =
  /\b(?:mahasiswa|student|semester(?:\s*(?:\d+|akhir|tua))?|kuliah|tingkat\s+akhir)\b/i;
const LEAD_MARKETING_FALSE_POSITIVE_REGEX =
  /\blead\s+(?:gen(?:eration)?|nurtur(?:e|ing)|scoring|management)\b/gi;
const SENIOR_LEVEL_REGEX =
  /\b(?:senior|sr\.?|principal|staff\s+engineer|tech\s+lead|team\s+lead|head\s+of|lead|(?:[5-9]|1\d)\+?\s*(?:tahun|thn|years?|yrs?))\b/i;
const MID_LEVEL_REGEX =
  /\b(?:mid[- ]?level|middle|menengah|mid|(?:2|3|4)(?:\s*[-–to]+\s*(?:3|4|5))?\s*\+?\s*(?:tahun|thn|years?|yrs?))\b/i;
const JUNIOR_LEVEL_REGEX = /\b(?:junior|jr\.?|1(?:\s*[-–]\s*2)?\s*(?:tahun|thn|years?|yrs?))\b/i;

function extractExperienceLevel(text: string): ExperienceLevel | null {
  if (FRESH_GRAD_LEVEL_REGEX.test(text)) {
    return "fresh_grad";
  }
  if (STUDENT_LEVEL_REGEX.test(text)) {
    return "intern";
  }
  const textWithoutLeadGen = text.replace(LEAD_MARKETING_FALSE_POSITIVE_REGEX, " ");
  if (SENIOR_LEVEL_REGEX.test(textWithoutLeadGen)) {
    return "senior";
  }
  if (MID_LEVEL_REGEX.test(text)) {
    return "mid";
  }
  if (JUNIOR_LEVEL_REGEX.test(text)) {
    return "junior";
  }
  return null;
}

const DURATION_NOISE_FOR_SALARY_REGEX =
  /\b\d+(?:\s*[-–]\s*\d+)?\+?\s*(?:tahun|thn|years?|yrs?|bulan|bln|months?|minggu|hari|jam|semester|sks)\b/gi;
const SEMESTER_NUMBER_REGEX = /\bsemester\s*\d+\b/gi;

const MIN_PLAUSIBLE_IDR = 100_000;
const MAX_PLAUSIBLE_IDR = 500_000_000;

const SALARY_RANGE_UNIT_REGEX =
  /(?:(?:gaji|salary|uang\s+saku|saku|tunjangan|upah|penghasilan|min(?:imal|imum)?|di\s*atas|diatas|mulai(?:\s+dari)?|>=|>|rp\.?|idr)\s*){0,4}(?:rp\.?\s*)?(\d+(?:[.,]\d{1,2})?)\s*(?:-|–|—|s\/d|sd|sampai|to)\s*\d+(?:[.,]\d{1,2})?\s*(juta|jt|ribu|rb)\b\s*\+?/i;

const UPPER_BOUND_SALARY_PHRASE_REGEX =
  /(?:(?:gaji|salary|uang\s+saku|saku|tunjangan|upah|penghasilan)\s+)?(?:\b(?:maks(?:imal|imum)?|max(?:imum)?|di\s*bawah|dibawah|kurang\s+dari|up\s+to|hingga|sampai(?:\s+dengan)?)\b|<=|<)\s*(?:rp\.?\s*)?(?:\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(?:juta|jt|ribu|rb)?\b/gi;

const SALARY_SINGLE_UNIT_REGEX =
  /(?:(?:gaji|salary|uang\s+saku|saku|tunjangan|upah|penghasilan|min(?:imal|imum)?|di\s*atas|diatas|mulai(?:\s+dari)?|>=|>|rp\.?|idr)\s*){0,4}(?:rp\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(juta|jt|ribu|rb)\b\s*\+?/i;

const SALARY_BARE_CUED_REGEX =
  /(?:(?:gaji|salary|uang\s+saku|saku|tunjangan|upah|penghasilan|min(?:imal|imum)?|di\s*atas|diatas|mulai(?:\s+dari)?|>=|>|rp\.?|idr)\s*){1,4}(\d{1,3}(?:\.\d{3}){2,}|\d{1,3}(?:,\d{3}){2,}|\d{6,9})\b/i;

const SALARY_FORMATTED_MILLIONS_REGEX = /(?<![\d.])(\d{1,3}(?:\.\d{3}){2})(?![\d.])/;

function parseNumericSalaryToken(rawNumber: string, hasUnitSuffix: boolean): number | null {
  const cleaned = rawNumber.trim();
  if (!cleaned) {
    return null;
  }

  if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/\./g, ""));
    return Number.isFinite(val) ? val : null;
  }

  if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
    const val = Number(cleaned.replace(/,/g, ""));
    return Number.isFinite(val) ? val : null;
  }

  if (/^\d+[.,]\d{1,2}$/.test(cleaned)) {
    const normalizedDecimal =
      hasUnitSuffix || cleaned.includes(",") ? cleaned.replace(",", ".") : cleaned;
    const val = Number(normalizedDecimal);
    return Number.isFinite(val) ? val : null;
  }

  if (/^\d+$/.test(cleaned)) {
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  return null;
}

function getSalaryUnitMultiplier(unit: string): number {
  const lower = unit.toLowerCase();
  if (lower === "juta" || lower === "jt") {
    return 1_000_000;
  }
  if (lower === "ribu" || lower === "rb") {
    return 1_000;
  }
  return 1;
}

function clampPlausibleIdr(amount: number | null): number | null {
  if (amount === null || !Number.isFinite(amount)) {
    return null;
  }
  const rounded = Math.round(amount);
  if (rounded < MIN_PLAUSIBLE_IDR || rounded > MAX_PLAUSIBLE_IDR) {
    return null;
  }
  return rounded;
}

function extractSalaryMin(text: string): number | null {
  const sanitized = text
    .replace(DURATION_NOISE_FOR_SALARY_REGEX, " ")
    .replace(SEMESTER_NUMBER_REGEX, " ");

  const rangeMatch = SALARY_RANGE_UNIT_REGEX.exec(sanitized);
  if (rangeMatch?.[1] && rangeMatch[2]) {
    const num = parseNumericSalaryToken(rangeMatch[1], true);
    const val =
      num !== null ? clampPlausibleIdr(num * getSalaryUnitMultiplier(rangeMatch[2])) : null;
    if (val !== null) {
      return val;
    }
  }

  const sanitizedWithoutUpperBound = sanitized.replace(UPPER_BOUND_SALARY_PHRASE_REGEX, " ");

  const singleUnitMatch = SALARY_SINGLE_UNIT_REGEX.exec(sanitizedWithoutUpperBound);
  if (singleUnitMatch?.[1] && singleUnitMatch[2]) {
    const num = parseNumericSalaryToken(singleUnitMatch[1], true);
    const val =
      num !== null ? clampPlausibleIdr(num * getSalaryUnitMultiplier(singleUnitMatch[2])) : null;
    if (val !== null) {
      return val;
    }
  }

  const cuedBareMatch = SALARY_BARE_CUED_REGEX.exec(sanitizedWithoutUpperBound);
  if (cuedBareMatch?.[1]) {
    const num = parseNumericSalaryToken(cuedBareMatch[1], false);
    const val = clampPlausibleIdr(num);
    if (val !== null) {
      return val;
    }
  }

  const formattedMatch = SALARY_FORMATTED_MILLIONS_REGEX.exec(sanitizedWithoutUpperBound);
  if (formattedMatch?.[1]) {
    const num = parseNumericSalaryToken(formattedMatch[1], false);
    const val = clampPlausibleIdr(num);
    if (val !== null) {
      return val;
    }
  }

  return null;
}

interface ClusterRule {
  pattern: RegExp;
  weight: number;
}

const CLUSTER_ORDER: readonly CategoryCluster[] = [
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
];

const CLUSTER_RULES: Readonly<Record<CategoryCluster, readonly ClusterRule[]>> = {
  "software-it": [
    {
      pattern:
        /\b(?:software\s+engineer|software\s+developer|full[- ]?stack|back[- ]?end|front[- ]?end|web\s+developer|web\s+dev|mobile\s+developer|mobile\s+dev|android\s+developer|ios\s+developer|devops|sre|site\s+reliability|qa\s+engineer|quality\s+assurance|sdet|automation\s+qa|cloud\s+engineer|platform\s+engineer|programmer|sysadmin|system\s+administrator|system\s+analyst|it\s+support|it\s+helpdesk|helpdesk|network\s+engineer|cyber\s*security|security\s+engineer|pengembang\s+(?:web|software|aplikasi|backend|frontend|mobile|sistem))\b/i,
      weight: 5,
    },
    {
      pattern:
        /\b(?:software|developer|coding|api|microservice|qa|android|ios|web\s+dev(?:eloper)?|web\s+engineer|web\s+programming|teknik\s+informatika|ilmu\s+komputer|teknologi\s+informasi)\b/i,
      weight: 2,
    },
  ],
  "data-analytics": [
    {
      pattern:
        /\b(?:data\s+anal(?:yst|is)|analis\s+data|data\s+scientist|data\s+science|data\s+engineer|analytics\s+engineer|business\s+intelligence|bi\s+analyst|bi\s+developer|machine\s+learning|ml\s+engineer|ai\s+engineer|data\s+analytics|data\s+analysis|analisis\s+data|big\s+data|statistician)\b/i,
      weight: 5,
    },
    {
      pattern: /\b(?:analytics|bi|visualisasi\s+data|data\s+visualization|statistika)\b/i,
      weight: 2,
    },
  ],
  "uiux-design": [
    {
      pattern:
        /\b(?:ui\s*\/?\s*ux(?:\s+design(?:er)?)?|uiux|ui\s+design(?:er)?|ux\s+design(?:er)?|ux\s+researcher|ux\s+writ(?:er|ing)|content\s+design(?:er)?|product\s+design(?:er)?|graphic\s+design(?:er)?|desain\s+grafis|desainer\s+grafis|visual\s+design(?:er)?|creative\s+design(?:er)?|motion\s+design(?:er)?|brand\s+design(?:er)?|illustrator|video\s+editor)\b/i,
      weight: 6,
    },
    {
      pattern: /\b(?:desain|desainer|designer|wirefram|prototyp|multimedia)\b/i,
      weight: 2,
    },
  ],
  "digital-marketing": [
    {
      pattern:
        /\b(?:digital\s+marketing|performance\s+marketing|growth\s+marketing|social\s+media|media\s+sosial|sosial\s+media|content\s+marketing|content\s+creator|content\s+writer|content\s+writing|penulis\s+konten|copywriter|copywriting|seo|sem|media\s+buyer|ads\s+specialist|kol\s+specialist|influencer\s+marketing|crm\s+specialist|email\s+marketing|pemasaran\s+digital)\b/i,
      weight: 5,
    },
    {
      pattern: /\b(?:marketing|pemasaran|brand\s+marketing|campaign|ads)\b/i,
      weight: 2,
    },
  ],
  "product-ops": [
    {
      pattern:
        /\b(?:product\s+manager|product\s+owner|associate\s+product\s+manager|apm|product\s+management|product\s+ops|project\s+manager|project\s+coordinator|scrum\s+master|business\s+development|bizdev|busdev|business\s+analyst|operations|operasional|supply\s+chain|logistics|logistik|procurement|purchasing|vendor\s+management|customer\s+success|general\s+affairs)\b/i,
      weight: 5,
    },
    {
      pattern: /\b(?:sales|partnership|kemitraan|warehouse|gudang|program\s+management)\b/i,
      weight: 2,
    },
  ],
  "finance-admin": [
    {
      pattern:
        /\b(?:finance|keuangan|accounting|akuntansi|akuntan|tax|taxation|perpajakan|pajak|audit|auditor|bookkeeper|pembukuan|payroll|treasury|(?:de(?:sk|sc)|tele)\s*collect(?:or|ion)|administrasi|administrative|sekretaris|secretary|human\s+resources|human\s+resource|hrd|hrga|people\s+ops|talent\s+acquisition|recruiter|rekrutmen)\b/i,
      weight: 5,
    },
    {
      pattern: /\b(?:admin|hr|laporan\s+keuangan|anggaran|invoicing|billing)\b/i,
      weight: 2,
    },
  ],
};

function inferCluster(
  text: string,
  skillClusters: readonly CategoryCluster[],
): CategoryCluster | null {
  const scores: Record<CategoryCluster, number> = {
    "software-it": 0,
    "data-analytics": 0,
    "uiux-design": 0,
    "digital-marketing": 0,
    "product-ops": 0,
    "finance-admin": 0,
  };

  for (const cluster of CLUSTER_ORDER) {
    for (const rule of CLUSTER_RULES[cluster]) {
      if (rule.pattern.test(text)) {
        scores[cluster] += rule.weight;
      }
    }
  }

  for (const skillCluster of skillClusters) {
    scores[skillCluster] += 2;
  }

  let bestCluster: CategoryCluster | null = null;
  let bestScore = 0;

  for (const cluster of CLUSTER_ORDER) {
    if (scores[cluster] > bestScore) {
      bestScore = scores[cluster];
      bestCluster = cluster;
    }
  }

  return bestScore > 0 ? bestCluster : null;
}

const ROLE_STOPWORDS: Readonly<Record<string, true>> = {
  // Indonesian conversational words
  cari: true,
  carikan: true,
  mencari: true,
  tolong: true,
  bantu: true,
  lowongan: true,
  loker: true,
  kerja: true,
  pekerjaan: true,
  posisi: true,
  role: true,
  karir: true,
  karier: true,
  kerjaan: true,
  bidang: true,
  spesialis: true,
  nyari: true,
  info: true,
  memerlukan: true,
  menguasai: true,
  dibutuhkan: true,
  skill: true,
  keahlian: true,
  kemampuan: true,
  yang: true,
  yg: true,
  bisa: true,
  dapat: true,
  di: true,
  ke: true,
  dari: true,
  untuk: true,
  buat: true,
  bagi: true,
  dengan: true,
  dgn: true,
  sama: true,
  dan: true,
  atau: true,
  serta: true,
  ada: true,
  apakah: true,
  gak: true,
  nggak: true,
  ga: true,
  engga: true,
  enggak: true,
  tidak: true,
  tdk: true,
  mau: true,
  ingin: true,
  pengen: true,
  butuh: true,
  sedang: true,
  lagi: true,
  sekitar: true,
  area: true,
  daerah: true,
  wilayah: true,
  kota: true,
  domisili: true,
  penempatan: true,
  berbasis: true,
  khusus: true,
  punya: true,
  memiliki: true,
  pakai: true,
  menggunakan: true,
  juga: true,
  aja: true,
  saja: true,
  dong: true,
  nih: true,
  ya: true,
  kah: true,
  per: true,
  bulan: true,
  bln: true,
  tahun: true,
  thn: true,
  pengalaman: true,
  minimal: true,
  minimum: true,
  min: true,
  maksimal: true,
  max: true,
  gaji: true,
  salary: true,
  uang: true,
  saku: true,
  tunjangan: true,
  upah: true,
  penghasilan: true,
  diatas: true,
  atas: true,
  mulai: true,
  juta: true,
  jt: true,
  ribu: true,
  rb: true,
  rp: true,
  idr: true,
  // English conversational stopwords
  find: true,
  search: true,
  looking: true,
  for: true,
  job: true,
  jobs: true,
  vacancy: true,
  vacancies: true,
  opening: true,
  openings: true,
  position: true,
  positions: true,
  with: true,
  and: true,
  or: true,
  in: true,
  at: true,
  near: true,
  around: true,
  the: true,
  a: true,
  an: true,
  to: true,
  of: true,
  who: true,
  that: true,
  can: true,
  apply: true,
  only: true,
  plus: true,
};

const ROLE_STRIP_PATTERNS: readonly RegExp[] = [
  // Matched salary expressions
  new RegExp(SALARY_RANGE_UNIT_REGEX.source, "gi"),
  new RegExp(UPPER_BOUND_SALARY_PHRASE_REGEX.source, "gi"),
  new RegExp(SALARY_SINGLE_UNIT_REGEX.source, "gi"),
  new RegExp(SALARY_BARE_CUED_REGEX.source, "gi"),
  new RegExp(SALARY_FORMATTED_MILLIONS_REGEX.source, "g"),
  // Work modes
  new RegExp(NOT_REMOTE_WORK_MODE_REGEX.source, "gi"),
  new RegExp(HYBRID_WORK_MODE_REGEX.source, "gi"),
  new RegExp(REMOTE_WORK_MODE_REGEX.source, "gi"),
  new RegExp(ONSITE_WORK_MODE_REGEX.source, "gi"),
  // Employment types
  new RegExp(INTERNSHIP_EMP_REGEX.source, "gi"),
  new RegExp(PART_TIME_EMP_REGEX.source, "gi"),
  new RegExp(FREELANCE_EMP_REGEX.source, "gi"),
  new RegExp(CONTRACT_EMP_REGEX.source, "gi"),
  new RegExp(FULL_TIME_EMP_REGEX.source, "gi"),
  // Experience level modifiers
  /\b(?:fresh\s*grad(?:uate)?|freshgrad|lulusan\s+baru|baru\s+lulus|entry[- ]?level|pemula|tanpa\s+pengalaman|no\s+experience)\b/gi,
  /\b(?:mahasiswa|student|semester(?:\s*(?:\d+|akhir|tua))?|kuliah|tingkat\s+akhir)\b/gi,
  /\b(?:senior|sr\.?|junior|jr\.?|mid[- ]?level|middle|menengah)\b/gi,
  /\b\d+(?:\s*[-–to]+\s*\d+)?\+?\s*(?:tahun|thn|years?|yrs?|bulan|bln|months?)\b/gi,
];

function extractRoleTerms(rawText: string, matchedSkills: readonly string[]): string[] {
  let cleaned = rawText.toLowerCase();

  for (const pattern of ROLE_STRIP_PATTERNS) {
    cleaned = cleaned.replace(pattern, " ");
  }

  for (const cityRule of CITY_RULES) {
    cleaned = cleaned.replace(new RegExp(cityRule.pattern.source, "gi"), " ");
  }

  cleaned = cleaned
    .replace(/[?!,;:"'()[\]{}<>|\\*~`–—+>=]+/g, " ")
    .replace(/(?:^|\s)&+(?:\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return [];
  }

  const allowSingleR = matchedSkills.includes("R");
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const rawToken of cleaned.split(" ")) {
    const token = rawToken.replace(/^[/-]+|[./-]+$/g, "").replace(/^\.(?!net$)/i, "");
    if (!token) {
      continue;
    }
    if (Object.hasOwn(ROLE_STOPWORDS, token)) {
      continue;
    }
    if (/^\d+$/.test(token)) {
      continue;
    }
    if (token.length === 1 && !(allowSingleR && token === "r") && token !== "c") {
      continue;
    }
    if (!seen.has(token)) {
      seen.add(token);
      terms.push(token);
    }
  }

  return terms;
}

const CLUSTER_CHIP_LABELS: Readonly<Record<CategoryCluster, string>> = {
  "software-it": "Software & IT",
  "data-analytics": "Data & Analytics",
  "uiux-design": "UI/UX & Desain",
  "digital-marketing": "Digital Marketing",
  "product-ops": "Product & Ops",
  "finance-admin": "Finance & Admin",
};

const EMPLOYMENT_TYPE_CHIP_LABELS: Readonly<Record<EmploymentType, string>> = {
  internship: "Magang",
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Kontrak",
  freelance: "Freelance",
};

const WORK_MODE_CHIP_LABELS: Readonly<Record<WorkMode, string>> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
};

const EXPERIENCE_LEVEL_CHIP_LABELS: Readonly<Record<ExperienceLevel, string>> = {
  intern: "Mahasiswa / Magang",
  fresh_grad: "Fresh Graduate",
  junior: "Junior",
  mid: "Menengah",
  senior: "Senior",
};

function formatSalaryMinChipLabel(salaryMin: number): string {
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
  const thousands = Math.round(salaryMin / 1_000);
  return `Min. Rp ${thousands} rb`;
}

function buildDetectedChips(filters: {
  cluster: CategoryCluster | null;
  employmentTypes: readonly EmploymentType[];
  workModes: readonly WorkMode[];
  city: string | null;
  experienceLevel: ExperienceLevel | null;
  skills: readonly string[];
  salaryMin: number | null;
}): DetectedFilterChip[] {
  const chips: DetectedFilterChip[] = [];

  if (filters.cluster) {
    chips.push({
      key: "cluster",
      value: filters.cluster,
      label: CLUSTER_CHIP_LABELS[filters.cluster],
    });
  }

  for (const employmentType of filters.employmentTypes) {
    chips.push({
      key: "employmentType",
      value: employmentType,
      label: EMPLOYMENT_TYPE_CHIP_LABELS[employmentType],
    });
  }

  for (const workMode of filters.workModes) {
    chips.push({
      key: "workMode",
      value: workMode,
      label: WORK_MODE_CHIP_LABELS[workMode],
    });
  }

  if (filters.city) {
    chips.push({
      key: "city",
      value: filters.city,
      label: filters.city,
    });
  }

  if (filters.experienceLevel) {
    chips.push({
      key: "experienceLevel",
      value: filters.experienceLevel,
      label: EXPERIENCE_LEVEL_CHIP_LABELS[filters.experienceLevel],
    });
  }

  for (const skill of filters.skills) {
    chips.push({
      key: "skill",
      value: skill,
      label: skill,
    });
  }

  if (filters.salaryMin !== null) {
    chips.push({
      key: "salaryMin",
      value: String(filters.salaryMin),
      label: formatSalaryMinChipLabel(filters.salaryMin),
    });
  }

  return chips;
}

/**
 * Parses Indonesian and English natural-language student career queries into structured
 * catalog filters and search terms using deterministic rules (0 LLM calls).
 */
export function parseNaturalLanguageQuery(query: string): ParsedNlFilters {
  const rawQuery = typeof query === "string" ? query.slice(0, 500) : "";
  const workingText = rawQuery.trim().replace(/\s+/g, " ");
  const normalizedQuery = normalizeSearchQueryText(rawQuery);

  if (!workingText || !normalizedQuery) {
    return {
      rawQuery,
      normalizedQuery,
      roleTerms: [],
      skills: [],
      cluster: null,
      workMode: null,
      workModes: [],
      employmentType: null,
      employmentTypes: [],
      experienceLevel: null,
      city: null,
      salaryMin: null,
      detectedChips: [],
    };
  }

  const workModes = extractWorkModes(workingText);
  const workMode = workModes.length === 1 ? (workModes[0] ?? null) : null;
  const employmentTypes = extractEmploymentTypes(workingText);
  const employmentType = employmentTypes.length === 1 ? (employmentTypes[0] ?? null) : null;
  const experienceLevel = extractExperienceLevel(workingText);
  const city = extractCity(workingText);
  const salaryMin = extractSalaryMin(workingText);
  const { skills, skillClusters } = extractSkillsFromText(workingText);
  const cluster = inferCluster(workingText, skillClusters);
  const roleTerms = extractRoleTerms(workingText, skills);
  const detectedChips = buildDetectedChips({
    cluster,
    employmentTypes,
    workModes,
    city,
    experienceLevel,
    skills,
    salaryMin,
  });

  return {
    rawQuery,
    normalizedQuery,
    roleTerms,
    skills,
    cluster,
    workMode,
    workModes,
    employmentType,
    employmentTypes,
    experienceLevel,
    city,
    salaryMin,
    detectedChips,
  };
}
