import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeQueryEmbeddingCacheHash,
  DEFAULT_EMBEDDING_MODEL,
  defaultQueryEmbeddingCache,
  embedSearchQueryWithCache,
  normalizeQueryCacheKey,
  parseNaturalLanguageQuery,
  QueryEmbeddingCache,
  type SharedQueryEmbeddingCache,
} from "../index";

describe("parseNaturalLanguageQuery", () => {
  it("parses comprehensive Indonesian software internship query with salary, city, mode, skills, and chips", () => {
    const res = parseNaturalLanguageQuery(
      "Carikan lowongan magang backend golang remote di Jakarta Selatan gaji minimal 5 juta untuk fresh graduate",
    );

    expect(res.cluster).toBe("software-it");
    expect(res.employmentType).toBe("internship");
    expect(res.workMode).toBe("remote");
    expect(res.city).toBe("Jakarta Selatan");
    expect(res.experienceLevel).toBe("fresh_grad");
    expect(res.salaryMin).toBe(5_000_000);
    expect(res.skills).toEqual(["Golang"]);
    expect(res.roleTerms).toEqual(["backend", "golang"]);
    expect(res.detectedChips).toEqual([
      { key: "cluster", value: "software-it", label: "Software & IT" },
      { key: "employmentType", value: "internship", label: "Magang" },
      { key: "workMode", value: "remote", label: "Remote" },
      { key: "city", value: "Jakarta Selatan", label: "Jakarta Selatan" },
      { key: "experienceLevel", value: "fresh_grad", label: "Fresh Graduate" },
      { key: "skill", value: "Golang", label: "Golang" },
      { key: "salaryMin", value: "5000000", label: "Min. Rp 5 jt" },
    ]);
  });

  it("handles 25+ diverse Indonesian and English student career queries across all 6 clusters", () => {
    const cases: Array<{
      query: string;
      expected: {
        cluster: string | null;
        employmentType?: string | null;
        workMode?: string | null;
        experienceLevel?: string | null;
        city?: string | null;
        salaryMin?: number | null;
        skills?: string[];
      };
    }> = [
      // 1. Software & IT - Frontend React/Next.js WFH Bandung
      {
        query: "loker frontend developer react next.js wfh bandung lulusan baru",
        expected: {
          cluster: "software-it",
          workMode: "remote",
          experienceLevel: "fresh_grad",
          city: "Bandung",
          skills: ["React", "Next.js"],
        },
      },
      // 2. Software & IT - Fullstack TypeScript PostgreSQL Hybrid Jakarta Pusat
      {
        query: "fullstack typescript node.js postgresql hybrid jakarta pusat min 4jt",
        expected: {
          cluster: "software-it",
          workMode: "hybrid",
          city: "Jakarta Pusat",
          salaryMin: 4_000_000,
          skills: ["TypeScript", "Node.js", "PostgreSQL"],
        },
      },
      // 3. Software & IT - Mobile Flutter Kotlin Jakarta Barat
      {
        query: "mobile developer flutter kotlin di jakbar full-time",
        expected: {
          cluster: "software-it",
          employmentType: "full_time",
          city: "Jakarta Barat",
          skills: ["Flutter", "Kotlin"],
        },
      },
      // 4. Software & IT - iOS Swift & GraphQL
      {
        query: "ios developer swift graphql di jakarta utara junior",
        expected: {
          cluster: "software-it",
          experienceLevel: "junior",
          city: "Jakarta Utara",
          skills: ["Swift", "GraphQL"],
        },
      },
      // 5. Software & IT - Java Spring Boot MySQL Redis Docker
      {
        query: "backend java spring boot mysql redis docker jakarta timur",
        expected: {
          cluster: "software-it",
          city: "Jakarta Timur",
          skills: ["Java", "Spring Boot", "MySQL", "Redis", "Docker"],
        },
      },
      // 6. Software & IT - PHP Laravel REST API PKL Tangerang
      {
        query: "pkl web developer php laravel rest api git linux di tangerang",
        expected: {
          cluster: "software-it",
          employmentType: "internship",
          city: "Tangerang",
          skills: ["PHP", "Laravel", "REST API", "Git", "Linux"],
        },
      },
      // 7. Software & IT - DevOps Kubernetes AWS GCP
      {
        query: "devops engineer kubernetes aws gcp kerja dari rumah senior",
        expected: {
          cluster: "software-it",
          workMode: "remote",
          experienceLevel: "senior",
          skills: ["Kubernetes", "AWS", "GCP"],
        },
      },
      // 8. Software & IT - Vue MongoDB Jakarta
      {
        query: "software engineer vue mongodb di jakarta >= 5000000",
        expected: {
          cluster: "software-it",
          city: "Jakarta",
          salaryMin: 5_000_000,
          skills: ["Vue.js", "MongoDB"],
        },
      },
      // 9. Data & Analytics - Data Analyst Python SQL Tableau Jogja
      {
        query: "magang data analyst python sql tableau di jogja hibrida",
        expected: {
          cluster: "data-analytics",
          employmentType: "internship",
          workMode: "hybrid",
          city: "Yogyakarta",
          skills: ["Python", "SQL", "Tableau"],
        },
      },
      // 10. Data & Analytics - BI Power BI Looker Excel Semarang
      {
        query: "business intelligence power bi looker excel semarang minimal 3,5 jt",
        expected: {
          cluster: "data-analytics",
          city: "Semarang",
          salaryMin: 3_500_000,
          skills: ["Power BI", "Looker", "Excel"],
        },
      },
      // 11. Data & Analytics - Bahasa R & Machine Learning
      {
        query: "data scientist bahasa r machine learning python di depok",
        expected: {
          cluster: "data-analytics",
          city: "Depok",
          skills: ["R", "Machine Learning", "Python"],
        },
      },
      // 12. Data & Analytics - R Studio & Data Analysis
      {
        query: "kerja praktik data analysis r studio excel di bogor",
        expected: {
          cluster: "data-analytics",
          employmentType: "internship",
          city: "Bogor",
          skills: ["Data Analysis", "R", "Excel"],
        },
      },
      // 13. UI/UX & Desain - Figma UI/UX Uang Saku 2.5jt
      {
        query: "magang ui/ux designer figma di bandung uang saku 2.5jt",
        expected: {
          cluster: "uiux-design",
          employmentType: "internship",
          city: "Bandung",
          salaryMin: 2_500_000,
          skills: ["UI/UX", "Figma"],
        },
      },
      // 14. UI/UX & Desain - Product Designer Adobe XD
      {
        query: "product designer adobe xd figma remote tanpa pengalaman",
        expected: {
          cluster: "uiux-design",
          workMode: "remote",
          experienceLevel: "fresh_grad",
          skills: ["Adobe XD", "Figma"],
        },
      },
      // 15. UI/UX & Desain - Graphic Designer Canva Illustrator Photoshop Denpasar
      {
        query: "desainer grafis canva illustrator photoshop di denpasar on-site",
        expected: {
          cluster: "uiux-design",
          workMode: "onsite",
          city: "Bali",
          skills: ["Canva", "Adobe Illustrator", "Photoshop"],
        },
      },
      // 16. Digital Marketing - SEO SEM Google Ads Meta Ads WFO Surabaya
      {
        query: "digital marketing seo sem google ads meta ads wfo surabaya",
        expected: {
          cluster: "digital-marketing",
          workMode: "onsite",
          city: "Surabaya",
          skills: ["SEO", "SEM", "Google Ads", "Meta Ads"],
        },
      },
      // 17. Digital Marketing - Social Media Copywriting Content Writing Part-time
      {
        query: "social media & content writing copywriting part-time di malang",
        expected: {
          cluster: "digital-marketing",
          employmentType: "part_time",
          city: "Malang",
          skills: ["Social Media", "Content Writing", "Copywriting"],
        },
      },
      // 18. Digital Marketing - MSIB Content Creator Yogyakarta
      {
        query: "msib social media specialist di yogyakarta 5jt+",
        expected: {
          cluster: "digital-marketing",
          employmentType: "internship",
          city: "Yogyakarta",
          salaryMin: 5_000_000,
          skills: ["Social Media"],
        },
      },
      // 19. Product & Ops - Product Manager Scrum Jira 2 tahun
      {
        query: "product manager scrum jira pengalaman 2 tahun di jabodetabek",
        expected: {
          cluster: "product-ops",
          experienceLevel: "mid",
          city: "Jabodetabek",
          salaryMin: null,
          skills: ["Scrum", "Jira"],
        },
      },
      // 19b. Product & Ops - Product Management explicit skill
      {
        query: "associate product manager product management scrum jira",
        expected: {
          cluster: "product-ops",
          skills: ["Product Management", "Scrum", "Jira"],
        },
      },
      // 20. Product & Ops - Business Development Sales Kontrak Makassar
      {
        query: "business development sales kontrak makassar di atas 6 juta",
        expected: {
          cluster: "product-ops",
          employmentType: "contract",
          city: "Makassar",
          salaryMin: 6_000_000,
          skills: ["Business Development", "Sales"],
        },
      },
      // 21. Product & Ops - Operations Supply Chain Bekasi
      {
        query: "operations specialist supply chain di bekasi penuh waktu",
        expected: {
          cluster: "product-ops",
          employmentType: "full_time",
          city: "Bekasi",
          skills: ["Operations", "Supply Chain"],
        },
      },
      // 22. Finance & Admin - Akuntansi Pajak SAP Medan
      {
        query: "staff akuntansi pajak sap excel di medan entry-level",
        expected: {
          cluster: "finance-admin",
          experienceLevel: "fresh_grad",
          city: "Medan",
          skills: ["Accounting", "Taxation", "SAP", "Excel"],
        },
      },
      // 23. Finance & Admin - HR Recruitment Surakarta
      {
        query: "hr recruitment staff di surakarta di kantor full time",
        expected: {
          cluster: "finance-admin",
          workMode: "onsite",
          employmentType: "full_time",
          city: "Solo",
          skills: ["HR"],
        },
      },
      // 24. Finance & Admin - Finance Admin Palembang
      {
        query: "finance admin accounting di palembang paruh waktu",
        expected: {
          cluster: "finance-admin",
          employmentType: "part_time",
          city: "Palembang",
          skills: ["Accounting"],
        },
      },
      // 25. English query - Remote Student Internship Batam
      {
        query: "looking for data analyst python sql internship work from home for student in batam",
        expected: {
          cluster: "data-analytics",
          employmentType: "internship",
          workMode: "remote",
          experienceLevel: "intern",
          city: "Batam",
          skills: ["Python", "SQL"],
        },
      },
      // 26. Generic student query without cluster or skills
      {
        query: "lowongan untuk mahasiswa semester 6 di bali jarak jauh",
        expected: {
          cluster: null,
          workMode: "remote",
          experienceLevel: "intern",
          city: "Bali",
          salaryMin: null,
          skills: [],
        },
      },
      // 27. Freelance & Mid 3 tahun Solo
      {
        query: "freelance laravel postgresql 3 tahun di solo",
        expected: {
          cluster: "software-it",
          employmentType: "freelance",
          experienceLevel: "mid",
          city: "Solo",
          salaryMin: null,
          skills: ["Laravel", "PostgreSQL"],
        },
      },
    ];

    for (const testCase of cases) {
      const result = parseNaturalLanguageQuery(testCase.query);
      expect(result.cluster, `cluster mismatch for: ${testCase.query}`).toBe(
        testCase.expected.cluster,
      );
      if (testCase.expected.employmentType !== undefined) {
        expect(result.employmentType, `employmentType mismatch for: ${testCase.query}`).toBe(
          testCase.expected.employmentType,
        );
      }
      if (testCase.expected.workMode !== undefined) {
        expect(result.workMode, `workMode mismatch for: ${testCase.query}`).toBe(
          testCase.expected.workMode,
        );
      }
      if (testCase.expected.experienceLevel !== undefined) {
        expect(result.experienceLevel, `experienceLevel mismatch for: ${testCase.query}`).toBe(
          testCase.expected.experienceLevel,
        );
      }
      if (testCase.expected.city !== undefined) {
        expect(result.city, `city mismatch for: ${testCase.query}`).toBe(testCase.expected.city);
      }
      if (testCase.expected.salaryMin !== undefined) {
        expect(result.salaryMin, `salaryMin mismatch for: ${testCase.query}`).toBe(
          testCase.expected.salaryMin,
        );
      }
      if (testCase.expected.skills !== undefined) {
        expect(result.skills, `skills mismatch for: ${testCase.query}`).toEqual(
          testCase.expected.skills,
        );
      }
    }
  });

  it("guards against false positives for Golang ('google ads', 'good', 'magang'), R, SQL, and experience durations", () => {
    const googleAds = parseNaturalLanguageQuery(
      "magang google ads good communication willing to go",
    );
    expect(googleAds.skills).toEqual(["Google Ads"]);
    expect(googleAds.skills).not.toContain("Golang");

    const goExplicit = parseNaturalLanguageQuery("backend go / postgresql di jakarta");
    expect(goExplicit.skills).toEqual(["Golang", "PostgreSQL"]);
    expect(goExplicit.skills).not.toContain("SQL");

    const twoYearsExp = parseNaturalLanguageQuery("junior backend pengalaman 2 tahun di bandung");
    expect(twoYearsExp.salaryMin).toBeNull();
    expect(twoYearsExp.experienceLevel).toBe("mid");

    const rContext = parseNaturalLanguageQuery("cari loker r programming di jakarta barat");
    expect(rContext.skills).toEqual(["R"]);
    expect(rContext.city).toBe("Jakarta Barat");

    const nonRContext = parseNaturalLanguageQuery("cari loker di jakarta barat");
    expect(nonRContext.skills).not.toContain("R");

    const nextJsOnly = parseNaturalLanguageQuery("frontend next.js developer");
    expect(nextJsOnly.skills).toEqual(["Next.js"]);
    expect(nextJsOnly.skills).not.toContain("JavaScript");

    const reactNativeOnly = parseNaturalLanguageQuery("mobile developer react native");
    expect(reactNativeOnly.skills).toEqual(["React Native"]);
    expect(reactNativeOnly.skills).not.toContain("React");

    const leadGen = parseNaturalLanguageQuery("lead generation digital marketing specialist");
    expect(leadGen.experienceLevel).toBeNull();
    expect(leadGen.cluster).toBe("digital-marketing");

    const accurateAnalyst = parseNaturalLanguageQuery("accurate data analyst");
    expect(accurateAnalyst.skills).not.toContain("Accurate");
    expect(accurateAnalyst.cluster).toBe("data-analytics");

    const accurateFinance = parseNaturalLanguageQuery("staff accounting accurate di jakarta");
    expect(accurateFinance.skills).toEqual(["Accounting", "Accurate"]);
    expect(accurateFinance.cluster).toBe("finance-admin");

    const accurateOnline = parseNaturalLanguageQuery("magang accurate online");
    expect(accurateOnline.skills).toEqual(["Accurate"]);
    expect(accurateOnline.cluster).toBe("finance-admin");

    const gojekEngineer = parseNaturalLanguageQuery("engineer go-jek");
    expect(gojekEngineer.skills).not.toContain("Golang");

    const gopayBackend = parseNaturalLanguageQuery("backend engineer go-pay di jakarta");
    expect(gopayBackend.skills).not.toContain("Golang");

    const deskCollector = parseNaturalLanguageQuery("desk collector di jakarta");
    expect(deskCollector.cluster).toBe("finance-admin");
    expect(deskCollector.city).toBe("Jakarta");
    expect(deskCollector.roleTerms).toEqual(["desk", "collector"]);

    const descCollector = parseNaturalLanguageQuery("loker desc collector atau telecollector");
    expect(descCollector.cluster).toBe("finance-admin");
    expect(descCollector.roleTerms).toEqual(["desc", "collector", "telecollector"]);
  });

  it("prefers more specific sub-cities before generic city names and formats fractional salary chips", () => {
    const jaksel = parseNaturalLanguageQuery("magang react di jakarta selatan");
    expect(jaksel.city).toBe("Jakarta Selatan");

    const genericJkt = parseNaturalLanguageQuery("magang react di jakarta");
    expect(genericJkt.city).toBe("Jakarta");

    const fractionalSalary = parseNaturalLanguageQuery("magang design figma minimal 3,5 jt");
    expect(fractionalSalary.salaryMin).toBe(3_500_000);
    expect(fractionalSalary.detectedChips).toContainEqual({
      key: "salaryMin",
      value: "3500000",
      label: "Min. Rp 3,5 jt",
    });

    const rangeSalary = parseNaturalLanguageQuery("backend golang gaji 4-6 juta");
    expect(rangeSalary.salaryMin).toBe(4_000_000);

    const smallAllowance = parseNaturalLanguageQuery("magang admin uang saku 750 ribu");
    expect(smallAllowance.salaryMin).toBe(750_000);
    expect(smallAllowance.detectedChips).toContainEqual({
      key: "salaryMin",
      value: "750000",
      label: "Min. Rp 750 rb",
    });
  });

  it("handles empty, whitespace, and gibberish punctuation queries gracefully without throwing", () => {
    for (const emptyInput of ["", "   \n\t ", "!!! ??? ---"]) {
      const parsed = parseNaturalLanguageQuery(emptyInput);
      expect(parsed.roleTerms).toEqual([]);
      expect(parsed.skills).toEqual([]);
      expect(parsed.cluster).toBeNull();
      expect(parsed.workMode).toBeNull();
      expect(parsed.employmentType).toBeNull();
      expect(parsed.experienceLevel).toBeNull();
      expect(parsed.city).toBeNull();
      expect(parsed.salaryMin).toBeNull();
      expect(parsed.detectedChips).toEqual([]);
    }

    const gibberish = parseNaturalLanguageQuery("asdfqwer zxcvbnm 12345");
    expect(gibberish.cluster).toBeNull();
    expect(gibberish.skills).toEqual([]);
    expect(gibberish.salaryMin).toBeNull();
    expect(gibberish.roleTerms).toEqual(["asdfqwer", "zxcvbnm"]);
  });

  it("handles P2 NL parser edge cases: js framework spans, upper-bound salary, bukan wfh, and Indonesian stopwords", () => {
    const nextJsSpaced = parseNaturalLanguageQuery("nyari info kerjaan frontend next js");
    expect(nextJsSpaced.skills).toEqual(["Next.js"]);
    expect(nextJsSpaced.skills).not.toContain("JavaScript");
    expect(nextJsSpaced.normalizedQuery).toBe("nyari info kerjaan frontend next js");
    expect(nextJsSpaced.roleTerms).toEqual(["frontend", "next", "js"]);

    const nodeExpressSpaced = parseNaturalLanguageQuery(
      "dibutuhkan backend spesialis menguasai node js dan express js di bidang software",
    );
    expect(nodeExpressSpaced.skills).toEqual(["Node.js", "Express.js"]);
    expect(nodeExpressSpaced.skills).not.toContain("JavaScript");
    expect(nodeExpressSpaced.roleTerms).toEqual(["backend", "node", "js", "express", "software"]);

    const explicitJsAndNext = parseNaturalLanguageQuery("developer next js dan javascript");
    expect(explicitJsAndNext.skills).toEqual(["Next.js", "JavaScript"]);

    const standaloneJs = parseNaturalLanguageQuery("backend js jakarta");
    expect(standaloneJs.skills).toEqual(["JavaScript"]);

    const maxSalary = parseNaturalLanguageQuery("magang backend maksimal 5 juta");
    expect(maxSalary.salaryMin).toBeNull();

    const maxSalaryVariants = [
      "gaji maksimal 5 juta",
      "uang saku max 2 jt",
      "gaji <= 5 juta",
      "gaji dibawah 5 juta",
      "gaji maksimal 5.000.000",
    ];
    for (const q of maxSalaryVariants) {
      expect(
        parseNaturalLanguageQuery(q).salaryMin,
        `expected null salaryMin for: ${q}`,
      ).toBeNull();
    }

    const rangeWithSampai = parseNaturalLanguageQuery("backend gaji 4 sampai 6 juta");
    expect(rangeWithSampai.salaryMin).toBe(4_000_000);

    const bukanWfh = parseNaturalLanguageQuery("backend golang bukan wfh jakarta");
    expect(bukanWfh.workMode).toBe("onsite");
    expect(bukanWfh.roleTerms).toEqual(["backend", "golang"]);

    const nonWfh = parseNaturalLanguageQuery("data analyst non-wfh bandung");
    expect(nonWfh.workMode).toBe("onsite");

    const tidakRemote = parseNaturalLanguageQuery("qa engineer tidak remote surabaya");
    expect(tidakRemote.workMode).toBe("onsite");

    const stopwordsQuery = parseNaturalLanguageQuery(
      "nyari info kerjaan memerlukan skill keahlian kemampuan bidang spesialis data analyst yang dibutuhkan",
    );
    expect(stopwordsQuery.roleTerms).toEqual(["data", "analyst"]);
  });

  it("caps oversized queries to 500 chars and parses adversarial repeated salary cues in linear time", () => {
    const adversarialQuery = `${"gaji minimal rp idr uang saku ".repeat(1500)}backend golang jakarta`;
    const startMs = performance.now();
    const result = parseNaturalLanguageQuery(adversarialQuery);
    const elapsedMs = performance.now() - startMs;

    expect(elapsedMs).toBeLessThan(150);
    expect(result.rawQuery.length).toBe(500);
    expect(result.salaryMin).toBeNull();

    const multiCueSalary = parseNaturalLanguageQuery("gaji minimal rp 6 juta backend golang");
    expect(multiCueSalary.salaryMin).toBe(6_000_000);
  });

  it("detects R in data science context without false-positives on R&D and handles Indonesian graphic design/analis roles", () => {
    const dataScienceR = parseNaturalLanguageQuery("Data science magang R Python");
    expect(dataScienceR.cluster).toBe("data-analytics");
    expect(dataScienceR.employmentType).toBe("internship");
    expect(dataScienceR.skills).toEqual(["R", "Python"]);

    const rdStaff = parseNaturalLanguageQuery("R&D staff food manufacturing");
    expect(rdStaff.skills).not.toContain("R");

    const graphicDesign = parseNaturalLanguageQuery("Magang graphic design Jakarta");
    expect(graphicDesign.cluster).toBe("uiux-design");
    expect(graphicDesign.employmentType).toBe("internship");
    expect(graphicDesign.city).toBe("Jakarta");

    const dataAnalis = parseNaturalLanguageQuery("Data analis Jakarta");
    expect(dataAnalis.cluster).toBe("data-analytics");

    const adminSosmed = parseNaturalLanguageQuery("Admin sosial media part time");
    expect(adminSosmed.cluster).toBe("digital-marketing");
    expect(adminSosmed.employmentType).toBe("part_time");
    expect(adminSosmed.skills).toEqual(["Social Media"]);

    const uxWriter = parseNaturalLanguageQuery("UX writer Jakarta");
    expect(uxWriter.cluster).toBe("uiux-design");
    expect(uxWriter.city).toBe("Jakarta");

    const semesterAkhir = parseNaturalLanguageQuery(
      "Mahasiswa semester akhir cari kerja part time",
    );
    expect(semesterAkhir.employmentType).toBe("part_time");
    expect(semesterAkhir.roleTerms).toEqual([]);

    const qaJakarta = parseNaturalLanguageQuery("Quality assurance Jakarta");
    expect(qaJakarta.cluster).toBe("software-it");
    expect(qaJakarta.skills).toEqual(["QA Testing"]);
  });

  it("extracts expanded Indonesian/English workMode and employmentType synonyms and multi-option disjunctions without polluting roleTerms", () => {
    const tetap = parseNaturalLanguageQuery("Backend developer karyawan tetap");
    expect(tetap.employmentType).toBe("full_time");
    expect(tetap.employmentTypes).toEqual(["full_time"]);
    expect(tetap.roleTerms).toEqual(["backend", "developer"]);

    const manaSaja = parseNaturalLanguageQuery("Backend developer kerja dari mana saja");
    expect(manaSaja.workMode).toBe("remote");
    expect(manaSaja.workModes).toEqual(["remote"]);
    expect(manaSaja.roleTerms).toEqual(["backend", "developer"]);

    const wfa = parseNaturalLanguageQuery("Content writer wfa");
    expect(wfa.workMode).toBe("remote");
    expect(wfa.roleTerms).toEqual(["content", "writer"]);

    const fleksibel = parseNaturalLanguageQuery("Frontend developer kerja fleksibel");
    expect(fleksibel.workMode).toBe("hybrid");
    expect(fleksibel.roleTerms).toEqual(["frontend", "developer"]);

    const ngantor = parseNaturalLanguageQuery("Product manager ngantor Jakarta");
    expect(ngantor.workMode).toBe("onsite");
    expect(ngantor.city).toBe("Jakarta");
    expect(ngantor.roleTerms).toEqual(["product", "manager"]);

    const remoteOrHybrid = parseNaturalLanguageQuery("Software engineer remote atau hybrid");
    expect(remoteOrHybrid.workMode).toBeNull();
    expect(remoteOrHybrid.workModes).toEqual(["remote", "hybrid"]);
    expect(remoteOrHybrid.roleTerms).toEqual(["software", "engineer"]);
    expect(remoteOrHybrid.detectedChips.filter((c) => c.key === "workMode")).toEqual([
      { key: "workMode", value: "remote", label: "Remote" },
      { key: "workMode", value: "hybrid", label: "Hybrid" },
    ]);

    const wfoSlashWfh = parseNaturalLanguageQuery("Backend developer wfo/wfh");
    expect(wfoSlashWfh.workMode).toBe("hybrid");
    expect(wfoSlashWfh.workModes).toEqual(["hybrid"]);

    const freelanceOrPartTime = parseNaturalLanguageQuery(
      "Desainer grafis freelance atau part time",
    );
    expect(freelanceOrPartTime.employmentType).toBeNull();
    expect(freelanceOrPartTime.employmentTypes).toEqual(["freelance", "part_time"]);
    expect(freelanceOrPartTime.detectedChips.filter((c) => c.key === "employmentType")).toEqual([
      { key: "employmentType", value: "freelance", label: "Freelance" },
      { key: "employmentType", value: "part_time", label: "Part-time" },
    ]);

    // "magang full time" means full-time internship (no disjunction), must stay strictly internship
    const magangFullTime = parseNaturalLanguageQuery("Magang full time UI/UX");
    expect(magangFullTime.employmentType).toBe("internship");
    expect(magangFullTime.employmentTypes).toEqual(["internship"]);
  });
});

