import { DEFAULT_ADMIN_JOBS_LIMIT, listAdminJobsFull } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  type AdminJobsFilterState,
  type AdminJobsInitialData,
  AdminJobsWorkspace,
} from "@/components/admin/AdminJobsWorkspace";
import {
  ADMIN_JOB_PORTAL_VALUES,
  ADMIN_JOB_STATUS_FILTER_VALUES,
  type SerializedAdminJobManageItem,
  serializeAdminJobManageItem,
} from "@/lib/admin/types";
import { getAuthSessionContext } from "@/lib/auth";
import {
  CATEGORY_CLUSTERS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  WORK_MODES,
} from "@/lib/catalog/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kelola Lowongan Admin — LamarIn",
  description:
    "Panel manajemen lowongan lengkap LamarIn: tambah lowongan manual/partner, edit detail, aksi massal, dan sinkronisasi vektor AI.",
  robots: {
    index: false,
    follow: false,
  },
};

const jobsSearchParamsSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  portal: z.enum(ADMIN_JOB_PORTAL_VALUES).catch("all"),
  cluster: z.enum(["all", ...CATEGORY_CLUSTERS]).catch("all"),
  workMode: z.enum(["all", ...WORK_MODES]).catch("all"),
  employmentType: z.enum(["all", ...EMPLOYMENT_TYPES]).catch("all"),
  experienceLevel: z.enum(["all", ...EXPERIENCE_LEVELS]).catch("all"),
  status: z.enum(ADMIN_JOB_STATUS_FILTER_VALUES).catch("all"),
  isFeatured: z.enum(["all", "true", "false"]).catch("all"),
  vectorStatus: z.enum(["all", "ready", "missing"]).catch("all"),
  sort: z
    .enum(["last_seen_desc", "created_desc", "title_asc", "company_asc"])
    .catch("last_seen_desc"),
  page: z.coerce.number().int().min(1).max(500).catch(1),
});

export default async function AdminJobsPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/jobs");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  const rawParams = props.searchParams ? await props.searchParams : {};
  const pickStr = (key: string): string | undefined => {
    const val = rawParams[key];
    return typeof val === "string" ? val : Array.isArray(val) ? val[0] : undefined;
  };

  const parsedFilters = jobsSearchParamsSchema.parse({
    q: pickStr("q"),
    portal: pickStr("portal"),
    cluster: pickStr("cluster"),
    workMode: pickStr("workMode"),
    employmentType: pickStr("employmentType"),
    experienceLevel: pickStr("experienceLevel"),
    status: pickStr("status"),
    isFeatured: pickStr("isFeatured"),
    vectorStatus: pickStr("vectorStatus"),
    sort: pickStr("sort"),
    page: pickStr("page"),
  });

  const normalizedStatus = parsedFilters.status === "expired" ? "archived" : parsedFilters.status;

  const initialFilters: AdminJobsFilterState = {
    q: parsedFilters.q,
    portal: parsedFilters.portal,
    cluster: parsedFilters.cluster,
    workMode: parsedFilters.workMode,
    employmentType: parsedFilters.employmentType,
    experienceLevel: parsedFilters.experienceLevel,
    status: normalizedStatus,
    isFeatured: parsedFilters.isFeatured,
    vectorStatus: parsedFilters.vectorStatus,
    sort: parsedFilters.sort,
    page: parsedFilters.page,
  };

  let initialLoadError = false;
  let initialData: AdminJobsInitialData = {
    summary: {
      totalJobs: 0,
      activeJobs: 0,
      archivedJobs: 0,
      featuredJobs: 0,
      vectorReadyJobs: 0,
      manualJobs: 0,
    },
    items: [] as SerializedAdminJobManageItem[],
    totalCount: 0,
    page: parsedFilters.page,
    pageSize: DEFAULT_ADMIN_JOBS_LIMIT,
    totalPages: 1,
  };

  try {
    const result = await listAdminJobsFull({
      q: parsedFilters.q || undefined,
      portal: parsedFilters.portal,
      cluster: parsedFilters.cluster,
      workMode: parsedFilters.workMode,
      employmentType: parsedFilters.employmentType,
      experienceLevel: parsedFilters.experienceLevel,
      status: normalizedStatus,
      isFeatured:
        parsedFilters.isFeatured === "true"
          ? true
          : parsedFilters.isFeatured === "false"
            ? false
            : null,
      vectorStatus: parsedFilters.vectorStatus,
      sort: parsedFilters.sort,
      page: parsedFilters.page,
      limit: DEFAULT_ADMIN_JOBS_LIMIT,
    });
    initialData = {
      summary: result.summary,
      items: result.items.map(serializeAdminJobManageItem),
      totalCount: result.totalCount,
      page: result.page,
      pageSize: result.pageSize,
      totalPages: result.totalPages,
    };
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminJobsWorkspace
      initialData={initialData}
      initialFilters={initialFilters}
      initialNowMs={Date.now()}
      initialLoadError={initialLoadError}
    />
  );
}
