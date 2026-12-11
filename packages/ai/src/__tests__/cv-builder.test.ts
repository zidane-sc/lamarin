import type { CvBuilderDocument } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import {
  buildBuilderRawText,
  buildBuilderSemanticKey,
  buildInitialBuilderDoc,
  lintCvBuilderDocument,
  mapBuilderDocToParsedProfile,
} from "../cv/builder-core";
import {
  generateCvWithBuilderAi,
  scrubBuilderInputPii,
  verifyAndSanitizeBuilderOutput,
} from "../cv/cv-builder";

function makeBaseBuilderDoc(overrides: Partial<CvBuilderDocument> = {}): CvBuilderDocument {
  return {
    version: 1,
    language: "id",
    templateKey: "fresh-grad-project",
    density: "comfortable",
    targetRole: "Backend Engineer",
    sectionOrder: ["summary", "education", "experience", "projects", "skills", "certifications"],
    identity: {
      fullName: "Nadia Larasati",
      email: "nadia.larasati@example.com",
      phone: "+62 812-3456-7890",
      city: "Jakarta Selatan",
      linkedinUrl: "https://linkedin.com/in/nadialarasati",
      portfolioUrl: "https://github.com/nadialarasati",
    },
    summary: {
      text: "",
      provenance: "user",
      visible: true,
    },
    experiences: [
      {
        id: "exp_1",
        role: "Backend Intern",
        company: "PT Solusi Nusantara",
        location: "Jakarta",
        startDate: "Jan 2025",
        endDate: "Jun 2025",
        isCurrent: false,
        entryType: "internship",
        rawNotes:
          "Bantu bikin REST API pembayaran pakai Go dan PostgreSQL, handle sekitar 200 user.",
        toolsUsed: ["Go", "PostgreSQL"],
        bullets: [],
      },
    ],
    projects: [
      {
        id: "proj_1",
        name: "Sistem Kasir Kampus",
        role: "Backend Developer",
        url: "https://github.com/nadialarasati/kasir",
        period: "2024",
        rawNotes: "Buat endpoint stok barang dan laporan harian pakai Node.js.",
        toolsUsed: ["Node.js"],
        bullets: [],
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
        gpa: "3.78",
        showGpa: true,
        achievements: "Finalis Kompetisi Digital Kreatif",
      },
    ],
    certifications: [],
    skills: {
      technical: ["Go", "PostgreSQL", "Node.js", "REST API"],
      tools: ["Git", "Docker"],
      softOrDomain: ["API Design"],
      languages: ["Bahasa Indonesia", "English"],
      suggestedFromAi: [],
    },
    lastAiGeneratedAt: null,
    ...overrides,
  };
}

