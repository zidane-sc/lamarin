import type {
  CategoryCluster,
  CvParsedProfile,
  EmploymentType,
  ExperienceLevel,
  WorkMode,
} from "@lamarin/db";

export const CANONICAL_EMBEDDING_MAX_CHARS = 1800;

export interface JobEmbeddingInput {
  title: string;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  employmentType: EmploymentType;
  workMode: WorkMode;
  city?: string | null;
  requiredSkills?: readonly string[];
  preferredSkills?: readonly string[];
  summaryShort?: string | null;
  descriptionText?: string | null;
}

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  bull: " ",
  gt: ">",
  ldquo: '"',
  lsquo: "'",
  lt: "<",
  mdash: "-",
  nbsp: " ",
  ndash: "-",
  quot: '"',
  rdquo: '"',
  rsquo: "'",
};

const BOILERPLATE_SECTION_PATTERN =
  /^(?:benefits?|perks?|fasilitas(?: karyawan)?|tunjangan|benefit\s*&\s*perks?|kompensasi|tentang perusahaan|about(?:\s+us|\s+the\s+company)?|company overview|profil perusahaan|kenapa bergabung|why join us|mengapa bergabung)\b/i;

const QUALIFICATIONS_SECTION_PATTERN =
  /^(?:(?:minimum|preferred|key|basic|required)?\s*(?:qualifications?|requirements?)|kualifikasi(?:\s+minimum|\s+umum)?|persyaratan(?:\s+umum)?|kriteria(?:\s+kandidat)?|keahlian(?:\s+yang\s+dibutuhkan)?|skills?(?:\s+required|\s+needed)?|yang kami cari|what\s+(?:you(?:'|’)?ll|we(?:'|’)?re)\s+(?:need|looking\s+for))\b/i;

const OTHER_SECTION_PATTERN =
  /^(?:responsibilities|job\s+description|deskripsi\s+pekerjaan|tanggung\s+jawab|about\s+the\s+role|tentang\s+posisi|ringkasan\s+pekerjaan|what\s+you(?:'|’)?ll\s+do)\b/i;

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const ID_MOBILE_PHONE_PATTERN = /(?:\+?62|0)[\s.-]?8\d(?:[\s.-]?\d){6,11}\b/g;
const INTL_PHONE_PATTERN = /(?:\+\d{1,3}[\s.-]?)(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{3,4}\b/g;
const FORMATTED_PHONE_PATTERN = /\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g;
const STREET_ADDRESS_PATTERN =
  /\b(?:jl\.?|jalan)\s+[a-z0-9.'-]+(?:\s+[a-z0-9.'-]+){0,6}(?:\s+no\.?\s*\d+[a-z]?)?/gi;
const URL_PROFILE_PATTERN = /\bhttps?:\/\/[^\s,;]+/gi;

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      if (Number.isFinite(codePoint) && codePoint >= 32 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return " ";
    }
    if (entity.startsWith("#")) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(codePoint) && codePoint >= 32 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return " ";
    }
    const loweredEntity = entity.toLowerCase();
    return Object.hasOwn(NAMED_HTML_ENTITIES, loweredEntity)
      ? (NAMED_HTML_ENTITIES[loweredEntity] ?? full)
      : full;
  });
}

function stripNonPrintableAndCollapseInline(text: string): string {
  let cleaned = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      cleaned += " ";
    } else if (code === 127) {
      cleaned += " ";
    } else {
      cleaned += text[i];
    }
  }
  return cleaned.replace(/[ \t\r\f\v]+/g, " ");
}

function stripHtml(raw: string | null | undefined, preserveNewlines = false): string {
  if (!raw) {
    return "";
  }

  let text = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");

  if (preserveNewlines) {
    text = text
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article|ul|ol)>/gi, "\n");
  }

  text = text.replace(/<[^>]+>/g, " ");
  text = decodeHtmlEntities(text);
  text = stripNonPrintableAndCollapseInline(text);

  if (!preserveNewlines) {
    return text.replace(/\s+/g, " ").trim();
  }

  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

function dedupeStrings(values: readonly (string | null | undefined)[] | undefined): string[] {
  if (!values || values.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of values) {
    const cleaned = stripHtml(raw);
    if (!cleaned) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }

  return result;
}

