"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface TrackerErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function TrackerError({ error, reset }: TrackerErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="tracker"
      title="Pelacak Lamaran Sedang Bermasalah"
      description="Sistem mengalami gangguan sementara saat memuat daftar lamaran kerjamu. Coba muat ulang halaman ini atau jelajahi katalog lowongan reguler."
    />
  );
}
