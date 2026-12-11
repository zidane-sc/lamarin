import { describe, expect, it, vi } from "vitest";
import {
  ADAPTERS,
  deallsAdapter,
  founditAdapter,
  glintsAdapter,
  jobstreetAdapter,
  kalibrrAdapter,
  karirhubAdapter,
  kitalulusAdapter,
  parsePortalList,
  pintarnyaAdapter,
  techinasiaAdapter,
} from "../adapters/index";
import { createJobstreetAdapter } from "../adapters/jobstreet";
import { clampAdapterLimit, isIndonesiaEligibleRemoteLocation } from "../adapters/shared";
import { parseTechInAsiaHtml } from "../adapters/techinasia";
import { PORTAL_KEYS } from "../types";

const PUBLIC_DNS = async () => [{ address: "93.184.216.34", family: 4 }];
const NOOP_LOGGER = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

describe("portal adapters & registry", () => {
  it("registers all 9 portals and validates portal list parsing", () => {
    expect(Object.keys(ADAPTERS).sort()).toEqual([...PORTAL_KEYS].sort());
    expect(PORTAL_KEYS).toHaveLength(9);
    expect(parsePortalList(undefined)).toEqual([...PORTAL_KEYS]);
    expect(parsePortalList("kalibrr, dealls, foundit, kalibrr")).toEqual([
      "kalibrr",
      "dealls",
      "foundit",
    ]);
    expect(() => parsePortalList("kalibrr,unknown_portal")).toThrow(/Unknown portal key/);
  });

  it("karirhubAdapter builds canonical slug-id URL, resolves v2 city UUIDs, and synthesizes description when missing", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/onboarding/v2/cities")) {
        return new Response(
          JSON.stringify({
            data: [{ id: "city-uuid-bdg", name: "Kota Bandung" }],
            meta: { last_page: 1 },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "kh-777",
              title: "Staff Akuntansi",
              company_name: "PT Nusantara Sejahtera",
              locations: ["city:city-uuid-bdg"],
              province_name: "Jawa Barat",
              job_function_name: "Finance & Accounting",
              industry_name: "Manufaktur",
              description: null,
              show_salary: true,
              min_salary_amount: 0,
              max_salary_amount: 0,
              skills: [{ name: "Accounting" }, { name: "Taxation" }],
            },
          ],
        }),
        { status: 200 },
      );
    });

    const res = await karirhubAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs[0]?.sourceUrl).toBe(
      "https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/staff-akuntansi-kh-777",
    );
    expect(res.jobs[0]?.locationRaw).toBe("Kota Bandung, Jawa Barat");
    expect(res.jobs[0]?.salaryMin).toBeNull();
    expect(res.jobs[0]?.descriptionRaw).toContain("Staff Akuntansi");
    expect(res.jobs[0]?.descriptionRaw).toContain("Bandung");
  });

  it("kalibrrAdapter builds canonical Kalibrr job URL and maps salary & work mode", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            jobs: [
              {
                id: 551122,
                slug: "ui-ux-designer",
                name: "UI/UX Designer",
                company_info: { name: "PT Desain Pintar", url_slug: "desain-pintar" },
                google_location: { address_components: { city: "Jakarta", country: "Indonesia" } },
                is_hybrid: true,
                base_salary: 8_000_000,
                maximum_salary: 12_000_000,
                description: "Design intuitive user flows in Figma.",
                qualifications: "Portfolio of Figma wireframes and prototypes.",
              },
            ],
          }),
          { status: 200 },
        ),
    );

    const res = await kalibrrAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs[0]?.sourceUrl).toBe(
      "https://www.kalibrr.com/c/desain-pintar/jobs/551122/ui-ux-designer",
    );
    expect(res.jobs[0]?.workModeHint).toBe("hybrid");
    expect(res.jobs[0]?.salaryMin).toBe(8_000_000);
  });

  it("kalibrrAdapter suppresses untrusted PHP salary currency on Indonesian job locations while keeping Philippines & missing-location PHP", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            jobs: [
              {
                id: 778899,
                slug: "community-officer-jember",
                name: "Community Officer Jember",
                company_info: { name: "BTPN Syariah", url_slug: "btpn-syariah" },
                google_location: { address_components: { city: "Jember", country: "Indonesia" } },
                base_salary: 10524,
                maximum_salary: 14031,
                salary_currency: "PHP",
                description: "Community outreach role in Jember.",
              },
              {
                id: 778900,
                slug: "software-engineer-manila",
                name: "Software Engineer",
                company_info: { name: "Manila Tech", url_slug: "manila-tech" },
                google_location: { address_components: { city: "Makati", country: "Philippines" } },
                base_salary: 35000,
                maximum_salary: 50000,
                salary_currency: "PHP",
                description: "Software engineer role in Makati.",
              },
              {
                id: 778901,
                slug: "backend-developer-unknown-loc",
                name: "Backend Developer",
                company_info: { name: "Remote Corp", url_slug: "remote-corp" },
                base_salary: 40000,
                maximum_salary: 60000,
                salary_currency: "PHP",
                description: "Backend developer role without location.",
              },
            ],
          }),
          { status: 200 },
        ),
    );

    const res = await kalibrrAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(3);
    expect(res.jobs[0]?.salaryMin).toBeNull();
    expect(res.jobs[0]?.salaryMax).toBeNull();
    expect(res.jobs[0]?.salaryCurrency).toBe("IDR");

    expect(res.jobs[1]?.salaryMin).toBe(35000);
    expect(res.jobs[1]?.salaryMax).toBe(50000);
    expect(res.jobs[1]?.salaryCurrency).toBe("PHP");

    expect(res.jobs[2]?.locationRaw).toBe("Indonesia");
    expect(res.jobs[2]?.salaryMin).toBe(40000);
    expect(res.jobs[2]?.salaryMax).toBe(60000);
    expect(res.jobs[2]?.salaryCurrency).toBe("PHP");
  });

  it("deallsAdapter parses docs envelope and canonicalizes dealls.com/loker/{slug}~{companySlug} URL", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              docs: [
                {
                  id: "dl-100",
                  slug: "frontend-intern-100",
                  role: "Frontend Engineer Intern",
                  company: { name: "PT Karya Digital", slug: "pt-karya-digital" },
                  workplaceType: "Remote",
                  employmentTypes: ["internship"],
                  city: { name: "Yogyakarta" },
                  skills: ["React", "Next.js", "TypeScript"],
                  description: "Build React and Next.js features.",
                },
              ],
            },
          }),
          { status: 200 },
        ),
    );

    const res = await deallsAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs[0]?.sourceUrl).toBe(
      "https://dealls.com/loker/frontend-intern-100~pt-karya-digital",
    );
    expect(res.jobs[0]?.rawSkills).toEqual(["React", "Next.js", "TypeScript"]);
  });

  it("glintsAdapter extracts job cards with cheerio and strips tracking query params", async () => {
    const html = `
      <html><body>
        <div class="CompactJobCard_container">
          <a href="/id/opportunities/jobs/backend-developer/11111111-2222-3333-4444-555555555555?utm_source=explore">
            <h2>Backend Developer</h2>
          </a>
          <span data-cy="company_name_job_card">PT Awan Nusantara</span>
          <span data-cy="location_job_card">Jakarta Selatan</span>
          <div class="SalaryTag">Rp 8 - 12 jt</div>
          <span class="SkillTag">Golang</span>
          <span class="SkillTag">PostgreSQL</span>
        </div>
      </body></html>
    `;
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(html, { status: 200 }));

    const res = await glintsAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]?.externalId).toBe("11111111-2222-3333-4444-555555555555");
    expect(res.jobs[0]?.sourceUrl).toBe(
      "https://glints.com/id/opportunities/jobs/backend-developer/11111111-2222-3333-4444-555555555555",
    );
    expect(res.jobs[0]?.companyName).toBe("PT Awan Nusantara");
  });

  it("glintsAdapter does not concatenate location_raw onto companyName across wrapper DOM or glued spans", async () => {
    const html = `
      <html><body>
        <div class="CompactJobCard_container">
          <a href="/id/opportunities/jobs/finance-staff/aaaa1111-2222-3333-4444-555555555555">
            <h2>Finance Staff</h2>
          </a>
          <div class="CompanyLinkWrapper">
            <a href="/id/companies/pt-puriasri-bhaktikarya/123">PT Puriasri Bhaktikarya<span>Bandung, Jawa Barat</span></a>
            <span class="CompactJobCard_Location">Bandung, Jawa Barat</span>
          </div>
        </div>
        <div class="CompactJobCard_container">
          <a href="/id/opportunities/jobs/analyst/bbbb1111-2222-3333-4444-555555555555">
            <h2>Data Analyst</h2>
          </a>
          <span data-cy="company_name_job_card">PT Bank Indonesia</span>
        </div>
      </body></html>
    `;
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(html, { status: 200 }));

    const res = await glintsAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs[0]?.companyName).toBe("PT Puriasri Bhaktikarya");
    expect(res.jobs[0]?.locationRaw).toBe("Bandung, Jawa Barat");
    expect(res.jobs[1]?.companyName).toBe("PT Bank Indonesia");
    expect(res.jobs[1]?.locationRaw).toBe("Indonesia");
  });

  it("glintsAdapter deduplicates noisy UI badges, keeps real skills, and caps company flood", async () => {
    const cards = Array.from(
      { length: 7 },
      (_, idx) => `
      <div class="CompactJobCard_container">
        <a href="/id/opportunities/jobs/sales-role/11111111-2222-3333-4444-55555555550${idx}">
          <h2>Business Development #${idx + 1}</h2>
        </a>
        <span data-cy="company_name_job_card">PT Agen Massal</span>
        <span data-cy="location_job_card">Kab. Rokan Hilir, Riau</span>
        <span class="Tag">Perusahaan Premium</span>
        <span class="Tag">Perusahaan Premium</span>
        <span class="Tag">Kontrak</span>
        <span class="Tag">Kontrak</span>
        <span class="Tag">1–3 tahun</span>
        <span class="Tag">Minimal Diploma (D1 - D4)</span>
        <span class="Tag">Communication</span>
      </div>
    `,
    ).join("\n");

    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response(`<html><body>${cards}</body></html>`, { status: 200 }),
    );

    const res = await glintsAdapter.fetchJobs({
      limit: 10,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(5);
    expect(res.jobs[0]?.rawSkills).toEqual(["Communication"]);
    expect(res.jobs[0]?.descriptionRaw).not.toContain("Perusahaan Premium");
    expect(res.jobs[0]?.descriptionRaw).toContain("- Tipe Pekerjaan: Kontrak");
    expect(res.jobs[0]?.descriptionRaw).toContain("- Pengalaman: 1–3 tahun");
    expect(res.jobs[0]?.descriptionRaw).toContain(
      "- Pendidikan Minimal: Minimal Diploma (D1 - D4)",
    );
  });

  it("techinasiaAdapter handles Cloudflare JS challenge politely without throwing", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () => new Response("<html><title>Just a moment...</title></html>", { status: 403 }),
    );

    const res = await techinasiaAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("partial");
    expect(res.jobs).toEqual([]);
    expect(res.warnings[0]).toContain("Tech in Asia protected by JS challenge");
    expect(res.errorSummary).toBe("JS challenge / HTTP 403");
  });

  it("techinasiaAdapter reports accurate summary on empty HTTP 200 and returns failed in catch", async () => {
    const empty200Fetch = vi.fn<typeof fetch>(
      async () =>
        new Response("<html><body><h1>Tech in Asia Jobs</h1></body></html>", { status: 200 }),
    );

    const emptyRes = await techinasiaAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: empty200Fetch,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(emptyRes.status).toBe("partial");
    expect(emptyRes.jobs).toEqual([]);
    expect(emptyRes.errorSummary).toBe("No valid Tech in Asia job items extracted");
    expect(emptyRes.warnings[0]).not.toContain("JS challenge");

    const throwingFetch = vi.fn<typeof fetch>(async () => {
      throw new Error("Socket hang up");
    });

    const failedRes = await techinasiaAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: throwingFetch,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(failedRes.status).toBe("failed");
    expect(failedRes.jobs).toEqual([]);
    expect(failedRes.errorSummary).toBe("Socket hang up");
  });

  it("techinasiaAdapter parses API 2.0 JSON, filters Indonesia & remote global, respects salary visibility, and paginates", async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      const headers = new Headers(init?.headers);
      expect(headers.get("User-Agent")).toContain("Mozilla/5.0");

      if (url.includes("page=1")) {
        return new Response(
          JSON.stringify({
            total: 3,
            data: [
              {
                id: "tia-id-1",
                title: "Backend Engineer Intern",
                description: "<p>Build Node.js APIs.</p>",
                is_remote: false,
                work_arrangement: "on-site",
                is_salary_visible: true,
                salary_min: 4_000_000,
                salary_max: 6_000_000,
                period: "MONTHLY",
                experience_min: 0,
                published_at: "2026-12-04 08:00:00",
                city: { name: "Jakarta", country: { name: "Indonesia" } },
                company: {
                  name: "PT Startup Nusantara",
                  entity: {
                    images: [{ url: "https://cdn.techinasia.com/logo.png", type: "avatar" }],
                  },
                },
                currency: { currency_code: "IDR" },
                job_skills: [{ name: "TypeScript" }, { name: "PostgreSQL" }],
                job_type: { name: "Internship" },
                position: { name: "Software Engineering" },
              },
              {
                id: "tia-sg-skip",
                title: "Product Manager",
                description: "<p>Onsite Singapore role.</p>",
                is_remote: false,
                work_arrangement: "on-site",
                city: { name: "Singapore", country: { name: "Singapore" } },
                company: { name: "SG Corp" },
                job_type: { name: "Full-time" },
              },
            ],
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          total: 3,
          data: [
            {
              id: "tia-remote-2",
              title: "DevOps Engineer",
              description: "<p>Remote infrastructure role.</p>",
              is_remote: true,
              work_arrangement: "remote",
              is_salary_visible: false,
              salary_min: 99_000_000,
              salary_max: 120_000_000,
              period: "MONTHLY",
              city: null,
              company: { name: "Global Tech" },
              currency: { currency_code: "USD" },
              job_skills: [{ name: "Kubernetes" }],
              job_type: { name: "Full-time" },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const res = await techinasiaAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(requestedUrls.some((u) => u.includes("/api/2.0/job-postings?page=1&limit=25"))).toBe(
      true,
    );
    expect(requestedUrls.some((u) => u.includes("/api/2.0/job-postings?page=2&limit=25"))).toBe(
      true,
    );
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs[0]?.externalId).toBe("tia-id-1");
    expect(res.jobs[0]?.sourceUrl).toBe("https://www.techinasia.com/jobs/tia-id-1");
    expect(res.jobs[0]?.salaryMin).toBe(4_000_000);
    expect(res.jobs[0]?.employmentTypeHint).toBe("Internship");
    expect(res.jobs[0]?.locationRaw).toBe("Jakarta, Indonesia");
    expect(res.jobs[1]?.externalId).toBe("tia-remote-2");
    expect(res.jobs[1]?.salaryMin).toBeNull();
    expect(res.jobs[1]?.workModeHint).toBe("remote");
  });

  it("deallsAdapter, kalibrrAdapter, and karirhubAdapter prioritize internship queries and combine with general jobs", async () => {
    const deallsUrls: string[] = [];
    const deallsRes = await deallsAdapter.fetchJobs({
      limit: 12,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        deallsUrls.push(url);
        if (url.includes("search=intern")) {
          return new Response(
            JSON.stringify({
              data: {
                docs: [
                  {
                    id: "dl-intern-1",
                    slug: "ui-ux-intern",
                    role: "UI/UX Designer Intern",
                    company: { name: "Dealls Intern Co" },
                    employmentTypes: ["internship"],
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              docs: [
                {
                  id: "dl-ft-1",
                  slug: "backend-eng",
                  role: "Backend Engineer",
                  company: { name: "Dealls FT Co" },
                  employmentTypes: ["full_time"],
                },
              ],
            },
          }),
          { status: 200 },
        );
      }),
    });

    expect(deallsRes.status).toBe("success");
    expect(deallsUrls[0]).toContain("search=intern");
    expect(deallsRes.jobs.map((j) => j.externalId)).toEqual(["dl-intern-1", "dl-ft-1"]);

    const kalibrrUrls: string[] = [];
    const kalibrrRes = await kalibrrAdapter.fetchJobs({
      limit: 12,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        kalibrrUrls.push(url);
        if (url.includes("text=Intern")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  id: 101,
                  slug: "data-intern",
                  name: "Data Analyst Intern",
                  company_info: { name: "Kalibrr Co", url_slug: "kalibrr-co" },
                  tenure: "Internship",
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.includes("text=Magang")) {
          return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 102,
                slug: "product-mgr",
                name: "Product Manager",
                company_info: { name: "Kalibrr Co 2", url_slug: "kalibrr-co-2" },
                tenure: "Full time",
              },
            ],
          }),
          { status: 200 },
        );
      }),
    });

    expect(kalibrrRes.status).toBe("success");
    expect(kalibrrUrls[0]).toContain("text=Intern");
    expect(kalibrrRes.jobs.map((j) => j.externalId)).toEqual(["101", "102"]);

    const karirhubUrls: string[] = [];
    const karirhubRes = await karirhubAdapter.fetchJobs({
      limit: 12,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        karirhubUrls.push(url);
        if (url.includes("keyword=internship")) {
          return new Response(
            JSON.stringify({
              data: [
                { id: "kh-int-1", title: "Software Engineer Internship", company_name: "PT A" },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.includes("keyword=magang")) {
          return new Response(
            JSON.stringify({
              data: [{ id: "kh-mg-1", title: "Magang Social Media", company_name: "PT B" }],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            data: [{ id: "kh-ft-1", title: "Staff Finance", company_name: "PT C" }],
          }),
          { status: 200 },
        );
      }),
    });

    expect(karirhubRes.status).toBe("success");
    expect(karirhubUrls[0]).toContain("/vacancy/v2/published-industrial-vacancies");
    expect(karirhubUrls[0]).toContain("keyword=internship");
    expect(karirhubUrls[1]).toContain("keyword=magang");
    expect(karirhubRes.jobs.map((j) => j.externalId)).toEqual(["kh-int-1", "kh-mg-1", "kh-ft-1"]);
  });

  it("glintsAdapter does not set internship hint on multi-tag experienced cards unless title is an internship", async () => {
    const html = `
      <html><body>
        <div class="CompactJobCard_container">
          <a href="/id/opportunities/jobs/software-developer/38f5ee6d-6409-4aa8-abe5-1327af8610a1">
            <h2>Software Developer</h2>
          </a>
          <span data-cy="company_name_job_card">PT Zalmoreindo</span>
          <span data-cy="location_job_card">Tangerang, Banten</span>
          <span class="Tag">Penuh Waktu</span>
          <span class="Tag">Kontrak</span>
          <span class="Tag">Freelance</span>
          <span class="Tag">Magang</span>
          <span class="Tag">1–3 tahun</span>
        </div>
        <div class="CompactJobCard_container">
          <a href="/id/opportunities/jobs/purchasing-intern/1179a990-574b-404e-b31c-0bda744f2011">
            <h2>Admin Sosmed</h2>
          </a>
          <span data-cy="company_name_job_card">PT Karya</span>
          <span data-cy="location_job_card">Malang</span>
          <span class="Tag">Magang</span>
        </div>
      </body></html>
    `;
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(html, { status: 200 }));
    const res = await glintsAdapter.fetchJobs({
      limit: 10,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs[0]?.employmentTypeHint).toBe("Penuh Waktu");
    expect(res.jobs[1]?.employmentTypeHint).toBe("Magang");
  });

  it("isIndonesiaEligibleRemoteLocation filters out region-locked non-Indonesia locations while keeping Worldwide/APAC/Indonesia", () => {
    expect(isIndonesiaEligibleRemoteLocation("Worldwide")).toBe(true);
    expect(isIndonesiaEligibleRemoteLocation("LATAM, Europe, APAC")).toBe(true);
    expect(isIndonesiaEligibleRemoteLocation("Indonesia, Remote")).toBe(true);
    expect(isIndonesiaEligibleRemoteLocation(null)).toBe(true);
    expect(isIndonesiaEligibleRemoteLocation("USA, Canada")).toBe(false);
    expect(isIndonesiaEligibleRemoteLocation("Europe, EMEA, Germany")).toBe(false);
  });

  it("clampAdapterLimit allows scaling up to 7000 and kalibrr/karirhub scale intern, junior, and fresh graduate pagination", async () => {
    expect(clampAdapterLimit(250)).toBe(250);
    expect(clampAdapterLimit(1500)).toBe(1500);
    expect(clampAdapterLimit(5000)).toBe(5000);
    expect(clampAdapterLimit(9000)).toBe(7000);

    const kalibrrUrls: string[] = [];
    await kalibrrAdapter.fetchJobs({
      limit: 400,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        kalibrrUrls.push(typeof input === "string" ? input : input.toString());
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }),
    });

    expect(kalibrrUrls.some((u) => u.includes("text=Internship"))).toBe(true);
    expect(kalibrrUrls.some((u) => u.includes("text=Intern") && u.includes("offset=50"))).toBe(
      true,
    );
    expect(kalibrrUrls.some((u) => u.includes("text=Intern") && u.includes("offset=200"))).toBe(
      true,
    );
    expect(kalibrrUrls.some((u) => u.includes("text=Junior"))).toBe(true);
    expect(kalibrrUrls.some((u) => u.includes("text=Fresh%20Graduate"))).toBe(true);
    expect(kalibrrUrls.some((u) => u.includes("text=Management%20Trainee"))).toBe(true);
    expect(
      kalibrrUrls.some((u) => u.includes("country=Indonesia") && u.includes("offset=200")),
    ).toBe(true);

    const karirhubUrls: string[] = [];
    await karirhubAdapter.fetchJobs({
      limit: 6500,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        karirhubUrls.push(url);
        return new Response(
          JSON.stringify({ data: [{ id: `id-${karirhubUrls.length}`, title: "Junior Analyst" }] }),
          { status: 200 },
        );
      }),
    });

    expect(karirhubUrls.some((u) => u.includes("page=2&limit=40&keyword=internship"))).toBe(true);
    expect(karirhubUrls.some((u) => u.includes("page=1&limit=40&keyword=pkl"))).toBe(true);
    expect(karirhubUrls.some((u) => u.includes("page=1&limit=40&keyword=intern"))).toBe(true);
    expect(karirhubUrls.some((u) => u.includes("page=1&limit=40&keyword=junior"))).toBe(true);
    expect(karirhubUrls.some((u) => u.includes("page=1&limit=40&keyword=fresh%20graduate"))).toBe(
      true,
    );
    expect(
      karirhubUrls.some((u) => u.includes("page=1&limit=40&keyword=management%20trainee")),
    ).toBe(true);
    expect(karirhubUrls.some((u) => u.includes("page=3&limit=40&keyword=software"))).toBe(true);
    expect(karirhubUrls.some((u) => u.includes("page=250&limit=40"))).toBe(true);
  });

  it("kalibrrAdapter and karirhubAdapter keep only genuine intern/magang items during intern-only substring passes", async () => {
    const kalibrrRes = await kalibrrAdapter.fetchJobs({
      limit: 40,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("text=Intern&") || url.endsWith("text=Intern")) {
          return new Response(
            JSON.stringify({
              jobs: [
                {
                  id: 901,
                  slug: "internal-audit",
                  name: "Internal Audit Specialist",
                  company_info: { name: "Bank A", url_slug: "bank-a" },
                  tenure: "Full time",
                },
                {
                  id: 902,
                  slug: "software-intern",
                  name: "Software Engineer Intern",
                  company_info: { name: "Tech B", url_slug: "tech-b" },
                  tenure: "Full time",
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }),
    });

    expect(kalibrrRes.jobs.map((j) => j.externalId)).toEqual(["902", "901"]);

    const karirhubRes = await karirhubAdapter.fetchJobs({
      limit: 100,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("keyword=intern") && !url.includes("keyword=internship")) {
          return new Response(
            JSON.stringify({
              data: [
                { id: "kh-noise", title: "Risk AML Officer", company_name: "PT Noise" },
                { id: "kh-real", title: "Data Analyst Intern", company_name: "PT Real" },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }),
    });

    expect(karirhubRes.jobs.map((j) => j.externalId)).toEqual(["kh-real"]);
  });

  it("deallsAdapter ranks deeper-page internships and junior/fresh_grad roles ahead of mid/senior jobs", async () => {
    const deallsRes = await deallsAdapter.fetchJobs({
      limit: 40,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("page=1") && !url.includes("search=")) {
          return new Response(
            JSON.stringify({
              data: {
                docs: [
                  {
                    id: "dl-senior-1",
                    slug: "senior-mgr",
                    role: "Senior Engineering Manager",
                    company: { name: "Corp A" },
                    employmentTypes: ["fullTime"],
                  },
                  {
                    id: "dl-junior-1",
                    slug: "junior-fe",
                    role: "Junior Frontend Developer",
                    company: { name: "Corp B" },
                    employmentTypes: ["fullTime"],
                  },
                  {
                    id: "dl-intern-p1",
                    slug: "ui-intern",
                    role: "UI/UX Intern",
                    company: { name: "Corp C" },
                    employmentTypes: ["internship"],
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: { docs: [] } }), { status: 200 });
      }),
    });

    expect(deallsRes.jobs.map((j) => j.externalId)).toEqual([
      "dl-intern-p1",
      "dl-junior-1",
      "dl-senior-1",
    ]);
  });

  it("techinasiaAdapter queries experience_max=0,1,2 first and preserves junior YoE hint", async () => {
    const urls: string[] = [];
    const res = await techinasiaAdapter.fetchJobs({
      limit: 10,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        urls.push(url);
        if (url.includes("experience_max=2")) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "tia-jr-1",
                  title: "Fullstack Developer (Junior)",
                  description: "<p>Build TypeScript apps.</p>",
                  experience_min: 1,
                  experience_max: 2,
                  city: { name: "Jakarta", country: { name: "Indonesia" } },
                  company: { name: "PT Indo Tech" },
                  job_type: { name: "Full-time" },
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }),
    });

    expect(urls.some((u) => u.includes("experience_max=0"))).toBe(true);
    expect(urls.some((u) => u.includes("experience_max=1"))).toBe(true);
    expect(urls.some((u) => u.includes("experience_max=2"))).toBe(true);
    expect(res.jobs[0]?.externalId).toBe("tia-jr-1");
    expect(res.jobs[0]?.descriptionRaw).toContain("1–2 tahun");
  });

  it("kalibrrAdapter and deallsAdapter enforce per-company cap and skip out-of-scope titles while paginating", async () => {
    const kalibrrFlood = Array.from({ length: 15 }, (_, idx) => ({
      id: 1000 + idx,
      slug: `sales-trainee-${idx}`,
      name: `Business Operations Associate #${idx}`,
      company_info: { name: "Flood Corp", url_slug: "flood-corp" },
    }));
    const kalibrrRes = await kalibrrAdapter.fetchJobs({
      limit: 50,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("offset=0") && !url.includes("text=")) {
          return new Response(
            JSON.stringify({
              jobs: [
                ...kalibrrFlood,
                {
                  id: 2001,
                  slug: "staff-gudang",
                  name: "Staff Gudang",
                  company_info: { name: "Warehouse Co", url_slug: "warehouse-co" },
                },
                {
                  id: 2002,
                  slug: "backend-dev",
                  name: "Junior Backend Developer",
                  company_info: { name: "Tech Diverse", url_slug: "tech-diverse" },
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
      }),
    });

    expect(kalibrrRes.jobs.filter((j) => j.companyName === "Flood Corp")).toHaveLength(12);
    expect(kalibrrRes.jobs.some((j) => j.externalId === "2001")).toBe(false);
    expect(kalibrrRes.jobs.some((j) => j.externalId === "2002")).toBe(true);

    const deallsFlood = Array.from({ length: 14 }, (_, idx) => ({
      id: `dl-flood-${idx}`,
      slug: `role-${idx}`,
      role: `Junior Analyst #${idx}`,
      company: { name: "Dealls Flood Corp" },
      employmentTypes: ["fullTime"],
    }));
    const deallsRes = await deallsAdapter.fetchJobs({
      limit: 50,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("page=1") && !url.includes("search=")) {
          return new Response(
            JSON.stringify({
              data: {
                docs: [
                  ...deallsFlood,
                  {
                    id: "dl-oos",
                    slug: "credit-marketing",
                    role: "Credit Marketing Executive",
                    company: { name: "Finance Spam" },
                  },
                  {
                    id: "dl-good",
                    slug: "ui-intern",
                    role: "UI/UX Intern",
                    company: { name: "Studio Diverse" },
                    employmentTypes: ["internship"],
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ data: { docs: [] } }), { status: 200 });
      }),
    });

    expect(deallsRes.jobs.filter((j) => j.companyName === "Dealls Flood Corp")).toHaveLength(12);
    expect(deallsRes.jobs.some((j) => j.externalId === "dl-oos")).toBe(false);
    expect(deallsRes.jobs[0]?.externalId).toBe("dl-good");
  });

  it("deallsAdapter keeps fetching general pages after intern/entry targets are met until limit is reached", async () => {
    const internEntries = Array.from({ length: 12 }, (_, idx) => ({
      id: `dl-int-${idx}`,
      slug: `intern-${idx}`,
      role: `Software Intern #${idx}`,
      company: { name: `Intern Co ${idx}` },
      employmentTypes: ["internship"],
    }));
    const entryEntries = Array.from({ length: 10 }, (_, idx) => ({
      id: `dl-ent-${idx}`,
      slug: `junior-${idx}`,
      role: `Junior Engineer #${idx}`,
      company: { name: `Entry Co ${idx}` },
      employmentTypes: ["fullTime"],
    }));
    const generalEntries = Array.from({ length: 8 }, (_, idx) => ({
      id: `dl-gen-${idx}`,
      slug: `lead-${idx}`,
      role: `Software Architect #${idx}`,
      company: { name: `General Co ${idx}` },
      employmentTypes: ["fullTime"],
    }));

    const res = await deallsAdapter.fetchJobs({
      limit: 25,
      requestDelayMs: 0,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
      fetchImpl: vi.fn<typeof fetch>(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("search=intern")) {
          return new Response(JSON.stringify({ data: { docs: internEntries } }), { status: 200 });
        }
        if (url.includes("page=1") && !url.includes("search=")) {
          return new Response(JSON.stringify({ data: { docs: entryEntries } }), { status: 200 });
        }
        if (url.includes("page=2") && !url.includes("search=")) {
          return new Response(JSON.stringify({ data: { docs: generalEntries } }), { status: 200 });
        }
        return new Response(JSON.stringify({ data: { docs: [] } }), { status: 200 });
      }),
    });

    expect(res.jobs).toHaveLength(25);
    expect(res.jobs.some((j) => j.externalId.startsWith("dl-gen-"))).toBe(true);
  });

  it("kalibrrAdapter skips foreign locations during production-sized runs (limit > MAX_PER_COMPANY_PER_PORTAL)", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            jobs: [
              {
                id: 880001,
                slug: "seo-manila",
                name: "Digital Marketing SEO Specialist",
                company_info: { name: "Manila Agency", url_slug: "manila-agency" },
                google_location: { address_components: { city: "Makati", country: "Philippines" } },
                description: "SEO growth role in Makati.",
              },
              {
                id: 880002,
                slug: "seo-jakarta",
                name: "Digital Marketing SEO Specialist",
                company_info: { name: "Jakarta Growth", url_slug: "jakarta-growth" },
                google_location: { address_components: { city: "Jakarta", country: "Indonesia" } },
                description: "SEO growth role in Jakarta.",
              },
            ],
          }),
          { status: 200 },
        ),
    );

    const res = await kalibrrAdapter.fetchJobs({
      limit: 20,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs.map((j) => j.externalId)).toEqual(["880002"]);
  });

  it("glintsAdapter ignores outer CompactJobCardList multi-card wrappers and glued TagList containers", async () => {
    const html = `
      <html><body>
        <div class="CompactJobCardList">
          <div class="CompactJobCardWrapper">
            <div class="CompactJobCard_item">
              <a href="/id/opportunities/jobs/backend-nodejs/11111111-1111-1111-1111-111111111111">
                <h2>Back-End Developer (NodeJS)</h2>
              </a>
              <span data-cy="company_name_job_card">PT Awan Kencana</span>
              <span data-cy="location_job_card">Jakarta Selatan</span>
              <div class="TagList">
                <span class="Tag">Perusahaan Premium</span>
                <span class="Tag">Kontrak</span>
                <span class="Tag">1–3 tahun</span>
                <span class="Tag">Node.js</span>
              </div>
            </div>
          </div>
          <div class="CompactJobCard_item">
            <a href="/id/opportunities/jobs/data-bi/22222222-2222-2222-2222-222222222222">
              <h2>Data Analyst</h2>
            </a>
            <span data-cy="company_name_job_card">PT Data Bersama</span>
            <span data-cy="location_job_card">Bandung</span>
            <div class="TagList">
              <span class="Tag">Power BI</span>
              <span class="Tag">Python</span>
            </div>
          </div>
        </div>
      </body></html>
    `;

    const res = await glintsAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: vi.fn<typeof fetch>(async () => new Response(html, { status: 200 })),
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(2);
    expect(res.jobs[0]?.title).toBe("Back-End Developer (NodeJS)");
    expect(res.jobs[0]?.rawSkills).toEqual(["Node.js"]);
    expect(res.jobs[1]?.title).toBe("Data Analyst");
    expect(res.jobs[1]?.rawSkills).toEqual(["Power BI", "Python"]);
  });

  it("extracts expiresAt and handles numeric applicant counts / closed listings across karirhub, kalibrr, dealls, and techinasia", async () => {
    const futureEpochSec = Math.floor(Date.UTC(2027, 1, 15, 0, 0, 0) / 1000);
    const karirhubRes = await karirhubAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: vi.fn<typeof fetch>(async () =>
        Response.json({
          data: [
            {
              id: "kh-active",
              title: "Backend Intern",
              company_name: "PT Aktif",
              city_name: "Jakarta",
              expires_at: futureEpochSec,
              canceled: 2,
              rejected: 1,
            },
          ],
        }),
      ),
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });
    expect(karirhubRes.jobs).toHaveLength(1);
    const khJob = karirhubRes.jobs[0];
    expect(khJob?.externalId).toBe("kh-active");
    expect(khJob?.expiresAt).toBeInstanceOf(Date);
    expect(khJob?.expiresAt instanceof Date ? khJob.expiresAt.toISOString() : null).toBe(
      "2027-02-15T00:00:00.000Z",
    );

    const kalibrrRes = await kalibrrAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: vi.fn<typeof fetch>(async () =>
        Response.json({
          jobs: [
            {
              id: 501,
              slug: "product-intern",
              name: "Product Intern",
              company_name: "PT Kalibrr",
              location: "Jakarta, Indonesia",
              application_end_date: "2027-01-20T17:00:00+00:00",
            },
          ],
        }),
      ),
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });
    expect(kalibrrRes.jobs[0]?.expiresAt).toBe("2027-01-20T17:00:00+00:00");

    const deallsRes = await deallsAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: vi.fn<typeof fetch>(async () =>
        Response.json({
          data: {
            result: {
              docs: [
                {
                  id: "dl-open",
                  slug: "ui-intern",
                  role: "UI/UX Intern",
                  company: { name: "PT Buka", slug: "pt-buka" },
                  publishedAt: "2026-12-10T00:00:00.000Z",
                  jobActivationExpiredDurationDays: 30,
                  closed: false,
                  published: true,
                  status: "active",
                },
                {
                  id: "dl-closed",
                  slug: "closed-intern",
                  role: "Closed Intern",
                  company: { name: "PT Tutup", slug: "pt-tutup" },
                  closed: true,
                  published: true,
                  status: "active",
                },
              ],
            },
          },
        }),
      ),
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });
    expect(deallsRes.jobs).toHaveLength(1);
    const dlJob = deallsRes.jobs[0];
    expect(dlJob?.externalId).toBe("dl-open");
    expect(dlJob?.expiresAt instanceof Date ? dlJob.expiresAt.toISOString() : null).toBe(
      "2027-01-09T00:00:00.000Z",
    );

    const tiaHtml = `
      <html><head>
        <script type="application/ld+json">
          {
            "@type": "JobPosting",
            "identifier": "tia-99",
            "title": "Data Analyst Intern",
            "url": "https://www.techinasia.com/jobs/tia-99",
            "datePosted": "2026-12-01",
            "validThrough": "2027-01-10T00:00:00Z",
            "hiringOrganization": { "name": "PT TIA" }
          }
        </script>
      </head></html>
    `;
    const tiaJobs = parseTechInAsiaHtml(tiaHtml, 5);
    expect(tiaJobs).toHaveLength(1);
    expect(tiaJobs[0]?.expiresAt).toBe("2027-01-10T00:00:00Z");
  });

  it("parses Glints __NEXT_DATA__ structured payload, filters closed jobs, and maps company/salary/postedAt cleanly", async () => {
    const nextDataPayload = {
      props: {
        pageProps: {
          initialJobs: {
            jobsInPage: [
              {
                id: "gl-open-1",
                title: "Full Stack Engineer",
                status: "OPEN",
                createdAt: "2026-12-08T09:00:00.000Z",
                type: "FULL_TIME",
                workArrangementOption: "HYBRID",
                educationLevel: "BACHELOR_DEGREE",
                shouldShowSalary: true,
                minYearsOfExperience: 1,
                maxYearsOfExperience: 3,
                company: { name: "PT Awan Nusantara" },
                salaries: [
                  {
                    salaryMode: "MONTH",
                    minAmount: 7000000,
                    maxAmount: 9500000,
                    CurrencyCode: "IDR",
                  },
                ],
                location: {
                  formattedName: "Tebet",
                  parents: [
                    { level: 3, formattedName: "Jakarta Selatan" },
                    { level: 2, formattedName: "DKI Jakarta" },
                  ],
                },
                hierarchicalJobCategory: {
                  name: "Full Stack Developer",
                  parents: [{ name: "Computer & Software" }],
                },
                skills: [{ skill: { name: "TypeScript" } }, { skill: { name: "React" } }],
              },
              {
                id: "gl-closed-2",
                title: "Closed Role",
                status: "CLOSED",
                company: { name: "PT Tutup" },
              },
            ],
          },
        },
      },
    };

    const html = `
      <html><body>
        <a href="/id/opportunities/jobs/full-stack-engineer/gl-open-1">Link</a>
        <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextDataPayload)}</script>
      </body></html>
    `;

    const res = await glintsAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: vi.fn<typeof fetch>(async () => new Response(html, { status: 200 })),
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      externalId: "gl-open-1",
      sourceUrl: "https://glints.com/id/opportunities/jobs/full-stack-engineer/gl-open-1",
      title: "Full Stack Engineer",
      companyName: "PT Awan Nusantara",
      locationRaw: "Jakarta Selatan, DKI Jakarta",
      salaryMin: 7_000_000,
      salaryMax: 9_500_000,
      salaryCurrency: "IDR",
      rawSkills: ["TypeScript", "React"],
      postedAt: "2026-12-08T09:00:00.000Z",
    });
  });

  it("founditAdapter fetches search & detail JSON, filters foreign/out-of-scope roles, and maps skills & timestamps", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/middleware/jobdetail/70231137")) {
        return new Response(
          JSON.stringify({
            jobDetailResponse: {
              jobId: 70231137,
              title: "Business Analyst (Indo)",
              company: {
                name: "IQVIA",
                logoUrl: "https://media.foundit.id/logos/iqvia.png",
              },
              locations: "Jakarta, Indonesia",
              description:
                "<p>Lead data migration and UAT across healthcare analytics systems.</p>",
              itSkills: [{ text: "SQL" }, { text: "Data Migration" }],
              skills: [{ text: "Business Analysis" }],
              minimumSalaryIDRMonthlyFilter: 10_000_000,
              maximumSalaryIDRMonthlyFilter: 15_000_000,
              employmentTypes: ["Full time"],
              freshness: 1796926709000,
            },
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          jobSearchResponse: {
            data: [
              null,
              {
                jobId: 70231137,
                title: "Business Analyst (Indo)",
                companyName: "IQVIA",
                locations: "Indonesia",
                functions: ["Healthcare", "Business Analysis"],
                seoJdUrl: "/job/business-analyst-indo-iqvia-indonesia-70231137",
                freshness: 1796926709000,
              },
              {
                jobId: 70231138,
                title: "Chef de Partie",
                companyName: "Hotel Gelora",
                locations: "Jakarta",
              },
              {
                jobId: 70231139,
                title: "Finance Business Partnering Manager (Bangkok Based, Relocation Provided)",
                companyName: "Agoda",
                locations: "Indonesia",
              },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const res = await founditAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      sourcePortal: "foundit",
      externalId: "70231137",
      sourceUrl: "https://www.foundit.id/job/business-analyst-indo-iqvia-indonesia-70231137",
      title: "Business Analyst (Indo)",
      companyName: "IQVIA",
      companyLogoUrl: "https://media.foundit.id/logos/iqvia.png",
      locationRaw: "Jakarta, Indonesia",
      salaryMin: 10_000_000,
      salaryMax: 15_000_000,
      salaryCurrency: "IDR",
      rawSkills: ["SQL", "Data Migration", "Business Analysis"],
    });
    expect(res.jobs[0]?.descriptionRaw).toContain("data migration");
  });

  it("pintarnyaAdapter filters out blue-collar/expired jobs before detail fetch and extracts __NEXT_DATA__ description", async () => {
    const detailNextData = {
      props: {
        pageProps: {
          jobData: {
            description: "Membangun backend API dengan Java, Spring Boot, dan PostgreSQL.",
            min_requirements: "Minimal S1 Teknik Informatika.",
            skills: [
              { id: 1, name: "Java" },
              { id: 2, name: "PostgreSQL" },
            ],
          },
        },
      },
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("pintarnya.com/lowongan/senior-back-1178779")) {
        return new Response(
          `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(detailNextData)}</script></body></html>`,
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          data: {
            list: [
              {
                id: 1178779,
                slug: "senior-back-1178779",
                title: "Senior Back End Developer",
                status: 2,
                job_category: { id: 17, name: "IT dan Teknisi" },
                type_of_work: { id: 2, name: "Hybrid" },
                type_of_employments: [{ id: 1, name: "Full-Time" }],
                min_salary: 8_000_000,
                max_salary: 12_000_000,
                published_at: "2026-12-09T02:00:00.000Z",
                expired_at: "2099-01-01T00:00:00.000Z",
                employer: {
                  name: "PT Teknologi Pintar",
                  logo_url: "https://cdn.pintarnya.com/logo.png",
                },
                city: { name: "Kota Adm. Jakarta Pusat" },
                province: { name: "DKI Jakarta" },
                skills: [{ name: "Spring Boot" }],
              },
              {
                id: 1179928,
                slug: "teknisi-ac-1179928",
                title: "Teknisi AC",
                status: 2,
                expired_at: "2099-01-01T00:00:00.000Z",
                employer: { name: "PT Teknisi" },
              },
              {
                id: 1179929,
                slug: "expired-dev-1179929",
                title: "Frontend Developer",
                status: 2,
                expired_at: "2020-01-01T00:00:00.000Z",
                employer: { name: "PT Lama" },
              },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const res = await pintarnyaAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      sourcePortal: "pintarnya",
      externalId: "1178779",
      sourceUrl: "https://pintarnya.com/lowongan/senior-back-1178779",
      title: "Senior Back End Developer",
      companyName: "PT Teknologi Pintar",
      workModeHint: "Hybrid",
      employmentTypeHint: "Full-Time",
      salaryMin: 8_000_000,
      salaryMax: 12_000_000,
      salaryCurrency: "IDR",
      rawSkills: ["Spring Boot", "Java", "PostgreSQL"],
    });
    expect(res.jobs[0]?.descriptionRaw).toContain("Spring Boot");
  });

  it("kitalulusAdapter skips promo/blue-collar links, strips banner placeholder logo, and parses JSON-LD JobPosting", async () => {
    const searchHtml = `
      <html><body>
        <a href="/lowongan/detail/seri-iv-misi-seru-freelance-wfh-dapatkan-reward-10-v4fb">Promo</a>
        <a href="/lowongan/detail/driver-kurir-jakarta-ab12">Driver</a>
        <a href="/lowongan/detail/software-engineer-intern-l8zy">Software Engineer Intern</a>
      </body></html>
    `;

    const detailJsonLd = {
      "@context": "https://schema.org/",
      "@type": "JobPosting",
      title: "Software Engineer Intern",
      description: "<p>Build scalable cloud services using TypeScript and Node.js.</p>",
      datePosted: "2026-12-08T05:00:00.000Z",
      validThrough: "2099-01-01T00:00:00.000Z",
      employmentType: "INTERN",
      jobLocationType: "TELECOMMUTE",
      hiringOrganization: {
        name: "PT Kita Teknologi",
        logo: "https://kitalulus.com/images/vacancy/job-posting-banner.jpg",
      },
      jobLocation: {
        "@type": "Place",
        address: {
          addressLocality: "Jakarta Selatan",
          addressRegion: "DKI Jakarta",
          addressCountry: "ID",
        },
      },
      baseSalary: {
        currency: "IDR",
        value: {
          unitText: "MONTH",
          minValue: 3_500_000,
          maxValue: 5_000_000,
        },
      },
    };

    const detailHtml = `
      <html><head>
        <script type="application/ld+json">${JSON.stringify(detailJsonLd)}</script>
      </head></html>
    `;

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/lowongan/detail/software-engineer-intern-l8zy")) {
        return new Response(detailHtml, { status: 200 });
      }
      return new Response(searchHtml, { status: 200 });
    });

    const res = await kitalulusAdapter.fetchJobs({
      limit: 5,
      requestDelayMs: 0,
      fetchImpl: fetchMock,
      dnsLookup: PUBLIC_DNS,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      sourcePortal: "kitalulus",
      externalId: "software-engineer-intern-l8zy",
      sourceUrl: "https://www.kitalulus.com/lowongan/detail/software-engineer-intern-l8zy",
      title: "Software Engineer Intern",
      companyName: "PT Kita Teknologi",
      companyLogoUrl: null,
      locationRaw: "Jakarta Selatan, DKI Jakarta, Indonesia",
      workModeHint: "remote",
      employmentTypeHint: "INTERN",
      salaryMin: 3_500_000,
      salaryMax: 5_000_000,
      salaryCurrency: "IDR",
    });
  });

  it("jobstreetAdapter registers in ADAPTERS, filters blue-collar/foreign listings, and normalizes metadata", async () => {
    expect(ADAPTERS.jobstreet).toBe(jobstreetAdapter);

    const adapter = createJobstreetAdapter({
      runHarvester: async () =>
        JSON.stringify({
          status: "success",
          warnings: [],
          errorSummary: null,
          jobs: [
            {
              externalId: "96412749",
              sourceUrl: "https://id.jobstreet.com/id/job/96412749?ref=search",
              title: "Software Engineer",
              companyName: "Macquarie Group",
              companyLogoUrl: "https://image.seekcdn.com/logo.png",
              locationRaw: "Jakarta Selatan, Jakarta Raya",
              salaryText: "Rp 12.000.000 - Rp 18.000.000 per month",
              workTypeText: "Full time",
              workModeHint: "Hibrida",
              categoryHint: "Teknologi Informasi & Komunikasi / Teknik - Perangkat Lunak",
              descriptionRaw:
                "Build resilient backend systems using TypeScript, Node.js, PostgreSQL, and Docker for enterprise teams.",
              postedAt: "2026-12-10T21:17:28.000Z",
              isFeatured: true,
            },
            {
              externalId: "99900011",
              sourceUrl: "https://id.jobstreet.com/id/job/99900011",
              title: "Driver Operasional Gudang",
              companyName: "PT Logistik Cepat",
              locationRaw: "Jakarta Barat",
              descriptionRaw: "Mengantar paket wilayah Jabodetabek dengan SIM B1.",
            },
            {
              externalId: "99900022",
              sourceUrl: "https://id.jobstreet.com/id/job/99900022",
              title: "Backend Engineer",
              companyName: "Singapore Tech Pte Ltd",
              locationRaw: "Singapore",
              descriptionRaw: "Relocate to Singapore for full-time engineering role.",
            },
          ],
        }),
    });

    const res = await adapter.fetchJobs({
      limit: 10,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("success");
    expect(res.jobs).toHaveLength(1);
    expect(res.jobs[0]).toMatchObject({
      sourcePortal: "jobstreet",
      externalId: "96412749",
      sourceUrl: "https://id.jobstreet.com/id/job/96412749",
      title: "Software Engineer",
      companyName: "Macquarie Group",
      workModeHint: "hybrid",
      employmentTypeHint: "full_time",
      salaryText: "Rp 12.000.000 - Rp 18.000.000 per month",
      isFeatured: true,
    });
  });

  it("jobstreetAdapter surfaces Playwright challenge failures gracefully", async () => {
    const adapter = createJobstreetAdapter({
      runHarvester: async () =>
        JSON.stringify({
          status: "failed",
          warnings: ["Anti-bot/CAPTCHA challenge detected"],
          errorSummary: "Anti-bot/CAPTCHA challenge detected",
          jobs: [],
        }),
    });

    const res = await adapter.fetchJobs({
      limit: 5,
      logger: NOOP_LOGGER,
    });

    expect(res.status).toBe("failed");
    expect(res.jobs).toEqual([]);
    expect(res.errorSummary).toContain("challenge");
  });
});
