import { createHash } from "node:crypto";
import {
  type CategoryCluster,
  DEFAULT_EMBEDDING_MODEL,
  type EmploymentType,
  type ExperienceLevel,
  type WorkMode,
} from "@lamarin/db";
import * as cheerio from "cheerio";
import { sanitizeExternalJobUrl, sanitizeLogoUrl } from "../polite-http";
import type { NormalizedJobRecord, RawScrapedJob } from "../types";
import { parseSalaryRange } from "./salary";
import { extractCanonicalSkills, getSkillClusterMap } from "./skills";

export const MAX_SUMMARY_LENGTH = 260;

const HTML_NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  bull: " ",
  middot: " ",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

function stripControlCharacters(text: string): string {
  let needsClean = false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      needsClean = true;
      break;
    }
  }
  if (!needsClean) {
    return text;
  }

  let out = "";
  let sliceStart = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      if (i > sliceStart) {
        out += text.slice(sliceStart, i);
      }
      sliceStart = i + 1;
    }
  }
  if (sliceStart < text.length) {
    out += text.slice(sliceStart);
  }
  return out;
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 32 && cp <= 0x10ffff && (cp < 0x7f || cp > 0x9f)
        ? String.fromCodePoint(cp)
        : " ";
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 32 && cp <= 0x10ffff && (cp < 0x7f || cp > 0x9f)
        ? String.fromCodePoint(cp)
        : " ";
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => {
      const key = name.toLowerCase();
      return Object.hasOwn(HTML_NAMED_ENTITIES, key) ? (HTML_NAMED_ENTITIES[key] ?? match) : match;
    });
}

export function stripHtmlToText(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") {
    return "";
  }

  let text = raw;
  if (/<[a-z!/]/i.test(text)) {
    const $ = cheerio.load(text);
    $("script, style, noscript, iframe, svg").remove();
    $("br").replaceWith("\n");
    $("li").prepend("\n- ");
    $("p, div, ul, ol, h1, h2, h3, h4, h5, h6, tr, section, article, blockquote").append("\n");
    text = $.root().text();
  } else {
    text = decodeHtmlEntities(text);
  }

  const cleaned = stripControlCharacters(text);
  // Normalize whitespace per line without collapsing paragraph boundaries completely
  return cleaned
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1] !== ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeWorkMode(input: {
  workModeHint?: string | null;
  locationRaw?: string | null;
  title?: string;
  descriptionRaw?: string;
}): WorkMode {
  const candidates = [
    input.workModeHint ?? "",
    input.locationRaw ?? "",
    input.title ?? "",
    (input.descriptionRaw ?? "").slice(0, 1200),
  ];

  for (const raw of candidates) {
    const text = raw.trim().toLowerCase();
    if (!text) {
      continue;
    }

    if (
      /\b(?:hybrid|hibrida|wfo\s*[&/]\s*wfh|wfh\s*[&/]\s*wfo|remote\s*[&/]\s*onsite|flexible\s+working\s+arrangement)\b/i.test(
        text,
      )
    ) {
      return "hybrid";
    }

    if (/\b(?:bukan\s+remote|not\s+remote|no\s+remote|non-remote)\b/i.test(text)) {
      return "onsite";
    }

    if (
      /\b(?:remote|wfh|wfa|work\s+from\s+home|work\s+from\s+anywhere|fully\s+remote|100%\s*remote|jarak\s+jauh)\b/i.test(
        text,
      )
    ) {
      return "remote";
    }

    if (
      /\b(?:onsite|on-site|on\s+site|wfo|work\s+from\s+office|in-office|in\s+office|di\s+kantor)\b/i.test(
        text,
      )
    ) {
      return "onsite";
    }
  }

  return "onsite";
}

const INTERNSHIP_KEYWORD_REGEX =
  /\b(?:internship|intern|internsip|magang|pkl|praktik\s+kerja|kampus\s+merdeka|msib|co-op|apprentice)\b/i;

