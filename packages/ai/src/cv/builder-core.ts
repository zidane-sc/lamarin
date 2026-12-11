import type {
  CategoryCluster,
  CvBuilderBulletItem,
  CvBuilderDocument,
  CvBuilderEducationEntry,
  CvBuilderExperienceEntry,
  CvBuilderLanguage,
  CvBuilderSectionKey,
  CvBuilderTemplateKey,
  CvEducationItem,
  CvParsedProfile,
  CvReviewResult,
  CvWorkExperienceItem,
  ExperienceLevel,
} from "@lamarin/db";
import { z } from "zod";

export const MAX_BUILDER_INPUT_CHARS = 12_000 as const;
export const DEFAULT_BUILDER_SECTION_ORDER_EXPERIENCED: readonly CvBuilderSectionKey[] = [
  "summary",
  "experience",
  "projects",
  "education",
  "skills",
  "certifications",
] as const;

export const DEFAULT_BUILDER_SECTION_ORDER_FRESH_GRAD: readonly CvBuilderSectionKey[] = [
  "summary",
  "education",
  "experience",
  "projects",
  "skills",
  "certifications",
] as const;

export const ACTION_VERBS_ID: readonly string[] = [
  "membangun",
  "merancang",
  "mengembangkan",
  "mengoptimalkan",
  "mengelola",
  "memimpin",
  "menganalisis",
  "mengimplementasikan",
  "meningkatkan",
  "menurunkan",
  "mengurangi",
  "menyusun",
  "mengoordinasikan",
  "mengintegrasikan",
  "mengotomatiskan",
  "meluncurkan",
  "memvalidasi",
  "menguji",
  "mendokumentasikan",
  "mengaudit",
  "membuat",
  "memperbaiki",
  "mempresentasikan",
  "menangani",
  "mendukung",
  "menjalankan",
  "menginisiasi",
  "menghasilkan",
] as const;

export const ACTION_VERBS_EN: readonly string[] = [
  "built",
  "designed",
  "developed",
  "optimized",
  "managed",
  "led",
  "analyzed",
  "implemented",
  "improved",
  "reduced",
  "increased",
  "created",
  "coordinated",
  "integrated",
  "automated",
  "launched",
  "validated",
  "tested",
  "documented",
  "audited",
  "engineered",
  "architected",
  "delivered",
  "streamlined",
  "collaborated",
  "researched",
  "mentored",
  "resolved",
  "executed",
  "spearheaded",
] as const;

const ALL_ACTION_VERBS_SET = new Set<string>([...ACTION_VERBS_ID, ...ACTION_VERBS_EN]);

const FIRST_PERSON_PREFIX_REGEX = /^(?:saya|aku|kami|kita|i|my|we|our)\b[,:\s-]*/i;
const SENSITIVE_PII_PATTERN =
  /\b(?:nik|no\.?\s*ktp|ktp|agama|status\s+pernikahan|belum\s+menikah|menikah|golongan\s+darah|tempat,?\s*tanggal\s+lahir)\b/i;

const CLICHE_PHRASES: readonly RegExp[] = [
  /\bpekerja\s+keras\b/i,
  /\bberorientasi\s+pada\s+hasil\b/i,
  /\bmampu\s+bekerja\s+di\s+bawah\s+tekanan\b/i,
  /\bfast\s+learner\b/i,
  /\bhard\s*-?\s*working\b/i,
  /\bresults\s*-?\s*(?:driven|oriented)\b/i,
  /\bhighly\s+motivated\b/i,
  /\bteam\s+player\b/i,
];

const METRIC_NUMBER_PATTERN =
  /\b\d+(?:[.,]\d+)?\s*(?:%|x|kali|jt|juta|rb|ribu|k|m|ms|detik|menit|jam|hari|minggu|bulan|pengguna|users?|klien|clients?|layanan|endpoints?|halaman|fitur|proyek|tim)?\b/i;

const SKILL_CLUSTER_HINTS: ReadonlyArray<{
  pattern: RegExp;
  cluster: CategoryCluster;
}> = [
  {
    pattern:
      /\b(?:typescript|javascript|react|next\.?js|node\.?js|golang|go\b|python|java\b|php|laravel|postgres|mysql|docker|kubernetes|aws|gcp|flutter|kotlin|backend|frontend|fullstack|devops|qa)\b/i,
    cluster: "software-it",
  },
  {
    pattern:
      /\b(?:sql|tableau|power\s*bi|looker|pandas|machine\s+learning|bigquery|data\s+analy|data\s+scien|business\s+intelligence|etl)\b/i,
    cluster: "data-analytics",
  },
  {
    pattern:
      /\b(?:figma|ui\s*\/?\s*ux|wirefram|prototyp|design\s+system|ux\s+research|product\s+design)\b/i,
    cluster: "uiux-design",
  },
  {
    pattern:
      /\b(?:seo|sem|google\s+ads|meta\s+ads|copywriting|social\s+media|google\s+analytics|ga4|digital\s+marketing|content\s+market)\b/i,
    cluster: "digital-marketing",
  },
  {
    pattern:
      /\b(?:product\s+manag|agile|scrum|jira|project\s+manag|business\s+develop|operations|operasional)\b/i,
    cluster: "product-ops",
  },
  {
    pattern:
      /\b(?:akuntansi|accounting|financial\s+model|sap|pajak|tax|finance|hr\b|payroll|administrasi)\b/i,
    cluster: "finance-admin",
  },
];

