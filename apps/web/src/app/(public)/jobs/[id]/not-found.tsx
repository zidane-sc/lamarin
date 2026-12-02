import { ArrowLeft, Briefcase, SearchX } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";

export default function JobDetailNotFound() {
  return (
    <section className="mx-auto flex min-h-[calc(100vh-200px)] max-w-[600px] items-center justify-center px-4 py-12">
      <div className="w-full rounded-2xl border border-[#E5E7EB] bg-white p-8 text-center shadow-card">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="mt-4 flex justify-center">
          <Chip variant="neutral">Lowongan Tidak Tersedia</Chip>
        </div>

        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827]">
          Lowongan Tidak Ditemukan atau Sudah Ditutup
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5B6779]">
          Tautan lowongan yang kamu buka mungkin salah, sudah kedaluwarsa, atau baru saja diarsipkan
          oleh portal asalnya.
        </p>

        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/jobs"
            className={buttonVariants({
              variant: "primary",
              size: "lg",
              className: "min-h-[44px] w-full sm:w-auto",
            })}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Jelajahi Lowongan Lain</span>
          </Link>
          <Link
            href="/"
            className={buttonVariants({
              variant: "secondary",
              size: "lg",
              className: "min-h-[44px] w-full sm:w-auto",
            })}
          >
            <Briefcase className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Beranda</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
