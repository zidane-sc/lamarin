import { createHash } from "node:crypto";
import { buildJobEmbeddingText, embedSingleText, type JobEmbeddingInput } from "@lamarin/ai";
import {
  type CategoryCluster,
  DEFAULT_EMBEDDING_MODEL,
  type EmploymentType,
  type ExperienceLevel,
  type WorkMode,
} from "@lamarin/db";

export function computeManualJobContentHash(input: {
  title: string;
  companyName: string;
  workMode: WorkMode;
  employmentType: EmploymentType;
  categoryCluster: CategoryCluster;
  experienceLevel: ExperienceLevel;
  city: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  descriptionRaw: string;
  requiredSkills: readonly string[];
}): string {
  const canonical = JSON.stringify({
    title: input.title.trim().toLowerCase(),
    companyName: input.companyName.trim().toLowerCase(),
    workMode: input.workMode,
    employmentType: input.employmentType,
    categoryCluster: input.categoryCluster,
    experienceLevel: input.experienceLevel,
    city: input.city?.trim().toLowerCase() ?? null,
    salaryMin: input.salaryMin,
    salaryMax: input.salaryMax,
    descriptionRaw: input.descriptionRaw.trim(),
    requiredSkills: [...input.requiredSkills].map((s) => s.trim().toLowerCase()).sort(),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export function buildManualJobSummaryShort(input: {
  summaryShort?: string | null;
  descriptionRaw: string;
  title: string;
  companyName: string;
  workMode: WorkMode;
  city?: string | null;
}): string {
  const explicit = input.summaryShort?.trim();
  if (explicit && explicit.length >= 10) {
    return explicit.slice(0, 260);
  }

  const collapsed = input.descriptionRaw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[-*•▪◦\d.)\s]+/, "").trim())
    .filter((line) => line.length >= 20)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  if (collapsed.length >= 30) {
    const sentences = collapsed.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0);
    const twoSentences = sentences.slice(0, 2).join(" ");
    if (twoSentences.length >= 24 && twoSentences.length <= 240) {
      return twoSentences;
    }
    return collapsed.length <= 240 ? collapsed : `${collapsed.slice(0, 237).trimEnd()}...`;
  }

  const loc = input.city?.trim() ? ` (${input.city.trim()})` : "";
  return `Posisi ${input.title.trim()} di ${input.companyName.trim()}${loc} dengan sistem kerja ${input.workMode}.`.slice(
    0,
    240,
  );
}

export function parseCommaOrLineSkills(raw: string | readonly string[] | undefined): string[] {
  const tokens: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        tokens.push(item);
      }
    }
  } else if (typeof raw === "string") {
    for (const part of raw.split(/[,;\n]/)) {
      tokens.push(part);
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of tokens) {
    const clean = token.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!clean) {
      continue;
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(clean);
    if (result.length >= 24) {
      break;
    }
  }
  return result;
}

export async function tryGenerateJobEmbedding(input: JobEmbeddingInput): Promise<{
  embedding: number[] | null;
  embeddingModel: string;
  warning: string | null;
}> {
  const embeddingText = buildJobEmbeddingText(input);
  if (embeddingText.trim().length === 0) {
    return {
      embedding: null,
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      warning: "Teks lowongan kosong untuk menghasilkan vektor.",
    };
  }

  try {
    const vector = await embedSingleText(embeddingText, {
      taskType: "RETRIEVAL_DOCUMENT",
      timeoutMs: 10_000,
    });
    return {
      embedding: vector,
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      warning: null,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Gagal membuat vektor embedding saat ini.";
    return {
      embedding: null,
      embeddingModel: DEFAULT_EMBEDDING_MODEL,
      warning: message,
    };
  }
}