function truncateCleanly(text: string, maxLength: number): string {
  if (maxLength <= 0) {
    return "";
  }
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= 3) {
    return text.slice(0, maxLength);
  }

  const limit = maxLength - 3;
  const candidate = text.slice(0, limit);
  const lastBreak = Math.max(
    candidate.lastIndexOf(" "),
    candidate.lastIndexOf(";"),
    candidate.lastIndexOf(","),
  );

  const cutIndex = lastBreak >= Math.floor(limit * 0.65) ? lastBreak : limit;
  const trimmed = candidate
    .slice(0, cutIndex)
    .replace(/[\s,;:|/-]+$/, "")
    .trim();

  if (!trimmed) {
    return `${candidate.trimEnd()}...`.slice(0, maxLength);
  }

  return `${trimmed}...`;
}

const INLINE_BOILERPLATE_PHRASE_PATTERN =
  /(?:[,;&+]|\b(?:dan|serta|and|with|plus)\b)?\s*\b(?:bpjs(?:\s+(?:kesehatan|ketenagakerjaan))?(?:\s+gratis)?|parkir\s+gratis|makan\s+siang\s+gratis|snack\s+gratis|free\s+lunch|free\s+parking|free\s+snacks?|free\s+coffee|tunjangan\s+hari\s+raya(?:\s+\(thr\))?|cuti\s+tahunan(?:\s+\d+\s+hari)?)\b/gi;

function splitSentences(line: string): string[] {
  return line
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function removeBoilerplateClauses(text: string): string {
  const sentences = splitSentences(text);
  const kept: string[] = [];

  for (const sentence of sentences) {
    if (
      /\b(?:equal\s+opportunity\s+employer|berdiri\s+sejak|perusahaan\s+yang\s+berkembang\s+pesat|fasilitas\s+kantor|medical\s+insurance|dental\s+insurance|gym\s+membership|paid\s+time\s+off)\b/i.test(
        sentence,
      )
    ) {
      continue;
    }

    const cleanedSentence = sentence
      .replace(INLINE_BOILERPLATE_PHRASE_PATTERN, " ")
      .replace(/\s+([.,;!?])/g, "$1")
      .replace(/^[,;&+\s]+/, "")
      .replace(/\s+/g, " ")
      .trim();

    if (cleanedSentence && !/^[-.,;!?]+$/.test(cleanedSentence)) {
      kept.push(cleanedSentence);
    }
  }

  return kept.join(" ").trim();
}

function extractCleanedQualificationsExcerpt(descriptionText: string | null | undefined): string {
  const normalizedLines = stripHtml(descriptionText, true);
  if (!normalizedLines) {
    return "";
  }

  const rawLines = normalizedLines.split("\n");
  let activeSection: "unknown" | "qualifications" | "other" | "skip" = "unknown";
  const qualificationLines: string[] = [];
  const otherLines: string[] = [];

  for (const rawLine of rawLines) {
    const line = rawLine.replace(/^[•·*-]\s*/, "").trim();
    if (!line) {
      continue;
    }

    const headingCandidate = line.replace(/[:\-–—]+$/, "").trim();
    if (headingCandidate.length <= 64 && BOILERPLATE_SECTION_PATTERN.test(headingCandidate)) {
      activeSection = "skip";
      continue;
    }
    if (headingCandidate.length <= 64 && QUALIFICATIONS_SECTION_PATTERN.test(headingCandidate)) {
      activeSection = "qualifications";
      const colonIdx = line.indexOf(":");
      if (colonIdx !== -1) {
        const inlineRemainder = removeBoilerplateClauses(line.slice(colonIdx + 1).trim());
        if (inlineRemainder) {
          qualificationLines.push(inlineRemainder);
        }
      }
      continue;
    }
    if (headingCandidate.length <= 64 && OTHER_SECTION_PATTERN.test(headingCandidate)) {
      activeSection = "other";
      const colonIdx = line.indexOf(":");
      if (colonIdx !== -1) {
        const inlineRemainder = removeBoilerplateClauses(line.slice(colonIdx + 1).trim());
        if (inlineRemainder) {
          otherLines.push(inlineRemainder);
        }
      }
      continue;
    }

    if (activeSection === "skip") {
      continue;
    }

    const cleanedLine = removeBoilerplateClauses(line);
    if (!cleanedLine) {
      continue;
    }

    if (activeSection === "qualifications") {
      qualificationLines.push(cleanedLine);
    } else {
      otherLines.push(cleanedLine);
    }
  }

  if (qualificationLines.length > 0) {
    const joinedQualifications = qualificationLines.join("; ");
    if (joinedQualifications.length < 140 && otherLines.length > 0) {
      return `${joinedQualifications}; ${otherLines.join("; ")}`;
    }
    return joinedQualifications;
  }

  if (otherLines.length > 0) {
    return otherLines.join("; ");
  }

  return stripHtml(descriptionText, false);
}

function scrubPii(text: string, identityTokens: readonly string[]): string {
  let scrubbed = text
    .replace(EMAIL_PATTERN, " ")
    .replace(ID_MOBILE_PHONE_PATTERN, " ")
    .replace(INTL_PHONE_PATTERN, " ")
    .replace(FORMATTED_PHONE_PATTERN, " ")
    .replace(STREET_ADDRESS_PATTERN, " ")
    .replace(URL_PROFILE_PATTERN, " ");

  for (const token of identityTokens) {
    if (token.length < 3) {
      continue;
    }
    const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(escapedToken, "gi");
    scrubbed = scrubbed.replace(pattern, " ");
  }

  return scrubbed.replace(/\s+/g, " ").trim();
}

function collectIdentityTokens(parsed: CvParsedProfile): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const identity = parsed.identity;
  if (!identity) {
    return tokens;
  }

  const pushToken = (raw: string) => {
    const normalized = raw.trim();
    const key = normalized.toLowerCase();
    if (normalized.length >= 3 && !seen.has(key)) {
      seen.add(key);
      tokens.push(normalized);
    }
  };

  for (const field of [identity.full_name, identity.email, identity.phone, identity.location]) {
    const cleaned = stripHtml(field);
    if (cleaned.length >= 3) {
      pushToken(cleaned);
    }
  }

  const cleanedName = stripHtml(identity.full_name);
  if (cleanedName) {
    for (const part of cleanedName.split(/\s+/)) {
      pushToken(part);
    }
  }

  return tokens;
}

