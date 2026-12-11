import { buildInitialBuilderDoc } from "@lamarin/ai";
import type { CvBuilderDocument } from "@lamarin/db";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CvBuilderAtsPreview } from "@/components/cv/CvBuilderAtsPreview";
import { CvBuilderWorkspace } from "@/components/cv/CvBuilderWorkspace";
import { CvReviewStudio } from "@/components/cv/CvReviewStudio";

function makeRichBuilderDoc(): CvBuilderDocument {
  const base = buildInitialBuilderDoc({
    profileDefaults: {
      fullName: "Nadia Larasati",
      email: "nadia@example.com",
      preferredCity: "Jakarta Selatan",
      preferredRole: "Data Analyst",
    },
  });

  return {
    ...base,
    identity: {
      ...base.identity,
      phone: "08123456789",
    },
    summary: {
      text: "Lulusan Sistem Informasi berpengalaman mengolah data operasional menggunakan SQL dan Looker Studio.",
      provenance: "ai_grounded",
      visible: true,
    },
    experiences: [
      {
        id: "exp_1",
        role: "Data Analyst Intern",
        company: "PT Nusantara Digital",
        location: "Jakarta",
        startDate: "Jan 2025",
        endDate: "Jun 2025",
        isCurrent: false,
        entryType: "internship",
        rawNotes: "Membuat dashboard penjualan mingguan menggunakan SQL dan Looker Studio.",
        toolsUsed: ["SQL", "Looker Studio"],
        bullets: [
          {
            id: "exp_1_b1",
            text: "Merancang dashboard pelaporan penjualan mingguan dengan SQL untuk mempersingkat waktu rekap [isi angka jika ada].",
            provenance: "ai_needs_review",
            verifiedByUser: false,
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
        startYear: "2023",
        endYear: "2027",
        gpa: "3.85/4.00",
        showGpa: true,
        achievements: "Asisten Laboratorium Basis Data",
      },
    ],
    skills: {
      technical: ["SQL", "Data Modeling"],
      tools: ["Looker Studio", "Excel"],
      softOrDomain: [],
      languages: ["Bahasa Indonesia", "English"],
      suggestedFromAi: ["Python", "Tableau"],
    },
    lastAiGeneratedAt: "2026-12-12T04:00:00.000Z",
  };
}

describe("CV Builder UI SSR & Cross-Entry Coverage", () => {
  it("renders CvBuilderWorkspace with Bahasa Indonesia controls, HITL verification, and 3 ATS templates", () => {
    const doc = makeRichBuilderDoc();
    const html = renderToStaticMarkup(
      createElement(CvBuilderWorkspace, {
        initialBuilderDoc: doc,
        initialActiveBuilderCv: null,
        activeSourceCvSummary: null,
        freshPrefillFromActiveCvDoc: null,
        userEmail: "nadia@example.com",
        initialCreditBalance: 50,
        cvBuilderCost: 35,
        preferredRoles: ["Data Analyst", "Business Intelligence"],
      }),
    );

    expect(html).toContain("AI CV Builder ATS");
    expect(html).toContain("35");
    expect(html).toContain("Nadia Larasati");
    expect(html).toContain(
      "Ganti [isi angka jika ada] atau hapus tanda kurung siku jika tanpa angka",
    );
    expect(html).toContain("Saran Skill AI untuk Target Posisi (Opsional)");
    expect(html).toContain("Python");
    expect(html).toContain("Klasik ATS");
    expect(html).toContain("Fresh Grad Proyek");
    expect(html).toContain("Minimalis Modern");
    expect(html).toContain("Unduh PDF ATS (Gratis · 0 Kredit)");
    expect(html).toContain("Susun CV ATS dengan AI (35 Kredit)");
    expect(html).toContain("Atau Simpan &amp; Pakai Mode Manual (0 Kredit)");
  });

  it("renders CvBuilderAtsPreview in both Bahasa Indonesia and English single-column layouts", () => {
    const idDoc = makeRichBuilderDoc();
    const idHtml = renderToStaticMarkup(createElement(CvBuilderAtsPreview, { document: idDoc }));
    expect(idHtml).toContain("RINGKASAN PROFIL");
    expect(idHtml).toContain("PENGALAMAN KERJA &amp; ORGANISASI");
    expect(idHtml).toContain("PENDIDIKAN");
    expect(idHtml).toContain("KEAHLIAN");
    expect(idHtml).toContain("[isi angka jika ada]");

    const enDoc: CvBuilderDocument = {
      ...idDoc,
      language: "en",
      templateKey: "modern-minimal",
      density: "compact",
    };
    const enHtml = renderToStaticMarkup(createElement(CvBuilderAtsPreview, { document: enDoc }));
    expect(enHtml).toContain("PROFESSIONAL SUMMARY");
    expect(enHtml).toContain("WORK &amp; LEADERSHIP EXPERIENCE");
    expect(enHtml).toContain("EDUCATION");
    expect(enHtml).toContain("SKILLS");
    expect(enHtml).toContain("GPA: 3.85/4.00");
  });

  it("exposes CV Builder entry points inside CvReviewStudio", () => {
    const html = renderToStaticMarkup(
      createElement(CvReviewStudio, {
        initialCv: null,
        userEmail: "nadia@example.com",
        initialCreditBalance: 35,
        cvReviewCost: 25,
        cvBuilderCost: 35,
      }),
    );

    expect(html).toContain('href="/cv/builder"');
    expect(html).toContain("Buat CV ATS dengan AI");
    expect(html).toContain("Mulai Buat CV ATS (35 Kredit AI)");
  });
});
