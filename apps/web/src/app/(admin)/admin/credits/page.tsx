import { type ListAdminMissionSubmissionsResult, listAdminMissionSubmissions } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminCreditsWorkspace } from "@/components/admin/AdminCreditsWorkspace";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Misi & Kredit — LamarIn",
  description:
    "Panel administrasi LamarIn untuk memverifikasi screenshot bukti misi YouTube dan memantau transaksi top-up kredit Midtrans.",
  robots: {
    index: false,
    follow: false,
  },
};

const EMPTY_ADMIN_DATA: ListAdminMissionSubmissionsResult = {
  summary: {
    pendingCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    totalOrdersPaidCount: 0,
    totalTopupRevenueIdr: 0,
    totalTopupCreditsIssued: 0,
  },
  items: [],
  recentOrders: [],
};

export default async function AdminCreditsPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/credits");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  let initialData: ListAdminMissionSubmissionsResult = EMPTY_ADMIN_DATA;
  let initialLoadError = false;

  try {
    initialData = await listAdminMissionSubmissions({ status: "pending", limit: 50 });
  } catch {
    initialLoadError = true;
  }

  return <AdminCreditsWorkspace initialData={initialData} initialLoadError={initialLoadError} />;
}