export function normalizeEmploymentType(input: {
  employmentTypeHint?: string | null;
  title?: string;
  descriptionRaw?: string;
}): EmploymentType {
  const titleText = (input.title ?? "").trim().toLowerCase();
  if (titleText && INTERNSHIP_KEYWORD_REGEX.test(titleText)) {
    return "internship";
  }

  const hintText = (input.employmentTypeHint ?? "").trim().toLowerCase();
  const hasMultiTagNonInternHint =
    hintText.length > 0 &&
    /\b(?:full_time|full-time|full\s+time|penuh\s+waktu|permanent|contract|kontrak|pkwt)\b/i.test(
      hintText,
    ) &&
    INTERNSHIP_KEYWORD_REGEX.test(hintText);

  const effectiveHint = hasMultiTagNonInternHint
    ? (hintText.split(/[,/|]/)[0]?.trim() ?? hintText)
    : (input.employmentTypeHint ?? "");

  const candidates = [effectiveHint, input.title ?? "", (input.descriptionRaw ?? "").slice(0, 800)];

  for (let idx = 0; idx < candidates.length; idx += 1) {
    const text = (candidates[idx] ?? "").trim().toLowerCase();
    if (!text) {
      continue;
    }

    const skipMixedHintIntern = idx === 0 && hasMultiTagNonInternHint;
    if (!skipMixedHintIntern && INTERNSHIP_KEYWORD_REGEX.test(text)) {
      return "internship";
    }

    if (/\b(?:freelance|pekerja\s+lepas|project-based|project\s+based)\b/i.test(text)) {
      return "freelance";
    }

    if (/\b(?:part_time|part-time|part\s+time|paruh\s+waktu)\b/i.test(text)) {
      return "part_time";
    }

    if (/\b(?:contract|kontrak|pkwt|fixed-term|fixed\s+term|outsourcing)\b/i.test(text)) {
      return "contract";
    }

    if (
      /\b(?:full_time|full-time|full\s+time|purna\s+waktu|permanent|pegawai\s+tetap|pkwtt)\b/i.test(
        text,
      )
    ) {
      return "full_time";
    }
  }

  return "full_time";
}

export function normalizeExperienceLevel(input: {
  title?: string;
  descriptionRaw?: string;
  employmentType?: EmploymentType;
  experienceHint?: string | null;
}): ExperienceLevel {
  const title = (input.title ?? "").trim();
  const hint = (input.experienceHint ?? "").trim();
  const combinedHead = `${hint} ${title}`.toLowerCase();

  if (
    input.employmentType === "internship" ||
    /\b(?:internship|intern|magang|pkl|kampus\s+merdeka|msib)\b/i.test(combinedHead)
  ) {
    return "intern";
  }

  if (
    /\b(?:senior|sr\.?|principal|staff\s+engineer|tech\s+lead|team\s+lead|lead\s+|head\s+of|director|\bvp\b|architect)\b/i.test(
      combinedHead,
    )
  ) {
    return "senior";
  }

  if (/\b(?:junior|jr\.?|entry[- ]level|associate)\b/i.test(combinedHead)) {
    return "junior";
  }

  if (
    /\b(?:fresh\s*grad(?:uate)?|lulusan\s+baru|management\s+trainee|mt\b|odp\b|mdp\b|trainee|graduate\s+program)\b/i.test(
      combinedHead,
    )
  ) {
    return "fresh_grad";
  }

  if (/\b(?:mid[- ]?level|middle|intermediate)\b/i.test(combinedHead)) {
    return "mid";
  }

  const desc = (input.descriptionRaw ?? "").slice(0, 2500);
  if (
    /\b(?:fresh\s*grad(?:uate)?|lulusan\s+baru|tanpa\s+pengalaman|no\s+experience)\b/i.test(desc)
  ) {
    return "fresh_grad";
  }

  const yoeRegex =
    /(?:min(?:imal|imum)?\.?|at\s+least|pengalaman(?:\s+kerja)?\s+(?:min(?:imal)?\.?\s*)?)?(\d{1,2})\s*(?:\+|(?:-|–|to|hingga|sampai|s\/d)\s*(\d{1,2}))?\s*(?:years?|yrs?|tahun|thn)\b/gi;

  for (const match of desc.matchAll(yoeRegex)) {
    const minStr = match[1];
    const maxStr = match[2];
    if (!minStr) {
      continue;
    }
    const minYears = Number(minStr);
    const maxYears = maxStr ? Number(maxStr) : minYears;
    if (!Number.isFinite(minYears) || minYears > 30) {
      continue;
    }
    if (minYears === 0 && maxYears <= 1) {
      return "fresh_grad";
    }
    if (minYears >= 5) {
      return "senior";
    }
    if (minYears >= 3) {
      return "mid";
    }
    if (minYears >= 1) {
      return "junior";
    }
  }

  if (/\bmanager\b/i.test(combinedHead) && !/\bassistant\b/i.test(combinedHead)) {
    return "mid";
  }

  return "fresh_grad";
}