describe("normalizeQueryCacheKey & QueryEmbeddingCache", () => {
  afterEach(() => {
    vi.useRealTimers();
    defaultQueryEmbeddingCache.clear();
  });

  it("normalizes whitespace and punctuation noise while keeping technical tokens intact and scoping by embeddingModel", () => {
    expect(normalizeQueryCacheKey("  Magang   Backend  Golang!!  ")).toBe(
      `${DEFAULT_EMBEDDING_MODEL}::magang backend golang`,
    );
    expect(normalizeQueryCacheKey("Next.js, Node.js & C# di Jakarta.")).toBe(
      `${DEFAULT_EMBEDDING_MODEL}::next.js node.js c# di jakarta`,
    );
    expect(normalizeQueryCacheKey("UI/UX Designer .NET & CI/CD?")).toBe(
      `${DEFAULT_EMBEDDING_MODEL}::ui/ux designer .net ci/cd`,
    );

    expect(normalizeQueryCacheKey("Magang Backend Golang", "gemini-embedding-002:768:v1")).toBe(
      "gemini-embedding-002:768:v1::magang backend golang",
    );
    expect(normalizeQueryCacheKey("   !!  ", "gemini-embedding-002:768:v1")).toBe("");
  });

  it("supports cache hits, model isolation, TTL expiry, and LRU eviction when maxEntries is reached", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T00:00:00.000Z"));

    const cache = new QueryEmbeddingCache({ ttlMs: 1_000, maxEntries: 2 });
    cache.set("First Query", [0.1, 0.2]);
    cache.set("Second Query", [0.3, 0.4]);
    expect(cache.size()).toBe(2);

    // Access first entry to promote it to MRU before inserting third entry
    expect(cache.get("first query!")).toEqual([0.1, 0.2]);
    // Different embeddingModel must NOT hit cached vector for DEFAULT_EMBEDDING_MODEL
    expect(cache.get("first query!", "gemini-embedding-002:768:v1")).toBeNull();

    cache.set("Third Query", [0.5, 0.6]);
    expect(cache.size()).toBe(2);
    expect(cache.get("second query")).toBeNull();
    expect(cache.get("first query")).toEqual([0.1, 0.2]);
    expect(cache.get("third query")).toEqual([0.5, 0.6]);

    // Defensive clone prevents external mutation
    const fetched = cache.get("first query");
    fetched?.push(999);
    expect(cache.get("first query")).toEqual([0.1, 0.2]);

    // Advance past TTL
    vi.advanceTimersByTime(1_000);
    expect(cache.get("first query")).toBeNull();
    expect(cache.size()).toBe(0);

    cache.set("Fourth Query", [0.7, 0.8]);
    expect(cache.size()).toBe(1);
    cache.clear();
    expect(cache.size()).toBe(0);

    // Default TTL must be 15 minutes (900_000ms)
    const defaultTtlCache = new QueryEmbeddingCache();
    defaultTtlCache.set("default ttl query", [0.9, 0.1]);
    vi.advanceTimersByTime(14 * 60 * 1000);
    expect(defaultTtlCache.get("default ttl query")).toEqual([0.9, 0.1]);
    vi.advanceTimersByTime(60 * 1000);
    expect(defaultTtlCache.get("default ttl query")).toBeNull();
  });
});