function formatYoeBand(parsed: CvParsedProfile): string {
  const yoe = parsed.years_of_experience;
  if (typeof yoe === "number" && Number.isFinite(yoe) && yoe >= 0) {
    if (yoe === 0) {
      return parsed.inferred_level === "intern"
        ? "Mahasiswa / Magang (0 tahun)"
        : "0 tahun (Fresh Graduate)";
    }
    if (yoe < 1) {
      return "< 1 tahun";
    }
    if (yoe <= 2) {
      return "1-2 tahun";
    }
    if (yoe <= 5) {
      return "3-5 tahun";
    }
    return "5+ tahun";
  }

  switch (parsed.inferred_level) {
    case "intern":
      return "Mahasiswa / Magang";
    case "fresh_grad":
      return "Fresh Graduate (0-1 tahun)";
    case "junior":
      return "1-2 tahun";
    case "mid":
      return "3-5 tahun";
    default:
      return "Tidak disebutkan";
  }
}

export function buildJobEmbeddingText(job: JobEmbeddingInput): string {
  const title = stripHtml(job.title) || "Lowongan Kerja";
  const location = stripHtml(job.city) || "Indonesia";
  const requiredSkills = dedupeStrings(job.requiredSkills);
  const preferredSkills = dedupeStrings(job.preferredSkills);

  const cleanedExcerptRaw = extractCleanedQualificationsExcerpt(job.descriptionText);
  const rawSummary = stripHtml(job.summaryShort);
  const summaryText = removeBoilerplateClauses(rawSummary) || cleanedExcerptRaw || "-";
  const qualificationsText = cleanedExcerptRaw || summaryText || "-";

  const clusterLine = `Cluster: ${job.categoryCluster} | Level: ${job.experienceLevel} | Type: ${job.employmentType} | Mode: ${job.workMode}`;

  let requiredSkillsText = requiredSkills.length > 0 ? requiredSkills.join(", ") : "-";
  let preferredSkillsText = preferredSkills.length > 0 ? preferredSkills.join(", ") : "-";

  const staticBaseLength =
    `Role: ${title}\n${clusterLine}\nLocation: ${location}\nRequired Skills: \nPreferred Skills: \nSummary: \nKey Qualifications: `
      .length;

  if (staticBaseLength + requiredSkillsText.length + preferredSkillsText.length > 900) {
    requiredSkillsText = truncateCleanly(requiredSkillsText, 450);
    preferredSkillsText = truncateCleanly(preferredSkillsText, 300);
  }

  const fixedPrefix = [
    `Role: ${truncateCleanly(title, 180)}`,
    clusterLine,
    `Location: ${truncateCleanly(location, 100)}`,
    `Required Skills: ${requiredSkillsText}`,
    `Preferred Skills: ${preferredSkillsText}`,
  ].join("\n");

  const remainingBudget = CANONICAL_EMBEDDING_MAX_CHARS - fixedPrefix.length;
  const maxSummaryBudget = Math.max(80, Math.min(360, Math.floor(remainingBudget * 0.32)));
  const boundedSummary = truncateCleanly(summaryText, maxSummaryBudget);

  const beforeQualifications = `${fixedPrefix}\nSummary: ${boundedSummary}\nKey Qualifications: `;
  const qualificationsBudget = CANONICAL_EMBEDDING_MAX_CHARS - beforeQualifications.length;
  const boundedQualifications =
    qualificationsBudget > 12 ? truncateCleanly(qualificationsText, qualificationsBudget) : "-";

  const output = `${beforeQualifications}${boundedQualifications}`;
  return output.length <= CANONICAL_EMBEDDING_MAX_CHARS
    ? output
    : truncateCleanly(output, CANONICAL_EMBEDDING_MAX_CHARS);
}

