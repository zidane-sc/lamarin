"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface ShareCvErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ShareCvError({ error, reset }: ShareCvErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="cv-share"
      title="Studio Kartu Skor CV Sedang Bermasalah"
      description="Gagal memuat data kartu skor CV milikmu. Coba muat ulang halaman ini atau kembali ke studio AI CV Review."
    />
  );
}
