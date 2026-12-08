"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminOverviewErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminOverviewError({ error, reset }: AdminOverviewErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-overview"
      title="Dashboard Analitik Admin Belum Dapat Dimuat"
      description="Terjadi gangguan sementara saat memuat ringkasan analitik dan metrik operasional. Silakan coba muat ulang."
    />
  );
}
