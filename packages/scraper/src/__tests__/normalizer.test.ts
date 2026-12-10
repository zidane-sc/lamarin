import type { CategoryCluster, EmploymentType, ExperienceLevel, WorkMode } from "@lamarin/db";
import { describe, expect, it } from "vitest";
import { sanitizeSlugSegment, trimChar, trimTrailingChar } from "../adapters/shared";
import {
  buildSummaryShort,
  classifyCategoryCluster,
  computeJobContentHash,
  extractCanonicalSkills,
  isForeignLocationJob,
  isOutOfScopeJobListing,
  normalizeCity,
  normalizeEmploymentType,
  normalizeExperienceLevel,
  normalizeJob,
  parseSalaryRange,
  stripHtmlToText,
} from "../normalizer/index";
import type { RawScrapedJob } from "../types";

interface FixtureExpectation {
  name: string;
  raw: RawScrapedJob;
  expectedCluster: CategoryCluster;
  expectedWorkMode?: WorkMode;
  expectedEmploymentType?: EmploymentType;
  expectedExperienceLevel?: ExperienceLevel;
  expectedCity?: string | null;
  expectedSkillsIncludes?: string[];
}

const JOB_FIXTURES: FixtureExpectation[] = [
  {
    name: "1. Backend Go Developer Jakarta",
    raw: {
      sourcePortal: "glints",
      externalId: "g-1",
      sourceUrl: "https://glints.com/id/opportunities/jobs/backend-go/g-1",
      title: "Junior Backend Engineer (Golang)",
      companyName: "PT Teknologi Nusantara",
      locationRaw: "Jakarta Selatan, DKI Jakarta",
      descriptionRaw:
        "Membangun layanan microservices menggunakan Go, PostgreSQL, Redis, Docker, dan REST API. Terbuka untuk kandidat dengan 1-2 tahun pengalaman.",
      rawSkills: ["go", "pg", "redis"],
      salaryText: "Rp 8 - 12 jt/bln",
    },
    expectedCluster: "software-it",
    expectedWorkMode: "onsite",
    expectedEmploymentType: "full_time",
    expectedExperienceLevel: "junior",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["Golang", "PostgreSQL", "Redis", "Docker", "REST API"],
  },
  {
    name: "2. Frontend Next.js TypeScript Intern",
    raw: {
      sourcePortal: "dealls",
      externalId: "d-2",
      sourceUrl: "https://dealls.com/loker/frontend-intern-2",
      title: "Frontend Engineer Intern (React / Next.js)",
      companyName: "Startup Karya",
      locationRaw: "Bandung (Hybrid)",
      descriptionRaw:
        "Program magang mahasiswa semester akhir untuk mengembangkan antarmuka web modern dengan React, Next.js, TypeScript, dan Git.",
      employmentTypeHint: "internship",
    },
    expectedCluster: "software-it",
    expectedWorkMode: "hybrid",
    expectedEmploymentType: "internship",
    expectedExperienceLevel: "intern",
    expectedCity: "Bandung",
    expectedSkillsIncludes: ["React", "Next.js", "TypeScript", "Git"],
  },
  {
    name: "3. Fullstack Laravel PHP Surabaya",
    raw: {
      sourcePortal: "karirhub",
      externalId: "kh-3",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-3",
      title: "Fullstack Web Developer (PHP Laravel)",
      companyName: "CV Solusi Digital",
      locationRaw: "Kota Surabaya, Jawa Timur",
      descriptionRaw:
        "Mengembangkan sistem informasi berbasis PHP, Laravel, MySQL, JavaScript, dan Linux server untuk klien korporasi.",
    },
    expectedCluster: "software-it",
    expectedCity: "Surabaya",
    expectedSkillsIncludes: ["PHP", "Laravel", "MySQL", "JavaScript", "Linux"],
  },
  {
    name: "4. Mobile Flutter Engineer Fresh Grad",
    raw: {
      sourcePortal: "kalibrr",
      externalId: "kb-4",
      sourceUrl: "https://www.kalibrr.com/c/app/jobs/kb-4/flutter-engineer",
      title: "Mobile App Developer (Flutter & Kotlin)",
      companyName: "PT FinTech Indonesia",
      locationRaw: "Kota Tangerang Selatan, Banten",
      descriptionRaw:
        "Fresh graduate dipersilakan melamar. Mengembangkan aplikasi Android dan iOS menggunakan Flutter, Kotlin, dan REST API.",
    },
    expectedCluster: "software-it",
    expectedExperienceLevel: "fresh_grad",
    expectedCity: "Tangerang",
    expectedSkillsIncludes: ["Flutter", "Kotlin", "REST API"],
  },
  {
    name: "5. QA Automation Engineer Playwright",
    raw: {
      sourcePortal: "glints",
      externalId: "g-5",
      sourceUrl: "https://glints.com/id/opportunities/jobs/qa-automation/g-5",
      title: "QA Automation Engineer",
      companyName: "PT Digital Commerce",
      locationRaw: "Jakarta Pusat",
      descriptionRaw:
        "Menulis automated E2E tests dengan Playwright, integrasi CI/CD pipeline, serta API testing pada microservices.",
    },
    expectedCluster: "software-it",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["Playwright", "CI/CD"],
  },
  {
    name: "6. Senior DevOps Cloud Kubernetes",
    raw: {
      sourcePortal: "techinasia",
      externalId: "tia-6",
      sourceUrl: "https://www.techinasia.com/jobs/senior-sre-6",
      title: "Senior Cloud DevOps / SRE Engineer",
      companyName: "RemoteCloud Corp",
      locationRaw: "Worldwide / Remote",
      descriptionRaw:
        "Manage production Kubernetes clusters on AWS and GCP with Docker, CI/CD pipelines, and Linux automation. 5+ years experience.",
      workModeHint: "remote",
    },
    expectedCluster: "software-it",
    expectedWorkMode: "remote",
    expectedExperienceLevel: "senior",
    expectedSkillsIncludes: ["Kubernetes", "AWS", "GCP", "Docker", "CI/CD", "Linux"],
  },
  {
    name: "7. Data Analyst SQL & Looker Studio",
    raw: {
      sourcePortal: "dealls",
      externalId: "d-7",
      sourceUrl: "https://dealls.com/loker/data-analyst-7",
      title: "Junior Data Analyst",
      companyName: "PT Retail Analitik",
      locationRaw: "Jakarta Barat",
      descriptionRaw:
        "Melakukan query SQL di BigQuery, membuat dashboard BI dengan Looker Studio dan Tableau, serta analisis data menggunakan Excel dan Python.",
    },
    expectedCluster: "data-analytics",
    expectedExperienceLevel: "junior",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["SQL", "BigQuery", "Looker", "Tableau", "Excel", "Python"],
  },
  {
    name: "8. Data Engineer Airflow & dbt",
    raw: {
      sourcePortal: "kalibrr",
      externalId: "kb-8",
      sourceUrl: "https://www.kalibrr.com/c/data/jobs/kb-8/data-engineer",
      title: "Data Engineer (Airflow & dbt)",
      companyName: "PT Data Semesta",
      locationRaw: "Yogyakarta (Work From Home)",
      descriptionRaw:
        "Membangun pipeline ETL dengan Apache Airflow, Spark, dbt, dan BigQuery untuk mendukung tim Business Intelligence.",
    },
    expectedCluster: "data-analytics",
    expectedWorkMode: "remote",
    expectedCity: "Yogyakarta",
    expectedSkillsIncludes: ["ETL", "Apache Airflow", "Spark", "dbt", "BigQuery"],
  },
  {
    name: "9. Machine Learning / Data Scientist",
    raw: {
      sourcePortal: "glints",
      externalId: "g-9",
      sourceUrl: "https://glints.com/id/opportunities/jobs/data-scientist/g-9",
      title: "Data Scientist (Machine Learning)",
      companyName: "PT AI Cerdas",
      locationRaw: "Depok, Jawa Barat",
      descriptionRaw:
        "Membangun model prediktif Machine Learning dengan Python, Pandas, NumPy, Scikit-learn, dan analisis statistik mendalam.",
    },
    expectedCluster: "data-analytics",
    expectedCity: "Depok",
    expectedSkillsIncludes: [
      "Machine Learning",
      "Python",
      "Pandas",
      "NumPy",
      "Scikit-learn",
      "Statistics",
    ],
  },
  {
    name: "10. Business Intelligence Power BI",
    raw: {
      sourcePortal: "karirhub",
      externalId: "kh-10",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-10",
      title: "Business Intelligence Analyst",
      companyName: "PT Logistik Cepat",
      locationRaw: "Kota Bekasi, Jawa Barat",
      descriptionRaw:
        "Menyusun laporan KPI operasional dengan Power BI, SQL, dan Microsoft Excel untuk manajemen.",
    },
    expectedCluster: "data-analytics",
    expectedCity: "Bekasi",
    expectedSkillsIncludes: ["Power BI", "SQL", "Excel"],
  },
  {
    name: "11. UI/UX Designer Figma",
    raw: {
      sourcePortal: "dealls",
      externalId: "d-11",
      sourceUrl: "https://dealls.com/loker/uiux-designer-11",
      title: "UI/UX Designer (Product Design)",
      companyName: "PT Kreatif Digital",
      locationRaw: "Bandung (Hybrid)",
      descriptionRaw:
        "Merancang wireframing, prototyping interaktif di Figma, mengelola Design System, serta melakukan user research dan usability testing.",
    },
    expectedCluster: "uiux-design",
    expectedWorkMode: "hybrid",
    expectedCity: "Bandung",
    expectedSkillsIncludes: [
      "Wireframing",
      "Prototyping",
      "Figma",
      "Design System",
      "User Research",
      "Usability Testing",
    ],
  },
  {
    name: "12. Graphic Designer Illustrator Canva",
    raw: {
      sourcePortal: "karirhub",
      externalId: "kh-12",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-12",
      title: "Graphic & Visual Designer",
      companyName: "Studio Visual Bali",
      locationRaw: "Denpasar, Bali",
      descriptionRaw:
        "Membuat aset visual kampanye menggunakan Adobe Illustrator, Photoshop, Canva, serta motion graphics dasar.",
    },
    expectedCluster: "uiux-design",
    expectedCity: "Bali",
    expectedSkillsIncludes: ["Adobe Illustrator", "Photoshop", "Canva", "Motion Design"],
  },
  {
    name: "13. UX Researcher Contract",
    raw: {
      sourcePortal: "kalibrr",
      externalId: "kb-13",
      sourceUrl: "https://www.kalibrr.com/c/ux/jobs/kb-13/ux-researcher",
      title: "UX Researcher",
      companyName: "PT E-Wallet Mandiri",
      locationRaw: "Jakarta Selatan",
      employmentTypeHint: "contract",
      descriptionRaw:
        "Melaksanakan usability testing, wawancara pengguna, user research, dan dokumentasi insight desain untuk produk fintech.",
    },
    expectedCluster: "uiux-design",
    expectedEmploymentType: "contract",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["Usability Testing", "User Research"],
  },
  {
    name: "14. Performance Marketing Specialist Meta & Google Ads",
    raw: {
      sourcePortal: "dealls",
      externalId: "d-14",
      sourceUrl: "https://dealls.com/loker/performance-marketing-14",
      title: "Performance Marketing Specialist",
      companyName: "PT Brand Lokal",
      locationRaw: "Jakarta Timur",
      descriptionRaw:
        "Mengelola kampanye berbayar di Meta Ads, Google Ads, dan TikTok Ads serta memantau ROAS melalui Google Analytics (GA4).",
    },
    expectedCluster: "digital-marketing",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["Meta Ads", "Google Ads", "TikTok Ads", "Google Analytics"],
  },
  {
    name: "15. SEO & Content Marketing Writer",
    raw: {
      sourcePortal: "glints",
      externalId: "g-15",
      sourceUrl: "https://glints.com/id/opportunities/jobs/seo-content/g-15",
      title: "SEO & Content Marketing Specialist",
      companyName: "Media Edukasi",
      locationRaw: "Remote Indonesia",
      descriptionRaw:
        "Optimasi SEO on-page dan SEM, penulisan artikel copywriting, serta analisis trafik organik di Google Analytics.",
    },
    expectedCluster: "digital-marketing",
    expectedWorkMode: "remote",
    expectedCity: "Remote Indonesia",
    expectedSkillsIncludes: ["SEO", "SEM", "Content Marketing", "Copywriting", "Google Analytics"],
  },
  {
    name: "16. Social Media & CRM Email Marketing Intern",
    raw: {
      sourcePortal: "karirhub",
      externalId: "kh-16",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-16",
      title: "Magang Social Media & CRM Marketing",
      companyName: "PT Kosmetik Nusantara",
      locationRaw: "Semarang, Jawa Tengah",
      descriptionRaw:
        "Membantu jadwal konten Social Media, kampanye Email Marketing dengan HubSpot, serta copywriting kampanye produk.",
    },
    expectedCluster: "digital-marketing",
    expectedEmploymentType: "internship",
    expectedExperienceLevel: "intern",
    expectedCity: "Semarang",
    expectedSkillsIncludes: ["Social Media", "CRM", "Email Marketing", "HubSpot", "Copywriting"],
  },
  {
    name: "17. Associate Product Manager",
    raw: {
      sourcePortal: "dealls",
      externalId: "d-17",
      sourceUrl: "https://dealls.com/loker/apm-17",
      title: "Associate Product Manager",
      companyName: "PT SaaS Indonesia",
      locationRaw: "Jakarta Selatan (Hybrid)",
      descriptionRaw:
        "Menyusun PRD, OKR, mengelola backlog sprint menggunakan Jira dan Notion bersama tim engineering dalam kerangka Agile Scrum.",
    },
    expectedCluster: "product-ops",
    expectedWorkMode: "hybrid",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["PRD", "OKR", "Jira", "Notion", "Agile", "Scrum"],
  },
  {
    name: "18. Operations & Supply Chain Coordinator",
    raw: {
      sourcePortal: "karirhub",
      externalId: "kh-18",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-18",
      title: "Operations & Supply Chain Staff",
      companyName: "PT Distribusi Pangan",
      locationRaw: "Kota Medan, Sumatera Utara",
      descriptionRaw:
        "Mengelola Supply Chain, Vendor Management, menyusun SOP operasional gudang, dan koordinasi pengiriman harian.",
    },
    expectedCluster: "product-ops",
    expectedCity: "Medan",
    expectedSkillsIncludes: ["Supply Chain", "Vendor Management", "SOP", "Operations"],
  },
  {
    name: "19. IT Project Manager Freelance",
    raw: {
      sourcePortal: "kalibrr",
      externalId: "kb-19",
      sourceUrl: "https://www.kalibrr.com/c/pm/jobs/kb-19/project-manager",
      title: "Project Manager (Agile Delivery)",
      companyName: "PT Konsultan Sistem",
      locationRaw: "Bogor, Jawa Barat",
      employmentTypeHint: "freelance",
      descriptionRaw:
        "Memimpin Project Management proyek transformasi digital dengan metodologi Agile, Scrum, dan Jira.",
    },
    expectedCluster: "product-ops",
    expectedEmploymentType: "freelance",
    expectedCity: "Bogor",
    expectedSkillsIncludes: ["Project Management", "Agile", "Scrum", "Jira"],
  },
  {
    name: "20. Finance & Accounting Staff (Brevet A/B)",
    raw: {
      sourcePortal: "karirhub",
      externalId: "kh-20",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-20",
      title: "Staff Finance, Accounting & Tax",
      companyName: "PT Manufaktur Jaya",
      locationRaw: "Kota Malang, Jawa Timur",
      descriptionRaw:
        "Menangani Accounting, pelaporan pajak PPh/PPN (sertifikat Brevet A/B), input transaksi di Accurate dan SAP, serta rekonsiliasi bank.",
    },
    expectedCluster: "finance-admin",
    expectedCity: "Malang",
    expectedSkillsIncludes: ["Accounting", "Taxation", "Brevet A/B", "Accurate", "SAP"],
  },
  {
    name: "21. HR Payroll & General Administration",
    raw: {
      sourcePortal: "glints",
      externalId: "g-21",
      sourceUrl: "https://glints.com/id/opportunities/jobs/hr-payroll/g-21",
      title: "HR Administration & Payroll Officer",
      companyName: "PT Sumber Daya Insani",
      locationRaw: "Balikpapan, Kalimantan Timur",
      descriptionRaw:
        "Mengelola proses Payroll bulanan, administrasi BPJS, arsip kepegawaian, serta rekap absensi dengan Microsoft Office dan Excel.",
    },
    expectedCluster: "finance-admin",
    expectedCity: "Balikpapan",
    expectedSkillsIncludes: ["Payroll", "Microsoft Office", "Excel"],
  },
  {
    name: "22. Financial Analyst & Audit Part-Time",
    raw: {
      sourcePortal: "kalibrr",
      externalId: "kb-22",
      sourceUrl: "https://www.kalibrr.com/c/fin/jobs/kb-22/financial-analyst",
      title: "Junior Financial Analyst & Internal Audit",
      companyName: "PT Investama Sejahtera",
      locationRaw: "Jakarta Utara",
      employmentTypeHint: "part_time",
      descriptionRaw:
        "Menyusun Financial Modeling, Budgeting tahunan, serta mendukung proses Audit internal dan Bookkeeping.",
    },
    expectedCluster: "finance-admin",
    expectedEmploymentType: "part_time",
    expectedExperienceLevel: "junior",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["Financial Modeling", "Budgeting", "Audit", "Bookkeeping"],
  },
  {
    name: "23. Remote English Backend Python Engineer",
    raw: {
      sourcePortal: "techinasia",
      externalId: "tia-23",
      sourceUrl: "https://www.techinasia.com/jobs/python-backend-23",
      title: "Mid-Level Python Backend Developer",
      companyName: "GlobalTech Remote",
      locationRaw: "Worldwide",
      workModeHint: "remote",
      salaryText: "$3.5k-$5k/month",
      descriptionRaw:
        "<p>Build scalable REST API and GraphQL services in Python, PostgreSQL, Docker, and AWS. 3+ years backend engineering experience.</p>",
    },
    expectedCluster: "software-it",
    expectedWorkMode: "remote",
    expectedExperienceLevel: "mid",
    expectedSkillsIncludes: ["Python", "REST API", "GraphQL", "PostgreSQL", "Docker", "AWS"],
  },
  {
    name: "24. Java Spring Boot Engineer",
    raw: {
      sourcePortal: "techinasia",
      externalId: "tia-24",
      sourceUrl: "https://www.techinasia.com/jobs/java-spring-boot-24",
      title: "Backend Software Engineer (Java Spring Boot)",
      companyName: "PT Bank Digital Asia",
      locationRaw: "DKI Jakarta",
      descriptionRaw:
        "Mengembangkan core banking microservices dengan Java, Spring Boot, PostgreSQL, MongoDB, dan Docker.",
    },
    expectedCluster: "software-it",
    expectedCity: "Jakarta",
    expectedSkillsIncludes: ["Java", "Spring Boot", "PostgreSQL", "MongoDB", "Docker"],
  },
  {
    name: "25. Product Operations & Business Ops",
    raw: {
      sourcePortal: "dealls",
      externalId: "d-25",
      sourceUrl: "https://dealls.com/loker/product-ops-25",
      title: "Product Operations Specialist",
      companyName: "PT Logistik Pintar",
      locationRaw: "Makassar, Sulawesi Selatan",
      descriptionRaw:
        "Mengelola Product Management operations, menyusun SOP rilis fitur, dokumentasi di Notion, dan koordinasi lintas tim.",
    },
    expectedCluster: "product-ops",
    expectedCity: "Makassar",
    expectedSkillsIncludes: ["Product Management", "SOP", "Notion"],
  },
  {
    name: "26. Digital Marketing Growth & Copywriting",
    raw: {
      sourcePortal: "kalibrr",
      externalId: "kb-26",
      sourceUrl: "https://www.kalibrr.com/c/mkt/jobs/kb-26/growth-marketing",
      title: "Digital Marketing & Copywriter",
      companyName: "PT Ruang Belajar",
      locationRaw: "Palembang, Sumatera Selatan",
      descriptionRaw:
        "Bertanggung jawab pada Social Media growth, SEO blog, Google Ads, dan Email Marketing.",
    },
    expectedCluster: "digital-marketing",
    expectedCity: "Palembang",
    expectedSkillsIncludes: ["Social Media", "Copywriting", "SEO", "Google Ads", "Email Marketing"],
  },
];

