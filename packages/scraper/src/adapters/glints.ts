import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import * as cheerio from "cheerio";
import { z } from "zod";
import { isForeignLocationJob, isOutOfScopeJobListing } from "../normalizer/classifier";
import { PORTAL_HOST_ALLOWLIST, politeFetch, redactScraperErrorMessage } from "../polite-http";
import type {
  AdapterFetchOptions,
  AdapterFetchResult,
  JobScraperAdapter,
  RawScrapedJob,
} from "../types";
import {
  clampAdapterLimit,
  firstNonEmpty,
  MAX_PER_COMPANY_PER_PORTAL,
  sanitizeSlugSegment,
} from "./shared";

const execFileAsync = promisify(execFile);

const DEFAULT_GLINTS_PLAYWRIGHT_TIMEOUT_MS = 40 * 60 * 1000;
const DEFAULT_GLINTS_PYTHON_BIN_CANDIDATES = [
  process.env.GLINTS_PYTHON_BIN,
  process.env.VIRTUAL_ENV ? path.join(process.env.VIRTUAL_ENV, "bin", "python") : undefined,
  "/home/schomeserver/job-scraper-test/.venv/bin/python",
  "python3",
] as const;

const glintsHarvestItemSchema = z.object({
  externalId: z.string().min(1),
  sourceUrl: z.string().url(),
  title: z.string().min(1),
  companyName: z.string().min(1),
  companyLogoUrl: z.string().optional().nullable(),
  locationRaw: z.string().optional().nullable(),
  salaryText: z.string().optional().nullable(),
  workTypeText: z.string().optional().nullable(),
  workModeHint: z.string().optional().nullable(),
  categoryHint: z.string().optional().nullable(),
  descriptionRaw: z.string().min(10),
  postedAt: z.string().optional().nullable(),
  isFeatured: z.boolean().optional(),
});

const glintsHarvestEnvelopeSchema = z.object({
  status: z.enum(["success", "partial", "failed"]),
  warnings: z.array(z.string()).default([]),
  errorSummary: z.string().nullable().default(null),
  jobs: z.array(glintsHarvestItemSchema).default([]),
});

export interface GlintsAdapterDeps {
  runHarvester?: (options: { limit: number; timeoutMs: number }) => Promise<string>;
}

function resolveGlintsPythonBin(): string {
  for (const candidate of DEFAULT_GLINTS_PYTHON_BIN_CANDIDATES) {
    if (!candidate) continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (trimmed.includes(path.sep)) {
      if (existsSync(trimmed)) return trimmed;
    } else {
      return trimmed;
    }
  }
  return "python3";
}

function resolveGlintsScriptPath(): string {
  const custom = process.env.GLINTS_PLAYWRIGHT_SCRIPT?.trim();
  if (custom) return custom;
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, "../../scripts/glints_playwright_harvest.py");
}

export async function runDefaultGlintsHarvester(options: {
  limit: number;
  timeoutMs: number;
}): Promise<string> {
  const pythonBin = resolveGlintsPythonBin();
  const scriptPath = resolveGlintsScriptPath();
  if (!existsSync(scriptPath)) {
    throw new Error(`Glints Playwright script not found at ${scriptPath}`);
  }
  const { stdout } = await execFileAsync(pythonBin, [scriptPath, `--limit=${options.limit}`], {
    timeout: options.timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
  });
  return stdout;
}

const CHALLENGE_MARKERS = [
  "cf-browser-verification",
  "just a moment",
  "enable javascript and cookies",
  "__cf_chl_",
  "attention required!",
];

function isBotChallengePage(status: number, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) {
    return true;
  }
  const lower = html.slice(0, 8000).toLowerCase();
  return CHALLENGE_MARKERS.some((marker) => lower.includes(marker));
}

