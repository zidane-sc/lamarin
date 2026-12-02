"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface JobsErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function JobsCatalogError({ error, reset }: JobsErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="jobs-catalog"
      title="Katalog Lowongan Sedang Bermasalah"
      description="Sistem mengalami gangguan sementara saat memuat daftar lowongan. Coba muat ulang halaman ini atau buka kembali katalog tanpa filter."
    />
  );
}