interface ClusterKeywordRule {
  pattern: RegExp;
  weight: number;
}

const CLUSTER_RULES: Readonly<Record<CategoryCluster, readonly ClusterKeywordRule[]>> = {
  "software-it": [
    {
      pattern:
        /\b(?:software\s+engineer|software\s+developer|full[- ]?stack|back[- ]?end|front[- ]?end|web\s+developer|mobile\s+developer|android\s+developer|ios\s+developer|devops|sre|site\s+reliability|qa\s+engineer|quality\s+assurance\s+engineer|sdet|automation\s+qa|cloud\s+engineer|platform\s+engineer|golang|laravel|react|next\.?js|flutter|sysadmin|system\s+administrator|it\s+support|network\s+engineer|cyber\s*security|security\s+engineer|programmer)\b/i,
      weight: 4,
    },
    {
      pattern:
        /\b(?:software|developer|coding|api|microservice|kubernetes|docker|typescript|javascript|kotlin|swift|php|java|spring\s+boot|helpdesk|troubleshooting|teknologi\s+informasi)\b/i,
      weight: 2,
    },
  ],
  "data-analytics": [
    {
      pattern:
        /\b(?:data\s+analyst|data\s+scientist|data\s+science|data\s+engineer|analytics\s+engineer|business\s+intelligence|bi\s+analyst|bi\s+developer|machine\s+learning|ml\s+engineer|ai\s+engineer|data\s+analytics|big\s+data|statistician|research\s+analyst|quantitative\s+analyst)\b/i,
      weight: 5,
    },
    {
      pattern:
        /\b(?:analytics|tableau|power\s+bi|looker|bigquery|airflow|dbt|etl|pandas|scikit-learn|spark|data\s+warehouse|data\s+pipeline|visualization|visualisasi\s+data|sql\s+query)\b/i,
      weight: 2,
    },
  ],
  "uiux-design": [
    {
      pattern:
        /\b(?:ui\s*\/?\s*ux|ui\s+designer|ux\s+designer|ux\s+researcher|product\s+designer|graphic\s+designer|desainer\s+grafis|visual\s+designer|creative\s+designer|motion\s+designer|brand\s+designer|illustrator|video\s+editor|art\s+director)\b/i,
      weight: 5,
    },
    {
      pattern:
        /\b(?:figma|wirefram|prototyp|design\s+system|usability\s+testing|user\s+research|adobe\s+xd|photoshop|canva|desain|ui\s+design|ux\s+design|multimedia)\b/i,
      weight: 2,
    },
  ],
  "digital-marketing": [
    {
      pattern:
        /\b(?:digital\s+marketing|performance\s+marketing|growth\s+marketing|social\s+media|content\s+marketing|content\s+creator|content\s+writer|copywriter|copywriting|seo\s+specialist|sem\s+specialist|media\s+buyer|ads\s+specialist|kol\s+specialist|influencer\s+marketing|crm\s+specialist|email\s+marketing|pemasaran\s+digital)\b/i,
      weight: 5,
    },
    {
      pattern:
        /\b(?:marketing|seo|sem|google\s+ads|meta\s+ads|tiktok\s+ads|google\s+analytics|ga4|campaign|brand\s+awareness|pemasaran|hubspot|social\s+media\s+ads)\b/i,
      weight: 2,
    },
  ],
  "product-ops": [
    {
      pattern:
        /\b(?:product\s+manager|product\s+owner|associate\s+product\s+manager|project\s+manager|project\s+coordinator|scrum\s+master|business\s+development|business\s+analyst|operations\s+(?:specialist|lead|manager|associate|staff)|supply\s+chain|logistics|logistik|procurement|purchasing|vendor\s+management|customer\s+success|general\s+affairs)\b/i,
      weight: 4,
    },
    {
      pattern:
        /\b(?:product\s+management|operations|operasional|agile|scrum|jira|prd|okr|sop|warehouse|gudang|partnership|kemitraan|merchandising|program\s+management)\b/i,
      weight: 2,
    },
  ],
  "finance-admin": [
    {
      pattern:
        /\b(?:finance|keuangan|accounting|akuntansi|akuntan|tax\s+(?:staff|specialist|consultant|officer)|perpajakan|pajak|audit(?:or)?|bookkeeper|pembukuan|payroll|treasury|accounts\s+payable|accounts\s+receivable|staf\s+administrasi|administration|administrative|sekretaris|secretary|human\s+resources|hrd|hrga|people\s+ops|talent\s+acquisition|recruiter|rekrutmen)\b/i,
      weight: 5,
    },
    {
      pattern:
        /\b(?:brevet|accurate|sap\s+fico|laporan\s+keuangan|financial\s+modeling|budgeting|anggaran|invoicing|billing|rekonsiliasi|reconciliation|admin|administrasi|pph|ppn|e-faktur|hris)\b/i,
      weight: 2,
    },
  ],
};

