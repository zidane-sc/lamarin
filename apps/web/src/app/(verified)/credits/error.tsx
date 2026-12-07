"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/Button";

export default function VerifiedCreditsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col items-center justify-center px-4 text-center">
      <h1 className="text-xl font-bold text-[#111827]">Gagal memuat halaman Dompet Kredit</h1>
      <p className="mt-2 text-sm text-[#5B6779]">
        Terjadi kendala saat mengambil saldo kredit, misi, atau riwayat transaksi kamu.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" variant="primary" size="md" onClick={reset} className="min-h-[44px]">
          Coba Lagi
        </Button>
        <Link
          href="/jobs"
          className={buttonVariants({
            variant: "secondary",
            size: "md",
            className: "min-h-[44px]",
          })}
        >
          Jelajahi Katalog Gratis
        </Link>
      </div>
    </div>
  );
}
