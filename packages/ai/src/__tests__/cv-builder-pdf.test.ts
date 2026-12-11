import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CvBuilderDocument } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import { type BuilderPdfFonts, renderBuilderCvPdfBytes } from "../cv/builder-pdf";
import { extractTextFromPdfBuffer, validatePdfMagicBytes } from "../cv/pdf-extract";

async function loadBundledLiberationFonts(): Promise<BuilderPdfFonts> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const fontsDir = path.resolve(currentDir, "../../assets/fonts");
  const [regular, bold, italic] = await Promise.all([
    readFile(path.join(fontsDir, "LiberationSans-Regular.ttf")),
    readFile(path.join(fontsDir, "LiberationSans-Bold.ttf")),
    readFile(path.join(fontsDir, "LiberationSans-Italic.ttf")),
  ]);
  return {
    regular: new Uint8Array(regular),
    bold: new Uint8Array(bold),
    italic: new Uint8Array(italic),
  };
}

function makeRichDocument(
  templateKey: CvBuilderDocument["templateKey"],
  language: CvBuilderDocument["language"] = "id",
): CvBuilderDocument {
  return {
    version: 1,
    language,
    templateKey,
    density: "comfortable",
    targetRole: "Fullstack Engineer",
    sectionOrder: ["summary", "experience", "projects", "education", "skills", "certifications"],
    identity: {
      fullName: "Nadia Larasati",
      email: "nadia@lamarin.id",
      phone: "+62 812-3456-7890",
      city: "Jakarta Selatan",
      linkedinUrl: "https://linkedin.com/in/nadialarasati",
      portfolioUrl: "https://github.com/nadialarasati",
    },
    summary: {
      text: "Software engineer berpengalaman membangun layanan API TypeScript, Next.js, dan PostgreSQL dengan fokus keandalan serta performa kueri.",
      provenance: "ai_grounded",
      visible: true,
    },
    experiences: [
      {
        id: "exp_1",
        role: "Software Engineer Intern",
        company: "PT Digital Nusantara",
        location: "Jakarta",
        startDate: "Jan 2025",
        endDate: "Jul 2025",
        isCurrent: false,
        entryType: "internship",
        rawNotes: "Membangun API katalog lowongan dan integrasi PostgreSQL pgvector.",
        toolsUsed: ["TypeScript", "PostgreSQL"],
        bullets: [
          {
            id: "exp_1_b1",
            text: "Merancang endpoint pencarian katalog berbasis keyset pagination menggunakan TypeScript dan PostgreSQL untuk 1.500 lowongan aktif.",
            provenance: "ai_grounded",
            verifiedByUser: true,
          },
          {
            id: "exp_1_b2",
            text: "Mengimplementasikan validasi skema Zod serta pengujian otomatis Vitest guna mencegah regresi API.",
            provenance: "ai_grounded",
            verifiedByUser: true,
          },
        ],
      },
    ],
    projects: [
      {
        id: "proj_1",
        name: "Aplikasi Pelacak Lamaran",
        role: "Solo Builder",
        url: "https://github.com/nadialarasati/tracker",
        period: "2025",
        rawNotes: "Kanban board React & SQL.",
        toolsUsed: ["React", "SQL"],
        bullets: [
          {
            id: "proj_1_b1",
            text: "Membangun papan pelacak status lamaran interaktif berbasis React dan Tailwind CSS.",
            provenance: "ai_grounded",
            verifiedByUser: true,
          },
        ],
      },
    ],
    educations: [
      {
        id: "edu_1",
        institution: "Universitas Bina Sarana Informatika",
        degreeMajor: "S1 Sistem Informasi",
        location: "Bekasi",
        startYear: "2022",
        endYear: "2026",
        gpa: "3.82",
        showGpa: true,
        achievements: "Lulusan Terbaik Semester 7",
      },
    ],
    certifications: [
      {
        id: "cert_1",
        name: "PostgreSQL Data Modeling",
        issuer: "Dicoding Indonesia",
        year: "2025",
      },
    ],
    skills: {
      technical: ["TypeScript", "PostgreSQL", "Next.js", "React"],
      tools: ["Git", "Docker"],
      softOrDomain: ["System Design"],
      languages: ["Bahasa Indonesia", "English"],
      suggestedFromAi: ["Redis"],
    },
    lastAiGeneratedAt: "2026-12-12T00:00:00.000Z",
  };
}