const CLUSTER_ORDER: readonly CategoryCluster[] = [
  "software-it",
  "data-analytics",
  "uiux-design",
  "digital-marketing",
  "product-ops",
  "finance-admin",
];

function scoreTextAgainstClusters(
  text: string,
  multiplier: number,
  scores: Record<CategoryCluster, number>,
): void {
  if (!text.trim()) {
    return;
  }
  for (const cluster of CLUSTER_ORDER) {
    for (const rule of CLUSTER_RULES[cluster]) {
      if (rule.pattern.test(text)) {
        scores[cluster] += rule.weight * multiplier;
      }
    }
  }
}

export function classifyCategoryCluster(input: {
  title: string;
  categoryHint?: string | null;
  descriptionRaw?: string;
  skills?: readonly string[];
}): CategoryCluster {
  const scores: Record<CategoryCluster, number> = {
    "software-it": 0,
    "data-analytics": 0,
    "uiux-design": 0,
    "digital-marketing": 0,
    "product-ops": 0,
    "finance-admin": 0,
  };

  scoreTextAgainstClusters(input.title, 3, scores);
  scoreTextAgainstClusters(input.categoryHint ?? "", 2, scores);
  scoreTextAgainstClusters((input.descriptionRaw ?? "").slice(0, 2200), 1, scores);

  if (input.skills && input.skills.length > 0) {
    const skillClusterMap = getSkillClusterMap();
    for (const skill of input.skills) {
      const cluster = skillClusterMap.get(skill);
      if (cluster) {
        scores[cluster] += 1.5;
      }
    }
  }

  let bestCluster: CategoryCluster = "software-it";
  let bestScore = -1;

  for (const cluster of CLUSTER_ORDER) {
    const score = scores[cluster];
    if (score > bestScore) {
      bestScore = score;
      bestCluster = cluster;
    }
  }

  return bestScore > 0 ? bestCluster : "product-ops";
}

interface CityPattern {
  canonical: string;
  pattern: RegExp;
}

