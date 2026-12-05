"use client";

import { CV_PRESETS, type CvPresetKey } from "@lamarin/ai/presets";
import type { CvProfileClientDto, CvReviewSectionDto, SavedJobMatchDto } from "@lamarin/db";
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Compass,
  Edit3,
  Eye,
  FileText,
  FileUp,
  GraduationCap,
  Layers,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Wrench,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  type DragEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { SavedBookmarkRef } from "@/components/catalog/JobBookmarkButton";
import { MonogramJobCard } from "@/components/catalog/MonogramJobCard";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { JobCardSkeleton, SkeletonBox } from "@/components/ui/Skeleton";

export interface CvReviewStudioProps {
  initialCv: CvProfileClientDto | null;
  userEmail: string;
  initialSavedJobMap?: Record<string, SavedBookmarkRef>;
}

const MAX_PDF_BYTES = 3 * 1024 * 1024;
const QUICK_TARGET_ROLES = [
  "Backend Engineer Intern",
  "UI/UX Designer",
  "Data Analyst",
  "Otomatis",
] as const;

interface AnalyzeApiResponse {
  data?: {
    cv?: CvProfileClientDto;
    cached?: boolean;
    usedOcrFallback?: boolean;
    usedFallbackAnalysis?: boolean;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

interface PatchCvApiResponse {
  data?: CvProfileClientDto;
  error?: {
    message?: string;
  };
}

interface MatchesApiResponse {
  data?: {
    locked?: boolean;
    total?: number;
    items?: SavedJobMatchDto[];
  };
  error?: {
    code?: string;
    message?: string;
  };
}

function formatBytesParts(
  bytes: number | null | undefined,
): { value: string; unit: string } | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes >= 1024 * 1024) {
    return {
      value: (bytes / (1024 * 1024)).toFixed(1),
      unit: "MB",
    };
  }
  return {
    value: String(Math.max(1, Math.round(bytes / 1024))),
    unit: "KB",
  };
}

function getScoreBarFillClass(score: number): string {
  if (score >= 75) {
    return "bg-[#22C55E]";
  }
  if (score >= 55) {
    return "bg-[#2DD4BF]";
  }
  return "bg-[#F59E0B]";
}

function getReadinessChipVariant(
  label: CvProfileClientDto["readinessLabel"],
): "match" | "teal" | "amber" {
  if (label === "Siap Melamar") {
    return "match";
  }
  if (label === "Perlu Poles") {
    return "teal";
  }
  return "amber";
}

function validateSelectedPdf(file: File): string | null {
  const isPdfMime = file.type === "application/pdf";
  const isPdfName = file.name.toLowerCase().endsWith(".pdf");
  if (!isPdfMime && !isPdfName) {
    return "Format file harus berupa PDF (.pdf). Format lain tidak didukung.";
  }
  if (file.size <= 0) {
    return "File PDF kosong dan tidak dapat diproses.";
  }
  if (file.size > MAX_PDF_BYTES) {
    return "Ukuran PDF melebihi batas maksimal 3 MB. Kompres file terlebih dahulu.";
  }
  return null;
}