describe("normalizer deterministic rules (0 Flash LLM)", () => {
  it.each(JOB_FIXTURES)("$name", (fixture) => {
    const normalized = normalizeJob(fixture.raw);

    expect(normalized.categoryCluster).toBe(fixture.expectedCluster);
    if (fixture.expectedWorkMode) {
      expect(normalized.workMode).toBe(fixture.expectedWorkMode);
    }
    if (fixture.expectedEmploymentType) {
      expect(normalized.employmentType).toBe(fixture.expectedEmploymentType);
    }
    if (fixture.expectedExperienceLevel) {
      expect(normalized.experienceLevel).toBe(fixture.expectedExperienceLevel);
    }
    if (fixture.expectedCity !== undefined) {
      expect(normalized.city).toBe(fixture.expectedCity);
    }

    const allSkills = [...normalized.requiredSkills, ...normalized.preferredSkills];
    for (const expectedSkill of fixture.expectedSkillsIncludes ?? []) {
      expect(allSkills).toContain(expectedSkill);
    }

    expect(normalized.summaryShort.length).toBeGreaterThan(15);
    expect(normalized.summaryShort.length).toBeLessThanOrEqual(260);
    expect(normalized.summaryShort).not.toMatch(/<[^>]+>/);
    expect(normalized.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("parses IDR, USD, shorthand jt/k, and ignores undisclosed or zero salaries", () => {
    expect(parseSalaryRange({ salaryText: "Rp 4,5 - 6 jt/bln" })).toEqual({
      salaryMin: 4_500_000,
      salaryMax: 6_000_000,
      salaryCurrency: "IDR",
    });

    expect(parseSalaryRange({ salaryText: "Rp 5.000.000 - Rp 8.000.000" })).toEqual({
      salaryMin: 5_000_000,
      salaryMax: 8_000_000,
      salaryCurrency: "IDR",
    });

    expect(parseSalaryRange({ salaryText: "Rp 6-13jt" })).toEqual({
      salaryMin: 6_000_000,
      salaryMax: 13_000_000,
      salaryCurrency: "IDR",
    });

    expect(parseSalaryRange({ salaryText: "$3.5k–$5k/month" })).toEqual({
      salaryMin: 3500,
      salaryMax: 5000,
      salaryCurrency: "USD",
    });

    expect(parseSalaryRange({ salaryText: "4-6 juta" })).toEqual({
      salaryMin: 4_000_000,
      salaryMax: 6_000_000,
      salaryCurrency: "IDR",
    });

    expect(parseSalaryRange({ salaryText: "Gaji Tidak Ditampilkan" })).toEqual({
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: "IDR",
    });

    expect(parseSalaryRange({ salaryMin: 0, salaryMax: 0 })).toEqual({
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: "IDR",
    });

    expect(parseSalaryRange({ salaryMin: 1, salaryMax: 1, salaryCurrency: "IDR" })).toEqual({
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: "IDR",
    });
  });

  it("canonicalizes skill aliases without false positives on ordinary words", () => {
    const technical = extractCanonicalSkills(
      "Must know go fiber, postgres, ts, nextjs, and ga4. Nice to have: docker & k8s.",
      ["pg", "go"],
    );
    expect(technical.requiredSkills).toEqual(
      expect.arrayContaining(["Golang", "PostgreSQL", "TypeScript", "Next.js", "Google Analytics"]),
    );
    expect(technical.preferredSkills).toEqual(expect.arrayContaining(["Docker", "Kubernetes"]));

    const nonTech = extractCanonicalSkills(
      "Must go to the office on time and read page 2 of the onboarding handbook.",
    );
    expect(nonTech.requiredSkills).not.toContain("Golang");
    expect(nonTech.requiredSkills).not.toContain("PostgreSQL");
  });

  it("produces deterministic contentHash and clean HTML-free summaryShort", () => {
    const summary = buildSummaryShort({
      title: "Frontend Engineer",
      companyName: "PT Maju",
      workMode: "hybrid",
      city: "Jakarta",
      skills: ["React", "TypeScript"],
      descriptionRaw:
        "<h2>Deskripsi Pekerjaan</h2><p>Mengembangkan aplikasi web modern bersama tim produk. Menulis kode TypeScript yang bersih dan teruji.</p>",
    });
    expect(summary).not.toMatch(/<[^>]+>/);
    expect(summary.length).toBeLessThanOrEqual(260);

    const hashA = computeJobContentHash({
      title: "Backend Engineer",
      companyName: "PT A",
      city: "Jakarta",
      workMode: "remote",
      employmentType: "full_time",
      categoryCluster: "software-it",
      salaryMin: 8_000_000,
      salaryMax: 12_000_000,
      requiredSkills: ["Golang", "PostgreSQL"],
      descriptionRaw: "Build APIs in Go.",
    });
    const hashB = computeJobContentHash({
      title: "Backend Engineer",
      companyName: "PT A",
      city: "Jakarta",
      workMode: "remote",
      employmentType: "full_time",
      categoryCluster: "software-it",
      salaryMin: 8_000_000,
      salaryMax: 12_000_000,
      requiredSkills: ["PostgreSQL", "Golang"],
      descriptionRaw: "  Build APIs   in Go. ",
    });
    const hashChanged = computeJobContentHash({
      title: "Senior Backend Engineer",
      companyName: "PT A",
      city: "Jakarta",
      workMode: "remote",
      employmentType: "full_time",
      categoryCluster: "software-it",
      salaryMin: 8_000_000,
      salaryMax: 12_000_000,
      requiredSkills: ["Golang", "PostgreSQL"],
      descriptionRaw: "Build APIs in Go.",
    });

    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashChanged);
  });

  it("trims slugs and strips malformed HTML in linear O(N) time without ReDoS", () => {
    expect(trimChar("---hello---", "-")).toBe("hello");
    expect(trimTrailingChar("/jobs/123///", "/")).toBe("/jobs/123");
    expect(sanitizeSlugSegment("--hello-world--")).toBe("hello-world");

    const longSlugStart = performance.now();
    const slugResult = sanitizeSlugSegment(`-a${"-".repeat(100_000)}b`);
    const slugDurationMs = performance.now() - longSlugStart;
    expect(slugResult).toBe(`a${"-".repeat(100_000)}b`);
    expect(slugDurationMs).toBeLessThan(50);

    const unclosedLiStart = performance.now();
    const unclosedLiResult = stripHtmlToText("<li".repeat(50_000));
    const unclosedLiMs = performance.now() - unclosedLiStart;
    expect(unclosedLiResult).toBe("");
    expect(unclosedLiMs).toBeLessThan(100);

    const unclosedAStart = performance.now();
    const unclosedAResult = stripHtmlToText("<a".repeat(50_000));
    const unclosedAMs = performance.now() - unclosedAStart;
    expect(unclosedAResult).toBe("");
    expect(unclosedAMs).toBeLessThan(100);
  });

  it("decodes HTML entities once without double-decoding and strips disallowed control characters", () => {
    expect(stripHtmlToText("&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;")).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(stripHtmlToText("<p>&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;</p>")).toBe(
      "&lt;script&gt;alert(1)&lt;/script&gt;",
    );

    expect(
      stripHtmlToText(
        "<ul><li>First item</li><li>Second item</li></ul><script>alert(1)</script><p>Line\u0000\u0007\u001b\u007f\u0085 2\tclean</p>",
      ),
    ).toBe("- First item\n- Second item\nLine 2 clean");
    expect(stripHtmlToText("Check &constructor; and &toString; literal")).toBe(
      "Check &constructor; and &toString; literal",
    );
  });

  it("preserves Indonesian abbreviations like Kab. and PT. without mid-abbreviation truncation in buildSummaryShort", () => {
    const summary = buildSummaryShort({
      title: "Staff Administrasi Keuangan",
      companyName: "PT Nusantara Abadi",
      descriptionRaw:
        "Lowongan Staff Administrasi Keuangan di PT. Nusantara Abadi (Kab. Rokan Hilir, Riau). Mengelola pembukuan harian dan rekonsiliasi bank.",
    });

    expect(summary).toContain("(Kab. Rokan Hilir, Riau).");
    expect(summary).not.toMatch(/\(Kab\.\.\.$/);
    expect(summary).not.toMatch(/\(Kab\.$/);
  });

  it("filters obvious manual/field spam via isOutOfScopeJobListing while preserving digital & office roles", () => {
    expect(isOutOfScopeJobListing({ title: "CLEANING SERVICE DOMISILI TANGERANG" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "CLEANING SERVICE (INTERNSHIP)" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "STAF PENAGIHAN LAPANGAN NON PENGALAMAN" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Barback" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "DRIVER FREELANCE" })).toBe(true);
    expect(
      isOutOfScopeJobListing({ title: "FIELD COLLECTION BANK MANDIRI PENEMPATAN DUMAI" }),
    ).toBe(true);
    expect(
      isOutOfScopeJobListing({ title: "SALES GENERALIS BANK MANDIRI PENEMPATAN UJUNG TANJUNG" }),
    ).toBe(true);
    expect(
      isOutOfScopeJobListing({ title: "SALES MALA DAN PLA BANK MANDIRI PENEMPATAN BANDUNG" }),
    ).toBe(true);
    expect(
      isOutOfScopeJobListing({ title: "Credit Marketing Officer (CMO), Field Collector" }),
    ).toBe(true);
    expect(isOutOfScopeJobListing({ title: "CUSTOMER SERVICE (E-COMMERCE / MARKETPLACE)" })).toBe(
      true,
    );
    expect(isOutOfScopeJobListing({ title: "Crew Outlet" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Greeter" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Tentor english" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Guru Mandarin dan Guru English" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Gold Officer Jawa Timur" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Performance Marketing Specialist" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Software Engineer Intern" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Operations Coordinator" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Product Manager" })).toBe(false);
  });

  it("prioritizes internship/magang keywords in title even when portal employmentTypeHint says Full time", () => {
    const job = normalizeJob({
      sourcePortal: "karirhub",
      externalId: "kh-magang-ft",
      sourceUrl: "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/kh-magang-ft",
      title: "Admin Finance (Magang / Internship)",
      companyName: "PT Karya Mandiri",
      locationRaw: "Jakarta Selatan, DKI Jakarta",
      descriptionRaw: "Program magang 6 bulan di divisi keuangan dan akuntansi.",
      employmentTypeHint: "Full time",
    });

    expect(job.employmentType).toBe("internship");
    expect(job.experienceLevel).toBe("intern");
  });

  it("title-cases uppercase non-major cities, filters terapis/spa, and avoids multi-tag internship false positives", () => {
    expect(normalizeCity("SRAGEN, JAWA TENGAH")).toBe("Sragen");
    expect(normalizeCity("KAB. KEDIRI")).toBe("Kediri");
    expect(normalizeCity("KARANGANYAR")).toBe("Karanganyar");
    expect(normalizeCity("LATAM, Europe, USA, Canada, APAC", "remote")).toBe("Remote APAC");

    expect(isOutOfScopeJobListing({ title: "Terapis refleksi dan massage wanita" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Spa Terapis (Domisili Bali)" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Beauty Therapist (untuk Fresh Graduate)" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Crew Barista – Fresh Graduate Welcome" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Kitchen Staff" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Crew Kitchen – Fresh Graduate Welcome" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Laundry Staff" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Junior Electrician" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Junior Welder" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Staff Packing" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "STAFF STORE" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Store Crew" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Operator Mesin Plastik Tiup" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Staff Produksi" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Setter Produksi" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Operator Bordir Komputer" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Staff Gudang (Penempatan Pekanbaru)" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Tim Loading - Jakarta Timur" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Supervisor Produksi" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Kepala Gudang" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Sales Lapangan" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Pramuniaga" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Teknisi Outlet" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Crew Sales Store area Tangerang" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Staff Penagihan Penempatan Denpasar" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "MARKETING DANA TUNAI & COLLECTOR" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Credit Marketing Executive Gianyar" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Digital Marketing Specialist" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "SECURITY - BALIKPAPAN" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Cyber Security Analyst" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Product Security Engineer" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Cloud Kitchen Operations Manager" })).toBe(false);

    expect(
      normalizeEmploymentType({
        title: "Software Developer",
        employmentTypeHint: "Penuh Waktu, Kontrak, Freelance, Magang",
      }),
    ).toBe("full_time");
  });

  it("extracts R/Content Writing/Business Development/Sales safely and guards Go-Mandor from Golang", () => {
    const goMandor = extractCanonicalSkills(
      "Tax Staff - Go-Mandor Indonesia\nMengelola pelaporan PPh dan PPN.",
    );
    expect(goMandor.requiredSkills).not.toContain("Golang");
    expect(goMandor.requiredSkills).toContain("Taxation");

    const rData = extractCanonicalSkills(
      "Data Analyst Intern\nMengolah dataset statistik menggunakan R dan Python (R/Python) serta RStudio.",
    );
    expect(rData.requiredSkills).toEqual(expect.arrayContaining(["Data Analysis", "Python", "R"]));

    const rNoise = extractCanonicalSkills(
      "Admin Gudang\nTim R&D membutuhkan bantuan shortcut Ctrl+R pada komputer.",
    );
    expect(rNoise.requiredSkills).not.toContain("R");

    const contentAndSales = extractCanonicalSkills(
      "Sales & Business Development Executive\nSkill: B2B sales pipeline dan content writing.",
    );
    expect(contentAndSales.requiredSkills).toEqual(
      expect.arrayContaining(["Sales", "Business Development", "Content Writing"]),
    );

    const afterSalesFp = extractCanonicalSkills(
      "Mechanical Technician\nMelayani perbaikan mesin after sales untuk pelanggan.",
    );
    expect(afterSalesFp.requiredSkills).not.toContain("Sales");
  });

  it("classifies HR/Graphic Design/Finance clusters, senior/mid titles, Sukabumi city, and foreign/out-of-scope jobs", () => {
    expect(classifyCategoryCluster({ title: "HR Internship" })).toBe("finance-admin");
    expect(classifyCategoryCluster({ title: "Graphic Design Intern" })).toBe("uiux-design");
    expect(classifyCategoryCluster({ title: "Back Office Admin" })).toBe("finance-admin");
    expect(classifyCategoryCluster({ title: "Pengembang Backend" })).toBe("software-it");
    expect(classifyCategoryCluster({ title: "Data Analis Junior" })).toBe("data-analytics");

    expect(normalizeExperienceLevel({ title: "Operation Supervisor" })).toBe("mid");
    expect(normalizeExperienceLevel({ title: "Assistant Manager Finance" })).toBe("mid");
    expect(normalizeExperienceLevel({ title: "Marketing Lead" })).toBe("senior");
    expect(normalizeExperienceLevel({ title: "Lead Data Engineer" })).toBe("senior");
    expect(normalizeExperienceLevel({ title: "Lead Generation Specialist" })).not.toBe("senior");

    expect(
      classifyCategoryCluster({
        title: "System Analyst",
        skills: ["PRD", "SQL", "UI/UX"],
      }),
    ).toBe("software-it");
    expect(
      classifyCategoryCluster({
        title: "Electrical Engineer",
        descriptionRaw: "Prepare schematic design and panel layout.",
      }),
    ).toBe("product-ops");

    expect(normalizeCity("Sukabumi Regency", "onsite")).toBe("Sukabumi");

    expect(
      isForeignLocationJob({ sourcePortal: "kalibrr", locationRaw: "Makati, Philippines" }),
    ).toBe(true);
    expect(
      isForeignLocationJob({ sourcePortal: "kalibrr", locationRaw: "Jakarta, Indonesia" }),
    ).toBe(false);

    expect(isOutOfScopeJobListing({ title: "Dokter Gigi" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Beautician Klinik" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Jaga Warung dan Masak" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Teknisi Fiber Optik" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Operator Cutting Plate" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "English Teacher for Kids" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Guru Baca Tulis" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Aesthetic Doctor" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Leader Security" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Direct Collector" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Debt Collector" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Desk / Field Collector" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Desk Collector" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Desk Collection Staff" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Desc Collector" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Telecollector" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Telecollection Officer" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Quality Control - Fashion" })).toBe(true);
    expect(isOutOfScopeJobListing({ title: "Network Technician" })).toBe(false);
    expect(isOutOfScopeJobListing({ title: "Quality Control/Quality Assurance Engineer" })).toBe(
      false,
    );

    expect(
      classifyCategoryCluster({
        title: "Desk Collector",
        descriptionRaw:
          "Melakukan penagihan dan pengingat pembayaran nasabah via telepon dan WhatsApp.",
      }),
    ).toBe("finance-admin");
    expect(classifyCategoryCluster({ title: "Desc Collector" })).toBe("finance-admin");
    expect(classifyCategoryCluster({ title: "Telecollector" })).toBe("finance-admin");

    expect(normalizeExperienceLevel({ title: "Entry Level Backend Developer" })).toBe("fresh_grad");
    expect(normalizeExperienceLevel({ title: "Junior / Entry Level Backend Developer" })).toBe(
      "junior",
    );

    expect(
      classifyCategoryCluster({
        title: "Quality Assurance",
        descriptionRaw: "Manual & API testing with Jira",
      }),
    ).toBe("software-it");
    expect(
      classifyCategoryCluster({
        title: "Quality Assurance & Regulatory Affair",
        descriptionRaw: "BPOM compliance, GMP, and halal documentation.",
      }),
    ).not.toBe("software-it");
    expect(classifyCategoryCluster({ title: "Admin Sosial Media" })).toBe("digital-marketing");

    const englishCopy = extractCanonicalSkills(
      "Freelance Copywriter\nWrite accurate copy and SEO articles for accounting and finance clients.",
    );
    expect(englishCopy.requiredSkills).toContain("SEO");
    expect(englishCopy.requiredSkills).not.toContain("Accurate");
  });
});
