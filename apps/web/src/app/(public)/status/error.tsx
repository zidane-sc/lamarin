"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface StatusErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function PortalStatusError({ error, reset }: StatusErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="portal-status"
      title="Status Portal Belum Dapat Dimuat"
      description="Informasi sinkronisasi portal sedang mengalami kendala sementara. Kamu dapat mencoba memuat ulang atau kembali menelusuri lowongan."
    />
  );
}
