"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminJobsErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminJobsError({ error, reset }: AdminJobsErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-jobs"
      title="Panel Kelola Lowongan Belum Dapat Dimuat"
      description="Terjadi gangguan sementara saat mengambil data katalog lowongan admin. Silakan muat ulang halaman."
    />
  );
}