const CITY_PATTERNS: readonly CityPattern[] = [
  {
    canonical: "Jakarta",
    pattern:
      /\b(?:dki\s+jakarta|jakarta(?:\s+(?:selatan|pusat|barat|timur|utara))?|(?:south|central|west|east|north)\s+jakarta|jaksel|jakpus|jakbar|jaktim|jakut|kuningan|sudirman|scbd|senayan|kemang|menteng)\b/i,
  },
  {
    canonical: "Tangerang",
    pattern:
      /\b(?:tangerang(?:\s+selatan)?|tangsel|bsd(?:\s+city)?|serpong|alam\s+sutera|karawaci|bintaro)\b/i,
  },
  { canonical: "Bekasi", pattern: /\b(?:bekasi|cikarang)\b/i },
  { canonical: "Depok", pattern: /\bdepok\b/i },
  { canonical: "Bogor", pattern: /\b(?:bogor|sentul|cibinong)\b/i },
  { canonical: "Bandung", pattern: /\b(?:bandung|cimahi)\b/i },
  { canonical: "Surabaya", pattern: /\b(?:surabaya|sidoarjo|gresik)\b/i },
  {
    canonical: "Yogyakarta",
    pattern: /\b(?:d\.?i\.?\s*yogyakarta|yogyakarta|jogja(?:karta)?|sleman|bantul)\b/i,
  },
  { canonical: "Semarang", pattern: /\bsemarang\b/i },
  { canonical: "Medan", pattern: /\bmedan\b/i },
  {
    canonical: "Bali",
    pattern: /\b(?:bali|denpasar|badung|ubud|canggu|kuta|seminyak)\b/i,
  },
  { canonical: "Malang", pattern: /\bmalang\b/i },
  { canonical: "Makassar", pattern: /\bmakassar\b/i },
  { canonical: "Palembang", pattern: /\bpalembang\b/i },
  { canonical: "Balikpapan", pattern: /\bbalikpapan\b/i },
  { canonical: "Batam", pattern: /\bbatam\b/i },
  { canonical: "Pekanbaru", pattern: /\bpekanbaru\b/i },
  { canonical: "Solo", pattern: /\b(?:solo|surakarta)\b/i },
  { canonical: "Manado", pattern: /\bmanado\b/i },
  { canonical: "Bandar Lampung", pattern: /\b(?:bandar\s+lampung|lampung)\b/i },
  { canonical: "Padang", pattern: /\bpadang\b/i },
  { canonical: "Banjarmasin", pattern: /\bbanjarmasin\b/i },
  { canonical: "Samarinda", pattern: /\bsamarinda\b/i },
  { canonical: "Pontianak", pattern: /\bpontianak\b/i },
];

export function formatCityDisplayName(city: string): string {
  const trimmed = city.replace(/\s+/g, " ").trim();
  if (!trimmed) {
    return trimmed;
  }
  const hasMixedCase = /[a-z]/.test(trimmed) && /[A-Z]/.test(trimmed);
  if (hasMixedCase) {
    return trimmed;
  }
  return trimmed
    .toLowerCase()
    .split(" ")
    .map((word) => (word.length > 0 ? `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}` : ""))
    .join(" ");
}

export function normalizeCity(
  locationRaw: string | null | undefined,
  workMode?: WorkMode,
): string | null {
  const cleaned = locationRaw?.replace(/\s+/g, " ").trim() ?? "";
  if (!cleaned) {
    return workMode === "remote" ? "Remote Global" : null;
  }

  for (const entry of CITY_PATTERNS) {
    if (entry.pattern.test(cleaned)) {
      return entry.canonical;
    }
  }

  if (/\bindonesia\b/i.test(cleaned)) {
    if (workMode === "remote" || /\bremote\b/i.test(cleaned)) {
      return "Remote Indonesia";
    }
    return "Indonesia";
  }

  if (/\b(?:anywhere|worldwide|global|remote\s+only|remote)\b/i.test(cleaned)) {
    return "Remote Global";
  }

  if (workMode === "remote" && /\b(?:apac|asia(?:\s+pacific)?|southeast\s+asia)\b/i.test(cleaned)) {
    return "Remote APAC";
  }

  const firstPart = cleaned
    .split(/[,/|]/)[0]
    ?.replace(/^(?:kota|kabupaten|kab\.?)\s+/i, "")
    .trim();

  if (!firstPart || firstPart.length > 60) {
    return null;
  }

  return formatCityDisplayName(firstPart);
}

const SUMMARY_SKIP_PREFIX_REGEX =
  /^(?:job\s+description|deskripsi\s+pekerjaan|about\s+(?:the\s+)?(?:company|us|role)|tentang\s+(?:perusahaan|posisi)|responsibilities|tanggung\s+jawab|requirements|kualifikasi|persyaratan|qualifications)\s*:?\s*$/i;