describe("embedSearchQueryWithCache", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
    defaultQueryEmbeddingCache.clear();
  });

  it("returns cached vectors on normalized repeat queries without re-invoking embedFn and isolates different embedding models", async () => {
    const cache = new QueryEmbeddingCache({ ttlMs: 60_000, maxEntries: 10 });
    const embedFn = vi.fn(async () => [0.6, 0.8]);

    const first = await embedSearchQueryWithCache({
      query: "Magang Backend Golang Jakarta",
      cache,
      embedFn,
    });
    expect(first).toEqual({
      embedding: [0.6, 0.8],
      cacheHit: false,
      usedVectorSearch: true,
      degradedReason: null,
    });
    expect(embedFn).toHaveBeenCalledTimes(1);

    const second = await embedSearchQueryWithCache({
      query: "  magang   backend golang jakarta!! ",
      cache,
      embedFn,
    });
    expect(second).toEqual({
      embedding: [0.6, 0.8],
      cacheHit: true,
      usedVectorSearch: true,
      degradedReason: null,
    });
    expect(embedFn).toHaveBeenCalledTimes(1);

    const otherModel = await embedSearchQueryWithCache({
      query: "magang backend golang jakarta",
      embeddingModel: "gemini-embedding-002:768:v1",
      cache,
      embedFn: vi.fn(async () => [0.1, 0.9]),
    });
    expect(otherModel).toEqual({
      embedding: [0.1, 0.9],
      cacheHit: false,
      usedVectorSearch: true,
      degradedReason: null,
    });
  });

  it("single-flights identical concurrent queries into one embedFn call and does not cache failures", async () => {
    const cache = new QueryEmbeddingCache({ ttlMs: 60_000, maxEntries: 10 });
    // Promise.withResolvers is unavailable: this package's tsconfig `lib` predates es2024.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const embedFn = vi.fn(async () => {
      await gate;
      return [0.6, 0.8];
    });

    const pending = Promise.all([
      embedSearchQueryWithCache({ query: "Backend Golang", cache, embedFn }),
      embedSearchQueryWithCache({ query: "  backend   golang! ", cache, embedFn }),
      embedSearchQueryWithCache({ query: "backend golang", cache, embedFn }),
    ]);
    release();
    const results = await pending;

    expect(embedFn).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.cacheHit)).toEqual([false, true, true]);
    for (const r of results) {
      expect(r.embedding).toEqual([0.6, 0.8]);
    }

    const failing = vi.fn(async () => {
      throw new Error("429 RESOURCE_EXHAUSTED");
    });
    const [a, b] = await Promise.all([
      embedSearchQueryWithCache({ query: "fail query", cache, embedFn: failing }),
      embedSearchQueryWithCache({ query: "fail query", cache, embedFn: failing }),
    ]);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(a.embedding).toBeNull();
    expect(b.embedding).toBeNull();

    const retry = vi.fn(async () => [0.2, 0.3]);
    const after = await embedSearchQueryWithCache({ query: "fail query", cache, embedFn: retry });
    expect(retry).toHaveBeenCalledTimes(1);
    expect(after.embedding).toEqual([0.2, 0.3]);
  });

  it("reads/populates L2 sharedCache via SHA-256 hash, promotes to L1, and tolerates L2 failures", async () => {
    const hashA = computeQueryEmbeddingCacheHash("Backend Golang!!", "gemini-embedding-001:768:v1");
    const hashB = computeQueryEmbeddingCacheHash(
      "  backend   golang ",
      "gemini-embedding-001:768:v1",
    );
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toContain("backend");

    const l2Store = new Map<string, number[]>();
    const sharedCache: SharedQueryEmbeddingCache = {
      get: vi.fn(async (key, model) => l2Store.get(`${model}:${key}`) ?? null),
      set: vi.fn(async (key, vec, model) => {
        l2Store.set(`${model}:${key}`, vec);
      }),
    };

    const instance1Cache = new QueryEmbeddingCache({ ttlMs: 60_000, maxEntries: 10 });
    const embedInstance1 = vi.fn(async () => [0.6, 0.8]);
    const missRes = await embedSearchQueryWithCache({
      query: "Backend Golang!",
      cache: instance1Cache,
      sharedCache,
      embedFn: embedInstance1,
    });
    expect(missRes).toEqual({
      embedding: [0.6, 0.8],
      cacheHit: false,
      usedVectorSearch: true,
      degradedReason: null,
    });
    expect(embedInstance1).toHaveBeenCalledTimes(1);
    expect(sharedCache.get).toHaveBeenCalledTimes(1);
    expect(sharedCache.set).toHaveBeenCalledWith(hashA, [0.6, 0.8], "gemini-embedding-001:768:v1");

    // Cold instance 2 hits L2 without calling Gemini, then warms its own L1 cache
    const instance2Cache = new QueryEmbeddingCache({ ttlMs: 60_000, maxEntries: 10 });
    const embedInstance2 = vi.fn(async () => [0.1, 0.2]);
    const l2HitRes = await embedSearchQueryWithCache({
      query: "  backend   golang ",
      cache: instance2Cache,
      sharedCache,
      embedFn: embedInstance2,
    });
    expect(l2HitRes).toEqual({
      embedding: [0.6, 0.8],
      cacheHit: true,
      usedVectorSearch: true,
      degradedReason: null,
    });
    expect(embedInstance2).not.toHaveBeenCalled();
    expect(sharedCache.get).toHaveBeenCalledTimes(2);

    const l1HitRes = await embedSearchQueryWithCache({
      query: "backend golang",
      cache: instance2Cache,
      sharedCache,
      embedFn: embedInstance2,
    });
    expect(l1HitRes.cacheHit).toBe(true);
    expect(sharedCache.get).toHaveBeenCalledTimes(2);

    // L2 errors never break search
    const brokenSharedCache: SharedQueryEmbeddingCache = {
      get: vi.fn(async () => {
        throw new Error("db unavailable");
      }),
      set: vi.fn(async () => {
        throw new Error("db write timeout");
      }),
    };
    const instance3Cache = new QueryEmbeddingCache({ ttlMs: 60_000, maxEntries: 10 });
    const fallbackEmbed = vi.fn(async () => [0.3, 0.4]);
    const resilientRes = await embedSearchQueryWithCache({
      query: "frontend react",
      cache: instance3Cache,
      sharedCache: brokenSharedCache,
      embedFn: fallbackEmbed,
    });
    expect(resilientRes).toEqual({
      embedding: [0.3, 0.4],
      cacheHit: false,
      usedVectorSearch: true,
      degradedReason: null,
    });
  });

  it("handles empty queries, rate-limit/timeout errors, and missing GEMINI_API_KEY cleanly without leaking secrets", async () => {
    const cache = new QueryEmbeddingCache();
    const emptySpy = vi.fn();

    const emptyRes = await embedSearchQueryWithCache({
      query: "   !!  ",
      cache,
      embedFn: emptySpy,
    });
    expect(emptyRes).toEqual({
      embedding: null,
      cacheHit: false,
      usedVectorSearch: false,
      degradedReason: "Kueri pencarian kosong.",
    });
    expect(emptySpy).not.toHaveBeenCalled();

    const rateLimitedRes = await embedSearchQueryWithCache({
      query: "data analyst jakarta",
      cache,
      embedFn: async () => {
        throw Object.assign(new Error("429 RESOURCE_EXHAUSTED for ?key=AIzaFakeSecretKey12345"), {
          status: 429,
        });
      },
    });
    expect(rateLimitedRes.embedding).toBeNull();
    expect(rateLimitedRes.cacheHit).toBe(false);
    expect(rateLimitedRes.usedVectorSearch).toBe(false);
    expect(rateLimitedRes.degradedReason).not.toBeNull();
    expect(rateLimitedRes.degradedReason).not.toContain("AIzaFakeSecretKey12345");
    expect(rateLimitedRes.degradedReason).not.toContain("RESOURCE_EXHAUSTED");

    const timeoutRes = await embedSearchQueryWithCache({
      query: "ui/ux figma bandung",
      cache,
      embedFn: async () => {
        throw Object.assign(new Error("Request timed out"), { code: "ETIMEDOUT" });
      },
    });
    expect(timeoutRes.usedVectorSearch).toBe(false);
    expect(timeoutRes.embedding).toBeNull();
    expect(timeoutRes.degradedReason).toContain("Waktu pemrosesan");

    delete process.env.GEMINI_API_KEY;
    const missingKeyRes = await embedSearchQueryWithCache({
      query: "frontend react remote",
    });
    expect(missingKeyRes.embedding).toBeNull();
    expect(missingKeyRes.cacheHit).toBe(false);
    expect(missingKeyRes.usedVectorSearch).toBe(false);
    expect(missingKeyRes.degradedReason).toBe(
      "Pencarian semantik belum dikonfigurasi, menampilkan hasil berbasis kata kunci.",
    );
  });

  it("supports cacheOnly mode by returning L1/L2 hits without ever invoking embedFn on miss", async () => {
    const l2Store = new Map<string, number[]>();
    const hash = computeQueryEmbeddingCacheHash(
      "data analyst jakarta",
      "gemini-embedding-001:768:v1",
    );
    l2Store.set(`gemini-embedding-001:768:v1:${hash}`, [0.5, 0.5]);

    const sharedCache: SharedQueryEmbeddingCache = {
      get: vi.fn(async (key, model) => l2Store.get(`${model}:${key}`) ?? null),
      set: vi.fn(async () => undefined),
    };
    const cache = new QueryEmbeddingCache({ ttlMs: 60_000, maxEntries: 10 });
    const embedFn = vi.fn(async () => [0.9, 0.1]);

    const miss = await embedSearchQueryWithCache({
      query: "uncached query text",
      cache,
      sharedCache,
      embedFn,
      cacheOnly: true,
    });
    expect(miss).toEqual({
      embedding: null,
      cacheHit: false,
      usedVectorSearch: false,
      degradedReason: "cache_miss",
    });
    expect(embedFn).not.toHaveBeenCalled();

    const l2Hit = await embedSearchQueryWithCache({
      query: "Data Analyst Jakarta!",
      cache,
      sharedCache,
      embedFn,
      cacheOnly: true,
    });
    expect(l2Hit).toEqual({
      embedding: [0.5, 0.5],
      cacheHit: true,
      usedVectorSearch: true,
      degradedReason: null,
    });
    expect(embedFn).not.toHaveBeenCalled();

    const l1Hit = await embedSearchQueryWithCache({
      query: "data analyst jakarta",
      cache,
      sharedCache,
      embedFn,
      cacheOnly: true,
    });
    expect(l1Hit.cacheHit).toBe(true);
    expect(sharedCache.get).toHaveBeenCalledTimes(2);
  });
});
