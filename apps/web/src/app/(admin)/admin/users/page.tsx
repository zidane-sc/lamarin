import { DEFAULT_ADMIN_USERS_LIMIT, listAdminUsers } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  type AdminUsersFilterState,
  type AdminUsersInitialData,
  AdminUsersWorkspace,
} from "@/components/admin/AdminUsersWorkspace";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kelola Pengguna Admin — LamarIn",
  description:
    "Direktori pengguna LamarIn untuk menginspeksi aktivitas, menyesuaikan saldo kredit, mengubah peran, dan moderasi sesi akun.",
  robots: {
    index: false,
    follow: false,
  },
};

const usersSearchParamsSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  verified: z.enum(["all", "verified", "unverified"]).catch("all"),
  role: z.enum(["all", "user", "admin"]).catch("all"),
  hasCv: z.enum(["all", "yes", "no"]).catch("all"),
  sort: z.enum(["newest", "credits_desc", "spent_desc", "apps_desc"]).catch("newest"),
  page: z.coerce.number().int().min(1).max(500).catch(1),
});

export default async function AdminUsersPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/users");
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

  const parsedFilters = usersSearchParamsSchema.parse({
    q: pickStr("q"),
    verified: pickStr("verified"),
    role: pickStr("role"),
    hasCv: pickStr("hasCv"),
    sort: pickStr("sort"),
    page: pickStr("page"),
  });

  const initialFilters: AdminUsersFilterState = {
    q: parsedFilters.q,
    verified: parsedFilters.verified,
    role: parsedFilters.role,
    hasCv: parsedFilters.hasCv,
    sort: parsedFilters.sort,
    page: parsedFilters.page,
  };

  let initialLoadError = false;
  let initialData: AdminUsersInitialData = {
    summary: {
      totalUsers: 0,
      verifiedUsers: 0,
      unverifiedUsers: 0,
      adminUsers: 0,
      usersWithCv: 0,
      totalCirculatingCredits: 0,
    },
    items: [],
    totalCount: 0,
    page: parsedFilters.page,
    pageSize: DEFAULT_ADMIN_USERS_LIMIT,
    totalPages: 1,
  };

  try {
    initialData = await listAdminUsers({
      q: parsedFilters.q || undefined,
      verified: parsedFilters.verified,
      role: parsedFilters.role,
      hasCv: parsedFilters.hasCv,
      sort: parsedFilters.sort,
      page: parsedFilters.page,
      limit: DEFAULT_ADMIN_USERS_LIMIT,
    });
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminUsersWorkspace
      initialData={initialData}
      initialFilters={initialFilters}
      currentAdminUserId={session.userId}
      initialNowMs={Date.now()}
      initialLoadError={initialLoadError}
    />
  );
}
