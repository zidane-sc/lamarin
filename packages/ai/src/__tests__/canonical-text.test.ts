import type { CvParsedProfile } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import {
  buildCvEmbeddingText,
  buildJobEmbeddingText,
  CANONICAL_EMBEDDING_MAX_CHARS,
} from "../embedding/canonical-text";

describe("canonical embedding text builders", () => {
  it("formats job embedding text cleanly, strips HTML/boilerplate, and defaults location to Indonesia", () => {
    const text = buildJobEmbeddingText({
      title: "<b>Backend Engineer</b> &amp; API",
      categoryCluster: "software-it",
      experienceLevel: "junior",
      employmentType: "full_time",
      workMode: "hybrid",
      city: null,
      requiredSkills: ["TypeScript", "PostgreSQL", "typescript", "Node.js"],
      preferredSkills: ["Docker", "Redis"],
      summaryShort: "<p>Membangun API layanan pembayaran &amp; BPJS kesehatan gratis.</p>",
      descriptionText: `
        <script>alert('xss')</script>
        <p>PT Contoh Berdiri sejak 2010 dan menawarkan parkir gratis serta makan siang gratis.</p>
        <h3>Kualifikasi</h3>
        <ul>
          <li>Pengalaman 1-2 tahun dengan TypeScript dan PostgreSQL</li>
          <li>Memahami desain REST API dan optimasi query SQL</li>
        </ul>
        <h3>Benefit</h3>
        <ul>
          <li>BPJS Kesehatan dan Ketenagakerjaan</li>
          <li>Cuti tahunan 15 hari</li>
        </ul>
      `,
    });

    expect(text).toContain("Role: Backend Engineer & API");
    expect(text).toContain("Cluster: software-it | Level: junior | Type: full_time | Mode: hybrid");
    expect(text).toContain("Location: Indonesia");
    expect(text).toContain("Required Skills: TypeScript, PostgreSQL, Node.js");
    expect(text).toContain("Preferred Skills: Docker, Redis");
    expect(text).toContain("Key Qualifications:");
    expect(text).toContain("Pengalaman 1-2 tahun dengan TypeScript dan PostgreSQL");
    expect(text).toContain("Memahami desain REST API dan optimasi query SQL");

    expect(text).not.toContain("<");
    expect(text).not.toContain("alert(");
    expect(text).not.toContain("BPJS");
    expect(text).not.toContain("parkir gratis");
    expect(text).not.toContain("makan siang gratis");
    expect(text).not.toContain("Cuti tahunan");
    expect(text.length).toBeLessThanOrEqual(CANONICAL_EMBEDDING_MAX_CHARS);
  });

  it("strictly caps buildJobEmbeddingText at 1800 characters for oversized descriptions and skills", () => {
    const manySkills = Array.from({ length: 120 }, (_, idx) => `SkillFramework${idx}`);
    const longDescription = Array.from(
      { length: 80 },
      (_, idx) =>
        `Requirement ${idx}: Build scalable distributed backend services with Go and SQL.`,
    ).join(" ");

    const text = buildJobEmbeddingText({
      title: "Fullstack Engineer",
      categoryCluster: "software-it",
      experienceLevel: "mid",
      employmentType: "full_time",
      workMode: "remote",
      city: "Jakarta Selatan",
      requiredSkills: manySkills,
      preferredSkills: manySkills,
      summaryShort: "Summary ".repeat(120),
      descriptionText: longDescription,
    });

    expect(text.length).toBeLessThanOrEqual(CANONICAL_EMBEDDING_MAX_CHARS);
    expect(text).toContain("Role: Fullstack Engineer");
    expect(text).toContain("Location: Jakarta Selatan");
  });

  it("builds CV embedding text with zero PII even when identity and free-text contain PII", () => {
    const parsed: CvParsedProfile = {
      target_role_used: "Frontend Engineer",
      identity: {
        full_name: "Budi Santoso",
        email: "budi.santoso@example.com",
        phone: "+62 812-3456-7890",
        location: "Jl. Sudirman No. 45, Jakarta Selatan",
      },
      years_of_experience: 2,
      primary_industry: "Fintech",
      skills: ["React", "TypeScript", "Next.js", "Tailwind CSS", "react"],
      work_experiences: [
        {
          company: "PT FinTech Nusantara",
          role: "Junior Frontend Developer",
          industry: "Fintech",
          skills: ["React", "TypeScript"],
          description:
            "Budi Santoso membangun dashboard transaksi real-time. Hubungi budi.santoso@example.com atau 081234567890 di Jl. Sudirman No. 45.",
        },
      ],
      educations: [
        {
          institution: "Universitas Bina Sarana Informatika",
          degree_major: "S1 Sistem Informasi",
          start_year: "2020",
          end_year: "2024",
        },
      ],
      summary: "Contact me at https://linkedin.com/in/budi or budi.santoso@example.com",
    };

    const text = buildCvEmbeddingText(parsed, "Product Frontend Engineer");

    expect(text).toContain("Target Role: Product Frontend Engineer");
    expect(text).toContain("Experience: 1-2 tahun | Industry: Fintech");
    expect(text).toContain("Skills: React, TypeScript, Next.js, Tailwind CSS");
    expect(text).toContain(
      "Work & Projects: Junior Frontend Developer (React, TypeScript): membangun dashboard transaksi real-time.",
    );
    expect(text).toContain("Education: S1 Sistem Informasi");

    expect(text).not.toContain("Budi Santoso");
    expect(text).not.toContain("budi.santoso@example.com");
    expect(text).not.toContain("812-3456-7890");
    expect(text).not.toContain("081234567890");
    expect(text).not.toContain("Jl. Sudirman");
    expect(text).not.toContain("Jakarta Selatan");
    expect(text).not.toContain("Universitas Bina Sarana Informatika");
    expect(text.length).toBeLessThanOrEqual(CANONICAL_EMBEDDING_MAX_CHARS);
  });

  it("caps buildCvEmbeddingText at 1800 characters and handles sparse optional CV fields", () => {
    const parsed: CvParsedProfile = {
      skills: ["SQL", "Python"],
      work_experiences: Array.from({ length: 10 }, (_, idx) => ({
        role: `Data Analyst ${idx}`,
        skills: ["SQL", "BigQuery", "Python"],
        description:
          "Menganalisis metrik retensi pengguna dan membangun dashboard analitik. ".repeat(10),
      })),
    };

    const text = buildCvEmbeddingText(parsed);

    expect(text).toContain("Target Role: Data Analyst 0");
    expect(text).toContain("Experience: Tidak disebutkan | Industry: Umum");
    expect(text).toContain("Skills: SQL, Python");
    expect(text).toContain("Education: -");
    expect(text.length).toBeLessThanOrEqual(CANONICAL_EMBEDDING_MAX_CHARS);
  });

  it("handles adversarial long street-address-like inputs in fast linear time without ReDoS", () => {
    const adversarial = `Jl. ${"sudirman ".repeat(3000)}Kav. 10!`;
    const parsed: CvParsedProfile = {
      target_role_used: "Backend Engineer",
      skills: ["Go", "PostgreSQL"],
      work_experiences: [
        {
          role: "Backend Engineer",
          skills: ["Go"],
          description: `${adversarial} Membangun API di Jl. Thamrin No. 10 Jakarta.`,
        },
      ],
    };

    const startMs = performance.now();
    const text = buildCvEmbeddingText(parsed);
    const elapsedMs = performance.now() - startMs;

    expect(elapsedMs).toBeLessThan(150);
    expect(text).not.toContain("Thamrin No. 10");
    expect(text.length).toBeLessThanOrEqual(CANONICAL_EMBEDDING_MAX_CHARS);
  });

  it("does not resolve Object.prototype properties as named HTML entities", () => {
    const text = buildJobEmbeddingText({
      title: "Backend &constructor; &toString; Engineer",
      categoryCluster: "software-it",
      experienceLevel: "junior",
      employmentType: "full_time",
      workMode: "remote",
      summaryShort: "Entities &valueOf; and &amp; stay safe.",
    });

    expect(text).toContain("&constructor;");
    expect(text).toContain("&toString;");
    expect(text).toContain("&valueOf;");
    expect(text).not.toContain("[native code]");
    expect(text).toContain("and & stay safe.");
  });
});
