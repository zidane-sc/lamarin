import * as cheerio from "cheerio";
import { isOutOfScopeJobListing } from "../normalizer/classifier";
import { PORTAL_HOST_ALLOWLIST, politeFetch, redactScraperErrorMessage } from "../polite-http";
import type {
  AdapterFetchOptions,
  AdapterFetchResult,
  JobScraperAdapter,
  RawScrapedJob,
} from "../types";
import { clampAdapterLimit, sanitizeSlugSegment } from "./shared";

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

export function parseGlintsHtml(html: string, limit: number): RawScrapedJob[] {
  const $ = cheerio.load(html);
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

const GLINTS_LIVE_ENDPOINTS: ReadonlyArray<{ url: string; internshipOnly?: boolean }> = [
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP",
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
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=UI+UX",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Graphic+Design",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Finance",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Accounting",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Data",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=IT",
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
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Content",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Social+Media",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Product",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Business+Development",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Operations",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Engineering",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Project",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&page=3",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Magang&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Magang&page=3",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Intern&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Marketing&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Software&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Design&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Finance&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Data&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=HR&page=2",
    internshipOnly: true,
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=INTERNSHIP&keyword=Admin&page=2",
    internshipOnly: true,
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Fresh+Graduate" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Fresh+Graduate&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Management+Trainee" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Entry+Level" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior+Developer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior+Designer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior+Marketing" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior+Data" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior+Finance" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Junior+Admin" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Staff" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Staff&page=2" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=NO_EXPERIENCE",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=NO_EXPERIENCE&page=2",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=LESS_THAN_A_YEAR",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=LESS_THAN_A_YEAR&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Software+Developer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Frontend" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Backend" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Fullstack" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Mobile+Developer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=QA+Engineer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=DevOps" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Data+Science" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Data+Analyst" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Business+Analyst" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=UI+UX+Designer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Graphic+Design" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Video+Editor" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Content+Writer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Copywriter" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Social+Media+Specialist",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=SEO" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Digital+Marketing" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Performance+Marketing",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Accounting" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Finance+Staff" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Tax" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Auditor" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Product+Manager" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Project+Manager" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Human+Resources" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Recruitment" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=People+Ops" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Operations" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Logistics" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Supply+Chain" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Legal" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Admin" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Sales+Executive" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Business+Development",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=UI+Designer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=UX+Designer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=IT+Support" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=System+Analyst" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Network+Engineer" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Cyber+Security" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=React" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Node" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Python" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Java" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Flutter" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Golang" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Surabaya" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bandung" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Yogyakarta" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Medan" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Semarang" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bali" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Malang" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Tangerang" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bekasi" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bogor" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Depok" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Makassar" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Palembang" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Batam" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Solo" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Balikpapan" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=ONE_TO_THREE_YEARS",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=ONE_TO_THREE_YEARS&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=CONTRACT" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&page=3" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Frontend&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Backend&page=2" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Data+Analyst&page=2",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Digital+Marketing&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Accounting&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Surabaya&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Bandung&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Yogyakarta&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Jakarta+Selatan" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Jakarta+Pusat" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Jakarta+Barat" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Tangerang+Selatan" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Denpasar" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=TypeScript" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=SQL" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Excel" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Video+Editor" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Graphic+Design" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Graphic+Design&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Copywriter&page=2" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Social+Media+Specialist&page=2",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Product+Manager&page=2",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Project+Manager&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=UI+Designer&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=UX+Designer&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Operations&page=2" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Business+Development&page=2",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Human+Resources&page=2",
  },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Finance+Staff&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Data&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=IT+Support&page=2" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=System+Analyst&page=2",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=React&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Golang&page=2" },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&keyword=Flutter&page=2" },
  {
    url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=FULL_TIME&yearsOfExperience=ONE_TO_THREE_YEARS&page=3",
  },
  { url: "https://glints.com/id/opportunities/jobs/explore?country=ID&jobTypes=CONTRACT&page=2" },
];

export const glintsAdapter: JobScraperAdapter = {
  portal: "glints",
  displayName: "Glints",
  allowedHosts: PORTAL_HOST_ALLOWLIST.glints,

  async fetchJobs(options: AdapterFetchOptions): Promise<AdapterFetchResult> {
    const limit = clampAdapterLimit(options.limit);
    const maxCompanyPerPortal = limit > 250 ? 12 : MAX_GLINTS_PER_COMPANY;
    const internQuota = Math.min(limit, Math.max(15, Math.ceil(limit * 0.45)));
    const defaultEndpoint: { url: string; internshipOnly?: boolean } = {
      url: "https://glints.com/id/opportunities/jobs/explore?country=ID",
    };
    const endpointsToTry = options.fetchImpl ? [defaultEndpoint] : [...GLINTS_LIVE_ENDPOINTS];
    const collectedJobs: RawScrapedJob[] = [];
    const seenIds = new Set<string>();
    const companyTotals = new Map<string, number>();
    const warnings: string[] = [];
    let lastErrorStatus: string | null = null;
    let sawChallenge = false;
    let sawAnyOk = false;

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
