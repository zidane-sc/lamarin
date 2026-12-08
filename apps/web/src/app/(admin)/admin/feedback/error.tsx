"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminFeedbackErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminFeedbackError({ error, reset }: AdminFeedbackErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-feedback"
      title="Rekap Masukan Admin Belum Dapat Dimuat"
      description="Terjadi gangguan sementara saat memuat daftar masukan pameran. Silakan muat ulang halaman."
    />
  );
}