export const cvBuilderBulletItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  text: z.string().trim().min(1).max(400),
  provenance: z.enum(["user", "ai_grounded", "ai_needs_review"]),
  verifiedByUser: z.boolean(),
});

export const cvBuilderExperienceEntrySchema = z.object({
  id: z.string().trim().min(1).max(64),
  role: z.string().trim().max(160),
  company: z.string().trim().max(160),
  location: z.string().trim().max(120).nullable().optional(),
  startDate: z.string().trim().max(40),
  endDate: z.string().trim().max(40),
  isCurrent: z.boolean(),
  entryType: z.enum(["work", "internship", "organization"]),
  rawNotes: z.string().trim().max(2500),
  toolsUsed: z.array(z.string().trim().min(1).max(60)).max(20),
  bullets: z.array(cvBuilderBulletItemSchema).max(10),
});

export const cvBuilderProjectEntrySchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().max(160),
  role: z.string().trim().max(120).nullable().optional(),
  url: z.string().trim().max(240).nullable().optional(),
  period: z.string().trim().max(60).nullable().optional(),
  rawNotes: z.string().trim().max(2000),
  toolsUsed: z.array(z.string().trim().min(1).max(60)).max(20),
  bullets: z.array(cvBuilderBulletItemSchema).max(8),
});

export const cvBuilderEducationEntrySchema = z.object({
  id: z.string().trim().min(1).max(64),
  institution: z.string().trim().max(160),
  degreeMajor: z.string().trim().max(160),
  location: z.string().trim().max(120).nullable().optional(),
  startYear: z.string().trim().max(24).nullable().optional(),
  endYear: z.string().trim().max(24).nullable().optional(),
  gpa: z.string().trim().max(24).nullable().optional(),
  showGpa: z.boolean(),
  achievements: z.string().trim().max(600).nullable().optional(),
});

export const cvBuilderCertificationEntrySchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(180),
  issuer: z.string().trim().max(140).nullable().optional(),
  year: z.string().trim().max(24).nullable().optional(),
});

export const cvBuilderSectionKeyEnum = z.enum([
  "summary",
  "experience",
  "projects",
  "education",
  "skills",
  "certifications",
]);

export const cvBuilderDocumentSchema = z.object({
  version: z.literal(1),
  language: z.enum(["id", "en"]),
  templateKey: z.enum(["classic-ats", "fresh-grad-project", "modern-minimal"]),
  density: z.enum(["comfortable", "compact"]),
  targetRole: z.string().trim().max(140).nullable(),
  sectionOrder: z.array(cvBuilderSectionKeyEnum).min(4).max(6),
  identity: z.object({
    fullName: z.string().trim().min(1).max(160),
    email: z.string().trim().min(3).max(200),
    phone: z.string().trim().max(50),
    city: z.string().trim().max(120),
    linkedinUrl: z.string().trim().max(240).nullable().optional(),
    portfolioUrl: z.string().trim().max(240).nullable().optional(),
  }),
  summary: z.object({
    text: z.string().trim().max(1200),
    provenance: z.enum(["user", "ai_grounded", "ai_needs_review"]),
    visible: z.boolean(),
  }),
  experiences: z.array(cvBuilderExperienceEntrySchema).max(20),
  projects: z.array(cvBuilderProjectEntrySchema).max(15),
  educations: z.array(cvBuilderEducationEntrySchema).max(10),
  certifications: z.array(cvBuilderCertificationEntrySchema).max(15),
  skills: z.object({
    technical: z.array(z.string().trim().min(1).max(60)).max(40),
    tools: z.array(z.string().trim().min(1).max(60)).max(30),
    softOrDomain: z.array(z.string().trim().min(1).max(60)).max(15),
    languages: z.array(z.string().trim().min(1).max(60)).max(10),
    suggestedFromAi: z.array(z.string().trim().min(1).max(60)).max(10),
  }),
  lastAiGeneratedAt: z.string().trim().max(64).nullable(),
});

export const cvBuilderGenerateInputSchema = z.object({
  clientRequestId: z.string().trim().min(8).max(80).optional(),
  document: cvBuilderDocumentSchema,
});

export interface CvLintCheckItem {
  id: string;
  severity: "pass" | "warn" | "improve";
  section: "contact" | "summary" | "experience" | "education" | "skills" | "layout";
  message: string;
  fixAction?: "enable_compact" | "remove_pronouns" | "verify_metrics" | "add_target_role";
}

export interface CvBuilderLintReport {
  overallScore: number;
  readinessLabel: CvReviewResult["readiness_label"];
  estimatedPages: number;
  estimatedLines: number;
  isTightOverflow: boolean;
  unverifiedBulletsCount: number;
  pronounWarningCount: number;
  clicheDetected: boolean;
  sensitivePiiDetected: boolean;
  checks: CvLintCheckItem[];
  reviewJson: CvReviewResult;
}

export interface BuildInitialBuilderDocOptions {
  activeCv?: {
    sourceType?: string;
    targetRole?: string | null;
    parsedProfile?: CvParsedProfile | null;
    builderJson?: CvBuilderDocument | null;
  } | null;
  profileDefaults?: {
    fullName?: string | null;
    email?: string | null;
    preferredCity?: string | null;
    preferredRole?: string | null;
  } | null;
  preferFreshPrefillFromActiveCv?: boolean;
}

