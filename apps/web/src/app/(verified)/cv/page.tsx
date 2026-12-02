import { CircleCheck, FileText, ShieldCheck, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { getAuthSessionContext } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI CV Review | LamarIn",
  description:
    "Ruang kerja terverifikasi untuk menganalisis CV PDF dan mencocokkannya dengan lowongan kerja relevan.",
};

export default async function VerifiedCvPage() {
  const session = await getAuthSessionContext();

  if (!session) {
    redirect("/login?next=/cv");
  }

  if (!session.isVerified) {
    redirect(`/verify-email?email=${encodeURIComponent(session.email)}`);
  }

  const displayName = session.fullName?.trim() || session.email;

  return (
    <section className="min-h-[calc(100vh-144px)] bg-[#F5F7FA] px-4 py-10 sm:px-6 lg:px-[52px]">
      <div className="mx-auto w-full max-w-[940px] space-y-6">
        <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Chip variant="match">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Terverifikasi</span>
            </Chip>
            <span className="text-xs font-medium text-[#5B6779]">Masuk sebagai {displayName}</span>
          </div>

          <h1 className="mt-4 text-[26px] font-bold leading-[1.2] tracking-[-0.02em] text-[#111827] sm:text-[30px]">
            Studio AI CV Review Siap Digunakan
          </h1>
          <p className="mt-2.5 max-w-[660px] text-sm leading-relaxed text-[#334155] sm:text-[15px]">
            Email akunmu sudah aktif dan terkonfirmasi. Ruang kerja ini disiapkan khusus untuk
            analisis CV berformat PDF agar kamu bisa melihat skor kesiapan per bagian serta peluang
            lowongan yang paling cocok.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#5B6779]">
                <CircleCheck className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
                <span>Status Email</span>
              </div>
              <p className="mt-1.5 text-sm font-semibold text-[#15803D]">Terverifikasi</p>
              <p className="mt-0.5 truncate text-xs text-[#334155]">{session.email}</p>
            </div>

            <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#5B6779]">
                <FileText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <span>Format Unggahan</span>
              </div>
              <p className="mt-1.5 text-sm font-semibold text-[#111827]">Khusus Dokumen PDF</p>
              <p className="mt-0.5 text-xs text-[#334155]">CV teks maupun PDF hasil ekspor Canva</p>
            </div>

            <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#5B6779]">
                <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <span>Akses Fitur AI</span>
              </div>
              <p className="mt-1.5 text-sm font-semibold text-[#111827]">Aktif Penuh</p>
              <p className="mt-0.5 text-xs text-[#334155]">Siap dihubungkan ke panel analisis CV</p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 rounded-[10px] border border-[#99F6E4] bg-[#F0FDFA] p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-[#134E4A]">
              Panel unggah PDF dan skor CV sedang disiapkan untuk tahap berikutnya. Sambil menunggu,
              kamu dapat menelusuri katalog lowongan terbaru.
            </p>
            <Link
              href="/"
              className={buttonVariants({
                variant: "primary",
                size: "lg",
                className: "min-h-[44px] shrink-0 rounded-[9px]",
              })}
            >
              Jelajahi Lowongan →
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