const ABBREVIATION_END_REGEX =
  /(?:^|[\s(])(?:kab|kota|kec|kel|prov|ds|jl|no|pt|cv|ud|tbk|dr|ir|prof|min|maks|dll|dsb|dkk|tsb|e\.g|i\.e|vs|approx|s\.kom|s\.si|s\.t|s\.e|s\.pd|m\.kom|st)\.$/i;

const OUT_OF_SCOPE_TITLE_REGEX =
  /\b(?:cleaning\s+service|office\s+boy|office\s+girl|pramubakti|driver|supir|sopir|kurir|courier|satpam|security\s+guard|housekeeping|maid|terapis\s+(?:refleksi|spa|pijat|massage)|spa\s+terapis|beauty\s+therapist|field\s+collection|field\s+collector|desk\s+collection|tele\s*collection|penagihan\s+lapangan|staff\s+penagihan|debt\s+collector|tukang|kuli|juru\s+parkir|steward|dishwasher|pramusaji|waiter|waitress|room\s+boy|helper\s+gudang|staff\s+gudang|(?:tim|staff|crew|helper)\s+loading|bongkar\s+muat|barback|bartender|(?:crew\s+)?barista|cook|chef|crew\s+kitchen|kitchen\s+(?:staff|crew|helper|assistant)|laundry\s+(?:staff|crew|attendant|operator)|electrician|welder|(?:staff|crew|operator)\s+packing|packing\s+(?:staff|crew)|(?:staff|crew)\s+store|store\s+(?:staff|crew)|(?:crew\s+)?sales\s+store|(?:staff|setter|helper)\s+produksi|(?:supervisor|spv|kepala)\s+(?:produksi|gudang)|teknisi\s+outlet|operator\s+(?:mesin|produksi|forklift|bordir)|kasir|cashier|kepala\s+shift|call\s+center|community\s+officer|gold\s+officer|customer\s+service|greeter|crew\s+outlet|penjaga\s+toko|pramuniaga|bcrew|fitness\s+consultant|sales\s+motoris|sales\s+lapangan|canvasser|sales\s+generalis|sales\s+mikro|sales\s+fmcg|sales\s+mala|sales\s+pla|sales\s+area|sales\s+supervisor|credit\s+marketing(?:\s+(?:officer|executive|head|staff))?|marketing\s+dana\s+tunai|marketing\s+pembiayaan|field\s+sales|direct\s+sales|telesales|telemarketing|bar\s+captain|spg|spb|promotor|tentor|guru\s+(?:bimbel|les|bahasa|mandarin|english|inggris|matematika))\b/i;

const BARE_SECURITY_GUARD_TITLE_REGEX = /^(?:staff\s+)?security(?:\s*[-–]\s*[a-z0-9\s]+)?$/i;

const IN_SCOPE_ROLE_OVERRIDE_REGEX =
  /\b(?:software|developer|engineer|programmer|analyst|data|ui\s*\/?\s*ux|design(?:er)?|marketing|seo|sem|content|product|project|finance|accounting|akuntansi|audit|tax|pajak|hr|human\s+resources|admin(?:istrasi)?|coordinator)\b/i;

const HARD_OUT_OF_SCOPE_REGEX =
  /\b(?:field\s+collect(?:or|ion)|debt\s+collect(?:or)?|credit\s+marketing(?:\s+(?:officer|executive|head|staff))?|marketing\s+dana\s+tunai|marketing\s+pembiayaan|penagihan\s+lapangan|staff\s+penagihan)\b/i;

export function isOutOfScopeJobListing(input: {
  title: string;
  categoryHint?: string | null;
  descriptionRaw?: string;
}): boolean {
  const title = input.title.trim();
  if (!title) {
    return false;
  }
  if (!OUT_OF_SCOPE_TITLE_REGEX.test(title) && !BARE_SECURITY_GUARD_TITLE_REGEX.test(title)) {
    return false;
  }
  if (HARD_OUT_OF_SCOPE_REGEX.test(title)) {
    return true;
  }
  return !IN_SCOPE_ROLE_OVERRIDE_REGEX.test(title);
}

function splitSentencesSafely(line: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch !== "." && ch !== "!" && ch !== "?") {
      continue;
    }

    const next = line[i + 1];
    if (next !== undefined && !/\s/.test(next)) {
      continue;
    }

    const candidate = line.slice(start, i + 1).trim();
    if (ch === "." && ABBREVIATION_END_REGEX.test(candidate)) {
      continue;
    }

    let nextIdx = i + 1;
    while (nextIdx < line.length && /\s/.test(line[nextIdx] ?? "")) {
      nextIdx += 1;
    }

    if (nextIdx >= line.length) {
      if (candidate.length > 0) {
        sentences.push(candidate);
      }
      start = line.length;
      break;
    }

    if (/[A-Z0-9"'(]/.test(line[nextIdx] ?? "")) {
      if (candidate.length > 0) {
        sentences.push(candidate);
      }
      start = nextIdx;
    }
  }

  if (start < line.length) {
    const tail = line.slice(start).trim();
    if (tail.length > 0) {
      sentences.push(tail);
    }
  }

  return sentences;
}

