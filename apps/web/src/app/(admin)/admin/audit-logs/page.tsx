import {
  ADMIN_AUDIT_ACTIONS,
  ADMIN_AUDIT_TARGET_TYPES,
  type AdminAuditAction,
  type AdminAuditTargetType,
  listAdminAuditLogs,
} from "@lamarin/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  type AdminAuditLogsInitialData,
  AdminAuditLogsWorkspace,
} from "@/components/admin/AdminAuditLogsWorkspace";
import { serializeAdminAuditLogItem } from "@/lib/admin/types";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Audit Log Admin — LamarIn",
  description:
    "Jejak riwayat tindakan administrator LamarIn untuk transparansi dan keamanan operasional.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminAuditLogsPage(props: {
  searchParams?: Promise<{ q?: string; action?: string; targetType?: string }>;
}) {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/admin/audit-logs");
  }

  if (!session.isVerified) {
    redirect("/verify-email");
  }

  if (session.role !== "admin") {
    redirect("/");
  }

  const resolvedParams = props.searchParams ? await props.searchParams : undefined;
  const initialQ = resolvedParams?.q?.trim().slice(0, 120) ?? "";
  const rawAction = resolvedParams?.action?.trim() ?? "all";
  const initialAction: "all" | AdminAuditAction = (
    ADMIN_AUDIT_ACTIONS as readonly string[]
  ).includes(rawAction)
    ? (rawAction as AdminAuditAction)
    : "all";
  const rawTargetType = resolvedParams?.targetType?.trim() ?? "all";
  const initialTargetType: "all" | AdminAuditTargetType = (
    ADMIN_AUDIT_TARGET_TYPES as readonly string[]
  ).includes(rawTargetType)
    ? (rawTargetType as AdminAuditTargetType)
    : "all";

  let initialData: AdminAuditLogsInitialData = {
    items: [],
    nextCursor: null,
    hasNextPage: false,
    tableMissing: false,
  };
  let initialLoadError = false;

  try {
    const page = await listAdminAuditLogs({
      limit: 30,
      q: initialQ || null,
      action: initialAction,
      targetType: initialTargetType,
    });
    initialData = {
      items: page.items.map(serializeAdminAuditLogItem),
      nextCursor: page.nextCursor,
      hasNextPage: page.hasNextPage,
      tableMissing: Boolean(page.tableMissing),
    };
  } catch {
    initialLoadError = true;
  }

  return (
    <AdminAuditLogsWorkspace
      initialData={initialData}
      initialNowMs={Date.now()}
      initialFilters={{
        q: initialQ,
        action: initialAction,
        targetType: initialTargetType,
      }}
      initialLoadError={initialLoadError}
    />
  );
}
