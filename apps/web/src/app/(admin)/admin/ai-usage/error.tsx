"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminAiUsageErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminAiUsageError({ error, reset }: AdminAiUsageErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-ai-usage"
      title="Monitoring AI Belum Dapat Dimuat"
      description="Terjadi kendala sementara saat memuat ringkasan pemakaian AI dan kesehatan pool kunci Gemini. Silakan coba muat ulang halaman."
    />
  );
}