function truncateGracefully(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  const sliced = text.slice(0, maxLength - 3);
  const lastSpace = sliced.lastIndexOf(" ");
  let boundary = lastSpace >= Math.floor(maxLength * 0.6) ? sliced.slice(0, lastSpace) : sliced;

  const lastOpenParen = boundary.lastIndexOf("(");
  const lastCloseParen = boundary.lastIndexOf(")");
  if (lastOpenParen > lastCloseParen && lastOpenParen >= Math.floor(maxLength * 0.45)) {
    boundary = boundary.slice(0, lastOpenParen);
  }

  return `${boundary.replace(/[,.;:\s(-]+$/, "")}...`;
}

export function buildSummaryShort(input: {
  title: string;
  companyName: string;
  city?: string | null;
  workMode?: WorkMode;
  employmentType?: EmploymentType;
  requiredSkills?: readonly string[];
  skills?: readonly string[];
  cleanDescription?: string | null;
  descriptionRaw?: string | null;
}): string {
  const cleanedInput = stripHtmlToText(input.cleanDescription ?? input.descriptionRaw ?? "");
  const activeSkills = input.requiredSkills ?? input.skills ?? [];

  const lines = cleanedInput
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((line) => line.length >= 20 && !SUMMARY_SKIP_PREFIX_REGEX.test(line));

  const sentences: string[] = [];
  for (const line of lines) {
    const parts = splitSentencesSafely(line)
      .map((s) => s.trim())
      .filter((s) => s.length >= 24 && !SUMMARY_SKIP_PREFIX_REGEX.test(s));
    for (const part of parts) {
      sentences.push(part);
      if (sentences.length >= 2) {
        break;
      }
    }
    if (sentences.length >= 2) {
      break;
    }
  }

  if (sentences.length > 0) {
    const first = sentences[0] ?? "";
    const second = sentences[1] ?? "";
    const combined =
      second && first.length + 1 + second.length <= MAX_SUMMARY_LENGTH
        ? `${first} ${second}`
        : first;
    const finalized = truncateGracefully(combined.replace(/[<>]/g, ""), MAX_SUMMARY_LENGTH);
    if (finalized.length >= 24) {
      return finalized;
    }
  }

  const workLabel =
    input.workMode === "remote" ? "Remote" : input.workMode === "hybrid" ? "Hybrid" : "Onsite";
  const empLabel =
    input.employmentType === "internship"
      ? "Magang"
      : input.employmentType === "contract"
        ? "Kontrak"
        : input.employmentType === "part_time"
          ? "Part-Time"
          : input.employmentType === "freelance"
            ? "Freelance"
            : "Full-Time";
  const locationPart = input.city ? ` di ${input.city}` : "";
  const skillPart =
    activeSkills.length > 0 ? ` Fokus keahlian: ${activeSkills.slice(0, 4).join(", ")}.` : "";

  const synthesized = `Posisi ${input.title} (${empLabel}, ${workLabel}) di ${input.companyName}${locationPart}.${skillPart}`;
  return truncateGracefully(synthesized.replace(/[<>]/g, ""), MAX_SUMMARY_LENGTH);
}

export function computeJobContentHash(input: {
  title: string;
  companyName: string;
  city: string | null;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  salaryMin: number | null;
  salaryMax: number | null;
  requiredSkills: readonly string[];
  descriptionRaw: string;
}): string {
  const normalizedSkills = [...input.requiredSkills]
    .map((s) => s.trim().toLowerCase())
    .sort()
    .join(",");
  const descriptionTrimmed = input.descriptionRaw.replace(/\s+/g, " ").trim().slice(0, 4000);

  const canonicalPayload = [
    input.title.trim().toLowerCase(),
    input.companyName.trim().toLowerCase(),
    (input.city ?? "").trim().toLowerCase(),
    input.workMode,
    input.employmentType,
    input.categoryCluster,
    input.salaryMin === null ? "" : String(input.salaryMin),
    input.salaryMax === null ? "" : String(input.salaryMax),
    normalizedSkills,
    descriptionTrimmed,
  ].join("|");

  return createHash("sha256").update(canonicalPayload).digest("hex");
}

