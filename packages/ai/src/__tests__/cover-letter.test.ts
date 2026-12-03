import type { CoverLetterLanguage, CoverLetterTone } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import { generateSmartCoverLetter } from "../cover-letter/template-engine";

const LANGUAGES: readonly CoverLetterLanguage[] = ["id", "en"];
const TONES: readonly CoverLetterTone[] = ["formal", "semi-formal", "startup"];

describe("M5 0-LLM smart cover letter template engine", () => {
  it("generates distinct wording across all 2 languages × 3 tones × 3 variants = 18 combinations", () => {
    const generatedContents = new Set<string>();

    for (const language of LANGUAGES) {
      for (const tone of TONES) {
        const variantOutputs = new Set<string>();

        for (let variantIndex = 0; variantIndex < 3; variantIndex++) {
          const result = generateSmartCoverLetter({
            language,
            tone,
            variantIndex,
            candidate: {
              name: "Nadia Putri",
              targetRole: "Frontend Engineer",
              educationSummary: "S1 Teknik Informatika ITB",
              experienceHighlight: "membangun dashboard analitik berbasis Next.js",
              skills: ["TypeScript", "React", "Next.js", "Tailwind CSS"],
              yearsOfExperience: 1,
            },
            job: {
              title: "Frontend Engineer",
              companyName: "PT Nusantara Digital",
              city: "Jakarta",
              workMode: "hybrid",
              employmentType: "full_time",
              requiredSkills: ["TypeScript", "React", "Next.js"],
            },
            matchedSkills: ["TypeScript", "React", "Next.js"],
          });

          expect(result.totalVariants).toBe(3);
          expect(result.variantIndex).toBe(variantIndex);
          expect(result.usedSkills).toEqual(["TypeScript", "React", "Next.js"]);
          expect(result.content).toContain("Nadia Putri");
          expect(result.content).toContain("PT Nusantara Digital");
          expect(result.content).toContain("Frontend Engineer");
          expect(result.content).toContain("TypeScript");
          expect(result.content).not.toMatch(/\b(?:undefined|null|NaN)\b/);
          expect(result.content).not.toMatch(/\[[^\]]*\]/);

          variantOutputs.add(result.content);
          generatedContents.add(`${language}:${tone}:${result.content}`);
        }

        expect(variantOutputs.size).toBe(3);
      }
    }

    expect(generatedContents.size).toBe(18);
  });

  it("wraps variantIndex modulo 3 cleanly", () => {
    const baseInput = {
      language: "id" as const,
      tone: "semi-formal" as const,
      candidate: {
        name: "Aldo Pratama",
        skills: ["Python", "SQL"],
      },
      job: {
        title: "Data Analyst",
        companyName: "Kopi Kenangan",
        requiredSkills: ["SQL", "Python"],
      },
    };

    const v0 = generateSmartCoverLetter({ ...baseInput, variantIndex: 0 });
    const v3 = generateSmartCoverLetter({ ...baseInput, variantIndex: 3 });
    const vNeg1 = generateSmartCoverLetter({ ...baseInput, variantIndex: -1 });
    const v2 = generateSmartCoverLetter({ ...baseInput, variantIndex: 2 });

    expect(v3.variantIndex).toBe(0);
    expect(v3.content).toBe(v0.content);
    expect(vNeg1.variantIndex).toBe(2);
    expect(vNeg1.content).toBe(v2.content);
  });

  it("handles missing optional candidate fields gracefully with zero undefined/null/empty-bracket artifacts", () => {
    for (const language of LANGUAGES) {
      for (const tone of TONES) {
        const result = generateSmartCoverLetter({
          language,
          tone,
          variantIndex: 1,
          candidate: {
            name: null,
            targetRole: null,
            educationSummary: null,
            experienceHighlight: null,
            skills: [],
            yearsOfExperience: null,
          },
          job: {
            title: "Product Operations Intern",
            companyName: "PT Maju Bersama",
            city: null,
            workMode: "remote",
            employmentType: "internship",
            requiredSkills: ["Excel", "Communication"],
          },
        });

        expect(result.usedSkills).toEqual([]);
        expect(result.content.length).toBeGreaterThan(120);
        expect(result.content).toContain("PT Maju Bersama");
        expect(result.content).toContain("Product Operations Intern");
        expect(result.content).not.toMatch(/\b(?:undefined|null|NaN)\b/);
        expect(result.content).not.toMatch(/\[[^\]]*\]/);
        expect(result.content).not.toMatch(/,\s*\./);
      }
    }
  });

  it("handles blank/whitespace companyName cleanly across all 2 languages × 3 tones × 3 variants without duplicate 'Tim Rekrutmen'", () => {
    for (const companyName of ["", "   "]) {
      for (const language of LANGUAGES) {
        for (const tone of TONES) {
          const variants = new Set<string>();
          for (let variantIndex = 0; variantIndex < 3; variantIndex++) {
            const result = generateSmartCoverLetter({
              language,
              tone,
              variantIndex,
              candidate: {
                name: "Raka Pratama",
                skills: ["Excel", "SQL"],
                yearsOfExperience: 2,
              },
              job: {
                title: "Operations Analyst",
                companyName,
                requiredSkills: ["SQL"],
              },
            });

            expect(result.content).not.toContain("Tim Rekrutmen Tim Rekrutmen");
            expect(result.content).not.toContain("Dear Tim Rekrutmen");
            expect(result.content).not.toContain("at Tim Rekrutmen");
            expect(result.content).not.toContain("di Tim Rekrutmen");
            expect(result.content).not.toContain("tim Tim Rekrutmen");
            expect(result.content).not.toMatch(/\b(?:undefined|null|NaN)\b/);
            variants.add(result.content);
          }
          expect(variants.size).toBe(3);
        }
      }
    }
  });

  it("renders small YoE like 0.5 as months in both ID and EN and uses correct English 'a/an' articles", () => {
    const idSmallYoe = generateSmartCoverLetter({
      language: "id",
      tone: "semi-formal",
      variantIndex: 0,
      candidate: {
        name: "Siti Aminah",
        skills: ["Accounting"],
        yearsOfExperience: 0.5,
      },
      job: {
        title: "Accounting Staff",
        companyName: "PT Sejahtera",
        requiredSkills: ["Accounting"],
      },
    });
    expect(idSmallYoe.content).toContain("6 bulan");
    expect(idSmallYoe.content).not.toContain("prioritas produk");

    const enSmallYoe = generateSmartCoverLetter({
      language: "en",
      tone: "startup",
      variantIndex: 2,
      candidate: {
        name: "Siti Aminah",
        skills: ["Kotlin"],
        yearsOfExperience: 0.5,
      },
      job: {
        title: "Android Engineer",
        companyName: "PT Sejahtera",
        requiredSkills: ["Kotlin"],
      },
    });
    expect(enSmallYoe.content).toContain("6 months");
    expect(enSmallYoe.content).toContain("as an Android Engineer");
    expect(enSmallYoe.content).not.toContain("as a Android Engineer");

    const enUiUx = generateSmartCoverLetter({
      language: "en",
      tone: "startup",
      variantIndex: 2,
      candidate: {
        name: "Budi",
        targetRole: "HR Partner",
        skills: [],
      },
      job: {
        title: "UI/UX Designer",
        companyName: "PT Karya",
        requiredSkills: [],
      },
    });
    expect(enUiUx.content).toContain("as a UI/UX Designer");
    expect(enUiUx.content).toContain("as an HR Partner");
  });

  it("normalizes skill synonyms and fills from preferredSkills when required matches are under 3", () => {
    const result = generateSmartCoverLetter({
      language: "id",
      tone: "formal",
      variantIndex: 0,
      candidate: {
        name: "Dimas",
        skills: ["JS", "psql", "k8s", "React.js"],
      },
      job: {
        title: "Backend Engineer",
        companyName: "PT Awan",
        requiredSkills: ["JavaScript", "PostgreSQL"],
        preferredSkills: ["Kubernetes", "React"],
      },
    });

    expect(result.usedSkills).toEqual(["JavaScript", "PostgreSQL", "Kubernetes", "React"]);
    expect(result.content).toContain("JavaScript, PostgreSQL, Kubernetes, dan React");
  });

  it("handles singular 1 month/year YoE and deduplicates synonym skills across candidate & matchedSkills", () => {
    const oneMonth = generateSmartCoverLetter({
      language: "en",
      tone: "formal",
      variantIndex: 1,
      candidate: {
        name: "Tono",
        skills: ["React", "React.js", "ReactJS"],
        yearsOfExperience: 0.05,
      },
      job: {
        title: "UI Engineer",
        companyName: "PT Satu",
        requiredSkills: ["React"],
      },
      matchedSkills: ["React", "ReactJS", "react.js"],
    });
    expect(oneMonth.content).toContain("1 month of relevant experience");
    expect(oneMonth.usedSkills).toEqual(["React"]);

    const oneYear = generateSmartCoverLetter({
      language: "en",
      tone: "semi-formal",
      variantIndex: 0,
      candidate: {
        name: "Tono",
        skills: ["Golang"],
        yearsOfExperience: 1,
      },
      job: {
        title: "Backend Developer",
        companyName: "PT Satu",
        requiredSkills: ["Go"],
      },
    });
    expect(oneYear.content).toContain("1 year of relevant experience");
    expect(oneYear.usedSkills).toEqual(["Go"]);
  });
});