describe("ATS Single-Column A4 PDF Renderer + unpdf round-trip verification", () => {
  it("generates valid, ATS-parseable PDFs across all 3 templates and preserves consecutive text layers", async () => {
    const fonts = await loadBundledLiberationFonts();

    for (const templateKey of ["classic-ats", "fresh-grad-project", "modern-minimal"] as const) {
      const doc = makeRichDocument(templateKey);
      const pdfBytes = await renderBuilderCvPdfBytes(doc, fonts);

      expect(validatePdfMagicBytes(pdfBytes)).toBe(true);
      expect(pdfBytes.byteLength).toBeGreaterThan(5_000);
      expect(pdfBytes.byteLength).toBeLessThan(500_000);

      const extracted = await extractTextFromPdfBuffer(pdfBytes, {
        allowGeminiOcr: false,
      });

      expect(extracted.usedOcrFallback).toBe(false);
      expect(extracted.pageCount).toBe(1);
      expect(extracted.rawText).toContain("Nadia Larasati");
      expect(extracted.rawText).toContain("Fullstack Engineer");
      expect(extracted.rawText).toContain("PT Digital Nusantara");
      expect(extracted.rawText).toContain("Universitas Bina Sarana Informatika");
      expect(extracted.rawText).toContain("TypeScript");
      expect(extracted.rawText).toContain("PostgreSQL");
      // Suggested unconfirmed skills must NEVER appear in the generated PDF
      expect(extracted.rawText).not.toContain("Redis");
    }
  });

  it("wraps long content cleanly onto multiple A4 pages without losing text order", async () => {
    const fonts = await loadBundledLiberationFonts();
    const longDoc = makeRichDocument("classic-ats", "en");
    longDoc.experiences = Array.from({ length: 8 }, (_, idx) => ({
      id: `exp_${idx + 1}`,
      role: `Backend Engineer Stage ${idx + 1}`,
      company: `Perusahaan Teknologi Ke-${idx + 1}`,
      location: "Jakarta",
      startDate: `Jan 202${idx % 6}`,
      endDate: `Dec 202${(idx % 6) + 1}`,
      isCurrent: false,
      entryType: "work" as const,
      rawNotes: "Built backend services.",
      toolsUsed: ["Go", "PostgreSQL"],
      bullets: [
        {
          id: `exp_${idx + 1}_b1`,
          text: `Designed and maintained distributed service number ${idx + 1} handling concurrent database workloads and structured observability pipelines.`,
          provenance: "ai_grounded" as const,
          verifiedByUser: true,
        },
        {
          id: `exp_${idx + 1}_b2`,
          text: `Implemented automated integration testing and schema validation across deployment ${idx + 1} with deterministic error reporting.`,
          provenance: "ai_grounded" as const,
          verifiedByUser: true,
        },
      ],
    }));

    const pdfBytes = await renderBuilderCvPdfBytes(longDoc, fonts);
    const extracted = await extractTextFromPdfBuffer(pdfBytes, {
      allowGeminiOcr: false,
    });

    expect(extracted.pageCount).toBeGreaterThanOrEqual(2);
    expect(extracted.rawText).toContain("Backend Engineer Stage 1");
    expect(extracted.rawText).toContain("Backend Engineer Stage 8");
    expect(extracted.rawText).toContain("WORK & LEADERSHIP EXPERIENCE");
  });
});