function parsePostedAt(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function normalizeJob(raw: RawScrapedJob): NormalizedJobRecord {
  const safeSourceUrl = sanitizeExternalJobUrl(raw.sourceUrl);
  if (!safeSourceUrl) {
    throw new Error(
      `Invalid or unsafe sourceUrl for ${raw.sourcePortal}:${raw.externalId}: ${raw.sourceUrl}`,
    );
  }

  const title = stripHtmlToText(raw.title).replace(/\s+/g, " ").trim();
  const companyName = stripHtmlToText(raw.companyName).replace(/\s+/g, " ").trim() || "Perusahaan";

  if (!title) {
    throw new Error(`Missing job title for ${raw.sourcePortal}:${raw.externalId}`);
  }

  const cleanedBody = stripHtmlToText(raw.descriptionRaw);
  const cleanedQual = stripHtmlToText(raw.qualificationsText);
  const combinedDescription = [cleanedBody, cleanedQual]
    .filter((part) => part.length > 0)
    .join("\n\n")
    .trim();

  const descriptionRaw =
    combinedDescription ||
    `${title} di ${companyName}${raw.locationRaw ? ` (${stripHtmlToText(raw.locationRaw)})` : ""}.`;

  const skillsResult = extractCanonicalSkills(`${title}\n${descriptionRaw}`, raw.rawSkills);

  const salary = parseSalaryRange({
    salaryText: raw.salaryText,
    salaryMin: raw.salaryMin,
    salaryMax: raw.salaryMax,
    salaryCurrency: raw.salaryCurrency,
  });

  const workMode = normalizeWorkMode({
    workModeHint: raw.workModeHint,
    locationRaw: raw.locationRaw,
    title,
    descriptionRaw,
  });

  const employmentType = normalizeEmploymentType({
    employmentTypeHint: raw.employmentTypeHint,
    title,
    descriptionRaw,
  });

  const experienceLevel = normalizeExperienceLevel({
    title,
    descriptionRaw,
    employmentType,
  });

  const categoryCluster = classifyCategoryCluster({
    title,
    categoryHint: raw.categoryHint,
    descriptionRaw,
    skills: [...skillsResult.requiredSkills, ...skillsResult.preferredSkills],
  });

  const locationRaw = raw.locationRaw ? stripHtmlToText(raw.locationRaw) || null : null;
  const city = normalizeCity(locationRaw, workMode);
  const summaryShort = buildSummaryShort({
    title,
    companyName,
    city,
    workMode,
    employmentType,
    requiredSkills: skillsResult.requiredSkills,
    cleanDescription: descriptionRaw,
  });

  const contentHash = computeJobContentHash({
    title,
    companyName,
    city,
    workMode,
    employmentType,
    categoryCluster,
    salaryMin: salary.salaryMin,
    salaryMax: salary.salaryMax,
    requiredSkills: skillsResult.requiredSkills,
    descriptionRaw,
  });

  return {
    sourcePortal: raw.sourcePortal,
    externalId: raw.externalId.trim(),
    sourceUrl: safeSourceUrl,
    contentHash,
    title,
    companyName,
    companyLogoUrl: sanitizeLogoUrl(raw.companyLogoUrl),
    locationRaw,
    city,
    workMode,
    employmentType,
    categoryCluster,
    experienceLevel,
    salaryMin: salary.salaryMin,
    salaryMax: salary.salaryMax,
    salaryCurrency: salary.salaryCurrency,
    descriptionRaw,
    summaryShort,
    requiredSkills: skillsResult.requiredSkills,
    preferredSkills: skillsResult.preferredSkills,
    requirementsJson: {
      qualificationsExcerpt: cleanedQual ? cleanedQual.slice(0, 1200) : null,
      rawSkills: (raw.rawSkills ?? []).slice(0, 25),
      ...(raw.rawMeta ? { portalMeta: raw.rawMeta } : {}),
    },
    postedAt: parsePostedAt(raw.postedAt),
    isFeatured: Boolean(raw.isFeatured),
    embeddingModel: DEFAULT_EMBEDDING_MODEL,
  };
}
