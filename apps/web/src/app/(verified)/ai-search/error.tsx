"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AiSearchErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AiSearchError({ error, reset }: AiSearchErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="ai-search"
      title="Pencarian Pintar AI Sedang Bermasalah"
      description="Sistem mengalami gangguan sementara saat memuat ruang pencarian pintar. Coba muat ulang halaman ini atau jelajahi katalog lowongan reguler."
    />
  );
}
