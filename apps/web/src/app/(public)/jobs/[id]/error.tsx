"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface JobDetailErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function JobDetailError({ error, reset }: JobDetailErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="job-detail"
      title="Detail Lowongan Tidak Dapat Dimuat"
      description="Terjadi gangguan sementara saat mengambil rincian lowongan dan asisten karier. Silakan coba lagi atau jelajahi lowongan lainnya."
    />
  );
}
