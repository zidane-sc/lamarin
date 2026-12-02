"use client";

import { AlertTriangle, ArrowLeft, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";

export interface RouteErrorCardProps {
  error: Error & { digest?: string };
  reset: () => void;
  contextLabel: string;
  title: string;
  description: string;
}

export function RouteErrorCard({
  error,
  reset,
  contextLabel,
  title,
  description,
}: RouteErrorCardProps) {
  useEffect(() => {
    console.error("[LamarInRouteError]", contextLabel, error.digest ?? error.message);
  }, [contextLabel, error]);

  return (
    <section className="mx-auto flex min-h-[calc(100vh-200px)] max-w-[600px] items-center justify-center px-4 py-12">
      <div className="w-full rounded-2xl border border-[#E5E7EB] bg-white p-8 text-center shadow-card">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>

        <h1 className="mt-5 text-xl font-bold tracking-tight text-[#111827]">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">{description}</p>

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
            href="/jobs"
            onClick={() => reset()}
            className={buttonVariants({
              variant: "secondary",
              size: "lg",
              className: "min-h-[44px] w-full sm:w-auto",
            })}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Lowongan</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
