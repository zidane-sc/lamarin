import { getJobDetailById, type JobDetailDto } from "@lamarin/db";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import Link from "next/link";
import { DeepAdviceClientCard } from "@/components/cv/DeepAdviceClientCard";
import { CoverLetterCard } from "@/components/tracker/CoverLetterCard";
import { SaveJobButton } from "@/components/tracker/SaveJobButton";
import { getAuthSessionContext } from "@/lib/auth";
import { getPortalDisplayLabel } from "@/lib/catalog/format";
import {
  getCachedActiveCvRefForUser,
  getCachedAiFeatureConfig,
  getCachedCreditBalanceForUser,
} from "@/lib/server/request-cache";

export interface JobCopilotSidebarProps {
  job: JobDetailDto;
}

export async function JobCopilotSidebar({ job }: JobCopilotSidebarProps) {
  const portalLabel = getPortalDisplayLabel(job.sourcePortal);
  const session = await getAuthSessionContext().catch(() => null);
  const [activeCvRef, initialCreditBalance, deepConfig] = session?.isVerified
    ? await Promise.all([
        getCachedActiveCvRefForUser(session.userId).catch(() => null),
        getCachedCreditBalanceForUser(session.userId).catch(() => null),
        getCachedAiFeatureConfig("deep_match"),
      ])
    : [null, null, null];

  const userDetail = session?.isVerified
    ? await getJobDetailById(job.id, {
        userId: session.userId,
        activeCvId: activeCvRef?.id ?? null,
        isCvShareUnlocked: true,
      }).catch(() => null)
    : null;

  const matchReview = userDetail?.userContext?.matchReview ?? null;
  const savedApplication = userDetail?.userContext?.savedApplication ?? null;
  const latestCoverLetter = userDetail?.userContext?.latestCoverLetter ?? null;
  const deepAdvice = matchReview?.deepAdviceJson ?? null;
  const authActionHref = !session
    ? `/login?next=/jobs/${job.id}`
    : !session.isVerified
      ? "/verify-email"
      : "/cv";

  if (!session?.isVerified) {
    return (
      <div className="bg-midnight-petrol rounded-[14px] border border-[#134E4A] p-6 text-white shadow-proof">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/30 bg-[#2DD4BF]/10 px-2.5 py-0.5 text-xs font-semibold text-[#2DD4BF]">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          AI Copilot &amp; Pelacak Lamaran
        </span>

        <h2 className="mt-3 text-lg font-bold leading-snug text-white">
          Siapkan Lamaran Lebih Tepat untuk Posisi Ini
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-white/80">
          Satu akun membuka pelacak lamaran &amp; draf surat gratis 100%, ditambah{" "}
          <strong className="font-semibold text-white">+20 kredit awal AI</strong> untuk{" "}
          <span className="font-semibold text-white">{job.title}</span> di {portalLabel}:
        </p>

        {/* Visual Sample Breakdown Preview */}
        <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3.5 text-xs">
          <div className="flex items-center justify-between text-white/85">
            <span>Contoh Formula Kecocokan</span>
            <span className="font-bold text-[#4ADE80]">
              <span className="tnum-strict">45</span> / <span className="tnum-strict">35</span> /{" "}
              <span className="tnum-strict">20</span>
            </span>
          </div>
          <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full bg-[#2DD4BF]" style={{ width: "45%" }} />
            <div className="h-full bg-[#4ADE80]" style={{ width: "35%" }} />
            <div className="h-full bg-[#FBBF24]" style={{ width: "20%" }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/75">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#2DD4BF]" />
              Semantik 45%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#4ADE80]" />
              Skill 35%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#FBBF24]" />
              Profil 20%
            </span>
          </div>
        </div>

        <ul className="mt-4 space-y-2 text-xs text-white/90">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2DD4BF]" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-white">Simpan ke Pelacak 1-Klik:</strong> Pantau
              progres &amp; catatan wawancara.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-white">Saran Taktis &amp; Draf Surat:</strong>{" "}
              Deteksi celah skill, pertanyaan wawancara, dan draf surat instan ID/EN.
            </span>
          </li>
        </ul>

        <Link
          href={authActionHref}
          prefetch={false}
          className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-sm font-bold text-[#042F2E] transition-colors hover:bg-[#5EEAD4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
        >
          <span>
            {!session ? "Daftar / Masuk (+20 Kredit) →" : "Verifikasi Email & Aktifkan →"}
          </span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1-Click Save to Tracker */}
      <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-4 shadow-card">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <p className="text-xs font-bold tracking-wide text-[#111827] uppercase">
            Pelacak Lamaran
          </p>
          <span className="text-[11px] font-medium text-[#5B6779]">
            {savedApplication ? "Tersimpan" : "1-Klik Simpan"}
          </span>
        </div>
        <SaveJobButton
          jobId={job.id}
          initialApplication={
            savedApplication ? { id: savedApplication.id, status: savedApplication.status } : null
          }
          canSave
          className="w-full sm:w-full"
        />
      </div>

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
                <span>Kecocokan Lokasi &amp; Level</span>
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
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-white/15 pt-4">
              {matchReview.matchedSkills.slice(0, 3).map((skill) => (
                <span
                  key={`match-${skill}`}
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
            prefetch={false}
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
            {activeCvRef
              ? "Buka studio CV untuk menyegarkan peringkat kecocokan terhadap lowongan terbaru."
              : "Unggah file PDF CV agar sistem langsung menghitung kecocokan untuk posisi ini."}
          </p>

          <Link
            href="/cv"
            prefetch={false}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#2DD4BF] px-4 text-sm font-bold text-[#042F2E] transition-colors hover:bg-[#5EEAD4]"
          >
            <span>
              {activeCvRef ? "Segarkan Skor Kecocokan →" : "Cek Kecocokan dengan CV-mu →"}
            </span>
          </Link>

          {!activeCvRef ? (
            <Link
              href="/cv/builder"
              prefetch={false}
              className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center rounded-lg border border-white/20 bg-white/5 px-3 text-xs font-semibold text-white/90 transition-colors hover:bg-white/15"
            >
              <span>Belum punya CV PDF? Buat CV ATS dengan AI →</span>
            </Link>
          ) : null}
        </div>
      )}

      <DeepAdviceClientCard
        jobId={job.id}
        initialAdvice={deepAdvice}
        hasCv={Boolean(activeCvRef)}
        isShareUnlocked
        initialCreditBalance={initialCreditBalance}
        deepMatchCost={deepConfig?.creditCost}
        aiDisabledMessage={
          deepConfig && !deepConfig.isEnabled
            ? (deepConfig.maintenanceMessage ??
              "Layanan Saran Taktis AI sedang dalam pemeliharaan sementara.")
            : null
        }
        loginHref={authActionHref}
      />

      <CoverLetterCard
        jobId={job.id}
        initialDraft={
          latestCoverLetter
            ? {
                content: latestCoverLetter.content,
                language: latestCoverLetter.language,
                tone: latestCoverLetter.tone,
              }
            : null
        }
        canGenerate
        loginHref={authActionHref}
      />
    </div>
  );
}
