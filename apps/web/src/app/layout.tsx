import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Footer } from "@/components/ui/Footer";
import { Masthead } from "@/components/ui/Masthead";
import { getAuthSessionContext } from "@/lib/auth";
import "./globals.css";

const schibstedGrotesk = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-schibsted-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LamarIn — Agregator Lowongan & AI CV Review Mahasiswa Indonesia",
  description:
    "Jelajahi lowongan magang dan kerja pemula terkurasi dari berbagai portal karir Indonesia, lengkap dengan evaluasi CV berbasis AI dan pelacak lamaran pribadi.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  await connection();
  const session = await getAuthSessionContext().catch(() => null);

  return (
    <html lang="id" className={schibstedGrotesk.variable}>
      <body className="bg-[#F5F7FA] text-[#111827] font-sans antialiased overflow-x-hidden">
        <Masthead session={session} />
        <main className="min-h-[calc(100vh-64px)]">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
