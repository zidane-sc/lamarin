import { getActiveCvRefForUser, getJobDetailById, type JobDetailDto } from "@lamarin/db";
import { ArrowRight, CheckCircle2, FileText, Sparkles } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { getAuthSessionContext } from "@/lib/auth";
import { getPortalDisplayLabel } from "@/lib/catalog/format";

export interface JobCopilotSidebarProps {
  job: JobDetailDto;
}

export async function JobCopilotSidebar({ job }: JobCopilotSidebarProps) {
  const portalLabel = getPortalDisplayLabel(job.sourcePortal);
  const session = await getAuthSessionContext().catch(() => null);
  const activeCvRef = session?.isVerified
    ? await getActiveCvRefForUser(session.userId).catch(() => null)
    : null;

  const userDetail = session?.isVerified
    ? await getJobDetailById(job.id, {
        userId: session.userId,
        activeCvId: activeCvRef?.id ?? null,
        isCvShareUnlocked: Boolean(activeCvRef?.shareUnlockedAt),
      }).catch(() => null)
    : null;

  const matchReview = userDetail?.userContext?.matchReview ?? null;
  const savedApplication = userDetail?.userContext?.savedApplication ?? null;
  const latestCoverLetter = userDetail?.userContext?.latestCoverLetter ?? null;
  const deepAdvice = matchReview?.deepAdviceJson ?? null;
  const whyFitItems = (deepAdvice?.why_fit ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const biggestGapText = deepAdvice?.biggest_gap?.trim() ?? "";
  const hasDeepAdviceSummary = whyFitItems.length > 0 || biggestGapText.length > 0;

  const coverLetterHref = !session
    ? `/login?next=/jobs/${job.id}`
    : !session.isVerified
      ? "/verify-email"
      : "/cv";

  return (
    <div className="space-y-4">
      {matchReview ? (
        <div className="bg-midnight-petrol rounded-[14px] border border-[#134E4A] p-6 text-white shadow-proof">
          <div className="flex items-start justify-between gap-3 border-b border-white/15 pb-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2DD4BF]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Skor Kecocokan CV
              </span>
              <h2 className="mt-2 text-base font-bold text-white">Evaluasi Profil × Lowongan</h2>
            </div>

            <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-right">
              <span className="tnum-strict text-2xl font-extrabold text-[#2DD4BF]">
                {Math.round(matchReview.overallScore)}%
              </span>
              <p className="text-[11px] font-semibold text-[#4ADE80]">Kecocokan</p>
            </div>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <div>
              <div className="mb-1 flex justify-between text-white/85">
                <span>Relevansi Pengalaman</span>
                <span className="tnum-strict font-bold">
                  {Math.round(matchReview.vectorScore)}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#2DD4BF]"
                  style={{
                    width: `${Math.max(0, Math.min(100, Math.round(matchReview.vectorScore)))}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-white/85">
                <span>Kecocokan Skill</span>
                <span className="tnum-strict font-bold">{Math.round(matchReview.skillScore)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#4ADE80]"
                  style={{
                    width: `${Math.max(0, Math.min(100, Math.round(matchReview.skillScore)))}%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-white/85">
                <span>Kesesuaian Lokasi &amp; Sistem</span>
                <span className="tnum-strict font-bold">{Math.round(matchReview.fitScore)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-[#FBBF24]"
                  style={{
                    width: `${Math.max(0, Math.min(100, Math.round(matchReview.fitScore)))}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {matchReview.matchedSkills.length > 0 || matchReview.missingSkills.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-black/20 p-3">
              {matchReview.matchedSkills.slice(0, 3).map((skill) => (
                <span
                  key={`matched-${skill}`}
                  className="rounded-full border border-[#86EFAC]/40 bg-[#DCFCE7]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#4ADE80]"
                >
                  ✓ {skill}
                </span>
              ))}
              {matchReview.missingSkills.slice(0, 2).map((skill) => {
                const clean = skill.trim();
                const label = /^perlu\s*:/i.test(clean) ? clean : `Perlu: ${clean}`;
                return (
                  <span
                    key={`missing-${skill}`}
                    className="rounded-full border border-[#FDE68A]/40 bg-[#FFFBEB]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#FBBF24]"
                  >
                    {label}
                  </span>
                );
              })}
            </div>
          ) : null}

          <Link
            href="/cv"
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#115E59]"
          >
            <span>Kelola CV &amp; Analisis</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <div className="bg-midnight-petrol rounded-[14px] border border-[#134E4A] p-6 text-white shadow-proof">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2DD4BF]">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            AI Match Copilot
          </span>

          <h2 className="mt-3 text-lg font-bold leading-snug text-white">
            Cek Kecocokan CV × Lowongan Ini
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-white/80">
            Ketahui seberapa siap CV kamu untuk peran{" "}
            <span className="font-semibold text-white">{job.title}</span> sebelum melamar ke{" "}
            {portalLabel}.
          </p>

          <ul className="mt-4 space-y-2.5 text-xs text-white/90">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
              <span>
                <strong className="font-semibold text-white">Profil &amp; Pengalaman:</strong>{" "}
                Perbandingan relevansi peran &amp; proyek kamu.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
              <span>
                <strong className="font-semibold text-white">Kecocokan Skill:</strong> Deteksi skill
                yang sudah terpenuhi dan celah skill kunci.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />
              <span>
                <strong className="font-semibold text-white">Lokasi &amp; Sistem Kerja:</strong>{" "}
                Penyelarasan preferensi remote/on-site dan tingkat pengalaman.
              </span>
            </li>
          </ul>

          <Link
            href="/cv"
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-sm font-bold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
          >
            <span>Cek Kecocokan dengan CV-mu →</span>
          </Link>
        </div>
      )}

      {/* Saran Taktis AI Teaser / Cached Summary Card */}
      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Chip variant="teal">Saran Taktis AI</Chip>
          {deepAdvice ? (
            <Chip variant="match">Tersimpan · Cache AI</Chip>
          ) : (
            <Chip variant="neutral">{matchReview ? "Siap Dianalisis" : "Khusus Pemilik CV"}</Chip>
          )}
        </div>

        <h2 className="mt-3 text-base font-bold text-[#111827]">
          {hasDeepAdviceSummary
            ? "Ringkasan Strategi Melamar"
            : "Strategi Melamar & Pertanyaan Wawancara"}
        </h2>

        {hasDeepAdviceSummary ? (
          <div className="mt-2 space-y-2.5 text-xs leading-relaxed text-[#334155]">
            {whyFitItems.length > 0 ? (
              <ul className="space-y-1.5">
                {whyFitItems.slice(0, 2).map((reason) => (
                  <li key={reason} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0F766E]"
                    />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {biggestGapText ? (
              <p className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11.5px] font-medium text-[#B45309]">
                Celah prioritas: {biggestGapText}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="mt-1.5 text-xs leading-relaxed text-[#5B6779]">
            Dapatkan poin CV yang paling relevan untuk ditonjolkan, celah skill prioritas, dan
            prediksi pertanyaan wawancara untuk peran {job.title}.
          </p>
        )}

        {!matchReview ? (
          <Link
            href="/cv"
            className={buttonVariants({
              variant: "soft",
              size: "sm",
              className: "mt-4 min-h-[44px] w-full sm:min-h-[38px]",
            })}
          >
            <span>Cek Kecocokan dengan CV-mu →</span>
          </Link>
        ) : null}
      </div>

      {/* Instant Cover Letter Preview Card */}
      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-base font-bold text-[#111827]">Draf Surat Lamaran</h2>
          </div>
          <Chip variant="teal">Template Pintar · Instan</Chip>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[#5B6779]">
          Susun surat lamaran yang selaras dengan posisi{" "}
          <span className="font-semibold text-[#334155]">{job.title}</span> di{" "}
          <span className="font-semibold text-[#334155]">{job.companyName}</span> dalam Bahasa
          Indonesia atau Inggris.
        </p>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <Chip variant={latestCoverLetter ? "match" : "neutral"}>
            {latestCoverLetter
              ? "Draf tersimpan untuk lowongan ini"
              : !session
                ? "Tersedia setelah masuk & verifikasi email"
                : !session.isVerified
                  ? "Verifikasi email diperlukan"
                  : "Siap disusun setelah CV aktif"}
          </Chip>
          {savedApplication ? <Chip variant="teal">Tersimpan di Tracker</Chip> : null}
        </div>

        <Link
          href={coverLetterHref}
          className={buttonVariants({
            variant: "secondary",
            size: "md",
            className: "mt-4 min-h-[44px] w-full",
          })}
        >
          <span>
            {!session
              ? "Masuk untuk Buka Draf"
              : !session.isVerified
                ? "Verifikasi Email"
                : "Buka Halaman CV"}
          </span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