function parseGlintsJobUrl(href: string): {
  externalId: string;
  canonicalUrl: string;
} | null {
  try {
    const parsed = new URL(href, "https://glints.com");
    if (parsed.hostname !== "glints.com" && parsed.hostname !== "www.glints.com") {
      return null;
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    const jobsIndex = segments.indexOf("jobs");
    if (jobsIndex === -1) {
      return null;
    }

    const afterJobs = segments.slice(jobsIndex + 1);
    if (afterJobs.length >= 2) {
      const slug = sanitizeSlugSegment(afterJobs[0] ?? "job") || "job";
      const externalId = afterJobs[afterJobs.length - 1]?.trim() ?? "";
      if (!externalId) {
        return null;
      }
      return {
        externalId,
        canonicalUrl: `https://glints.com/id/opportunities/jobs/${encodeURIComponent(slug)}/${encodeURIComponent(externalId)}`,
      };
    }

    if (afterJobs.length === 1) {
      const externalId = afterJobs[0]?.trim() ?? "";
      if (!externalId || externalId === "explore") {
        return null;
      }
      return {
        externalId,
        canonicalUrl: `https://glints.com/id/opportunities/jobs/${encodeURIComponent(externalId)}`,
      };
    }

    return null;
  } catch {
    return null;
  }
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function cleanGlintsCompanyName(rawCompanyName: string, locationRaw: string): string {
  const company = collapseWhitespace(rawCompanyName);
  const location = collapseWhitespace(locationRaw);
  if (!company) {
    return "";
  }
  if (!location || company.length <= location.length) {
    return company;
  }

  if (company.endsWith(location)) {
    const prefix = company.slice(0, company.length - location.length);
    // Only strip when glued directly without whitespace/delimiter so names like "PT Bank Indonesia" stay intact
    if (prefix.length >= 2 && !/[\s\-–—|,•·/]$/.test(prefix)) {
      const cleaned = prefix.trim();
      if (cleaned.length >= 2) {
        return cleaned;
      }
    }
  }

  return company;
}

const GLINTS_NOISE_TAG_REGEX =
  /^(?:\+\d+|perusahaan\s+premium|lamar\s+cepat|aktif\s+direkrut|diperbarui.*|baru|populer|simpan|gaji\s+tidak\s+ditampilkan|butuh\s+cepat|lowongan\s+unggulan)$/i;

const GLINTS_EMPLOYMENT_TAG_REGEX =
  /^(?:penuh\s+waktu|paruh\s+waktu|kontrak|magang|internship|freelance|harian|full[- ]?time|part[- ]?time|contract)$/i;

const GLINTS_WORKMODE_TAG_REGEX = /^(?:remote|hybrid|hibrida|di\s+kantor|on[- ]?site|wfo|wfh)$/i;

const GLINTS_EXPERIENCE_TAG_REGEX =
  /^(?:kurang\s+dari\s+\d+\s+tahun|<\s*1\s+tahun|\d+\s*[-–]\s*\d+\s+tahun|\d+\+?\s+tahun|fresh\s*grad(?:uate)?|tanpa\s+pengalaman)$/i;

const GLINTS_EDUCATION_TAG_REGEX =
  /^(?:minimal\s+.+|min\.?\s+(?:sma|smk|d1|d2|d3|d4|s1|s2|diploma|sarjana).*|sma\/smk|diploma|sarjana)$/i;

const GLINTS_GLUED_BADGE_NOISE_REGEX =
  /(?:perusahaan\s+premium.+|lamar\s+cepat.+|aktif\s+direkrut.+|gaji\s+tidak\s+ditampilkan.+|(?:kontrak|penuh\s+waktu|paruh\s+waktu|magang)(?:minimal|\d)|\d\s+tahun[a-z]|(?:sma\/smk|\(s1\)|\(d1\s*-\s*d4\)|sarjana|diploma)[a-z+#0-9])/i;

const MAX_GLINTS_PER_COMPANY = 5;

function parseGlintsMetaAndSkills(rawTags: readonly string[]): {
  employmentBadges: string[];
  workModeBadges: string[];
  experienceBadges: string[];
  educationBadges: string[];
  skills: string[];
} {
  const seen = new Set<string>();
  const employmentBadges: string[] = [];
  const workModeBadges: string[] = [];
  const experienceBadges: string[] = [];
  const educationBadges: string[] = [];
  const skills: string[] = [];

  for (const rawTag of rawTags) {
    const clean = collapseWhitespace(rawTag);
    if (!clean || clean.length > 60 || GLINTS_GLUED_BADGE_NOISE_REGEX.test(clean)) {
      continue;
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    if (GLINTS_NOISE_TAG_REGEX.test(key)) {
      continue;
    }
    if (GLINTS_EMPLOYMENT_TAG_REGEX.test(key)) {
      employmentBadges.push(clean);
      continue;
    }
    if (GLINTS_WORKMODE_TAG_REGEX.test(key)) {
      workModeBadges.push(clean);
      continue;
    }
    if (GLINTS_EXPERIENCE_TAG_REGEX.test(key)) {
      experienceBadges.push(clean);
      continue;
    }
    if (GLINTS_EDUCATION_TAG_REGEX.test(key)) {
      educationBadges.push(clean);
      continue;
    }
    skills.push(clean);
  }

  return {
    employmentBadges,
    workModeBadges,
    experienceBadges,
    educationBadges,
    skills,
  };
}

const glintsNextLocationParentSchema = z
  .object({
    name: z.string().optional().nullable(),
    formattedName: z.string().optional().nullable(),
    level: z.number().optional().nullable(),
  })
  .passthrough();

const glintsNextJobSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.string().optional().nullable(),
    createdAt: z.string().optional().nullable(),
    updatedAt: z.string().optional().nullable(),
    type: z.string().optional().nullable(),
    workArrangementOption: z.string().optional().nullable(),
    educationLevel: z.string().optional().nullable(),
    shouldShowSalary: z.boolean().optional().nullable(),
    minYearsOfExperience: z.number().optional().nullable(),
    maxYearsOfExperience: z.number().optional().nullable(),
    company: z
      .object({
        name: z.string().optional().nullable(),
        brandName: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    salaries: z
      .array(
        z
          .object({
            salaryMode: z.string().optional().nullable(),
            minAmount: z.union([z.number(), z.string()]).optional().nullable(),
            maxAmount: z.union([z.number(), z.string()]).optional().nullable(),
            CurrencyCode: z.string().optional().nullable(),
          })
          .passthrough(),
      )
      .optional()
      .nullable(),
    city: z
      .object({
        name: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    citySubDivision: z
      .object({
        name: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    country: z
      .object({
        name: z.string().optional().nullable(),
        code: z.string().optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    location: z
      .object({
        name: z.string().optional().nullable(),
        formattedName: z.string().optional().nullable(),
        level: z.number().optional().nullable(),
        parents: z.array(glintsNextLocationParentSchema).optional().nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    hierarchicalJobCategory: z
      .object({
        name: z.string().optional().nullable(),
        parents: z
          .array(z.object({ name: z.string().optional().nullable() }).passthrough())
          .optional()
          .nullable(),
      })
      .passthrough()
      .optional()
      .nullable(),
    skills: z
      .array(
        z
          .object({
            skill: z
              .object({
                name: z.string().optional().nullable(),
              })
              .passthrough()
              .optional()
              .nullable(),
          })
          .passthrough(),
      )
      .optional()
      .nullable(),
  })
  .passthrough();

const GLINTS_EMPLOYMENT_LABEL_MAP: Readonly<Record<string, string>> = {
  FULL_TIME: "Penuh Waktu",
  PART_TIME: "Paruh Waktu",
  INTERNSHIP: "Magang",
  CONTRACT: "Kontrak",
  FREELANCE: "Freelance",
};

const GLINTS_WORK_MODE_LABEL_MAP: Readonly<Record<string, string>> = {
  REMOTE: "Remote",
  HYBRID: "Hybrid",
  ONSITE: "Di Kantor",
};

const GLINTS_EDUCATION_LABEL_MAP: Readonly<Record<string, string>> = {
  HIGH_SCHOOL: "SMA/SMK",
  DIPLOMA: "Diploma (D1 - D4)",
  BACHELOR_DEGREE: "Sarjana (S1)",
  MASTER_DEGREE: "Magister (S2)",
};

function formatGlintsExperienceText(
  minYears: number | null | undefined,
  maxYears: number | null | undefined,
): string | null {
  if (typeof minYears !== "number" && typeof maxYears !== "number") {
    return null;
  }
  const minVal = typeof minYears === "number" && Number.isFinite(minYears) ? minYears : null;
  const maxVal = typeof maxYears === "number" && Number.isFinite(maxYears) ? maxYears : null;
  if (minVal === 0 && (maxVal === null || maxVal === 0)) {
    return "Tanpa pengalaman / Fresh graduate";
  }
  if (minVal === 0 && maxVal !== null && maxVal <= 1) {
    return "Kurang dari 1 tahun";
  }
  if (minVal !== null && maxVal !== null && maxVal >= minVal) {
    return `${minVal}–${maxVal} tahun`;
  }
  if (minVal !== null) {
    return `Minimal ${minVal} tahun`;
  }
  return maxVal !== null ? `Maksimal ${maxVal} tahun` : null;
}

function toGlintsPositiveSalary(value: number | string | null | undefined): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
  }
  return null;
}

function extractGlintsNextLocation(item: z.infer<typeof glintsNextJobSchema>): string {
  const parents = item.location?.parents ?? [];
  const cityParent = parents.find((p) => p.level === 3);
  const provinceParent = parents.find((p) => p.level === 2);
  const parts = [
    firstNonEmpty(
      cityParent?.formattedName,
      cityParent?.name,
      item.city?.name,
      item.location?.formattedName,
      item.location?.name,
      item.citySubDivision?.name,
    ),
    firstNonEmpty(provinceParent?.formattedName, provinceParent?.name, item.country?.name),
  ].filter((part): part is string => Boolean(part));

  const uniqueParts: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueParts.push(part);
    }
  }
  return uniqueParts.length > 0 ? uniqueParts.join(", ") : "Indonesia";
}

function parseGlintsNextData(
  $: cheerio.CheerioAPI,
  limit: number,
  domUrlsById: ReadonlyMap<string, string>,
): RawScrapedJob[] {
  const rawNextJson = $("script#__NEXT_DATA__").text().trim();
  if (!rawNextJson) {
    return [];
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawNextJson);
  } catch {
    return [];
  }

  const jobsInPage = (
    parsedJson as {
      props?: { pageProps?: { initialJobs?: { jobsInPage?: unknown[] } } };
    }
  )?.props?.pageProps?.initialJobs?.jobsInPage;
  if (!Array.isArray(jobsInPage) || jobsInPage.length === 0) {
    return [];
  }

  const jobs: RawScrapedJob[] = [];
  const seenExternalIds = new Set<string>();
  const companyCounts = new Map<string, number>();

  for (const rawItem of jobsInPage) {
    if (jobs.length >= limit) {
      break;
    }
    const validated = glintsNextJobSchema.safeParse(rawItem);
    if (!validated.success) {
      continue;
    }
    const item = validated.data;
    const externalId = item.id.trim();
    const title = collapseWhitespace(item.title);
    if (!externalId || title.length < 2 || seenExternalIds.has(externalId)) {
      continue;
    }
    if (item.status && item.status.trim().toUpperCase() !== "OPEN") {
      continue;
    }

    const companyName =
      firstNonEmpty(item.company?.name, item.company?.brandName) ?? "Perusahaan Mitra Glints";
    const companyKey = companyName.toLowerCase();
    const currentCompanyCount = companyCounts.get(companyKey) ?? 0;
    if (limit > MAX_GLINTS_PER_COMPANY && currentCompanyCount >= MAX_GLINTS_PER_COMPANY) {
      continue;
    }

    seenExternalIds.add(externalId);
    companyCounts.set(companyKey, currentCompanyCount + 1);

    const locationRaw = extractGlintsNextLocation(item);
    const workModeKey = (item.workArrangementOption ?? "").trim().toUpperCase();
    const employmentKey = (item.type ?? "").trim().toUpperCase();
    const workModeLabel = GLINTS_WORK_MODE_LABEL_MAP[workModeKey] ?? null;
    const employmentLabel = GLINTS_EMPLOYMENT_LABEL_MAP[employmentKey] ?? null;
    const experienceLabel = formatGlintsExperienceText(
      item.minYearsOfExperience,
      item.maxYearsOfExperience,
    );
    const educationLabel =
      GLINTS_EDUCATION_LABEL_MAP[(item.educationLevel ?? "").trim().toUpperCase()] ?? null;

    const rawSkills = (item.skills ?? [])
      .map((s) => firstNonEmpty(s.skill?.name))
      .filter((s): s is string => s !== null)
      .slice(0, 20);

    const primarySalary =
      item.shouldShowSalary !== false && Array.isArray(item.salaries)
        ? (item.salaries.find(
            (s) => !s.salaryMode || s.salaryMode.trim().toUpperCase() === "MONTH",
          ) ?? null)
        : null;
    const salaryMin = primarySalary ? toGlintsPositiveSalary(primarySalary.minAmount) : null;
    const salaryMax = primarySalary ? toGlintsPositiveSalary(primarySalary.maxAmount) : null;
    const salaryCurrency = firstNonEmpty(primarySalary?.CurrencyCode)?.toUpperCase() ?? "IDR";

    const metaBullets: string[] = [];
    if (employmentLabel) {
      metaBullets.push(`- Tipe Pekerjaan: ${employmentLabel}`);
    }
    if (workModeLabel) {
      metaBullets.push(`- Sistem Kerja: ${workModeLabel}`);
    }
    if (experienceLabel) {
      metaBullets.push(`- Pengalaman: ${experienceLabel}`);
    }
    if (educationLabel) {
      metaBullets.push(`- Pendidikan Minimal: ${educationLabel}`);
    }
    if (rawSkills.length > 0) {
      metaBullets.push(`- Keahlian & Kategori: ${rawSkills.join(", ")}`);
    }

    const descriptionRaw = [
      `Lowongan ${title} di ${companyName}, penempatan ${locationRaw}.`,
      ...metaBullets,
      "Informasi rincian tugas dan kualifikasi lengkap tersedia di halaman resmi Glints.",
    ].join("\n");

    const categoryHint =
      [
        firstNonEmpty(item.hierarchicalJobCategory?.name),
        ...(item.hierarchicalJobCategory?.parents ?? []).map((p) => firstNonEmpty(p.name)),
      ]
        .filter((part): part is string => Boolean(part))
        .join(" ") || null;

    const fallbackSlug = sanitizeSlugSegment(title) || "job";
    const sourceUrl =
      domUrlsById.get(externalId) ??
      `https://glints.com/id/opportunities/jobs/${encodeURIComponent(fallbackSlug)}/${encodeURIComponent(externalId)}`;

    jobs.push({
      sourcePortal: "glints",
      externalId,
      sourceUrl,
      title,
      companyName,
      locationRaw,
      descriptionRaw,
      rawSkills,
      salaryMin,
      salaryMax,
      salaryCurrency,
      workModeHint: `${title} ${locationRaw} ${workModeLabel ?? ""}`.trim(),
      employmentTypeHint: employmentLabel ?? title,
      categoryHint,
      postedAt: firstNonEmpty(item.createdAt, item.updatedAt),
    });
  }

  return jobs;
}

export function parseGlintsHtml(html: string, limit: number): RawScrapedJob[] {
  const $ = cheerio.load(html);
  const domUrlsById = new Map<string, string>();
  $('a[href*="/id/opportunities/jobs/"]').each((_i, el) => {
    const parsedUrl = parseGlintsJobUrl($(el).attr("href") ?? "");
    if (parsedUrl && !domUrlsById.has(parsedUrl.externalId)) {
      domUrlsById.set(parsedUrl.externalId, parsedUrl.canonicalUrl);
    }
  });

  const nextDataJobs = parseGlintsNextData($, limit, domUrlsById);
  if (nextDataJobs.length > 0) {
    return nextDataJobs;
  }

  const jobs: RawScrapedJob[] = [];
  const seenExternalIds = new Set<string>();
  const companyCounts = new Map<string, number>();

  const cardSelectorQuery = [
    '[class*="CompactJobCard"]',
    '[data-testid="job-card"]',
    ".job-search-results_job-card_link",
    "article",
  ].join(", ");

  let cardNodes = $(cardSelectorQuery);
  if (cardNodes.length === 0) {
    cardNodes = $('a[href*="/id/opportunities/jobs/"]').parent();
  }

  const companySelectors = [
    '[data-cy="company_name_job_card"]',
    'a[href*="/companies/"]',
    '[class*="CompanyName"]',
    'a[class*="CompanyLink"]',
    '[class*="CompanyLink"]',
  ];

  cardNodes.each((_idx, el) => {
    if (jobs.length >= limit) {
      return false;
    }

    const card = $(el);
    const jobIdsInNode = new Set<string>();
    if (card.is('a[href*="/id/opportunities/jobs/"]')) {
      const selfParsed = parseGlintsJobUrl(card.attr("href") ?? "");
      if (selfParsed) {
        jobIdsInNode.add(selfParsed.externalId);
      }
    }
    card.find('a[href*="/id/opportunities/jobs/"]').each((_i, anchorEl) => {
      const anchorParsed = parseGlintsJobUrl($(anchorEl).attr("href") ?? "");
      if (anchorParsed) {
        jobIdsInNode.add(anchorParsed.externalId);
      }
    });

    // Skip multi-card wrapper containers (e.g., CompactJobCardList) and empty nodes
    if (jobIdsInNode.size !== 1) {
      return undefined;
    }

    // Prefer the innermost matching card node if a wrapper wraps a single inner card
    const hasInnerMatchedCard =
      card
        .find(cardSelectorQuery)
        .filter(
          (_i, childEl) =>
            $(childEl).find('a[href*="/id/opportunities/jobs/"]').length > 0 ||
            $(childEl).is('a[href*="/id/opportunities/jobs/"]'),
        ).length > 0;
    if (hasInnerMatchedCard) {
      return undefined;
    }

    const linkEl = card.is('a[href*="/id/opportunities/jobs/"]')
      ? card
      : card.find('a[href*="/id/opportunities/jobs/"]').first();

    const href = linkEl.attr("href");
    if (!href) {
      return undefined;
    }

    const parsedUrl = parseGlintsJobUrl(href);
    if (!parsedUrl || seenExternalIds.has(parsedUrl.externalId)) {
      return undefined;
    }

    const title =
      linkEl.attr("title")?.trim() ||
      linkEl.find("h2, h3, [class*='JobTitle']").text().trim() ||
      linkEl.text().trim();
    if (!title || title.length < 2) {
      return undefined;
    }

    const locationRaw =
      collapseWhitespace(card.find('[data-cy="location_job_card"]').first().text()) ||
      collapseWhitespace(card.find('[class*="Location"]').first().text()) ||
      "Indonesia";

    let companyName = "";
    for (const selector of companySelectors) {
      const match = card.find(selector).first();
      if (match.length === 0) {
        continue;
      }
      const cloned = match.clone();
      cloned.find('[data-cy="location_job_card"], [class*="Location"]').remove();
      const cleaned = cleanGlintsCompanyName(cloned.text(), locationRaw);
      if (cleaned) {
        companyName = cleaned;
        break;
      }
    }
    if (!companyName) {
      companyName = "Perusahaan Mitra Glints";
    }

    const companyKey = companyName.toLowerCase();
    const currentCompanyCount = companyCounts.get(companyKey) ?? 0;
    if (limit > MAX_GLINTS_PER_COMPANY && currentCompanyCount >= MAX_GLINTS_PER_COMPANY) {
      return undefined;
    }

    seenExternalIds.add(parsedUrl.externalId);
    companyCounts.set(companyKey, currentCompanyCount + 1);

    const salaryText =
      collapseWhitespace(card.find('[class*="Salary"], [data-cy*="salary"]').first().text()) ||
      null;

    const rawTags: string[] = [];
    card.find('[class*="Tag"], [class*="Skill"], [class*="Chip"]').each((_i, tagEl) => {
      const tagNode = $(tagEl);
      if (tagNode.find('[class*="Tag"], [class*="Skill"], [class*="Chip"]').length > 0) {
        return;
      }
      const text = collapseWhitespace(tagNode.text());
      if (text && text.length <= 60) {
        rawTags.push(text);
      }
    });

    const parsedMeta = parseGlintsMetaAndSkills(rawTags);
    const metaBullets: string[] = [];
    if (parsedMeta.employmentBadges.length > 0) {
      metaBullets.push(`- Tipe Pekerjaan: ${parsedMeta.employmentBadges.join(", ")}`);
    }
    if (parsedMeta.workModeBadges.length > 0) {
      metaBullets.push(`- Sistem Kerja: ${parsedMeta.workModeBadges.join(", ")}`);
    }
    if (parsedMeta.experienceBadges.length > 0) {
      metaBullets.push(`- Pengalaman: ${parsedMeta.experienceBadges.join(", ")}`);
    }
    if (parsedMeta.educationBadges.length > 0) {
      metaBullets.push(`- Pendidikan Minimal: ${parsedMeta.educationBadges.join(", ")}`);
    }
    if (salaryText && !/gaji\s+tidak\s+ditampilkan/i.test(salaryText)) {
      metaBullets.push(`- Estimasi Gaji: ${salaryText}`);
    }
    if (parsedMeta.skills.length > 0) {
      metaBullets.push(`- Keahlian & Kategori: ${parsedMeta.skills.join(", ")}`);
    }

    const descriptionRaw = [
      `Lowongan ${title} di ${companyName}, penempatan ${locationRaw}.`,
      ...metaBullets,
      "Informasi rincian tugas dan kualifikasi lengkap tersedia di halaman resmi Glints.",
    ].join("\n");

    const hasInternInTitle =
      /\b(?:internship|intern|internsip|magang|pkl|kampus\s+merdeka|msib)\b/i.test(title);
    const hasExperiencedBadge = parsedMeta.experienceBadges.some((badge) =>
      /\b\d+\s*[-–]\s*\d+\s+tahun|\d+\+?\s+tahun\b/i.test(badge),
    );
    const nonInternEmploymentBadges = parsedMeta.employmentBadges.filter(
      (badge) => !/^(?:magang|internship)$/i.test(badge),
    );
    const employmentTypeHint =
      !hasInternInTitle &&
      parsedMeta.employmentBadges.length > 1 &&
      nonInternEmploymentBadges.length > 0 &&
      (hasExperiencedBadge ||
        nonInternEmploymentBadges.some((badge) =>
          /^(?:penuh\s+waktu|full[- ]?time|kontrak|contract)$/i.test(badge),
        ))
        ? (nonInternEmploymentBadges[0] ?? title)
        : (parsedMeta.employmentBadges[0] ?? title);

    const allWorkAndSkillHints = [
      ...parsedMeta.workModeBadges,
      ...parsedMeta.experienceBadges,
      ...parsedMeta.skills,
    ].join(" ");

    jobs.push({
      sourcePortal: "glints",
      externalId: parsedUrl.externalId,
      sourceUrl: parsedUrl.canonicalUrl,
      title,
      companyName,
      locationRaw,
      descriptionRaw,
      rawSkills: parsedMeta.skills,
      salaryText,
      workModeHint: `${title} ${locationRaw} ${allWorkAndSkillHints}`,
      employmentTypeHint,
    });

    return undefined;
  });

  return jobs;
}

const _GLINTS_LIVE_ENDPOINTS: ReadonlyArray<{ url: string; internshipOnly?: boolean }> = [
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Magang",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Intern",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=PKL",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Marketing",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Software",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Design",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Finance",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Data",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=HR",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Admin",
    internshipOnly: true,
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Fresh+Graduate" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Management+Trainee" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Entry+Level" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=NO_EXPERIENCE",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=LESS_THAN_A_YEAR",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=ONE_TO_THREE_YEARS",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=CONTRACT" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Software+Developer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Frontend" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Backend" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Fullstack" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Mobile+Developer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=QA+Engineer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=DevOps" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Data+Analyst" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Data+Science" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=UI+UX+Designer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Graphic+Design" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Digital+Marketing" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Social+Media" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Content+Writer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Product+Manager" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Project+Manager" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Accounting" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Finance+Staff" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Desk+Collector" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Desk+Collection" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Telecollector" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Human+Resources" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Operations" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Business+Development",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Surabaya" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bandung" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Yogyakarta" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Medan" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bali" },
];

export function createGlintsAdapter(deps: GlintsAdapterDeps = {}): JobScraperAdapter {
  const runHarvester = deps.runHarvester ?? runDefaultGlintsHarvester;

  return {
    portal: "glints",
    displayName: "Glints",
    allowedHosts: PORTAL_HOST_ALLOWLIST.glints,

    async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
      const limit = clampAdapterLimit(options.limit);

      if (!options.fetchImpl) {
        const timeoutMs =
          options.timeoutMs && options.timeoutMs > 60_000
            ? options.timeoutMs
            : DEFAULT_GLINTS_PLAYWRIGHT_TIMEOUT_MS;
        try {
          const stdout = await runHarvester({ limit: Math.min(limit, 6500), timeoutMs });
          const parsedJson: unknown = JSON.parse(stdout);
          const envelope = glintsHarvestEnvelopeSchema.safeParse(parsedJson);
          if (!envelope.success) {
            return {
              jobs: [],
              status: "failed",
              warnings: ["Glints Playwright harvester returned invalid JSON payload"],
              errorSummary: "Glints Playwright harvester output schema mismatch",
            };
          }
          const data = envelope.data;
          const warnings = [...data.warnings];
          const jobs: RawScrapedJob[] = [];
          const seenIds = new Set<string>();
          const companyCounts = new Map<string, number>();

          for (const item of data.jobs) {
            if (jobs.length >= limit) break;
            const externalId = item.externalId.trim();
            const title = item.title.trim();
            const companyName = item.companyName.trim();
            if (!externalId || !title || !companyName || seenIds.has(externalId)) continue;
            const locationRaw = item.locationRaw?.trim() || "Indonesia";
            if (
              isForeignLocationJob({ sourcePortal: "glints", locationRaw }) ||
              isOutOfScopeJobListing({ title, categoryHint: item.categoryHint ?? null })
            ) {
              continue;
            }
            const companyKey = companyName.toLowerCase();
            const currentCount = companyCounts.get(companyKey) ?? 0;
            if (currentCount >= MAX_PER_COMPANY_PER_PORTAL) continue;

            seenIds.add(externalId);
            companyCounts.set(companyKey, currentCount + 1);
            const parsedDate = item.postedAt ? Date.parse(item.postedAt) : Number.NaN;
            jobs.push({
              sourcePortal: "glints",
              externalId,
              sourceUrl: item.sourceUrl,
              title,
              companyName,
              companyLogoUrl:
                item.companyLogoUrl && /^https?:\/\//i.test(item.companyLogoUrl)
                  ? item.companyLogoUrl
                  : null,
              locationRaw,
              descriptionRaw: item.descriptionRaw.trim(),
              workModeHint: item.workModeHint?.trim() || null,
              employmentTypeHint: item.workTypeText?.trim() || null,
              categoryHint: item.categoryHint?.trim() || null,
              salaryText: item.salaryText?.trim() || null,
              postedAt: Number.isFinite(parsedDate)
                ? new Date(Math.min(parsedDate, Date.now()))
                : null,
              isFeatured: Boolean(item.isFeatured),
            });
          }

          if (jobs.length === 0) {
            return {
              jobs: [],
              status: "failed",
              warnings,
              errorSummary: data.errorSummary ?? "Glints harvested 0 eligible jobs",
            };
          }
          return {
            jobs,
            status: data.status === "failed" ? "partial" : data.status,
            warnings,
            errorSummary: data.errorSummary ?? undefined,
          };
        } catch (error) {
          const message = redactScraperErrorMessage(error);
          return {
            jobs: [],
            status: "failed",
            warnings: [`Glints Playwright harvester failed: ${message}`],
            errorSummary: `Glints failed (${message})`,
          };
        }
      }

      const maxCompanyPerPortal = limit > 250 ? 12 : MAX_GLINTS_PER_COMPANY;
      const internQuota = Math.min(limit, Math.max(15, Math.ceil(limit * 0.45)));
      const defaultEndpoint: { url: string; internshipOnly?: boolean } = {
        url: "https://glints.com/id/opportunities/jobs/explore?country=ID",
      };
      const endpointsToTry = [defaultEndpoint];
      const collectedJobs: RawScrapedJob[] = [];
      const seenIds = new Set<string>();
      const companyTotals = new Map<string, number>();
      const warnings: string[] = [];
      let lastErrorStatus: string | null = null;
      let sawChallenge = false;
      let sawAnyOk = false;
      let consecutiveZeroAdded = 0;

      try {
        for (const { url: endpoint, internshipOnly } of endpointsToTry) {
          if (collectedJobs.length >= limit) {
            break;
          }
          if (internshipOnly && collectedJobs.length >= internQuota) {
            continue;
          }

          let response: Response;
          try {
            response = await politeFetch(endpoint, {
              allowedHosts: this.allowedHosts,
              timeoutMs: options.timeoutMs ?? 20_000,
              delayMs: options.requestDelayMs,
              userAgent: options.userAgent,
              fetchImpl: options.fetchImpl,
              dnsLookup: options.dnsLookup,
              logger: options.logger,
            });
          } catch (endpointErr) {
            const msg =
              endpointErr instanceof Error
                ? redactScraperErrorMessage(endpointErr)
                : "Unknown Glints request error";
            lastErrorStatus = msg;
            warnings.push(`Glints endpoint skipped: ${msg}`);
            continue;
          }

          const html = await response.text();
          if (isBotChallengePage(response.status, html)) {
            sawChallenge = true;
            lastErrorStatus = `JS challenge / HTTP ${response.status}`;
            warnings.push(
              `Glints protected by bot challenge (HTTP ${response.status}) — skipped politely`,
            );
            break;
          }

          if (!response.ok) {
            lastErrorStatus = `HTTP ${response.status}`;
            warnings.push(`Glints returned HTTP ${response.status}`);
            continue;
          }

          sawAnyOk = true;
          const parsed = parseGlintsHtml(html, limit);
          const passCap = internshipOnly ? Math.min(limit, internQuota) : limit;
          let addedInEndpoint = 0;
          for (const job of parsed) {
            if (collectedJobs.length >= passCap) {
              break;
            }
            if (seenIds.has(job.externalId)) {
              continue;
            }
            seenIds.add(job.externalId);
            if (limit > maxCompanyPerPortal && isOutOfScopeJobListing(job)) {
              continue;
            }
            const compKey = job.companyName.toLowerCase();
            const count = companyTotals.get(compKey) ?? 0;
            if (limit > maxCompanyPerPortal && count >= maxCompanyPerPortal) {
              continue;
            }
            companyTotals.set(compKey, count + 1);
            collectedJobs.push(job);
            addedInEndpoint += 1;
          }

          if (addedInEndpoint === 0) {
            consecutiveZeroAdded += 1;
            if (consecutiveZeroAdded >= 5) {
              break;
            }
          } else {
            consecutiveZeroAdded = 0;
          }
        }

        if (sawChallenge && collectedJobs.length === 0) {
          return {
            jobs: [],
            warnings,
            status: "partial",
            errorSummary: lastErrorStatus ?? "JS challenge",
          };
        }

        if (!sawAnyOk && collectedJobs.length === 0) {
          return {
            jobs: [],
            warnings,
            status: "failed",
            errorSummary: lastErrorStatus ?? "HTTP failure",
          };
        }

        if (collectedJobs.length === 0) {
          return {
            jobs: [],
            warnings:
              warnings.length > 0 ? warnings : ["Glints HTML loaded with 0 extractable job cards"],
            status: "partial",
            errorSummary: "No extractable Glints job cards",
          };
        }

        return {
          jobs: collectedJobs,
          warnings,
          status: "success",
        };
      } catch (error) {
        const message =
          error instanceof Error ? redactScraperErrorMessage(error) : "Unknown Glints error";
        options.logger?.error("Glints adapter failed", { error: message });
        return {
          jobs: [],
          warnings: [message],
          status: "failed",
          errorSummary: message,
        };
      }
    },
  };
}

export const glintsAdapter = createGlintsAdapter();
