"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/Button";

export default function AdminCreditsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col items-center justify-center px-4 text-center">
      <h1 className="text-xl font-bold text-[#111827]">Gagal memuat halaman Admin Kredit</h1>
      <p className="mt-2 text-sm text-[#5B6779]">
        Terjadi gangguan saat memuat antrean verifikasi misi dan transaksi kredit.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" size="md" onClick={reset} className="min-h-[44px]">
          Coba Lagi
        </Button>
        <Link
          href="/admin/scraper"
          className={buttonVariants({
            variant: "secondary",
            size: "md",
            className: "min-h-[44px]",
          })}
        >
          Kembali ke Admin Scraper
        </Link>
      </div>
    </div>
  );
}