function dedupeStrings(values: readonly string[], maxItems = 50): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const cleaned = raw.trim();
    if (!cleaned) {
      continue;
    }
    const lower = cleaned.toLowerCase();
    if (seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    result.push(cleaned);
    if (result.length >= maxItems) {
      break;
    }
  }
  return result;
}

export function stripLeadingFirstPersonPronouns(text: string): string {
  let result = text.trim();
  if (!result) {
    return "";
  }
  const replaced = result.replace(FIRST_PERSON_PREFIX_REGEX, "").trim();
  if (!replaced) {
    return result;
  }
  result = replaced;
  const firstChar = result.charAt(0);
  if (firstChar) {
    result = firstChar.toUpperCase() + result.slice(1);
  }
  return result;
}

export function normalizeUrlForCvDisplay(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function splitDescriptionToBullets(
  rawText: string | null | undefined,
  idPrefix: string,
): CvBuilderBulletItem[] {
  if (!rawText?.trim()) {
    return [];
  }
  const lines = rawText
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter((line) => line.length > 0);
  return lines.slice(0, 6).map((line, index) => ({
    id: `${idPrefix}_b${index + 1}`,
    text: stripLeadingFirstPersonPronouns(line),
    provenance: "user" as const,
    verifiedByUser: true,
  }));
}

export function buildInitialBuilderDoc(
  options: BuildInitialBuilderDocOptions = {},
): CvBuilderDocument {
  const activeCv = options.activeCv;
  const profile = options.profileDefaults;

  if (activeCv?.builderJson && !options.preferFreshPrefillFromActiveCv) {
    return activeCv.builderJson;
  }
  if (activeCv?.builderJson && options.preferFreshPrefillFromActiveCv) {
    return activeCv.builderJson;
  }

  const parsed = activeCv?.parsedProfile;
  const fullName = parsed?.identity?.full_name?.trim() || profile?.fullName?.trim() || "";
  const email = parsed?.identity?.email?.trim() || profile?.email?.trim() || "";
  const phone = parsed?.identity?.phone?.trim() || "";
  const city =
    parsed?.identity?.location?.trim() ||
    parsed?.preferred_city?.trim() ||
    profile?.preferredCity?.trim() ||
    "";
  const targetRole =
    activeCv?.targetRole?.trim() ||
    parsed?.target_role_used?.trim() ||
    profile?.preferredRole?.trim() ||
    null;

  const experiences: CvBuilderExperienceEntry[] = (parsed?.work_experiences ?? [])
    .slice(0, 10)
    .map((exp, idx) => {
      const id = `exp_${idx + 1}`;
      const rawNotes = exp.description?.trim() ?? "";
      const endDate = exp.end_date?.trim() || "";
      const isCurrent = /^(?:sekarang|present|saat ini|current|now)$/i.test(endDate);
      return {
        id,
        role: exp.role?.trim() ?? "",
        company: exp.company?.trim() ?? "",
        location: null,
        startDate: exp.start_date?.trim() ?? "",
        endDate: endDate || (isCurrent ? "Sekarang" : ""),
        isCurrent,
        entryType: /\b(?:intern|magang|pk[l]|praktik)\b/i.test(exp.role ?? "")
          ? "internship"
          : /\b(?:bem|himpunan|ukm|ketua|divisi|organisasi|panitia|volunteer)\b/i.test(
                `${exp.role ?? ""} ${exp.company ?? ""}`,
              )
            ? "organization"
            : "work",
        rawNotes,
        toolsUsed: dedupeStrings(exp.skills ?? [], 15),
        bullets: splitDescriptionToBullets(rawNotes, id),
      };
    });

  const educations: CvBuilderEducationEntry[] = (parsed?.educations ?? [])
    .slice(0, 5)
    .map((edu, idx) => ({
      id: `edu_${idx + 1}`,
      institution: edu.institution?.trim() ?? "",
      degreeMajor: edu.degree_major?.trim() ?? "",
      location: null,
      startYear: edu.start_year?.trim() ?? null,
      endYear: edu.end_year?.trim() ?? null,
      gpa: null,
      showGpa: false,
      achievements: edu.achievements?.trim() ?? null,
    }));

  const hasSubstantialWork = experiences.some((exp) => exp.entryType === "work");
  const yoe = parsed?.years_of_experience ?? 0;
  const isFreshGrad = !hasSubstantialWork && yoe < 1;

  const templateKey: CvBuilderTemplateKey = isFreshGrad ? "fresh-grad-project" : "classic-ats";
  const sectionOrder: CvBuilderSectionKey[] = isFreshGrad
    ? [...DEFAULT_BUILDER_SECTION_ORDER_FRESH_GRAD]
    : [...DEFAULT_BUILDER_SECTION_ORDER_EXPERIENCED];

  return {
    version: 1,
    language: "id",
    templateKey,
    density: "comfortable",
    targetRole,
    sectionOrder,
    identity: {
      fullName,
      email,
      phone,
      city,
      linkedinUrl: null,
      portfolioUrl: null,
    },
    summary: {
      text: parsed?.summary?.trim() ?? "",
      provenance: "user",
      visible: true,
    },
    experiences:
      experiences.length > 0
        ? experiences
        : [
            {
              id: "exp_1",
              role: "",
              company: "",
              location: null,
              startDate: "",
              endDate: "",
              isCurrent: false,
              entryType: isFreshGrad ? "internship" : "work",
              rawNotes: "",
              toolsUsed: [],
              bullets: [],
            },
          ],
    projects: [],
    educations:
      educations.length > 0
        ? educations
        : [
            {
              id: "edu_1",
              institution: "",
              degreeMajor: "",
              location: null,
              startYear: null,
              endYear: null,
              gpa: null,
              showGpa: false,
              achievements: null,
            },
          ],
    certifications: [],
    skills: {
      technical: dedupeStrings(parsed?.skills ?? [], 30),
      tools: [],
      softOrDomain: [],
      languages: ["Bahasa Indonesia"],
      suggestedFromAi: [],
    },
    lastAiGeneratedAt: null,
  };
}

export function getSectionHeadingLabel(
  key: CvBuilderSectionKey,
  language: CvBuilderLanguage,
): string {
  if (language === "en") {
    switch (key) {
      case "summary":
        return "PROFESSIONAL SUMMARY";
      case "experience":
        return "WORK & LEADERSHIP EXPERIENCE";
      case "projects":
        return "PROJECTS";
      case "education":
        return "EDUCATION";
      case "skills":
        return "SKILLS";
      case "certifications":
        return "CERTIFICATIONS";
    }
  }
  switch (key) {
    case "summary":
      return "RINGKASAN PROFIL";
    case "experience":
      return "PENGALAMAN KERJA & ORGANISASI";
    case "projects":
      return "PROYEK & PORTOFOLIO";
    case "education":
      return "PENDIDIKAN";
    case "skills":
      return "KEAHLIAN";
    case "certifications":
      return "SERTIFIKASI";
  }
}

export function buildBuilderRawText(doc: CvBuilderDocument): string {
  const lines: string[] = [];
  const headerName = doc.identity.fullName.trim();
  if (headerName) {
    lines.push(headerName);
  }
  const contactParts = [
    doc.identity.city.trim(),
    doc.identity.email.trim(),
    doc.identity.phone.trim(),
    doc.identity.linkedinUrl?.trim() ?? "",
    doc.identity.portfolioUrl?.trim() ?? "",
  ].filter((part) => part.length > 0);
  if (contactParts.length > 0) {
    lines.push(contactParts.join(" | "));
  }
  if (doc.targetRole?.trim()) {
    lines.push(`Target: ${doc.targetRole.trim()}`);
  }

  for (const sectionKey of doc.sectionOrder) {
    if (sectionKey === "summary") {
      if (doc.summary.visible && doc.summary.text.trim()) {
        lines.push("", getSectionHeadingLabel("summary", doc.language), doc.summary.text.trim());
      }
      continue;
    }

    if (sectionKey === "experience") {
      const populated = doc.experiences.filter(
        (exp) =>
          exp.role.trim() || exp.company.trim() || exp.bullets.length > 0 || exp.rawNotes.trim(),
      );
      if (populated.length > 0) {
        lines.push("", getSectionHeadingLabel("experience", doc.language));
        for (const exp of populated) {
          const period = [
            exp.startDate.trim(),
            exp.isCurrent ? (doc.language === "en" ? "Present" : "Sekarang") : exp.endDate.trim(),
          ]
            .filter(Boolean)
            .join(" - ");
          lines.push(
            [exp.role.trim(), exp.company.trim(), exp.location?.trim() ?? "", period]
              .filter(Boolean)
              .join(" | "),
          );
          if (exp.bullets.length > 0) {
            for (const bullet of exp.bullets) {
              if (bullet.text.trim()) {
                lines.push(`- ${bullet.text.trim()}`);
              }
            }
          } else if (exp.rawNotes.trim()) {
            lines.push(`- ${exp.rawNotes.trim()}`);
          }
        }
      }
      continue;
    }

    if (sectionKey === "projects") {
      const populated = doc.projects.filter(
        (proj) => proj.name.trim() || proj.bullets.length > 0 || proj.rawNotes.trim(),
      );
      if (populated.length > 0) {
        lines.push("", getSectionHeadingLabel("projects", doc.language));
        for (const proj of populated) {
          lines.push(
            [
              proj.name.trim(),
              proj.role?.trim() ?? "",
              proj.period?.trim() ?? "",
              proj.url?.trim() ?? "",
            ]
              .filter(Boolean)
              .join(" | "),
          );
          if (proj.bullets.length > 0) {
            for (const bullet of proj.bullets) {
              if (bullet.text.trim()) {
                lines.push(`- ${bullet.text.trim()}`);
              }
            }
          } else if (proj.rawNotes.trim()) {
            lines.push(`- ${proj.rawNotes.trim()}`);
          }
        }
      }
      continue;
    }

    if (sectionKey === "education") {
      const populated = doc.educations.filter(
        (edu) => edu.institution.trim() || edu.degreeMajor.trim(),
      );
      if (populated.length > 0) {
        lines.push("", getSectionHeadingLabel("education", doc.language));
        for (const edu of populated) {
          const years = [edu.startYear?.trim() ?? "", edu.endYear?.trim() ?? ""]
            .filter(Boolean)
            .join(" - ");
          const gpaText = edu.showGpa && edu.gpa?.trim() ? `IPK ${edu.gpa.trim()}` : "";
          lines.push(
            [edu.institution.trim(), edu.degreeMajor.trim(), years, gpaText]
              .filter(Boolean)
              .join(" | "),
          );
          if (edu.achievements?.trim()) {
            lines.push(`- ${edu.achievements.trim()}`);
          }
        }
      }
      continue;
    }

    if (sectionKey === "skills") {
      const allSkills = dedupeStrings([
        ...doc.skills.technical,
        ...doc.skills.tools,
        ...doc.skills.softOrDomain,
      ]);
      if (allSkills.length > 0 || doc.skills.languages.length > 0) {
        lines.push("", getSectionHeadingLabel("skills", doc.language));
        if (allSkills.length > 0) {
          lines.push(allSkills.join(", "));
        }
        if (doc.skills.languages.length > 0) {
          lines.push(
            `${doc.language === "en" ? "Languages" : "Bahasa"}: ${doc.skills.languages.join(", ")}`,
          );
        }
      }
      continue;
    }

    if (sectionKey === "certifications") {
      const populated = doc.certifications.filter((cert) => cert.name.trim());
      if (populated.length > 0) {
        lines.push("", getSectionHeadingLabel("certifications", doc.language));
        for (const cert of populated) {
          lines.push(
            `- ${[cert.name.trim(), cert.issuer?.trim() ?? "", cert.year?.trim() ?? ""].filter(Boolean).join(" | ")}`,
          );
        }
      }
    }
  }

  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function buildBuilderSemanticKey(doc: CvBuilderDocument): string {
  const semanticPayload = {
    language: doc.language,
    targetRole: doc.targetRole?.trim().toLowerCase() ?? "",
    city: doc.identity.city.trim().toLowerCase(),
    summary: doc.summary.visible ? doc.summary.text.trim() : "",
    experiences: doc.experiences.map((exp) => ({
      role: exp.role.trim(),
      company: exp.company.trim(),
      startDate: exp.startDate.trim(),
      endDate: exp.endDate.trim(),
      isCurrent: exp.isCurrent,
      entryType: exp.entryType,
      toolsUsed: exp.toolsUsed,
      bullets: exp.bullets.map((b) => b.text.trim()),
      rawNotes: exp.bullets.length === 0 ? exp.rawNotes.trim() : "",
    })),
    projects: doc.projects.map((proj) => ({
      name: proj.name.trim(),
      role: proj.role?.trim() ?? "",
      toolsUsed: proj.toolsUsed,
      bullets: proj.bullets.map((b) => b.text.trim()),
      rawNotes: proj.bullets.length === 0 ? proj.rawNotes.trim() : "",
    })),
    educations: doc.educations.map((edu) => ({
      institution: edu.institution.trim(),
      degreeMajor: edu.degreeMajor.trim(),
      startYear: edu.startYear?.trim() ?? "",
      endYear: edu.endYear?.trim() ?? "",
      achievements: edu.achievements?.trim() ?? "",
    })),
    skills: dedupeStrings([
      ...doc.skills.technical,
      ...doc.skills.tools,
      ...doc.skills.softOrDomain,
    ]),
  };
  return JSON.stringify(semanticPayload);
}

function estimateYearsFromExperiences(experiences: readonly CvBuilderExperienceEntry[]): number {
  const currentYear = 2026;
  let totalMonths = 0;

  for (const exp of experiences) {
    if (exp.entryType === "organization") {
      continue;
    }
    const startYearMatch = exp.startDate.match(/\b(19\d{2}|20\d{2})\b/);
    if (!startYearMatch?.[1]) {
      continue;
    }
    const startYear = Number.parseInt(startYearMatch[1], 10);
    const endYearMatch = exp.endDate.match(/\b(19\d{2}|20\d{2})\b/);
    const endYear = exp.isCurrent
      ? currentYear
      : endYearMatch?.[1]
        ? Number.parseInt(endYearMatch[1], 10)
        : startYear;

    const spanYears = Math.max(0, Math.min(20, endYear - startYear));
    const months =
      exp.entryType === "internship" ? Math.max(3, spanYears * 12) : Math.max(6, spanYears * 12);
    totalMonths += exp.entryType === "internship" ? Math.min(12, months) : months;
  }

  return Math.round((totalMonths / 12) * 10) / 10;
}

function inferClustersFromBuilder(doc: CvBuilderDocument): CategoryCluster[] {
  const haystack = [
    doc.targetRole ?? "",
    doc.summary.text,
    ...doc.skills.technical,
    ...doc.skills.tools,
    ...doc.skills.softOrDomain,
    ...doc.experiences.map((e) => `${e.role} ${e.toolsUsed.join(" ")}`),
    ...doc.projects.map((p) => `${p.name} ${p.toolsUsed.join(" ")}`),
  ].join(" ");

  const clusters: CategoryCluster[] = [];
  for (const entry of SKILL_CLUSTER_HINTS) {
    if (entry.pattern.test(haystack) && !clusters.includes(entry.cluster)) {
      clusters.push(entry.cluster);
    }
  }
  return clusters.slice(0, 3);
}

function inferExperienceLevel(
  doc: CvBuilderDocument,
  yearsOfExperience: number,
): Exclude<ExperienceLevel, "senior"> {
  const target = (doc.targetRole ?? "").toLowerCase();
  if (/\b(?:intern|magang)\b/.test(target)) {
    return "intern";
  }
  const hasFullTimeWork = doc.experiences.some((exp) => exp.entryType === "work");
  if (!hasFullTimeWork && yearsOfExperience < 0.8) {
    return "fresh_grad";
  }
  if (yearsOfExperience < 2.5) {
    return "junior";
  }
  return "mid";
}

export function mapBuilderDocToParsedProfile(doc: CvBuilderDocument): CvParsedProfile {
  const allVerifiedSkills = dedupeStrings([
    ...doc.skills.technical,
    ...doc.skills.tools,
    ...doc.skills.softOrDomain,
    ...doc.experiences.flatMap((exp) => exp.toolsUsed),
    ...doc.projects.flatMap((proj) => proj.toolsUsed),
  ]);

  const workExperiences: CvWorkExperienceItem[] = [
    ...doc.experiences
      .filter(
        (exp) =>
          exp.role.trim() || exp.company.trim() || exp.bullets.length > 0 || exp.rawNotes.trim(),
      )
      .map((exp) => ({
        company: exp.company.trim() || null,
        role: exp.role.trim() || null,
        industry: null,
        start_date: exp.startDate.trim() || null,
        end_date: exp.isCurrent
          ? doc.language === "en"
            ? "Present"
            : "Sekarang"
          : exp.endDate.trim() || null,
        skills: dedupeStrings(exp.toolsUsed, 20),
        description:
          exp.bullets.length > 0
            ? exp.bullets.map((b) => `- ${b.text.trim()}`).join("\n")
            : exp.rawNotes.trim() || null,
      })),
    ...doc.projects
      .filter((proj) => proj.name.trim() || proj.bullets.length > 0 || proj.rawNotes.trim())
      .map((proj) => ({
        company: proj.name.trim() || "Proyek Portofolio",
        role: proj.role?.trim() || "Project Contributor",
        industry: null,
        start_date: proj.period?.trim() || null,
        end_date: null,
        skills: dedupeStrings(proj.toolsUsed, 20),
        description:
          proj.bullets.length > 0
            ? proj.bullets.map((b) => `- ${b.text.trim()}`).join("\n")
            : proj.rawNotes.trim() || null,
      })),
  ];

  const educations: CvEducationItem[] = doc.educations
    .filter((edu) => edu.institution.trim() || edu.degreeMajor.trim())
    .map((edu) => ({
      institution: edu.institution.trim() || null,
      degree_major: edu.degreeMajor.trim() || null,
      start_year: edu.startYear?.trim() || null,
      end_year: edu.endYear?.trim() || null,
      achievements: edu.achievements?.trim() || null,
    }));

  const yoe = estimateYearsFromExperiences(doc.experiences);
  const inferredClusters = inferClustersFromBuilder(doc);
  const inferredLevel = inferExperienceLevel(doc, yoe);

  return {
    target_role_used: doc.targetRole?.trim() || null,
    target_role_source: doc.targetRole?.trim() ? "user" : "auto_detected",
    identity: {
      full_name: doc.identity.fullName.trim() || null,
      email: doc.identity.email.trim() || null,
      phone: doc.identity.phone.trim() || null,
      location: doc.identity.city.trim() || null,
    },
    years_of_experience: yoe,
    primary_industry: null,
    work_experiences: workExperiences,
    educations,
    skills: allVerifiedSkills,
    headline: doc.targetRole?.trim() || workExperiences[0]?.role || null,
    summary: doc.summary.visible ? doc.summary.text.trim() || null : null,
    inferred_level: inferredLevel,
    inferred_clusters: inferredClusters,
    preferred_city: doc.identity.city.trim() || null,
  };
}

function startsWithActionVerb(bulletText: string): boolean {
  const firstWord = bulletText
    .trim()
    .toLowerCase()
    .replace(/^[^a-zA-Z]+/, "")
    .split(/\s+/)[0];
  if (!firstWord) {
    return false;
  }
  return ALL_ACTION_VERBS_SET.has(firstWord);
}

export function lintCvBuilderDocument(doc: CvBuilderDocument): CvBuilderLintReport {
  const checks: CvLintCheckItem[] = [];
  const rawText = buildBuilderRawText(doc);
  const sensitivePiiDetected = SENSITIVE_PII_PATTERN.test(rawText);
  const clicheDetected = CLICHE_PHRASES.some((pattern) => pattern.test(doc.summary.text));

  // 1. Profile & Contact (max 100)
  let contactScore = 0;
  const contactPositives: string[] = [];
  const contactImprovements: string[] = [];

  if (doc.identity.fullName.trim().length >= 2) {
    contactScore += 25;
  } else {
    contactImprovements.push("Lengkapi nama lengkap pada bagian Identitas.");
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(doc.identity.email.trim())) {
    contactScore += 25;
  } else {
    contactImprovements.push("Pastikan format alamat email aktif valid.");
  }
  if (doc.identity.phone.trim().length >= 8) {
    contactScore += 20;
  } else {
    contactImprovements.push("Tambahkan nomor HP/WhatsApp yang bisa dihubungi rekruter.");
  }
  if (doc.identity.city.trim().length >= 2) {
    contactScore += 15;
  } else {
    contactImprovements.push("Cantumkan kota/provinsi domisili agar relevan dengan filter lokasi.");
  }
  if (doc.summary.visible && doc.summary.text.trim().length >= 30 && !clicheDetected) {
    contactScore += 15;
    contactPositives.push("Kontak utama lengkap dan ringkasan diri bebas klise generik.");
  } else if (clicheDetected) {
    contactScore += 5;
    contactImprovements.push(
      "Ringkasan profil masih mengandung frasa klise umum (seperti 'pekerja keras'); ganti dengan keahlian dan pengalaman nyata.",
    );
  } else {
    contactImprovements.push(
      "Tambahkan ringkasan profil 2-3 kalimat yang terhubung ke posisi target.",
    );
  }
  if (sensitivePiiDetected) {
    contactScore = Math.max(0, contactScore - 15);
    contactImprovements.push(
      "Hapus data sensitif seperti NIK, KTP, agama, atau status pernikahan agar aman dari bias dan sesuai privasi.",
    );
  }
  if (contactImprovements.length === 0) {
    checks.push({
      id: "contact_ok",
      severity: "pass",
      section: "contact",
      message: "Kontak lengkap dan aman dari data sensitif berlebihan.",
    });
  } else if (contactImprovements[0]) {
    checks.push({
      id: "contact_improve",
      severity: sensitivePiiDetected ? "warn" : "improve",
      section: "contact",
      message: contactImprovements[0],
    });
  }

  // 2. Experience & Projects (max 100)
  const populatedExperiences = doc.experiences.filter(
    (e) => e.role.trim() || e.company.trim() || e.bullets.length > 0 || e.rawNotes.trim(),
  );
  const populatedProjects = doc.projects.filter(
    (p) => p.name.trim() || p.bullets.length > 0 || p.rawNotes.trim(),
  );
  const allBullets = [
    ...populatedExperiences.flatMap((e) => e.bullets),
    ...populatedProjects.flatMap((p) => p.bullets),
  ];
  const unverifiedBulletsCount = allBullets.filter(
    (b) => b.provenance === "ai_needs_review" && !b.verifiedByUser,
  ).length;
  const pronounWarningCount = allBullets.filter((b) =>
    FIRST_PERSON_PREFIX_REGEX.test(b.text.trim()),
  ).length;
  const activeVerbBullets = allBullets.filter((b) => startsWithActionVerb(b.text)).length;
  const metricBullets = allBullets.filter((b) => METRIC_NUMBER_PATTERN.test(b.text)).length;

  let expScore = 0;
  const expPositives: string[] = [];
  const expImprovements: string[] = [];

  if (populatedExperiences.length > 0 || populatedProjects.length > 0) {
    expScore += 35;
  } else {
    expImprovements.push(
      "Tambahkan minimal satu pengalaman kerja, magang, organisasi, atau proyek.",
    );
  }

  const datedEntries = populatedExperiences.filter((e) => e.startDate.trim().length >= 3).length;
  if (populatedExperiences.length === 0 || datedEntries === populatedExperiences.length) {
    expScore += 15;
  } else {
    expImprovements.push("Lengkapi periode bulan & tahun pada semua pengalaman.");
  }

  if (allBullets.length > 0 && activeVerbBullets / allBullets.length >= 0.65) {
    expScore += 25;
    expPositives.push("Poin pengalaman diawali kata kerja aktif yang jelas.");
  } else if (allBullets.length > 0) {
    expScore += 10;
    expImprovements.push(
      "Awali poin pengalaman dengan kata kerja aktif (mis. Membangun, Merancang, Mengelola).",
    );
  }

  if (pronounWarningCount === 0 && allBullets.length > 0) {
    expScore += 10;
  } else if (pronounWarningCount > 0) {
    expImprovements.push(
      `Ditemukan ${pronounWarningCount} poin yang memakai kata ganti orang pertama ('Saya'/'Kami'). Hapus agar standar ATS rapi.`,
    );
    checks.push({
      id: "pronoun_warn",
      severity: "warn",
      section: "experience",
      message: `${pronounWarningCount} poin masih diawali 'Saya/Kami/I'.`,
      fixAction: "remove_pronouns",
    });
  }

  if (metricBullets > 0) {
    expScore += 15;
    expPositives.push("Sudah mencantumkan metrik atau skala dampak yang terukur.");
  } else if (allBullets.length > 0) {
    expImprovements.push(
      "Tambahkan minimal satu angka/skala nyata (mis. jumlah pengguna, waktu, atau persentase) bila tersedia.",
    );
  }

  if (unverifiedBulletsCount > 0) {
    checks.push({
      id: "hitl_verify",
      severity: "warn",
      section: "experience",
      message: `${unverifiedBulletsCount} poin AI memiliki placeholder/catatan yang perlu kamu cek sebelum ekspor.`,
      fixAction: "verify_metrics",
    });
  }

  // 3. Education (max 100)
  const populatedEdu = doc.educations.filter((e) => e.institution.trim() && e.degreeMajor.trim());
  let eduScore = 0;
  const eduPositives: string[] = [];
  const eduImprovements: string[] = [];

  if (populatedEdu.length > 0) {
    eduScore += 60;
    eduPositives.push("Riwayat pendidikan utama dan jurusan sudah tercantum jelas.");
  } else {
    eduImprovements.push("Lengkapi nama institusi dan jurusan pendidikan.");
  }
  if (populatedEdu.some((e) => Boolean(e.endYear?.trim() || e.startYear?.trim()))) {
    eduScore += 20;
  } else if (populatedEdu.length > 0) {
    eduImprovements.push("Tambahkan tahun masuk atau perkiraan tahun lulus.");
  }
  if (doc.certifications.length > 0 || populatedEdu.some((e) => Boolean(e.achievements?.trim()))) {
    eduScore += 20;
  } else {
    eduImprovements.push("Opsional: sertakan sertifikasi atau prestasi akademik yang relevan.");
  }

  // 4. Skills & Target Fit (max 100)
  const verifiedSkills = dedupeStrings([
    ...doc.skills.technical,
    ...doc.skills.tools,
    ...doc.skills.softOrDomain,
  ]);
  const evidenceText = [
    doc.summary.text,
    ...populatedExperiences.flatMap((e) => [e.role, e.rawNotes, ...e.bullets.map((b) => b.text)]),
    ...populatedProjects.flatMap((p) => [p.name, p.rawNotes, ...p.bullets.map((b) => b.text)]),
  ]
    .join(" ")
    .toLowerCase();

  let skillScore = 0;
  const skillPositives: string[] = [];
  const skillImprovements: string[] = [];

  if (verifiedSkills.length >= 5) {
    skillScore += 40;
  } else if (verifiedSkills.length > 0) {
    skillScore += Math.round((verifiedSkills.length / 5) * 40);
    skillImprovements.push(
      "Tambahkan hingga minimal 5 keahlian inti yang relevan dengan target posisi.",
    );
  } else {
    skillImprovements.push("Tambahkan daftar keahlian teknis/alat yang dikuasai.");
  }

  if (doc.targetRole?.trim()) {
    skillScore += 20;
  } else {
    skillImprovements.push(
      "Isi target posisi agar ringkasan dan pencocokan lowongan lebih akurat.",
    );
    checks.push({
      id: "target_role_missing",
      severity: "improve",
      section: "skills",
      message: "Isi target posisi untuk mengoptimalkan skor kecocokan lowongan.",
      fixAction: "add_target_role",
    });
  }

  const groundedSkillsCount = verifiedSkills.filter((skill) =>
    evidenceText.includes(skill.toLowerCase()),
  ).length;
  if (verifiedSkills.length > 0 && groundedSkillsCount >= Math.min(3, verifiedSkills.length)) {
    skillScore += 40;
    skillPositives.push("Keahlian utama selaras dan terbukti dalam deskripsi pengalaman/proyek.");
  } else if (verifiedSkills.length > 0) {
    skillScore += 15;
    skillImprovements.push(
      "Pastikan keahlian terpentingmu juga disebut secara konkret di poin pengalaman atau proyek.",
    );
  }

  // Page Budget Estimate
  const charsPerLine = doc.density === "compact" ? 96 : 84;
  const maxLinesPerPage = doc.density === "compact" ? 56 : 46;
  const rawLines = rawText.split("\n");
  let estimatedLines = 0;
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      estimatedLines += 0.6;
    } else {
      estimatedLines += Math.max(1, Math.ceil(trimmed.length / charsPerLine));
    }
  }
  const roundedLines = Math.max(1, Math.round(estimatedLines));
  const estimatedPages = Math.max(1, Math.round((roundedLines / maxLinesPerPage) * 100) / 100);
  const isTightOverflow =
    estimatedPages > 1.0 && estimatedPages <= 1.2 && doc.density === "comfortable";

  if (isTightOverflow) {
    checks.push({
      id: "page_overflow",
      severity: "improve",
      section: "layout",
      message:
        "Estimasi CV sedikit meluber ke halaman 2. Aktifkan Mode Kompak agar muat rapi 1 halaman.",
      fixAction: "enable_compact",
    });
  } else {
    checks.push({
      id: "ats_layout_ok",
      severity: "pass",
      section: "layout",
      message: `Format ATS 1-kolom siap unduh (estimasi ${estimatedPages <= 1 ? "1 halaman" : `${Math.ceil(estimatedPages)} halaman`}).`,
    });
  }

  const overallScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(contactScore * 0.25 + expScore * 0.35 + eduScore * 0.15 + skillScore * 0.25),
    ),
  );
  const readinessLabel: CvReviewResult["readiness_label"] =
    overallScore >= 80 ? "Siap Melamar" : overallScore >= 60 ? "Perlu Poles" : "Butuh Perbaikan";

  const generalReview = [
    `CV ATS disusun untuk ${doc.targetRole?.trim() || "pencarian karier"} dalam ${doc.language === "en" ? "Bahasa Inggris" : "Bahasa Indonesia"} dengan format 1-kolom linier.`,
    unverifiedBulletsCount > 0
      ? `Terdapat ${unverifiedBulletsCount} poin yang memiliki penanda angka/konfirmasi untuk diperiksa sebelum dikirim.`
      : "Seluruh poin pengalaman berbasis fakta terkonfirmasi dan siap dipakai melamar di LamarIn.",
  ];

  const reviewJson: CvReviewResult = {
    overall_score: overallScore,
    readiness_label: readinessLabel,
    general_review: generalReview,
    sections: {
      profile_contact: {
        score: Math.min(100, contactScore),
        positives: contactPositives,
        improvements: contactImprovements,
      },
      work_experience: {
        score: Math.min(100, expScore),
        positives: expPositives,
        improvements: expImprovements,
      },
      education_achievements: {
        score: Math.min(100, eduScore),
        positives: eduPositives,
        improvements: eduImprovements,
      },
      skills_target_fit: {
        score: Math.min(100, skillScore),
        positives: skillPositives,
        improvements: skillImprovements,
      },
    },
    rewrite_suggestions: [],
  };

  return {
    overallScore,
    readinessLabel,
    estimatedPages,
    estimatedLines: roundedLines,
    isTightOverflow,
    unverifiedBulletsCount,
    pronounWarningCount,
    clicheDetected,
    sensitivePiiDetected,
    checks,
    reviewJson,
  };
}
