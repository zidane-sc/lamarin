"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminAuditLogsErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminAuditLogsError({ error, reset }: AdminAuditLogsErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-audit-logs"
      title="Audit Log Admin Belum Dapat Dimuat"
      description="Terjadi gangguan sementara saat memuat jejak audit tindakan admin. Silakan coba muat ulang."
    />
  );
}
