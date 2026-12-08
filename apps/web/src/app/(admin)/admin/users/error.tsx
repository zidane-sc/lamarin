"use client";

import { RouteErrorCard } from "@/components/ui/RouteErrorCard";

export interface AdminUsersErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AdminUsersError({ error, reset }: AdminUsersErrorProps) {
  return (
    <RouteErrorCard
      error={error}
      reset={reset}
      contextLabel="admin-users"
      title="Direktori Pengguna Admin Belum Dapat Dimuat"
      description="Terjadi gangguan sementara saat mengambil daftar pengguna. Silakan coba muat ulang halaman."
    />
  );
}