export function buildCvEmbeddingText(parsed: CvParsedProfile, targetRole?: string | null): string {
  const identityTokens = collectIdentityTokens(parsed);

  const rawTargetRole =
    stripHtml(targetRole) ||
    stripHtml(parsed.target_role_used) ||
    stripHtml(parsed.headline) ||
    stripHtml(parsed.work_experiences?.[0]?.role) ||
    "Kandidat Umum";
  const effectiveTargetRole = scrubPii(rawTargetRole, identityTokens) || "Kandidat Umum";

  const yoeBand = formatYoeBand(parsed);
  const rawIndustry =
    stripHtml(parsed.primary_industry) ||
    stripHtml(
      parsed.work_experiences?.find((exp) => stripHtml(exp.industry).length > 0)?.industry,
    ) ||
    "Umum";
  const industry = scrubPii(rawIndustry, identityTokens) || "Umum";

  const dedupedSkills = dedupeStrings(parsed.skills)
    .map((skill) => scrubPii(skill, identityTokens))
    .filter((skill) => skill.length > 0);
  const skillsFromExperiences = dedupeStrings(
    parsed.work_experiences?.flatMap((exp) => exp.skills ?? []),
  )
    .map((skill) => scrubPii(skill, identityTokens))
    .filter((skill) => skill.length > 0);
  const finalSkills = dedupedSkills.length > 0 ? dedupedSkills : skillsFromExperiences;
  let skillsText = finalSkills.length > 0 ? finalSkills.join(", ") : "-";

  const workSnippets: string[] = [];
  for (const exp of (parsed.work_experiences ?? []).slice(0, 5)) {
    const role = scrubPii(stripHtml(exp.role), identityTokens);
    const stack = dedupeStrings(exp.skills)
      .map((skill) => scrubPii(skill, identityTokens))
      .filter((skill) => skill.length > 0);
    const description = scrubPii(stripHtml(exp.description), identityTokens);
    const compactDescription = description ? truncateCleanly(description, 180) : "";

    const parts: string[] = [];
    if (role) {
      parts.push(stack.length > 0 ? `${role} (${stack.join(", ")})` : role);
    } else if (stack.length > 0) {
      parts.push(`(${stack.join(", ")})`);
    }
    if (compactDescription) {
      parts.push(compactDescription);
    }

    if (parts.length > 0) {
      workSnippets.push(parts.join(": "));
    }
  }

  let workAndProjectsText = workSnippets.join("; ");
  if (!workAndProjectsText) {
    const scrubbedSummary = scrubPii(stripHtml(parsed.summary), identityTokens);
    workAndProjectsText = scrubbedSummary
      ? truncateCleanly(scrubbedSummary, 280)
      : "Belum ada pengalaman kerja formal";
  }

  const degrees = dedupeStrings(parsed.educations?.map((edu) => edu.degree_major))
    .map((degree) => scrubPii(degree, identityTokens))
    .filter((degree) => degree.length > 0);
  const educationText = truncateCleanly(degrees.length > 0 ? degrees.join("; ") : "-", 220);

  if (skillsText.length > 500) {
    skillsText = truncateCleanly(skillsText, 500);
  }

  const fixedTop = [
    `Target Role: ${truncateCleanly(effectiveTargetRole, 180)}`,
    `Experience: ${yoeBand} | Industry: ${truncateCleanly(industry, 100)}`,
    `Skills: ${skillsText}`,
  ].join("\n");

  const educationLine = `Education: ${educationText}`;
  const fixedOverhead = fixedTop.length + "\nWork & Projects: ".length + 1 + educationLine.length;
  const workBudget = CANONICAL_EMBEDDING_MAX_CHARS - fixedOverhead;

  const boundedWork = workBudget > 12 ? truncateCleanly(workAndProjectsText, workBudget) : "-";

  const output = `${fixedTop}\nWork & Projects: ${boundedWork}\n${educationLine}`;
  return output.length <= CANONICAL_EMBEDDING_MAX_CHARS
    ? output
    : truncateCleanly(output, CANONICAL_EMBEDDING_MAX_CHARS);
}
