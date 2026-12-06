"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface ProfileErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ProfileError({ error, reset }: ProfileErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="profile"
      title="Halaman Profil Sedang Bermasalah"
      description="Terjadi kendala sementara saat memuat pengaturan akun dan preferensi lowonganmu. Silakan muat ulang halaman ini."
    />
  );
}
