import { ArrowRight, MessageSquarePlus, ShieldCheck, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FeedbackForm } from "@/components/info/FeedbackForm";
import { Chip } from "@/components/ui/Chip";
import { PORTAL_COUNT } from "@/lib/catalog/format";

export const metadata: Metadata = {
  title: "Beri Masukan — LamarIn",
  description:
    "Nilai kemudahan penggunaan, kejelasan tampilan, dan manfaat LamarIn bagi pencari kerja Indonesia melalui formulir masukan pengunjung.",
  alternates: { canonical: "/feedback" },
  openGraph: {
    title: "Beri Masukan — LamarIn",
    description: "Bantu tingkatkan pengalaman LamarIn melalui formulir masukan pengguna.",
    url: "/feedback",
  },
  twitter: {
    card: "summary_large_image",
    title: "Beri Masukan — LamarIn",
    description: "Bantu tingkatkan pengalaman LamarIn melalui formulir masukan pengguna.",
  },
};

const EVALUATION_HIGHLIGHTS = [
  {
    number: "01",
    title: "Kemudahan Penggunaan",
    detail: "Apakah alur mencari lowongan dan memeriksa CV terasa cepat dan intuitif?",
  },
  {
    number: "02",
    title: "Tampilan & Kejelasan Antarmuka",
    detail: "Apakah warna, tata letak, dan informasi skor mudah dibaca dalam sekali lihat?",
  },
  {
    number: "03",
    title: "Manfaat untuk Pencari Kerja",
    detail:
      "Seberapa besar dampak fitur ini membantu pelamar menyiapkan CV dan melamar pekerjaan yang tepat?",
  },
] as const;

export default function FeedbackPage() {
  return (
    <div className="bg-[#F5F7FA]">
      {/* Page Header */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-6 sm:px-5 sm:py-7 lg:px-6">
          <div className="max-w-2xl">
            <Chip variant="teal">Masukan &amp; Evaluasi</Chip>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              Bagikan Masukan untuk LamarIn
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5B6779] sm:text-base">
              Pendapatmu sebagai pencari kerja, profesional, mahasiswa, praktisi HR, dosen penguji,
              maupun pengunjung umum sangat membantu tim kami menyempurnakan pengalaman LamarIn.
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-[1640px] gap-8 px-4 py-6 sm:px-5 lg:grid-cols-12 lg:gap-10 lg:px-6">
        {/* Main Interactive Feedback Form */}
        <div className="min-w-0 lg:col-span-7">
          <FeedbackForm />
        </div>

        {/* Supporting Feedback Context Sidebar */}
        <aside className="min-w-0 space-y-5 lg:col-span-5">
          <div className="bg-midnight-petrol shadow-proof rounded-2xl border border-[#134E4A] p-6 text-white">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-2.5 py-1 text-xs font-semibold text-[#2DD4BF]">
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Fokus Penilaian
            </span>
            <h2 className="mt-3 text-lg font-bold text-white">Tiga Aspek yang Kami Tingkatkan</h2>
            <p className="mt-1 text-xs leading-relaxed text-white/75">
              Setiap penilaian membantu kami menyeimbangkan kualitas teknis dan manfaat nyata bagi
              pencari kerja di Indonesia.
            </p>

            <div className="mt-5 space-y-3">
              {EVALUATION_HIGHLIGHTS.map((item) => (
                <div
                  key={item.number}
                  className="rounded-xl border border-white/15 bg-white/10 p-3.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="tnum-strict text-xs font-bold text-[#2DD4BF]">
                      {item.number}
                    </span>
                    <h3 className="text-sm font-bold text-white">{item.title}</h3>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-white/80">{item.detail}</p>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-white/15 bg-black/20 px-3.5 py-3 text-xs leading-relaxed text-white/85">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
              <span>
                Bisa diisi langsung tanpa perlu masuk ke akun. Nama dan komentar bersifat opsional.
              </span>
            </div>
          </div>

          <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#111827]">
              <Sparkles className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>Jelajahi Halaman Informasi Lainnya</span>
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
              Ingin melihat bagaimana sistem bekerja sebelum memberi penilaian? Kunjungi halaman
              berikut:
            </p>

            <div className="mt-4 space-y-2">
              <Link
                href="/cara-kerja"
                className="flex min-h-[44px] items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#111827] transition-colors hover:border-[#0F766E]/40 hover:bg-[#F0FDFA] hover:text-[#0F766E]"
              >
                <span>Cara Kerja AI &amp; Formula 45 / 35 / 20</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/status"
                className="flex min-h-[44px] items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#111827] transition-colors hover:border-[#0F766E]/40 hover:bg-[#F0FDFA] hover:text-[#0F766E]"
              >
                <span>Status Kesehatan {PORTAL_COUNT} Portal Karier</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/partner"
                className="flex min-h-[44px] items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#111827] transition-colors hover:border-[#0F766E]/40 hover:bg-[#F0FDFA] hover:text-[#0F766E]"
              >
                <span>Kolaborasi Perusahaan &amp; Kampus</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link
                href="/tim"
                className="flex min-h-[44px] items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 text-xs font-semibold text-[#111827] transition-colors hover:border-[#0F766E]/40 hover:bg-[#F0FDFA] hover:text-[#0F766E]"
              >
                <span>Tim Pembuat &amp; Arsitektur LamarIn</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