describe("AI CV Builder core algorithms & anti-fabrication guardrails", () => {
  it("buildInitialBuilderDoc defaults fresh grads to Education-first and experienced candidates to Experience-first", () => {
    const freshDoc = buildInitialBuilderDoc({
      profileDefaults: {
        fullName: "Nadia Larasati",
        email: "nadia@example.com",
        preferredCity: "Jakarta",
        preferredRole: "Backend Engineer",
      },
    });
    expect(freshDoc.templateKey).toBe("fresh-grad-project");
    expect(freshDoc.sectionOrder[1]).toBe("education");
    expect(freshDoc.identity.fullName).toBe("Nadia Larasati");

    const expDoc = buildInitialBuilderDoc({
      activeCv: {
        sourceType: "pdf",
        targetRole: "Senior Backend Engineer",
        parsedProfile: {
          years_of_experience: 3.5,
          skills: ["Go", "PostgreSQL"],
          work_experiences: [
            {
              company: "PT Teknologi Maju",
              role: "Backend Engineer",
              start_date: "2022-01",
              end_date: "2025-06",
              skills: ["Go"],
              description: "Built payment microservices.",
            },
          ],
          educations: [{ institution: "ITB", degree_major: "Informatika" }],
        },
      },
    });
    expect(expDoc.templateKey).toBe("classic-ats");
    expect(expDoc.sectionOrder[1]).toBe("experience");
    expect(expDoc.experiences[0]?.company).toBe("PT Teknologi Maju");
  });

  it("scrubBuilderInputPii removes candidate name, email, phone, and URLs before sending to Gemini", () => {
    const doc = makeBaseBuilderDoc({
      experiences: [
        {
          id: "exp_1",
          role: "Backend Intern",
          company: "PT Solusi Nusantara",
          location: "Jakarta",
          startDate: "Jan 2025",
          endDate: "Jun 2025",
          isCurrent: false,
          entryType: "internship",
          rawNotes:
            "Hubungi Nadia Larasati di nadia.larasati@example.com atau +62 812-3456-7890 dan https://github.com/nadialarasati/repo.",
          toolsUsed: ["Go"],
          bullets: [],
        },
      ],
    });

    const scrubbed = scrubBuilderInputPii(doc);
    const serialized = JSON.stringify(scrubbed);
    expect(serialized).not.toContain("Nadia");
    expect(serialized).not.toContain("Larasati");
    expect(serialized).not.toContain("nadia.larasati@example.com");
    expect(serialized).not.toContain("812-3456-7890");
    expect(serialized).not.toContain("github.com/nadialarasati");
    expect(scrubbed.city).toBe("Jakarta Selatan");
  });

  it("verifyAndSanitizeBuilderOutput drops invented items, flags ungrounded numbers, blocks career-changer skill leakage, and strips first-person pronouns", () => {
    const doc = makeBaseBuilderDoc();
    const result = verifyAndSanitizeBuilderOutput(doc, {
      resolved_target_role: "Backend Engineer",
      professional_summary:
        "Saya merupakan lulusan Sistem Informasi yang membangun REST API menggunakan Go dan PostgreSQL.",
      experiences: [
        {
          id: "exp_1",
          bullets: [
            {
              text: "Saya merancang REST API pembayaran berbasis Go dan PostgreSQL untuk sekitar 200 user aktif.",
              needs_metric: false,
            },
            {
              text: "Mengoptimalkan query database sehingga latensi turun 45% dengan Kubernetes.",
              needs_metric: false,
            },
          ],
        },
        {
          id: "exp_invented_by_llm",
          bullets: [{ text: "Invented role that user never entered.", needs_metric: false }],
        },
      ],
      projects: [
        {
          id: "proj_1",
          bullets: [
            {
              text: "Mengembangkan endpoint manajemen stok barang dan laporan harian menggunakan Node.js.",
              needs_metric: true,
            },
          ],
        },
      ],
      organized_skills: {
        technical: ["Go", "PostgreSQL", "Rust"],
        tools: ["Docker", "Kubernetes"],
        soft_or_domain: ["API Design"],
      },
      suggested_skills_to_confirm: ["Kubernetes", "Redis"],
    });

    // Never adds invented experience
    expect(result.document.experiences).toHaveLength(1);

    // Strips leading "Saya"
    expect(result.document.summary.text).not.toMatch(/^Saya\b/i);
    expect(result.document.experiences[0]?.bullets[0]?.text).not.toMatch(/^Saya\b/i);

    // Bullet 1 used 200 from rawNotes -> grounded!
    expect(result.document.experiences[0]?.bullets[0]?.provenance).toBe("ai_grounded");

    // Bullet 2 hallucinated "45%" and leaked "Kubernetes" -> flagged for HITL review & number replaced!
    const b2 = result.document.experiences[0]?.bullets[1];
    expect(b2?.provenance).toBe("ai_needs_review");
    expect(b2?.verifiedByUser).toBe(false);
    expect(b2?.text).not.toContain("45%");
    expect(b2?.text).toContain("[isi angka jika ada]");

    // Invented skills (Rust, Kubernetes) must NOT enter verified skills lists
    expect(result.document.skills.technical).not.toContain("Rust");
    expect(result.document.skills.tools).not.toContain("Kubernetes");
    expect(result.document.skills.suggestedFromAi).toContain("Kubernetes");
    expect(result.document.skills.suggestedFromAi).toContain("Redis");
  });

  it("generateCvWithBuilderAi repairs invalid JSON once before succeeding", async () => {
    const doc = makeBaseBuilderDoc();
    let calls = 0;
    const res = await generateCvWithBuilderAi({
      document: doc,
      generateFn: async () => {
        calls += 1;
        if (calls === 1) {
          return "{broken json";
        }
        return {
          resolved_target_role: "Backend Engineer",
          professional_summary:
            "Mahasiswa tingkat akhir Sistem Informasi berpengalaman membangun REST API dengan Go, Node.js, dan PostgreSQL.",
          experiences: [
            {
              id: "exp_1",
              bullets: [
                {
                  text: "Membangun REST API pembayaran menggunakan Go dan PostgreSQL yang melayani 200 user.",
                  needs_metric: false,
                },
              ],
            },
          ],
          projects: [
            {
              id: "proj_1",
              bullets: [
                {
                  text: "Mengembangkan endpoint manajemen stok barang dan laporan harian memakai Node.js.",
                  needs_metric: false,
                },
              ],
            },
          ],
          organized_skills: {
            technical: ["Go", "PostgreSQL", "Node.js"],
            tools: ["Docker"],
            soft_or_domain: ["API Design"],
          },
          suggested_skills_to_confirm: ["Redis"],
        };
      },
    });

    expect(calls).toBe(2);
    expect(res.document.lastAiGeneratedAt).toBeTruthy();
    expect(res.document.experiences[0]?.bullets[0]?.provenance).toBe("ai_grounded");
  });

  it("lintCvBuilderDocument scores ATS hygiene, detects cliches/pronouns, and syncs parsedProfile/rawText", () => {
    const doc = makeBaseBuilderDoc({
      summary: {
        text: "Saya pekerja keras yang menguasai Go, PostgreSQL, dan Node.js untuk pengembangan backend.",
        provenance: "user",
        visible: true,
      },
      experiences: [
        {
          id: "exp_1",
          role: "Backend Intern",
          company: "PT Solusi Nusantara",
          location: "Jakarta",
          startDate: "Jan 2025",
          endDate: "Jun 2025",
          isCurrent: false,
          entryType: "internship",
          rawNotes: "",
          toolsUsed: ["Go", "PostgreSQL"],
          bullets: [
            {
              id: "exp_1_b1",
              text: "Saya membangun layanan API dengan Go dan PostgreSQL untuk 200 pengguna.",
              provenance: "user",
              verifiedByUser: true,
            },
          ],
        },
      ],
    });

    const lint = lintCvBuilderDocument(doc);
    expect(lint.clicheDetected).toBe(true);
    expect(lint.pronounWarningCount).toBe(1);
    expect(lint.overallScore).toBeGreaterThan(50);
    expect(lint.reviewJson.sections.work_experience.score).toBeGreaterThan(50);

    const parsed = mapBuilderDocToParsedProfile(doc);
    expect(parsed.identity?.full_name).toBe("Nadia Larasati");
    expect(parsed.skills).toContain("Go");
    expect(parsed.work_experiences).toHaveLength(2); // 1 experience + 1 project

    const rawText = buildBuilderRawText(doc);
    expect(rawText).toContain("Nadia Larasati");
    expect(rawText).toContain("PENDIDIKAN");

    const keyA = buildBuilderSemanticKey(doc);
    const keyB = buildBuilderSemanticKey({
      ...doc,
      templateKey: "modern-minimal",
      density: "compact",
    });
    expect(keyA).toBe(keyB); // template/density switch must not trigger re-embedding!
  });
});
