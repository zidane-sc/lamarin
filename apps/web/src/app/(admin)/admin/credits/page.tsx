import { type ListAdminMissionSubmissionsResult, listAdminMissionSubmissions } from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  type AdminCreditsTab,
  AdminCreditsWorkspace,
} from "@/components/admin/AdminCreditsWorkspace";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Misi, Order & Kredit — LamarIn",
  description:
    "Panel administrasi LamarIn untuk memverifikasi bukti misi, memantau seluruh order Midtrans, ledger mutasi kredit, dan referral.",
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

const VALID_TABS: Record<AdminCreditsTab, true> = {
  missions: true,
  orders: true,
  transactions: true,
  referrals: true,
};

export default async function AdminCreditsPage(props: {
  searchParams?: Promise<{ tab?: string }>;
}) {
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

  const resolvedParams = props.searchParams ? await props.searchParams : undefined;
  const rawTab = resolvedParams?.tab?.trim() ?? "";
  const initialTab: AdminCreditsTab = Object.hasOwn(VALID_TABS, rawTab)
    ? (rawTab as AdminCreditsTab)
    : "missions";

  let initialData: ListAdminMissionSubmissionsResult = EMPTY_ADMIN_DATA;
  let initialLoadError = false;

  try {
    initialData = await listAdminMissionSubmissions({ status: "pending", limit: 50 });
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminCreditsWorkspace
      initialData={initialData}
      initialTab={initialTab}
      initialLoadError={initialLoadError}
    />
  );
}
