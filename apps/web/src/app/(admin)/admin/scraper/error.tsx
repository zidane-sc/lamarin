"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminScraperErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminScraperError({ error, reset }: AdminScraperErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-scraper"
      title="Dasbor Admin Belum Dapat Dimuat"
      description="Terjadi kendala sementara saat memuat data sinkronisasi dan kurasi lowongan. Silakan coba muat ulang halaman."
    />
  );
}
