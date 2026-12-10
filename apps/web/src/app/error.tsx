"use client";

import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { reportClientBoundaryError } from "@/lib/monitoring/client-report";

export interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error("[LamarInErrorBoundary]", error.digest ?? error.message);
    reportClientBoundaryError("route", error);
  }, [error]);

  return (
    <section className="mx-auto flex min-h-[calc(100vh-200px)] max-w-[600px] items-center justify-center px-4 py-12">
      <div className="w-full rounded-2xl border border-[#E5E7EB] bg-white p-8 text-center shadow-card">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]">
          <AlertTriangle className="h-6 w-6" />
        </div>

        <h1 className="mt-5 text-xl font-bold tracking-tight text-[#111827]">
          Terjadi Kendala Saat Memuat Halaman
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
          Sistem mengalami gangguan sementara ketika memproses permintaanmu. Kamu dapat mencoba
          memuat ulang halaman ini atau kembali ke beranda.
        </p>

        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button
            variant="primary"
            size="lg"
            onClick={reset}
            className="min-h-[44px] w-full sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Coba Lagi</span>
          </Button>
          <Link
            href="/"
            className={buttonVariants({
              variant: "secondary",
              size: "lg",
              className: "min-h-[44px] w-full sm:w-auto",
            })}
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Beranda</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
