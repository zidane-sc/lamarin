import Link from "next/link";
import { BrandMark, BrandWordmark } from "./BrandLogo";

const FOOTER_LINKS = [
  { label: "Cara Kerja AI", href: "/cara-kerja" },
  { label: "Untuk Perusahaan & Kampus", href: "/partner" },
  { label: "Tim Pembuat", href: "/tim" },
  { label: "Beri Masukan", href: "/feedback" },
] as const;

export function Footer() {
  return (
    <footer className="border-t border-[#E5E7EB] bg-[#FFFFFF]">
      <div className="mx-auto flex w-full max-w-[1640px] flex-col items-start justify-between gap-3 px-4 py-5 sm:flex-row sm:items-center sm:gap-4 sm:px-5 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/"
            prefetch={false}
            aria-label="LamarIn Beranda"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            <BrandMark size={24} decorative />
            <BrandWordmark size="xs" />
          </Link>
          <span aria-hidden="true" className="text-xs text-[#CBD5E1]">
            ·
          </span>
          <p className="min-w-0 text-xs leading-relaxed text-[#5B6779]">
            Agregator Loker Gratis &amp; Asisten Karier AI untuk Pencari Kerja Indonesia
          </p>
        </div>

        <nav
          aria-label="Navigasi kaki halaman"
          className="flex flex-wrap items-center gap-x-5 gap-y-1"
        >
          {FOOTER_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              prefetch={false}
              className="inline-flex min-h-[44px] items-center text-xs font-medium text-[#334155] transition-colors hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
