"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface CvErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function CvError({ error, reset }: CvErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="cv-review"
      title="Studio AI CV Review Sedang Bermasalah"
      description="Terjadi kendala sementara saat memuat profil CV dan hasil review AI. Coba muat ulang halaman ini atau jelajahi lowongan yang tersedia."
    />
  );
}