function SectionReviewCard({
  title,
  icon,
  section,
}: {
  title: string;
  icon: React.ReactNode;
  section: CvReviewSectionDto;
}) {
  const positives = section.positives.length > 0 ? section.positives : section.strengths;
  const roundedScore = Math.max(0, Math.min(100, Math.round(section.score)));

  return (
    <article className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
            {icon}
          </div>
          <h3 className="text-sm font-bold text-[#111827] sm:text-base">{title}</h3>
        </div>

        <span
          className={cn(
            "shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold",
            roundedScore >= 75
              ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
              : roundedScore >= 55
                ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
          )}
        >
          <span className="tnum-strict">{roundedScore}</span>
          <span>%</span>
        </span>
      </div>

      {positives.length > 0 ? (
        <div className="mt-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#15803D]">
            Kekuatan Utama
          </p>
          <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-[#334155] sm:text-[13px]">
            {positives.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {section.improvements.length > 0 ? (
        <div className="mt-4 border-t border-[#F1F5F9] pt-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#B45309]">
            Saran Perbaikan
          </p>
          <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-[#334155] sm:text-[13px]">
            {section.improvements.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]"
                />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

type IntakeMode = "pdf" | "text" | "preset";
const MIN_TEXT_CV_CHARS = 120;

export function CvReviewStudio({
  initialCv,
  userEmail,
  initialSavedJobMap = {},
}: CvReviewStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cv, setCv] = useState<CvProfileClientDto | null>(initialCv);
  const [savedJobMap, setSavedJobMap] =
    useState<Record<string, SavedBookmarkRef>>(initialSavedJobMap);
  const [intakeMode, setIntakeMode] = useState<IntakeMode>("pdf");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedRawText, setPastedRawText] = useState<string>("");
  const [selectedPresetKey, setSelectedPresetKey] = useState<CvPresetKey>(
    CV_PRESETS[0]?.key ?? "frontend-intern",
  );
  const [targetRoleInput, setTargetRoleInput] = useState<string>(initialCv?.targetRole ?? "");
  const [isDragActive, setIsDragActive] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStep, setAnalyzeStep] = useState<1 | 2 | 3>(1);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  const [extractTab, setExtractTab] = useState<"structured" | "raw">("structured");

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Inline profile editor state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editLocation, setEditLocation] = useState("");
  const [editYearsExp, setEditYearsExp] = useState("");
  const [editSkillsText, setEditSkillsText] = useState("");
  const [editTargetRole, setEditTargetRole] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileSaveError, setProfileSaveError] = useState<string | null>(null);
  const [profileSaveSuccess, setProfileSaveSuccess] = useState<string | null>(null);

  // Job matches state (when unlocked)
  const [matches, setMatches] = useState<SavedJobMatchDto[]>([]);
  const [isLoadingMatches, setIsLoadingMatches] = useState(false);
  const [isRefreshingMatches, setIsRefreshingMatches] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [hasLoadedMatchesForCvId, setHasLoadedMatchesForCvId] = useState<string | null>(null);

  // Timed step indicator during PDF upload & AI review
  useEffect(() => {
    if (!isAnalyzing) {
      return;
    }
    setAnalyzeStep(1);
    const t2 = window.setTimeout(() => setAnalyzeStep(2), 1600);
    const t3 = window.setTimeout(() => setAnalyzeStep(3), 4200);
    return () => {
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [isAnalyzing]);

  // Sync edit form defaults when CV changes
  useEffect(() => {
    if (!cv) {
      return;
    }
    setEditFullName(cv.parsedProfile.identity?.full_name ?? "");
    setEditLocation(cv.parsedProfile.identity?.location ?? "");
    setEditYearsExp(
      typeof cv.parsedProfile.years_of_experience === "number"
        ? String(cv.parsedProfile.years_of_experience)
        : "",
    );
    setEditSkillsText(cv.parsedProfile.skills.join(", "));
    setEditTargetRole(cv.targetRole ?? "");
  }, [cv]);

  const fetchMatches = useCallback(
    async (refresh = false) => {
      if (!cv?.id) {
        return;
      }

      if (refresh) {
        setIsRefreshingMatches(true);
      } else {
        setIsLoadingMatches(true);
      }
      setMatchesError(null);

      try {
        const endpoint = refresh ? "/api/matches?refresh=1&limit=30" : "/api/matches?limit=30";
        const res = await fetch(endpoint, { method: "GET", cache: "no-store" });
        const json = (await res.json().catch(() => null)) as MatchesApiResponse | null;

        if (!res.ok || !json?.data) {
          setMatchesError(
            json?.error?.message ??
              "Gagal memuat rekomendasi lowongan yang cocok. Coba segarkan kembali.",
          );
          return;
        }

        setMatches(Array.isArray(json.data.items) ? json.data.items : []);
        setHasLoadedMatchesForCvId(cv.id);
      } catch {
        setMatchesError("Koneksi terputus saat mengambil rekomendasi lowongan.");
      } finally {
        setIsLoadingMatches(false);
        setIsRefreshingMatches(false);
      }
    },
    [cv?.id],
  );

  useEffect(() => {
    if (cv?.id && hasLoadedMatchesForCvId !== cv.id) {
      void fetchMatches(false);
    }
  }, [cv?.id, fetchMatches, hasLoadedMatchesForCvId]);

  const handleFilePicked = (file: File | null) => {
    setUploadError(null);
    setUploadNotice(null);
    if (!file) {
      return;
    }
    const validationError = validateSelectedPdf(file);
    if (validationError) {
      setSelectedFile(null);
      setUploadError(validationError);
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    const droppedFile = event.dataTransfer.files?.[0] ?? null;
    handleFilePicked(droppedFile);
  };

  const handleAnalyzeSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUploadError(null);
    setUploadNotice(null);

    const cleanedTarget = targetRoleInput.trim();

    if (intakeMode === "pdf") {
      if (!selectedFile) {
        setUploadError("Pilih file PDF CV terlebih dahulu sebelum memulai AI CV Review.");
        return;
      }

      const validationError = validateSelectedPdf(selectedFile);
      if (validationError) {
        setUploadError(validationError);
        return;
      }
    } else if (intakeMode === "text") {
      if (pastedRawText.trim().length < MIN_TEXT_CV_CHARS) {
        setUploadError(
          `Tempel teks CV minimal ${MIN_TEXT_CV_CHARS} karakter agar AI bisa menilai pengalaman dan skill dengan akurat.`,
        );
        return;
      }
    }

    setIsAnalyzing(true);

    try {
      let res: Response;

      if (intakeMode === "pdf" && selectedFile) {
        const formData = new FormData();
        formData.append("file", selectedFile);
        if (cleanedTarget.length > 0) {
          formData.append("targetRole", cleanedTarget);
        }
        res = await fetch("/api/cv/analyze", {
          method: "POST",
          body: formData,
        });
      } else if (intakeMode === "text") {
        res = await fetch("/api/cv/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "text",
            rawText: pastedRawText,
            ...(cleanedTarget.length > 0 ? { targetRole: cleanedTarget } : {}),
          }),
        });
      } else {
        res = await fetch("/api/cv/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "preset",
            presetKey: selectedPresetKey,
            ...(cleanedTarget.length > 0 ? { targetRole: cleanedTarget } : {}),
          }),
        });
      }

      const json = (await res.json().catch(() => null)) as AnalyzeApiResponse | null;

      if (!res.ok || !json?.data?.cv) {
        if (res.status === 409) {
          setUploadError(
            json?.error?.message ??
              "Analisis CV sebelumnya masih berjalan. Tunggu beberapa detik lalu coba lagi.",
          );
          return;
        }
        if (res.status === 429) {
          setUploadError(
            json?.error?.message ?? "Batas analisis CV harian tercapai. Coba lagi besok.",
          );
          return;
        }
        if (res.status === 400 || res.status === 422) {
          setUploadError(
            json?.error?.message ??
              (intakeMode === "pdf"
                ? "PDF tidak dapat dibaca. Pastikan PDF berisi teks (bukan hasil scan gambar polos) dan maksimal 3 MB."
                : "Isi teks CV belum mencukupi untuk dianalisis. Lengkapi pengalaman, pendidikan, atau skill."),
          );
          return;
        }
        if (res.status === 503) {
          setUploadError(
            json?.error?.message ??
              "Layanan AI CV Review sedang padat sementara. Silakan coba lagi sebentar.",
          );
          return;
        }
        setUploadError(json?.error?.message ?? "Gagal menganalisis CV. Silakan coba lagi.");
        return;
      }

      const nextCv = json.data.cv;
      setCv(nextCv);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setHasLoadedMatchesForCvId(null);
      setMatches([]);
      setIsEditingProfile(false);
      setConfirmDeleteOpen(false);

      if (json.data.cached) {
        setUploadNotice("CV yang sama ditemukan — hasil review dimuat instan tanpa kuota ulang.");
      } else if (intakeMode === "preset") {
        setUploadNotice(
          "Contoh CV siap dipakai! Lihat skor, catatan perbaikan, dan 30 lowongan paling cocok.",
        );
      } else if (json.data.usedFallbackAnalysis) {
        setUploadNotice(
          "Review dasar berhasil disusun. Kamu tetap dapat meninjau skor dan mengedit profil.",
        );
      } else if (json.data.usedOcrFallback) {
        setUploadNotice("Teks PDF berhasil diekstrak dengan mode pemulihan lanjutan.");
      } else {
        setUploadNotice(
          "AI CV Review selesai! Skor lengkap & 30 lowongan paling cocok langsung terbuka.",
        );
      }
    } catch {
      setUploadError("Koneksi terputus saat memproses CV. Periksa internetmu lalu coba lagi.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDeleteAllCvData = async () => {
    if (isDeleting) {
      return;
    }
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const res = await fetch("/api/account/cv-data", {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        data?: {
          deletedCvCount?: number;
          deletedStorageFilesCount?: number;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        setDeleteError(json?.error?.message ?? "Gagal menghapus data CV. Silakan coba lagi.");
        return;
      }

      setCv(null);
      setMatches([]);
      setHasLoadedMatchesForCvId(null);
      setSelectedFile(null);
      setTargetRoleInput("");
      setConfirmDeleteOpen(false);
      setUploadNotice("Semua data CV dan riwayat kecocokan lowongan telah dihapus permanen.");
    } catch {
      setDeleteError("Koneksi terputus saat menghapus data CV. Coba lagi.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveProfileEdit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cv || isSavingProfile) {
      return;
    }

    setIsSavingProfile(true);
    setProfileSaveError(null);
    setProfileSaveSuccess(null);

    const parsedYearsTrimmed = editYearsExp.trim();
    let parsedYearsValue: number | null = null;
    if (parsedYearsTrimmed.length > 0) {
      const num = Number(parsedYearsTrimmed.replace(",", "."));
      if (!Number.isFinite(num) || num < 0 || num > 60) {
        setProfileSaveError("Pengalaman kerja (tahun) harus berupa angka antara 0 hingga 60.");
        setIsSavingProfile(false);
        return;
      }
      parsedYearsValue = Math.round(num * 10) / 10;
    }

    const parsedSkills = editSkillsText
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .slice(0, 80);

    const cleanedTargetRole = editTargetRole.trim();

    try {
      const res = await fetch(`/api/cv/${cv.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetRole: cleanedTargetRole.length > 0 ? cleanedTargetRole : null,
          parsedProfile: {
            identity: {
              full_name: editFullName.trim() || null,
              email: cv.parsedProfile.identity?.email ?? null,
              phone: cv.parsedProfile.identity?.phone ?? null,
              location: editLocation.trim() || null,
            },
            years_of_experience: parsedYearsValue,
            skills: parsedSkills,
          },
        }),
      });

      const json = (await res.json().catch(() => null)) as PatchCvApiResponse | null;

      if (!res.ok || !json?.data) {
        setProfileSaveError(
          json?.error?.message ?? "Gagal menyimpan perubahan profil. Periksa isian dan coba lagi.",
        );
        return;
      }

      setCv(json.data);
      setTargetRoleInput(json.data.targetRole ?? "");
      setIsEditingProfile(false);
      setProfileSaveSuccess("Perubahan profil tersimpan dan skor kecocokan siap diperbarui.");
      setHasLoadedMatchesForCvId(null);
    } catch {
      setProfileSaveError("Koneksi terputus saat menyimpan perubahan profil.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const activeFileSize = useMemo(() => formatBytesParts(cv?.fileSizeBytes), [cv?.fileSizeBytes]);
  const selectedFileSize = useMemo(
    () => formatBytesParts(selectedFile?.size),
    [selectedFile?.size],
  );

  const pipelineSteps = useMemo(() => {
    const firstStep =
      intakeMode === "pdf"
        ? {
            step: 1 as const,
            label: "1. PDF → Teks Mentah",
            hint: "Ekstrak isi PDF hingga 3 MB",
          }
        : intakeMode === "text"
          ? {
              step: 1 as const,
              label: "1. Bersihkan Teks CV",
              hint: `Tempel minimal ${MIN_TEXT_CV_CHARS} karakter`,
            }
          : {
              step: 1 as const,
              label: "1. Muat Contoh CV",
              hint: "Instan 0 token LLM · siap uji coba",
            };

    return [
      firstStep,
      {
        step: 2 as const,
        label: "2. Profil Terstruktur",
        hint: "Identitas, pengalaman, skill & YoE",
      },
      {
        step: 3 as const,
        label: "3. Review & 30 Loker",
        hint: "Skor 4 bagian & kecocokan langsung terbuka",
      },
    ];
  }, [intakeMode]);

  const overallScoreRounded = cv ? Math.max(0, Math.min(100, Math.round(cv.overallScore))) : 0;
  const ringCircumference = 2 * Math.PI * 44;
  const ringStrokeOffset = ringCircumference * (1 - overallScoreRounded / 100);

  const sectionProgressItems = cv
    ? [
        { label: "Profil & Kontak", score: Math.round(cv.sectionScores.profile_contact) },
        {
          label: "Pengalaman Kerja & Proyek",
          score: Math.round(cv.sectionScores.work_experience),
        },
        {
          label: "Pendidikan & Prestasi",
          score: Math.round(cv.sectionScores.education_achievements),
        },
        {
          label: "Skill & Kesesuaian Target",
          score: Math.round(cv.sectionScores.skills_target_fit),
        },
      ]
    : [];

  return (
    <div className="mx-auto max-w-[1200px] overflow-x-hidden px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {/* Header Band */}
      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Chip variant="teal">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Privasi Terjaga · 100% Gratis</span>
              </Chip>
              <span className="truncate text-xs font-medium text-[#5B6779]">{userEmail}</span>
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              AI CV Review
            </h1>
            <p className="mt-1.5 max-w-[680px] text-sm leading-relaxed text-[#5B6779]">
              Unggah PDF CV, tempel teks dari HP, atau coba contoh CV siap pakai. Skor lengkap 4
              bagian, saran perbaikan kalimat, dan 30 lowongan paling cocok langsung terbuka.
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-1.5 md:items-end">
            {cv ? (
              <Link
                href="/cv/share"
                className={buttonVariants({
                  variant: "soft",
                  size: "lg",
                  className: "min-h-[44px] w-full md:w-auto",
                })}
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <span>Kartu Skor Sosmed</span>
              </Link>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="lg"
                  disabled
                  className="min-h-[44px] w-full md:w-auto"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Kartu Skor Sosmed</span>
                </Button>
                <span className="text-[11px] text-[#5B6779]">
                  Siapkan CV dulu untuk mengunduh kartu skor
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 3-Step Pipeline Strip */}
      <section
        aria-label="Tahapan analisis CV"
        className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        {pipelineSteps.map((item) => {
          const isCompleted = !isAnalyzing && Boolean(cv);
          const isRunningDone = isAnalyzing && analyzeStep > item.step;
          const isRunningActive = isAnalyzing && analyzeStep === item.step;
          const isIdleFirst = !isAnalyzing && !cv && item.step === 1;

          return (
            <div
              key={item.step}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors shadow-card",
                isCompleted || isRunningDone
                  ? "border-[#86EFAC] bg-[#DCFCE7]/50"
                  : isRunningActive || isIdleFirst
                    ? "border-[#99F6E4] bg-[#F0FDFA]"
                    : "border-[#E5E7EB] bg-white",
              )}
            >
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold",
                  isCompleted || isRunningDone
                    ? "bg-[#15803D] text-white"
                    : isRunningActive || isIdleFirst
                      ? "bg-[#0F766E] text-white"
                      : "bg-[#EEF2F6] text-[#5B6779]",
                )}
              >
                {isCompleted || isRunningDone ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <span className="tnum-strict">{item.step}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "truncate text-xs font-bold sm:text-[13px]",
                    isCompleted || isRunningDone
                      ? "text-[#14532D]"
                      : isRunningActive || isIdleFirst
                        ? "text-[#0F766E]"
                        : "text-[#334155]",
                  )}
                >
                  {item.label}
                </p>
                <p className="truncate text-[11px] text-[#5B6779]">
                  {isRunningActive ? "Sedang diproses..." : isCompleted ? "Selesai" : item.hint}
                </p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Main 2-Column Workspace */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: 3-Mode CV Intake + Active File + Privacy */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <h2 className="text-base font-bold text-[#111827]">1. Pilih Sumber CV</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
              Unggah file PDF, tempel teks langsung dari ponsel, atau pilih contoh profil agar{" "}
              <span className="font-semibold text-[#111827]">AI CV Review</span> bekerja instan.
            </p>

            {/* 3-Tab Intake Switcher */}
            <div
              role="tablist"
              aria-label="Pilih cara memasukkan CV"
              className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-[#E5E7EB] bg-[#F1F5F9] p-1"
            >
              {[
                { key: "pdf" as const, label: "Unggah PDF", icon: FileUp },
                { key: "text" as const, label: "Tempel Teks", icon: ClipboardPaste },
                { key: "preset" as const, label: "Contoh CV", icon: Sparkles },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = intakeMode === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setIntakeMode(tab.key);
                      setUploadError(null);
                      setUploadNotice(null);
                    }}
                    className={cn(
                      "inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors",
                      active
                        ? "bg-white text-[#0F766E] shadow-xs"
                        : "text-[#5B6779] hover:text-[#111827]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleAnalyzeSubmit} className="mt-4 space-y-4">
              {intakeMode === "pdf" ? (
                <section
                  aria-label="Area unggah file PDF CV"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragActive(true);
                  }}
                  onDragLeave={() => setIsDragActive(false)}
                  onDrop={handleDrop}
                  className={cn(
                    "rounded-xl border-2 border-dashed p-5 text-center transition-colors",
                    isDragActive
                      ? "border-[#0F766E] bg-[#F0FDFA]"
                      : selectedFile
                        ? "border-[#86EFAC] bg-[#DCFCE7]/35"
                        : "border-[#CBD5E1] bg-[#F9FAFB] hover:border-[#0F766E]/60",
                  )}
                >
                  <input
                    ref={fileInputRef}
                    id="cv-pdf-input"
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0] ?? null;
                      handleFilePicked(picked);
                    }}
                  />

                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                    <FileUp className="h-5 w-5" aria-hidden="true" />
                  </div>

                  {selectedFile ? (
                    <div className="mt-3 space-y-1">
                      <p className="break-all text-sm font-bold text-[#111827]">
                        {selectedFile.name}
                      </p>
                      {selectedFileSize ? (
                        <p className="text-xs font-medium text-[#15803D]">
                          Siap dianalisis ·{" "}
                          <span className="tnum-strict">{selectedFileSize.value}</span>{" "}
                          {selectedFileSize.unit}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-1">
                      <p className="text-sm font-semibold text-[#111827]">
                        Tarik file PDF ke sini atau pilih dari perangkat
                      </p>
                      <p className="text-xs text-[#5B6779]">
                        Khusus format .pdf · Maksimal 3 MB. Pakai dari HP tanpa file PDF? Pilih tab{" "}
                        <button
                          type="button"
                          onClick={() => setIntakeMode("text")}
                          className="cursor-pointer font-semibold text-[#0F766E] underline decoration-[#99F6E4] underline-offset-2"
                        >
                          Tempel Teks
                        </button>{" "}
                        atau{" "}
                        <button
                          type="button"
                          onClick={() => setIntakeMode("preset")}
                          className="cursor-pointer font-semibold text-[#0F766E] underline decoration-[#99F6E4] underline-offset-2"
                        >
                          Contoh CV
                        </button>
                        .
                      </p>
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <label
                      htmlFor="cv-pdf-input"
                      className={buttonVariants({
                        variant: selectedFile ? "secondary" : "soft",
                        size: "sm",
                        className: "min-h-[44px] cursor-pointer sm:min-h-[38px]",
                      })}
                    >
                      <span>{selectedFile ? "Ganti File PDF" : "Pilih File PDF"}</span>
                    </label>
                    {selectedFile ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-[44px] sm:min-h-[38px]"
                        onClick={() => {
                          setSelectedFile(null);
                          if (fileInputRef.current) {
                            fileInputRef.current.value = "";
                          }
                        }}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Batal</span>
                      </Button>
                    ) : null}
                  </div>
                </section>
              ) : intakeMode === "text" ? (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="cv-raw-textarea"
                      className="block text-xs font-semibold text-[#111827]"
                    >
                      Tempel Teks CV
                    </label>
                    <span className="text-[11px] font-medium text-[#5B6779]">
                      <span
                        className={cn(
                          "tnum-strict font-bold",
                          pastedRawText.trim().length >= MIN_TEXT_CV_CHARS
                            ? "text-[#15803D]"
                            : "text-[#334155]",
                        )}
                      >
                        {pastedRawText.trim().length}
                      </span>
                      /<span className="tnum-strict">{MIN_TEXT_CV_CHARS}</span> min
                    </span>
                  </div>
                  <textarea
                    id="cv-raw-textarea"
                    rows={7}
                    maxLength={12_000}
                    value={pastedRawText}
                    onChange={(e) => setPastedRawText(e.target.value)}
                    placeholder="Salin lalu tempel ringkasan, pengalaman magang/proyek, pendidikan, dan daftar keahlian dari dokumenmu..."
                    className="mt-1.5 w-full rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs leading-relaxed text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none sm:text-sm"
                  />
                </div>
              ) : (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold text-[#111827]">
                    Pilih Profil Contoh Siap Pakai (Hemat Kuota)
                  </legend>
                  <div className="space-y-2">
                    {CV_PRESETS.map((preset) => {
                      const isPicked = selectedPresetKey === preset.key;
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => setSelectedPresetKey(preset.key)}
                          className={cn(
                            "w-full min-h-[44px] cursor-pointer rounded-xl border p-3 text-left transition-colors",
                            isPicked
                              ? "border-[#0F766E] bg-[#F0FDFA] shadow-2xs"
                              : "border-[#E5E7EB] bg-[#F9FAFB] hover:border-[#CBD5E1]",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-[#111827] sm:text-[13px]">
                              {preset.title}
                            </p>
                            <Chip variant={isPicked ? "teal" : "neutral"} className="shrink-0">
                              Skor{" "}
                              <span className="tnum-strict font-bold">
                                {preset.review.overall_score}
                              </span>
                            </Chip>
                          </div>
                          <p className="mt-1 text-[11px] text-[#5B6779]">{preset.subtitle}</p>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              {/* Optional Target Role + Quick Pills */}
              <div>
                <label
                  htmlFor="target-role-input"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  Target Pekerjaan yang Dilamar{" "}
                  <span className="font-normal text-[#5B6779]">(Opsional)</span>
                </label>
                <input
                  id="target-role-input"
                  type="text"
                  maxLength={120}
                  value={targetRoleInput}
                  onChange={(e) => setTargetRoleInput(e.target.value)}
                  placeholder="Contoh: Backend Engineer Intern, Data Analyst..."
                  className="mt-1.5 h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none sm:h-10 sm:min-h-[40px]"
                />

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {QUICK_TARGET_ROLES.map((role) => {
                    const isAuto = role === "Otomatis";
                    const isSelected = isAuto
                      ? targetRoleInput.trim() === ""
                      : targetRoleInput.trim().toLowerCase() === role.toLowerCase();

                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setTargetRoleInput(isAuto ? "" : role)}
                        className={cn(
                          "inline-flex min-h-[44px] cursor-pointer items-center rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors sm:min-h-[32px] sm:px-2.5",
                          isSelected
                            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                            : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#CBD5E1]",
                        )}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
              </div>

              {uploadError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">{uploadError}</span>
                </div>
              ) : null}

              {uploadNotice ? (
                <div className="flex items-start gap-2 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-3 text-xs font-medium text-[#15803D]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">{uploadNotice}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={
                  isAnalyzing ||
                  (intakeMode === "pdf" && !selectedFile) ||
                  (intakeMode === "text" && pastedRawText.trim().length < MIN_TEXT_CV_CHARS)
                }
                className="min-h-[44px] w-full"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isAnalyzing
                    ? "Sedang Menganalisis CV..."
                    : intakeMode === "preset"
                      ? "Pakai Contoh CV Ini"
                      : "Mulai AI CV Review"}
                </span>
              </Button>
            </form>
          </section>

          {/* Active File Card */}
          {cv ? (
            <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5B6779]">
                      CV Aktif Saat Ini
                    </p>
                    <p className="truncate text-sm font-bold text-[#111827]">
                      {cv.fileName ?? "Profil_CV.pdf"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {activeFileSize ? (
                        <Chip variant="neutral">
                          <span className="tnum-strict">{activeFileSize.value}</span>{" "}
                          <span>{activeFileSize.unit}</span>
                        </Chip>
                      ) : null}
                      <Chip variant="teal">
                        <span>
                          {cv.sourceType === "preset"
                            ? "Contoh CV"
                            : cv.sourceType === "text"
                              ? "Teks Tempel"
                              : "PDF"}
                        </span>
                      </Chip>
                      <Chip variant="match">
                        <span>Review Lengkap Aktif</span>
                      </Chip>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setExtractTab("raw");
                    document
                      .getElementById("cv-extracted-profile")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="min-h-[44px] sm:min-h-[38px]"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lihat Teks Mentah</span>
                </Button>

                {!confirmDeleteOpen ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setConfirmDeleteOpen(true);
                      setDeleteError(null);
                    }}
                    className="min-h-[44px] sm:min-h-[38px]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus Data</span>
                  </Button>
                ) : null}
              </div>

              {confirmDeleteOpen ? (
                <div className="mt-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5">
                  <p className="text-xs font-semibold text-[#BE123C]">
                    Hapus permanen file PDF, hasil review, dan semua riwayat kecocokan lowongan dari
                    akunmu?
                  </p>
                  {deleteError ? (
                    <p className="mt-1.5 text-xs text-[#BE123C]">{deleteError}</p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={isDeleting}
                      onClick={handleDeleteAllCvData}
                      className="min-h-[44px] bg-[#BE123C] text-white hover:bg-[#9F1239] sm:min-h-[36px]"
                    >
                      <span>{isDeleting ? "Menghapus..." : "Ya, Hapus Semua"}</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isDeleting}
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="min-h-[44px] sm:min-h-[36px]"
                    >
                      <span>Batal</span>
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Privacy Note Card */}
          <aside className="rounded-2xl border border-[#99F6E4] bg-[#F0FDFA] p-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F766E] shadow-xs">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-xs leading-relaxed text-[#115E59]">
                Semua data hasil ekstrak bersifat opsional dan dapat diedit. Hindari mencantumkan
                NIK/KTP pada CV.
              </p>
            </div>
          </aside>
        </div>

        {/* Right / Main Column */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          {/* Analyzing Live Skeleton */}
          {isAnalyzing ? (
            <section
              aria-live="polite"
              className="space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
            >
              <div className="bg-midnight-petrol rounded-2xl border border-[#134E4A] p-5 text-white">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#5EEAD4]">
                  <Sparkles className="h-4 w-4 motion-safe:animate-pulse" aria-hidden="true" />
                  <span>
                    {analyzeStep === 1
                      ? intakeMode === "pdf"
                        ? "Langkah 1/3: Mengekstrak teks dari file PDF..."
                        : intakeMode === "text"
                          ? "Langkah 1/3: Merapikan teks CV..."
                          : "Langkah 1/3: Menyiapkan profil contoh CV..."
                      : analyzeStep === 2
                        ? "Langkah 2/3: Menyusun profil pengalaman, pendidikan & skill..."
                        : "Langkah 3/3: Menghitung skor kesiapan & saran perbaikan AI..."}
                  </span>
                </div>
                <div className="mt-4 flex items-center gap-5">
                  <div className="h-24 w-24 shrink-0 rounded-full bg-[#134E4A]/80 motion-safe:animate-pulse" />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="h-4 w-44 rounded bg-[#134E4A]/80 motion-safe:animate-pulse" />
                    <div className="h-2.5 w-full rounded-full bg-[#134E4A]/70 motion-safe:animate-pulse" />
                    <div className="h-2.5 w-5/6 rounded-full bg-[#134E4A]/70 motion-safe:animate-pulse" />
                    <div className="h-2.5 w-4/5 rounded-full bg-[#134E4A]/70 motion-safe:animate-pulse" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SkeletonBox className="h-28 rounded-2xl" />
                <SkeletonBox className="h-28 rounded-2xl" />
              </div>
            </section>
          ) : null}

          {/* Empty State When No CV Yet */}
          {!isAnalyzing && !cv ? (
            <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-card sm:p-8">
              <div className="bg-midnight-petrol rounded-2xl border border-[#134E4A] p-5 text-white sm:p-6">
                <Chip variant="teal" className="border-[#2DD4BF]/40 bg-[#0F766E]/50 text-[#CCFBF1]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Belum Ada CV yang Diulas</span>
                </Chip>
                <h2 className="mt-3 text-xl font-bold tracking-tight text-white sm:text-2xl">
                  Cek Skor Kesiapan CV-mu dalam Hitungan Detik
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#CCFBF1]">
                  AI akan mengekstrak profilmu dari PDF atau teks tempel, menilai 4 pilar utama di
                  bawah ini, lalu mencocokkannya dengan lowongan kerja pemula &amp; magang aktif.
                </p>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <Button
                    variant="soft"
                    size="lg"
                    onClick={() => {
                      setIntakeMode("pdf");
                      fileInputRef.current?.click();
                    }}
                    className="min-h-[44px]"
                  >
                    <FileUp className="h-4 w-4" aria-hidden="true" />
                    <span>Pilih File PDF CV</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={() => {
                      setIntakeMode("text");
                      window.setTimeout(
                        () => document.getElementById("cv-raw-textarea")?.focus(),
                        50,
                      );
                    }}
                    className="min-h-[44px] border-white/25 bg-white/10 text-white hover:bg-white/20"
                  >
                    <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
                    <span>Tempel Teks CV</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={() => setIntakeMode("preset")}
                    className="min-h-[44px] border-white/25 bg-white/10 text-white hover:bg-white/20"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Coba Contoh CV</span>
                  </Button>
                </div>
              </div>

              <div className="mt-6">
                <h3 className="text-sm font-bold text-[#111827]">4 Pilar Penilaian AI CV Review</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    {
                      title: "Profil & Kontak",
                      desc: "Kelengkapan kontak aktif, ringkasan diri, dan kejelasan posisi target.",
                      icon: <User className="h-4 w-4" aria-hidden="true" />,
                    },
                    {
                      title: "Pengalaman Kerja & Proyek",
                      desc: "Dampak pencapaian terukur, kata kerja aktif, dan relevansi tanggung jawab.",
                      icon: <Briefcase className="h-4 w-4" aria-hidden="true" />,
                    },
                    {
                      title: "Pendidikan & Prestasi",
                      desc: "Riwayat akademik, organisasi, penghargaan, dan sertifikasi relevan.",
                      icon: <GraduationCap className="h-4 w-4" aria-hidden="true" />,
                    },
                    {
                      title: "Skill & Kesesuaian Target",
                      desc: "Kecocokan keahlian teknis/non-teknis dengan kebutuhan peran yang dilamar.",
                      icon: <Wrench className="h-4 w-4" aria-hidden="true" />,
                    },
                  ].map((pillar) => (
                    <div
                      key={pillar.title}
                      className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                          {pillar.icon}
                        </div>
                        <p className="text-sm font-bold text-[#111827]">{pillar.title}</p>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#5B6779]">{pillar.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {/* Populated CV Results */}
          {!isAnalyzing && cv ? (
            <>
              {/* Midnight Petrol Score Card */}
              <section className="bg-midnight-petrol rounded-2xl border border-[#134E4A] p-5 text-white shadow-proof sm:p-6">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  {/* Score Ring */}
                  <div className="flex items-center gap-4">
                    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                      <svg
                        viewBox="0 0 100 100"
                        className="h-full w-full -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx="50"
                          cy="50"
                          r="44"
                          fill="none"
                          stroke="rgba(255,255,255,0.14)"
                          strokeWidth="8"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="44"
                          fill="none"
                          stroke={
                            overallScoreRounded >= 75
                              ? "#4ADE80"
                              : overallScoreRounded >= 55
                                ? "#2DD4BF"
                                : "#FBBF24"
                          }
                          strokeWidth="8"
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          strokeDashoffset={ringStrokeOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="tnum-strict text-3xl font-extrabold leading-none text-white">
                          {overallScoreRounded}
                        </span>
                        <span className="mt-1 text-[11px] font-semibold text-[#99F6E4]">
                          dari 100
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 sm:hidden">
                      <Chip variant={getReadinessChipVariant(cv.readinessLabel)}>
                        <span>{cv.readinessLabel}</span>
                      </Chip>
                      <p className="mt-2 break-words text-xs font-medium text-[#CCFBF1]">
                        Target: {cv.targetRole ?? "Otomatis"}
                      </p>
                    </div>
                  </div>

                  {/* 4 Section Progress Bars */}
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="hidden flex-wrap items-center gap-2 sm:flex">
                      <Chip variant={getReadinessChipVariant(cv.readinessLabel)}>
                        <span>{cv.readinessLabel}</span>
                      </Chip>
                      <span className="text-xs font-semibold text-[#99F6E4]">
                        Target: {cv.targetRole ?? "Otomatis"}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {sectionProgressItems.map((bar) => {
                        const val = Math.max(0, Math.min(100, bar.score));
                        return (
                          <div key={bar.label}>
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="truncate font-medium text-[#F8FAFC]">
                                {bar.label}
                              </span>
                              <span className="shrink-0 font-bold text-[#99F6E4]">
                                <span className="tnum-strict">{val}</span>
                                <span>%</span>
                              </span>
                            </div>
                            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-white/15">
                              <div
                                className={cn("h-full rounded-full", getScoreBarFillClass(val))}
                                style={{ width: `${val}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* General Review Bullets */}
                <div className="mt-5 border-t border-[#134E4A] pt-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold uppercase tracking-wide text-[#5EEAD4]">
                        Review General AI
                      </p>
                      <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-[#ECFEFF]">
                        {cv.generalReview.map((point) => (
                          <li key={point} className="flex items-start gap-2">
                            <span
                              aria-hidden="true"
                              className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2DD4BF]"
                            />
                            <span className="min-w-0 break-words">{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      href="/cv/share"
                      className={buttonVariants({
                        variant: "soft",
                        size: "md",
                        className: "min-h-[44px] shrink-0 sm:min-h-[42px]",
                      })}
                    >
                      <Share2 className="h-4 w-4" aria-hidden="true" />
                      <span>Bagikan ke Sosmed</span>
                    </Link>
                  </div>
                </div>
              </section>

              {/* 2. Informasi Terekstrak dari CV */}
              <section
                id="cv-extracted-profile"
                className="scroll-mt-20 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-base font-bold text-[#111827]">
                    2. Informasi Terekstrak dari CV
                  </h2>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="tablist"
                      aria-label="Mode tampilan data CV"
                      className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={extractTab === "structured"}
                        onClick={() => setExtractTab("structured")}
                        className={cn(
                          "min-h-[44px] cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[36px]",
                          extractTab === "structured"
                            ? "bg-white text-[#0F766E] shadow-xs"
                            : "text-[#5B6779] hover:text-[#111827]",
                        )}
                      >
                        Profil Terstruktur
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={extractTab === "raw"}
                        onClick={() => setExtractTab("raw")}
                        className={cn(
                          "min-h-[44px] cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-[36px]",
                          extractTab === "raw"
                            ? "bg-white text-[#0F766E] shadow-xs"
                            : "text-[#5B6779] hover:text-[#111827]",
                        )}
                      >
                        Teks Mentah
                      </button>
                    </div>

                    {extractTab === "structured" ? (
                      <Button
                        variant={isEditingProfile ? "secondary" : "soft"}
                        size="sm"
                        onClick={() => {
                          setIsEditingProfile((prev) => !prev);
                          setProfileSaveError(null);
                          setProfileSaveSuccess(null);
                        }}
                        className="min-h-[44px] sm:min-h-[36px]"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isEditingProfile ? "Tutup Editor" : "Edit Profil"}</span>
                      </Button>
                    ) : null}
                  </div>
                </div>

                {profileSaveSuccess ? (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-3 text-xs font-medium text-[#15803D]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{profileSaveSuccess}</span>
                  </div>
                ) : null}

                {extractTab === "raw" ? (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center justify-between text-xs text-[#5B6779]">
                      <span>
                        {cv.sourceType === "preset"
                          ? "Teks profil contoh CV"
                          : cv.sourceType === "text"
                            ? "Teks CV yang ditempel"
                            : "Hasil konversi teks PDF"}
                      </span>
                      <span>
                        <span className="tnum-strict font-semibold text-[#111827]">
                          {cv.rawText.length}
                        </span>{" "}
                        karakter
                      </span>
                    </div>
                    <div className="max-h-[380px] overflow-y-auto rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                      <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#334155]">
                        {cv.rawText || "Teks mentah tidak tersedia."}
                      </pre>
                    </div>
                  </div>
                ) : isEditingProfile ? (
                  <form onSubmit={handleSaveProfileEdit} className="mt-4 space-y-4">
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="edit-full-name"
                          className="block text-xs font-semibold text-[#111827]"
                        >
                          Nama Lengkap (Opsional)
                        </label>
                        <input
                          id="edit-full-name"
                          type="text"
                          maxLength={160}
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                          placeholder="Contoh: Nadia Larasati"
                          className="mt-1 h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none sm:h-10 sm:min-h-[40px]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-location"
                          className="block text-xs font-semibold text-[#111827]"
                        >
                          Lokasi / Kota (Opsional)
                        </label>
                        <input
                          id="edit-location"
                          type="text"
                          maxLength={160}
                          value={editLocation}
                          onChange={(e) => setEditLocation(e.target.value)}
                          placeholder="Contoh: Jakarta Selatan"
                          className="mt-1 h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none sm:h-10 sm:min-h-[40px]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-yoe"
                          className="block text-xs font-semibold text-[#111827]"
                        >
                          Pengalaman Kerja (Tahun)
                        </label>
                        <input
                          id="edit-yoe"
                          type="text"
                          inputMode="decimal"
                          value={editYearsExp}
                          onChange={(e) => setEditYearsExp(e.target.value)}
                          placeholder="Contoh: 1.5"
                          className="mt-1 h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none sm:h-10 sm:min-h-[40px]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-target-role"
                          className="block text-xs font-semibold text-[#111827]"
                        >
                          Target Pekerjaan
                        </label>
                        <input
                          id="edit-target-role"
                          type="text"
                          maxLength={120}
                          value={editTargetRole}
                          onChange={(e) => setEditTargetRole(e.target.value)}
                          placeholder="Kosongkan untuk deteksi otomatis"
                          className="mt-1 h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none sm:h-10 sm:min-h-[40px]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-skills"
                        className="block text-xs font-semibold text-[#111827]"
                      >
                        Daftar Skill (pisahkan dengan koma)
                      </label>
                      <textarea
                        id="edit-skills"
                        rows={3}
                        value={editSkillsText}
                        onChange={(e) => setEditSkillsText(e.target.value)}
                        placeholder="Contoh: TypeScript, React, PostgreSQL, Figma"
                        className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white p-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>

                    {profileSaveError ? (
                      <div
                        role="alert"
                        className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]"
                      >
                        {profileSaveError}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={isSavingProfile}
                        className="min-h-[44px] sm:min-h-[40px]"
                      >
                        <span>{isSavingProfile ? "Menyimpan..." : "Simpan Perubahan"}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        disabled={isSavingProfile}
                        onClick={() => setIsEditingProfile(false)}
                        className="min-h-[44px] sm:min-h-[40px]"
                      >
                        <span>Batal</span>
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-4 space-y-5">
                    {/* Optional Identity + YoE + Industry */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5B6779]">
                          Identitas Opsional
                        </p>
                        <p className="mt-1 text-sm font-bold text-[#111827]">
                          {cv.parsedProfile.identity?.full_name?.trim() || "Tidak dicantumkan"}
                        </p>
                        <div className="mt-1.5 space-y-1 text-xs text-[#334155]">
                          {cv.parsedProfile.identity?.email ? (
                            <p className="flex items-center gap-1.5 truncate">
                              <Mail
                                className="h-3.5 w-3.5 shrink-0 text-[#5B6779]"
                                aria-hidden="true"
                              />
                              <span className="truncate">{cv.parsedProfile.identity.email}</span>
                            </p>
                          ) : null}
                          {cv.parsedProfile.identity?.phone ? (
                            <p className="flex items-center gap-1.5">
                              <Phone
                                className="h-3.5 w-3.5 shrink-0 text-[#5B6779]"
                                aria-hidden="true"
                              />
                              <span>{cv.parsedProfile.identity.phone}</span>
                            </p>
                          ) : null}
                          <p className="flex items-center gap-1.5">
                            <MapPin
                              className="h-3.5 w-3.5 shrink-0 text-[#5B6779]"
                              aria-hidden="true"
                            />
                            <span>
                              {cv.parsedProfile.identity?.location?.trim() || "Lokasi belum diisi"}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5B6779]">
                          Ringkasan Karier
                        </p>
                        <div className="mt-1.5 space-y-1.5 text-xs text-[#334155]">
                          <p className="flex items-center gap-2">
                            <Briefcase
                              className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                              aria-hidden="true"
                            />
                            <span>
                              Pengalaman:{" "}
                              {typeof cv.parsedProfile.years_of_experience === "number" ? (
                                <strong className="text-[#111827]">
                                  <span className="tnum-strict">
                                    {cv.parsedProfile.years_of_experience}
                                  </span>{" "}
                                  tahun
                                </strong>
                              ) : (
                                <span className="text-[#5B6779]">
                                  Fresh Graduate / Belum terdeteksi
                                </span>
                              )}
                            </span>
                          </p>
                          <p className="flex items-center gap-2">
                            <Compass
                              className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                              aria-hidden="true"
                            />
                            <span>
                              Industri:{" "}
                              <strong className="text-[#111827]">
                                {cv.parsedProfile.primary_industry?.trim() ||
                                  "Umum / Lintas Bidang"}
                              </strong>
                            </span>
                          </p>
                          <p className="flex items-center gap-2">
                            <Layers
                              className="h-3.5 w-3.5 shrink-0 text-[#0F766E]"
                              aria-hidden="true"
                            />
                            <span>
                              Target:{" "}
                              <strong className="text-[#111827]">
                                {cv.targetRole ?? "Otomatis"}
                              </strong>
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Skills */}
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#5B6779]">
                        Skill Terekstrak (
                        <span className="tnum-strict">{cv.parsedProfile.skills.length}</span>)
                      </p>
                      {cv.parsedProfile.skills.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {cv.parsedProfile.skills.map((skill) => (
                            <Chip key={skill} variant="teal">
                              {skill}
                            </Chip>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-xs text-[#5B6779]">
                          Belum ada skill spesifik terdeteksi. Klik Edit Profil untuk menambahkan.
                        </p>
                      )}
                    </div>

                    {/* Work Experiences */}
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#5B6779]">
                        Pengalaman Kerja &amp; Proyek
                      </p>
                      {(cv.parsedProfile.work_experiences?.length ?? 0) > 0 ? (
                        <div className="mt-2 space-y-2.5">
                          {cv.parsedProfile.work_experiences?.map((exp) => (
                            <div
                              key={`${exp.company ?? "exp"}-${exp.role ?? "role"}-${exp.start_date ?? "start"}-${exp.end_date ?? "end"}`}
                              className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="text-sm font-bold text-[#111827]">
                                  {exp.role || "Peran / Proyek"}
                                  {exp.company ? ` · ${exp.company}` : ""}
                                </p>
                                {exp.start_date || exp.end_date ? (
                                  <span className="text-xs font-medium text-[#5B6779]">
                                    {[exp.start_date, exp.end_date].filter(Boolean).join(" – ")}
                                  </span>
                                ) : null}
                              </div>
                              {exp.description ? (
                                <p className="mt-1.5 text-xs leading-relaxed text-[#334155]">
                                  {exp.description}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-xs text-[#5B6779]">
                          Belum ada pengalaman kerja terstruktur yang terdeteksi dari PDF.
                        </p>
                      )}
                    </div>

                    {/* Educations */}
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#5B6779]">
                        Pendidikan
                      </p>
                      {(cv.parsedProfile.educations?.length ?? 0) > 0 ? (
                        <div className="mt-2 space-y-2">
                          {cv.parsedProfile.educations?.map((edu) => (
                            <div
                              key={`${edu.institution ?? "edu"}-${edu.degree_major ?? "deg"}-${edu.start_year ?? "start"}-${edu.end_year ?? "end"}`}
                              className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="text-sm font-bold text-[#111827]">
                                  {edu.institution || "Institusi Pendidikan"}
                                </p>
                                {edu.start_year || edu.end_year ? (
                                  <span className="text-xs font-medium text-[#5B6779]">
                                    {[edu.start_year, edu.end_year].filter(Boolean).join(" – ")}
                                  </span>
                                ) : null}
                              </div>
                              {edu.degree_major ? (
                                <p className="mt-0.5 text-xs font-medium text-[#334155]">
                                  {edu.degree_major}
                                </p>
                              ) : null}
                              {edu.achievements ? (
                                <p className="mt-1 text-xs text-[#5B6779]">{edu.achievements}</p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-xs text-[#5B6779]">
                          Belum ada riwayat pendidikan terstruktur yang terdeteksi.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* 3. Review per Bagian & Loker Cocok */}
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[#111827]">
                    3. Review per Bagian &amp; Loker Cocok
                  </h2>
                  <Chip variant="match">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Semua Terbuka</span>
                  </Chip>
                </div>

                {/* All 4 Detailed Section Reviews */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <SectionReviewCard
                    title="Profil & Kontak"
                    icon={<User className="h-4 w-4" aria-hidden="true" />}
                    section={cv.sections?.profile_contact ?? cv.profileContactSection}
                  />
                  {cv.sections?.work_experience ? (
                    <SectionReviewCard
                      title="Pengalaman Kerja & Proyek"
                      icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
                      section={cv.sections.work_experience}
                    />
                  ) : null}
                  {cv.sections?.education_achievements ? (
                    <SectionReviewCard
                      title="Pendidikan & Prestasi"
                      icon={<GraduationCap className="h-4 w-4" aria-hidden="true" />}
                      section={cv.sections.education_achievements}
                    />
                  ) : null}
                  {cv.sections?.skills_target_fit ? (
                    <SectionReviewCard
                      title="Skill & Kesesuaian Target"
                      icon={<Wrench className="h-4 w-4" aria-hidden="true" />}
                      section={cv.sections.skills_target_fit}
                    />
                  ) : null}
                </div>

                {/* Unlocked: Saran Ubah Kalimat CV (Rewrites) */}
                {cv.rewrites.length > 0 ? (
                  <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                    <h3 className="text-base font-bold text-[#111827]">Saran Ubah Kalimat CV</h3>
                    <p className="mt-1 text-xs text-[#5B6779]">
                      Perbandingan kalimat awal dan usulan revisi agar pencapaian lebih terbaca
                      rekruter.
                    </p>

                    <div className="mt-4 space-y-4">
                      {cv.rewrites.map((rw) => (
                        <div
                          key={`${rw.section}-${rw.before}-${rw.after}`}
                          className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                        >
                          <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                            {rw.section}
                          </p>

                          <div className="mt-2.5 grid grid-cols-1 gap-3 md:grid-cols-2">
                            <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-[#BE123C]">
                                Sebelum
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-[#881337]">
                                {rw.before}
                              </p>
                            </div>

                            <div className="rounded-lg border border-[#86EFAC] bg-[#DCFCE7] p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-[#15803D]">
                                Sesudah
                              </p>
                              <p className="mt-1 text-xs leading-relaxed text-[#14532D]">
                                {rw.after}
                              </p>
                            </div>
                          </div>

                          {rw.rationale ? (
                            <p className="mt-2.5 text-xs leading-relaxed text-[#5B6779]">
                              <strong className="text-[#334155]">Alasan:</strong> {rw.rationale}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Unlocked: Rekomendasi Loker Cocok */}
                <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="text-base font-bold text-[#111827]">
                        Rekomendasi Loker Cocok
                      </h3>
                      <p className="mt-0.5 text-xs text-[#5B6779]">
                        Pembobotan skor: <span className="tnum-strict font-semibold">45</span>%
                        Semantik · <span className="tnum-strict font-semibold">35</span>% Skill ·{" "}
                        <span className="tnum-strict font-semibold">20</span>% Profil &amp; Level.
                      </p>
                    </div>

                    <Button
                      variant="soft"
                      size="sm"
                      disabled={isLoadingMatches || isRefreshingMatches}
                      onClick={() => void fetchMatches(true)}
                      className="min-h-[44px] shrink-0 sm:min-h-[38px]"
                    >
                      <RefreshCw
                        className={cn(
                          "h-3.5 w-3.5",
                          isRefreshingMatches ? "motion-safe:animate-spin" : "",
                        )}
                        aria-hidden="true"
                      />
                      <span>{isRefreshingMatches ? "Menyegarkan..." : "Segarkan Skor"}</span>
                    </Button>
                  </div>

                  {isLoadingMatches ? (
                    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                      <JobCardSkeleton />
                      <JobCardSkeleton />
                      <JobCardSkeleton />
                      <JobCardSkeleton />
                    </div>
                  ) : matchesError ? (
                    <div
                      role="alert"
                      className="mt-4 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4"
                    >
                      <p className="text-sm font-semibold text-[#BE123C]">{matchesError}</p>
                      <div className="mt-3">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void fetchMatches(true)}
                          className="min-h-[44px] sm:min-h-[36px]"
                        >
                          <span>Coba Lagi</span>
                        </Button>
                      </div>
                    </div>
                  ) : matches.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-6 text-center">
                      <p className="text-sm font-bold text-[#111827]">
                        Belum ada rekomendasi loker yang tersimpan
                      </p>
                      <p className="mt-1 text-xs text-[#5B6779]">
                        Tekan tombol Segarkan Skor untuk mencocokkan CV aktif dengan lowongan
                        terbaru di katalog.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => void fetchMatches(true)}
                          className="min-h-[44px] sm:min-h-[36px]"
                        >
                          <span>Hitung Kecocokan Sekarang</span>
                        </Button>
                        <Link
                          href="/jobs"
                          className={buttonVariants({
                            variant: "secondary",
                            size: "sm",
                            className: "min-h-[44px] sm:min-h-[36px]",
                          })}
                        >
                          <span>Jelajahi Katalog</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                      {matches.map((job) => (
                        <div key={job.id} className="flex flex-col">
                          <MonogramJobCard
                            job={job}
                            canBookmark
                            savedApplication={savedJobMap[job.id] ?? null}
                            onSavedChange={(jobId, next) => {
                              setSavedJobMap((prev) => {
                                const copy = { ...prev };
                                if (next) {
                                  copy[jobId] = next;
                                } else {
                                  delete copy[jobId];
                                }
                                return copy;
                              });
                            }}
                            className="flex-1 rounded-b-none border-b-0"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-[12px] border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2 text-[11px] text-[#334155]">
                            <span className="font-semibold text-[#0F766E]">
                              Rincian Skor (<span className="tnum-strict">45</span>/
                              <span className="tnum-strict">35</span>/
                              <span className="tnum-strict">20</span>)
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <span>
                                Semantik{" "}
                                <strong className="tnum-strict text-[#111827]">
                                  {Math.round(job.vectorScore)}
                                </strong>
                                %
                              </span>
                              <span>·</span>
                              <span>
                                Skill{" "}
                                <strong className="tnum-strict text-[#111827]">
                                  {Math.round(job.skillScore)}
                                </strong>
                                %
                              </span>
                              <span>·</span>
                              <span>
                                Profil{" "}
                                <strong className="tnum-strict text-[#111827]">
                                  {Math.round(job.fitScore)}
                                </strong>
                                %
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
