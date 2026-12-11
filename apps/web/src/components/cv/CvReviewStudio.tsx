"use client";

import type { CvProfileClientDto, CvReviewSectionDto, SavedJobMatchDto } from "@lamarin/db";
import { CREDIT_COSTS } from "@lamarin/db/credits";
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Coins,
  Compass,
  Download,
  Edit3,
  Eye,
  FilePenLine,
  FileText,
  FileUp,
  Gift,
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
import { CreditConfirmDialog } from "@/components/credits/CreditConfirmDialog";
import {
  PdfDocumentPreview,
  type PdfPreviewSource,
  PdfReaderModal,
} from "@/components/cv/PdfDocumentPreview";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { JobCardSkeleton, SkeletonBox } from "@/components/ui/Skeleton";
import {
  CREDITS_UPDATED_EVENT,
  computeFileSha256Hex,
  dispatchCreditsUpdated,
} from "@/lib/credits/client";
import { type PdfInspectionResult, validatePdfFileHeader } from "@/lib/cv/pdf-preview";

export interface CvReviewStudioProps {
  initialCv: CvProfileClientDto | null;
  initialMatches?: SavedJobMatchDto[];
  userEmail: string;
  initialSavedJobMap?: Record<string, SavedBookmarkRef>;
  preferredRoles?: readonly string[];
  preferredSalaryMin?: number | null;
  initialCreditBalance?: number | null;
  cvReviewCost?: number;
  cvBuilderCost?: number;
  aiDisabledMessage?: string | null;
}

const MAX_PDF_BYTES = 3 * 1024 * 1024;
const QUICK_TARGET_ROLES = [
  "Backend Engineer",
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
    creditsCharged?: number;
    creditBalance?: number;
    referralRewarded?: boolean;
    referralBonusCredits?: number;
  };
  error?: {
    code?: string;
    message?: string;
    details?: {
      balance?: number;
      refunded?: boolean;
      creditBalance?: number;
    };
  };
}

interface PatchCvApiResponse {
  data?: CvProfileClientDto;
  meta?: {
    reembedAttempted?: boolean;
    embeddingUpdated?: boolean;
    embeddingWarning?: string;
  };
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

export function CvReviewStudio({
  initialCv,
  initialMatches,
  userEmail,
  initialSavedJobMap = {},
  preferredRoles = [],
  preferredSalaryMin = null,
  initialCreditBalance = null,
  cvReviewCost = CREDIT_COSTS.CV_REVIEW,
  cvBuilderCost = CREDIT_COSTS.CV_BUILDER,
  aiDisabledMessage = null,
}: CvReviewStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileSelectionSeqRef = useRef(0);
  const pdfBytesCacheRef = useRef<Map<string, Uint8Array>>(new Map());
  const pdfInFlightRef = useRef<Map<string, Promise<Uint8Array>>>(new Map());
  const pdfCacheEpochRef = useRef(0);

  const [cv, setCv] = useState<CvProfileClientDto | null>(initialCv);
  const [creditBalance, setCreditBalance] = useState<number | null>(initialCreditBalance);
  const [liveCvReviewCost, setLiveCvReviewCost] = useState<number>(cvReviewCost);
  const [liveAiDisabledMessage, setLiveAiDisabledMessage] = useState<string | null>(
    aiDisabledMessage,
  );
  const [savedJobMap, setSavedJobMap] =
    useState<Record<string, SavedBookmarkRef>>(initialSavedJobMap);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preFlightPdfError, setPreFlightPdfError] = useState<string | null>(null);
  const [pdfModalMode, setPdfModalMode] = useState<"selected" | "active" | null>(null);
  const [targetRoleInput, setTargetRoleInput] = useState<string>(
    initialCv?.targetRole ?? preferredRoles[0] ?? "",
  );
  const [isDragActive, setIsDragActive] = useState(false);

  const quickTargetRoles = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const role of preferredRoles) {
      const clean = role.trim();
      const lower = clean.toLowerCase();
      if (clean.length > 0 && !seen.has(lower)) {
        seen.add(lower);
        merged.push(clean);
      }
    }
    for (const fallbackRole of QUICK_TARGET_ROLES) {
      if (fallbackRole === "Otomatis") {
        continue;
      }
      const lower = fallbackRole.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        merged.push(fallbackRole);
      }
    }
    merged.push("Otomatis");
    return merged;
  }, [preferredRoles]);

  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [confirmNewOpen, setConfirmNewOpen] = useState(false);
  const [duplicateDialogState, setDuplicateDialogState] = useState<{
    existingCv: CvProfileClientDto;
    sameTargetRole: boolean;
    file: File;
    targetRole: string;
  } | null>(null);
  const [isActivatingExisting, setIsActivatingExisting] = useState(false);
  const [insufficientCreditsError, setInsufficientCreditsError] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStep, setAnalyzeStep] = useState<1 | 2 | 3>(1);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  useEffect(() => {
    setCreditBalance(initialCreditBalance);
  }, [initialCreditBalance]);

  useEffect(() => {
    setLiveCvReviewCost(cvReviewCost);
  }, [cvReviewCost]);

  useEffect(() => {
    setLiveAiDisabledMessage(aiDisabledMessage);
  }, [aiDisabledMessage]);

  useEffect(() => {
    function handleCreditsUpdated(event: Event) {
      const custom = event as CustomEvent<{ balance?: number }>;
      if (typeof custom.detail?.balance === "number" && Number.isFinite(custom.detail.balance)) {
        setCreditBalance(custom.detail.balance);
      }
    }

    window.addEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
    return () => window.removeEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
  }, []);

  const [extractTab, setExtractTab] = useState<"structured" | "pdf" | "raw">("structured");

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
  const [profileSaveWarning, setProfileSaveWarning] = useState<string | null>(null);

  // Job matches state (when unlocked)
  const [matches, setMatches] = useState<SavedJobMatchDto[]>(() => initialMatches ?? []);
  const [isLoadingMatches, setIsLoadingMatches] = useState(false);
  const [isRefreshingMatches, setIsRefreshingMatches] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [hasLoadedMatchesForCvId, setHasLoadedMatchesForCvId] = useState<string | null>(() =>
    initialCv?.id && initialMatches && initialMatches.length > 0 ? initialCv.id : null,
  );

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

  const loadRemotePdfBytes = useCallback((cvId: string): Promise<Uint8Array> => {
    const cached = pdfBytesCacheRef.current.get(cvId);
    if (cached && cached.byteLength > 0) {
      return Promise.resolve(cached);
    }

    const existing = pdfInFlightRef.current.get(cvId);
    if (existing) {
      return existing;
    }

    const epoch = pdfCacheEpochRef.current;

    const fetchPromise = (async () => {
      const res = await fetch(`/api/cv/${encodeURIComponent(cvId)}/file`, {
        method: "GET",
        cache: "no-store",
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(
          errJson?.error?.message ??
            (res.status === 404
              ? "Berkas PDF asli tidak ditemukan di penyimpanan."
              : "Gagal memuat pratinjau file PDF."),
        );
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (epoch === pdfCacheEpochRef.current && bytes.byteLength > 0) {
        pdfBytesCacheRef.current.set(cvId, bytes);
      }
      return bytes;
    })();

    pdfInFlightRef.current.set(cvId, fetchPromise);
    void fetchPromise
      .finally(() => {
        if (pdfInFlightRef.current.get(cvId) === fetchPromise) {
          pdfInFlightRef.current.delete(cvId);
        }
      })
      .catch(() => {});

    return fetchPromise;
  }, []);

  const activeRemotePdfSource = useMemo<PdfPreviewSource | null>(() => {
    if (!cv) {
      return null;
    }
    return {
      kind: "remote",
      cvId: cv.id,
      fileName: cv.fileName,
      hasStoredFile: cv.hasStoredFile,
      cachedBytes: pdfBytesCacheRef.current.get(cv.id) ?? null,
      loadBytes: () => loadRemotePdfBytes(cv.id),
    };
  }, [cv, loadRemotePdfBytes]);

  const modalSource = useMemo<PdfPreviewSource | null>(() => {
    if (pdfModalMode === "selected" && selectedFile) {
      return { kind: "file", file: selectedFile };
    }
    if (pdfModalMode === "active" && cv) {
      return {
        kind: "remote",
        cvId: cv.id,
        fileName: cv.fileName,
        hasStoredFile: cv.hasStoredFile,
        cachedBytes: pdfBytesCacheRef.current.get(cv.id) ?? null,
        loadBytes: () => loadRemotePdfBytes(cv.id),
      };
    }
    return null;
  }, [pdfModalMode, selectedFile, cv, loadRemotePdfBytes]);

  const handlePdfInspectionResult = useCallback((result: PdfInspectionResult) => {
    if (result.ok) {
      setPreFlightPdfError(null);
    } else {
      setPreFlightPdfError(result.message);
    }
  }, []);

  const handleFilePicked = useCallback(async (file: File | null) => {
    if (!file) {
      return;
    }

    fileSelectionSeqRef.current += 1;
    const seq = fileSelectionSeqRef.current;

    setUploadError(null);
    setInsufficientCreditsError(false);
    setUploadNotice(null);
    setPreFlightPdfError(null);

    const validationError = validateSelectedPdf(file);
    if (validationError) {
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setUploadError(validationError);
      return;
    }

    const hasValidHeader = await validatePdfFileHeader(file).catch(() => false);
    if (fileSelectionSeqRef.current !== seq) {
      return;
    }
    if (!hasValidHeader) {
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setUploadError(
        "File yang dipilih bukan dokumen PDF asli (%PDF- tidak ditemukan). Ekspor ulang sebagai PDF yang valid.",
      );
      return;
    }

    setSelectedFile(file);
  }, []);

  useEffect(() => {
    function handleWindowPaste(event: ClipboardEvent) {
      if (
        isAnalyzing ||
        isCheckingDuplicate ||
        confirmNewOpen ||
        duplicateDialogState ||
        pdfModalMode
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }

      const files = event.clipboardData?.files;
      if (!files || files.length === 0) {
        return;
      }
      const pastedFile = files[0];
      if (!pastedFile) {
        return;
      }
      if (pastedFile.type === "application/pdf" || pastedFile.name.toLowerCase().endsWith(".pdf")) {
        event.preventDefault();
        void handleFilePicked(pastedFile);
      }
    }

    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [
    confirmNewOpen,
    duplicateDialogState,
    handleFilePicked,
    isAnalyzing,
    isCheckingDuplicate,
    pdfModalMode,
  ]);

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    const droppedFile = event.dataTransfer.files?.[0] ?? null;
    void handleFilePicked(droppedFile);
  };

  const executeActivateExisting = async (cvId: string) => {
    if (isActivatingExisting) {
      return;
    }
    setIsActivatingExisting(true);
    setUploadError(null);
    setInsufficientCreditsError(false);

    try {
      const res = await fetch("/api/cv/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cvId }),
      });

      const json = (await res.json().catch(() => null)) as {
        data?: {
          cv?: CvProfileClientDto;
          creditBalance?: number;
        };
        error?: {
          message?: string;
        };
      } | null;

      if (!res.ok || !json?.data?.cv) {
        setUploadError(json?.error?.message ?? "Gagal memuat hasil analisis CV sebelumnya.");
        setDuplicateDialogState(null);
        return;
      }

      if (typeof json.data.creditBalance === "number") {
        setCreditBalance(json.data.creditBalance);
        dispatchCreditsUpdated(json.data.creditBalance);
      }

      fileSelectionSeqRef.current += 1;
      setCv(json.data.cv);
      setDuplicateDialogState(null);
      setSelectedFile(null);
      setPreFlightPdfError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setHasLoadedMatchesForCvId(null);
      setMatches([]);
      setIsEditingProfile(false);
      setConfirmDeleteOpen(false);
      setUploadNotice("Hasil AI CV Review sebelumnya dimuat instan secara gratis (0 kredit).");
    } catch {
      setUploadError("Koneksi terputus saat memuat hasil CV lama. Coba lagi sebentar.");
      setDuplicateDialogState(null);
    } finally {
      setIsActivatingExisting(false);
    }
  };

  const executeAnalyzeCv = async (
    fileToUpload: File,
    cleanedTarget: string,
    forceReanalyze = false,
  ) => {
    setConfirmNewOpen(false);
    setDuplicateDialogState(null);
    setUploadError(null);
    setInsufficientCreditsError(false);
    setUploadNotice(null);
    setIsAnalyzing(true);

    const cacheEpoch = pdfCacheEpochRef.current;

    try {
      const uploadedBytesPromise = fileToUpload
        .arrayBuffer()
        .then((buf) => new Uint8Array(buf))
        .catch(() => null);

      const formData = new FormData();
      formData.append("file", fileToUpload);
      if (cleanedTarget.length > 0) {
        formData.append("targetRole", cleanedTarget);
      }
      if (forceReanalyze) {
        formData.append("forceReanalyze", "1");
      }

      const res = await fetch("/api/cv/analyze", {
        method: "POST",
        body: formData,
      });

      const json = (await res.json().catch(() => null)) as AnalyzeApiResponse | null;

      const updatedErrBalance =
        json?.error?.details?.creditBalance ?? json?.error?.details?.balance;
      if (typeof updatedErrBalance === "number" && Number.isFinite(updatedErrBalance)) {
        setCreditBalance(updatedErrBalance);
        dispatchCreditsUpdated(updatedErrBalance);
      }

      if (!res.ok || !json?.data?.cv) {
        const refundNote = json?.error?.details?.refunded
          ? ` (${liveCvReviewCost} kredit telah dikembalikan ke saldomu.)`
          : "";

        if (res.status === 402 || json?.error?.code === "INSUFFICIENT_CREDITS") {
          setInsufficientCreditsError(true);
          setUploadError(
            json?.error?.message ??
              `Saldo kredit tidak mencukupi untuk AI CV Review (${liveCvReviewCost} kredit). Klaim misi harian atau lakukan top up.`,
          );
          return;
        }
        if (res.status === 409) {
          setUploadError(
            (json?.error?.message ??
              "Analisis CV sebelumnya masih berjalan. Tunggu beberapa detik lalu coba lagi.") +
              refundNote,
          );
          return;
        }
        if (res.status === 429) {
          setUploadError(
            (json?.error?.message ?? "Terlalu banyak permintaan dalam waktu singkat. Coba lagi.") +
              refundNote,
          );
          return;
        }
        if (res.status === 400 || res.status === 422) {
          setUploadError(
            (json?.error?.message ??
              "PDF tidak dapat dibaca. Pastikan PDF berisi teks (atau hasil ekspor Canva yang terbaca) dan maksimal 3 MB.") +
              refundNote,
          );
          return;
        }
        if (res.status === 503) {
          setUploadError(
            (json?.error?.message ??
              "Layanan AI CV Review sedang padat sementara. Silakan coba lagi sebentar.") +
              refundNote,
          );
          return;
        }
        setUploadError(
          (json?.error?.message ?? "Gagal menganalisis CV. Silakan coba lagi.") + refundNote,
        );
        return;
      }

      if (typeof json.data.creditBalance === "number") {
        setCreditBalance(json.data.creditBalance);
        dispatchCreditsUpdated(json.data.creditBalance);
      }

      const nextCv = json.data.cv;
      const uploadedBytes = await uploadedBytesPromise;
      if (
        cacheEpoch === pdfCacheEpochRef.current &&
        uploadedBytes &&
        uploadedBytes.byteLength > 0
      ) {
        pdfBytesCacheRef.current.set(nextCv.id, uploadedBytes);
      }

      fileSelectionSeqRef.current += 1;
      setCv(nextCv);
      setSelectedFile(null);
      setPreFlightPdfError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setHasLoadedMatchesForCvId(null);
      setMatches([]);
      setIsEditingProfile(false);
      setConfirmDeleteOpen(false);

      const referralNote =
        typeof json.data.referralBonusCredits === "number" && json.data.referralBonusCredits > 0
          ? ` Selamat! Bonus referral +${json.data.referralBonusCredits} kredit ikut masuk ke dompetmu.`
          : "";

      if (json.data.cached) {
        setUploadNotice(
          `CV yang sama ditemukan — hasil review dimuat instan tanpa biaya kredit.${referralNote}`,
        );
      } else if (json.data.usedFallbackAnalysis) {
        setUploadNotice(
          `Review dasar berhasil disusun. Kamu tetap dapat meninjau skor dan mengedit profil.${referralNote}`,
        );
      } else if (json.data.usedOcrFallback) {
        setUploadNotice(
          `Teks PDF berhasil diekstrak dengan mode pemulihan lanjutan.${referralNote}`,
        );
      } else {
        const charged = json.data.creditsCharged ?? liveCvReviewCost;
        const costTag = charged > 0 ? ` (-${charged} kredit)` : " (Gratis)";
        setUploadNotice(
          `AI CV Review selesai${costTag}! Skor lengkap & 30 lowongan paling cocok langsung terbuka.${referralNote}`,
        );
      }
    } catch {
      setUploadError("Koneksi terputus saat memproses CV. Periksa internetmu lalu coba lagi.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyzeSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUploadError(null);
    setInsufficientCreditsError(false);
    setUploadNotice(null);

    const cleanedTarget = targetRoleInput.trim();

    if (!selectedFile) {
      setUploadError("Pilih file PDF CV terlebih dahulu sebelum memulai AI CV Review.");
      return;
    }

    const validationError = validateSelectedPdf(selectedFile);
    if (validationError) {
      setUploadError(validationError);
      return;
    }

    if (preFlightPdfError) {
      setUploadError(preFlightPdfError);
      return;
    }

    setIsCheckingDuplicate(true);
    let featureEnabledAfterCheck = !liveAiDisabledMessage;
    let maintenanceMessageAfterCheck = liveAiDisabledMessage;

    try {
      const sha256 = await computeFileSha256Hex(selectedFile);
      if (sha256) {
        const dupRes = await fetch("/api/cv/check-duplicate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileSha256: sha256,
            targetRole: cleanedTarget.length > 0 ? cleanedTarget : undefined,
          }),
        });

        const dupJson = (await dupRes.json().catch(() => null)) as {
          data?: {
            exactMatch?: CvProfileClientDto | null;
            anySameFileMatch?: CvProfileClientDto | null;
            creditBalance?: number;
            requiredCredits?: number;
            isEnabled?: boolean;
            maintenanceMessage?: string | null;
          };
        } | null;

        if (typeof dupJson?.data?.creditBalance === "number") {
          setCreditBalance(dupJson.data.creditBalance);
          dispatchCreditsUpdated(dupJson.data.creditBalance);
        }

        if (typeof dupJson?.data?.requiredCredits === "number") {
          setLiveCvReviewCost(Math.max(0, dupJson.data.requiredCredits));
        }

        if (typeof dupJson?.data?.isEnabled === "boolean") {
          featureEnabledAfterCheck = dupJson.data.isEnabled;
          if (!dupJson.data.isEnabled) {
            maintenanceMessageAfterCheck =
              dupJson.data.maintenanceMessage ??
              "Layanan AI CV Review sedang dalam pemeliharaan sementara. Silakan coba lagi sebentar lagi.";
            setLiveAiDisabledMessage(maintenanceMessageAfterCheck);
          } else {
            maintenanceMessageAfterCheck = null;
            setLiveAiDisabledMessage(null);
          }
        }

        const matchedCv = dupJson?.data?.exactMatch ?? dupJson?.data?.anySameFileMatch ?? null;
        if (dupRes.ok && matchedCv) {
          setDuplicateDialogState({
            existingCv: matchedCv,
            sameTargetRole: Boolean(dupJson?.data?.exactMatch),
            file: selectedFile,
            targetRole: cleanedTarget,
          });
          return;
        }
      }
    } catch {
      // Fall through to normal credit confirmation modal
    } finally {
      setIsCheckingDuplicate(false);
    }

    if (!featureEnabledAfterCheck) {
      setUploadError(
        maintenanceMessageAfterCheck ??
          "Layanan AI CV Review sedang dalam pemeliharaan sementara. Silakan coba lagi sebentar lagi.",
      );
      return;
    }

    setConfirmNewOpen(true);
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

      pdfCacheEpochRef.current += 1;
      pdfBytesCacheRef.current.clear();
      pdfInFlightRef.current.clear();
      fileSelectionSeqRef.current += 1;
      setCv(null);
      setMatches([]);
      setHasLoadedMatchesForCvId(null);
      setSelectedFile(null);
      setPreFlightPdfError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setPdfModalMode(null);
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
    setProfileSaveWarning(null);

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
      if (
        json.meta?.reembedAttempted &&
        !json.meta?.embeddingUpdated &&
        json.meta?.embeddingWarning
      ) {
        setProfileSaveSuccess(null);
        setProfileSaveWarning(json.meta.embeddingWarning);
      } else {
        setProfileSaveWarning(null);
        setProfileSaveSuccess("Perubahan profil tersimpan dan skor kecocokan siap diperbarui.");
      }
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

  const pipelineSteps = useMemo(
    () => [
      {
        step: 1 as const,
        label: "1. PDF → Teks Mentah",
        hint: "Ekstrak isi PDF hingga 3 MB",
      },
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
    ],
    [],
  );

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
    <div className="mx-auto w-full max-w-[1640px] overflow-x-clip px-4 py-5 sm:px-5 lg:px-6 lg:py-6">
      {/* Header Band */}
      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Chip variant="teal">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Privasi Terjaga · <span className="tnum-strict">{liveCvReviewCost}</span> Kredit /
                  Analisis Baru
                </span>
              </Chip>
              <Link
                href="/credits"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-xs font-bold text-[#92400E] transition-colors hover:bg-[#FEF3C7] sm:min-h-0 sm:px-3 sm:py-1"
              >
                <Coins className="h-3.5 w-3.5 text-[#D97706]" aria-hidden="true" />
                <span>
                  Saldo:{" "}
                  <span className="tnum-strict">
                    {typeof creditBalance === "number" ? creditBalance : "..."}
                  </span>{" "}
                  Kredit
                </span>
              </Link>
              <span className="truncate text-xs font-medium text-[#5B6779]">{userEmail}</span>
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              AI CV Review
            </h1>
            <p className="mt-1.5 max-w-[680px] text-sm leading-relaxed text-[#5B6779]">
              Unggah file CV berformat PDF (maks. 3 MB). Skor lengkap 4 bagian, saran perbaikan
              kalimat, dan 30 lowongan paling cocok langsung terbuka.
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2 md:items-end">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Link
                href={cv ? "/cv/builder?from=active-cv" : "/cv/builder"}
                prefetch={false}
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "min-h-[44px] w-full sm:w-auto",
                })}
              >
                <FilePenLine className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
                <span>{cv ? "Rapikan di CV Builder" : "Buat CV ATS dengan AI"}</span>
              </Link>

              {cv ? (
                <Link
                  href="/cv/share"
                  className={buttonVariants({
                    variant: "soft",
                    size: "lg",
                    className: "min-h-[44px] w-full sm:w-auto",
                  })}
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Kartu Skor Sosmed</span>
                </Link>
              ) : (
                <Button
                  variant="secondary"
                  size="lg"
                  disabled
                  className="min-h-[44px] w-full sm:w-auto"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Kartu Skor Sosmed</span>
                </Button>
              )}
            </div>
            {!cv ? (
              <span className="text-[11px] text-[#5B6779]">
                Siapkan CV dulu untuk mengunduh kartu skor
              </span>
            ) : null}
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
        {/* Left Column: PDF File Intake + Active File + Privacy */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <h2 className="text-base font-bold text-[#111827]">1. Unggah File CV (PDF)</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
              Unggah file CV PDF kamu (mendukung PDF teks maupun ekspor Canva/pindai) agar{" "}
              <span className="font-semibold text-[#111827]">AI CV Review</span> dapat menilai
              kelayakan dan kecocokan lowongan.
            </p>

            <form onSubmit={handleAnalyzeSubmit} className="mt-4 space-y-4">
              <section
                aria-label="Area unggah file PDF CV"
                onDragEnter={(e) => {
                  e.preventDefault();
                  setIsDragActive(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragActive(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsDragActive(false);
                  }
                }}
                onDrop={handleDrop}
                className={cn(
                  "rounded-xl border-2 border-dashed transition-colors",
                  selectedFile ? "p-3.5 text-left sm:p-4" : "p-5 text-center",
                  isDragActive
                    ? "border-[#0F766E] bg-[#F0FDFA]"
                    : selectedFile
                      ? preFlightPdfError
                        ? "border-[#FECDD3] bg-[#FFF1F2]/60"
                        : "border-[#86EFAC] bg-[#DCFCE7]/25"
                      : "border-[#CBD5E1] bg-[#F9FAFB] focus-within:border-[#0F766E] hover:border-[#0F766E]/60",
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
                    e.currentTarget.value = "";
                    void handleFilePicked(picked);
                  }}
                />

                {selectedFile ? (
                  <div className="space-y-3">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                          <FileText className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-[#111827]">
                            {selectedFile.name}
                          </p>
                          {selectedFileSize ? (
                            <p
                              className={cn(
                                "text-xs font-medium",
                                preFlightPdfError ? "text-[#BE123C]" : "text-[#15803D]",
                              )}
                            >
                              {preFlightPdfError ? "Periksa dokumen PDF" : "Siap dianalisis"} ·{" "}
                              <span className="tnum-strict">{selectedFileSize.value}</span>{" "}
                              {selectedFileSize.unit}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <label
                          htmlFor="cv-pdf-input"
                          className={buttonVariants({
                            variant: "secondary",
                            size: "sm",
                            className: "min-h-[44px] cursor-pointer sm:min-h-[36px]",
                          })}
                        >
                          <span>Ganti PDF</span>
                        </label>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="min-h-[44px] sm:min-h-[36px]"
                          onClick={() => {
                            fileSelectionSeqRef.current += 1;
                            setSelectedFile(null);
                            setPreFlightPdfError(null);
                            setUploadError(null);
                            setInsufficientCreditsError(false);
                            setUploadNotice(null);
                            if (fileInputRef.current) {
                              fileInputRef.current.value = "";
                            }
                          }}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Batal</span>
                        </Button>
                      </div>
                    </div>

                    <PdfDocumentPreview
                      source={{ kind: "file", file: selectedFile }}
                      variant="compact"
                      onInspectionResult={handlePdfInspectionResult}
                      onExpand={() => setPdfModalMode("selected")}
                    />
                  </div>
                ) : (
                  <label
                    htmlFor="cv-pdf-input"
                    className="flex cursor-pointer flex-col items-center justify-center py-1"
                  >
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                      <FileUp className="h-5 w-5" aria-hidden="true" />
                    </div>

                    <div className="mt-3 space-y-1">
                      <p className="text-sm font-semibold text-[#111827]">
                        Tarik file PDF ke sini, tempel, atau klik untuk memilih
                      </p>
                      <p className="text-xs text-[#5B6779]">
                        Format .pdf · Maks. 3 MB &amp; 15 halaman · Mendukung PDF Canva &amp; hasil
                        pindai.
                      </p>
                    </div>

                    <span
                      className={buttonVariants({
                        variant: "soft",
                        size: "sm",
                        className: "mt-4 min-h-[44px] sm:min-h-[38px]",
                      })}
                    >
                      Pilih File PDF
                    </span>
                  </label>
                )}
              </section>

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
                  placeholder="Contoh: Backend Engineer, Data Analyst, Product Manager..."
                  className="mt-1.5 h-11 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none sm:h-10 sm:min-h-[40px]"
                />

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {quickTargetRoles.map((role) => {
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
                          "inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors sm:min-h-[32px] sm:min-w-0 sm:px-2.5",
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
                  className="space-y-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words">{uploadError}</span>
                  </div>
                  {insufficientCreditsError ? (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <Link
                        href="/credits#misi"
                        className={buttonVariants({
                          variant: "secondary",
                          size: "sm",
                          className: "min-h-[44px] sm:min-h-[38px]",
                        })}
                      >
                        <Gift className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                        <span>Klaim Misi Gratis</span>
                      </Link>
                      <Link
                        href="/credits#topup"
                        className={buttonVariants({
                          variant: "primary",
                          size: "sm",
                          className: "min-h-[44px] sm:min-h-[38px]",
                        })}
                      >
                        <span>Top Up Kredit</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {uploadNotice ? (
                <div className="flex items-start gap-2 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-3 text-xs font-medium text-[#15803D]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-words">{uploadNotice}</span>
                </div>
              ) : null}

              {preFlightPdfError && !uploadError ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    File PDF belum dapat diproses AI. Perbaiki atau ganti file PDF di atas untuk
                    melanjutkan.
                  </span>
                </div>
              ) : null}

              {liveAiDisabledMessage ? (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs font-medium text-[#B45309]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{liveAiDisabledMessage}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={
                  isAnalyzing ||
                  isCheckingDuplicate ||
                  !selectedFile ||
                  Boolean(preFlightPdfError) ||
                  Boolean(liveAiDisabledMessage)
                }
                className="min-h-[44px] w-full"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isCheckingDuplicate
                    ? "Memeriksa Riwayat PDF..."
                    : isAnalyzing
                      ? "Sedang Menganalisis CV..."
                      : liveCvReviewCost > 0
                        ? `Mulai AI CV Review (-${liveCvReviewCost} Kredit)`
                        : "Mulai AI CV Review (Gratis)"}
                </span>
              </Button>
            </form>
          </section>

          {/* AI CV Builder Cross-Entry */}
          <section className="rounded-2xl border border-[#CBD5E1] bg-white p-5 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                  Belum Punya File PDF ATS?
                </p>
                <h2 className="mt-1 text-sm font-bold text-[#111827]">
                  {cv
                    ? "Rapikan Profil ke Format CV ATS 1-Kolom"
                    : "Susun CV ATS Standar Rekruter dengan AI"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                  {cv
                    ? "Gunakan data CV aktifmu untuk langsung menghasilkan PDF ATS 1-kolom (3 pilihan template, dukung Bahasa Indonesia & Inggris). Edit manual & ganti template selalu gratis."
                    : "Isi poin ringkas dari pengalaman atau proyekmu—AI merapikannya tanpa mengarang fakta. Unduh PDF ATS instan & gratis untuk edit ulang."}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                <FilePenLine className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>

            <div className="mt-3.5">
              <Link
                href={cv ? "/cv/builder?from=active-cv" : "/cv/builder"}
                prefetch={false}
                className={buttonVariants({
                  variant: "soft",
                  size: "md",
                  className: "min-h-[44px] w-full justify-between sm:min-h-[40px]",
                })}
              >
                <span>
                  {cv
                    ? `Buka CV Builder (${cvBuilderCost} Kredit AI)`
                    : `Mulai Buat CV ATS (${cvBuilderCost} Kredit AI)`}
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </section>

          {/* Active File Card */}
          {cv ? (
            <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div className="flex items-start gap-3.5">
                {activeRemotePdfSource ? (
                  <PdfDocumentPreview
                    source={activeRemotePdfSource}
                    variant="thumbnail"
                    onExpand={() => setPdfModalMode("active")}
                  />
                ) : null}

                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5B6779]">
                    CV Aktif Saat Ini
                  </p>
                  <p className="mt-0.5 truncate text-sm font-bold text-[#111827]">
                    {cv.sourceType === "builder" ? cv.label : (cv.fileName ?? "Profil_CV.pdf")}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {activeFileSize ? (
                      <Chip variant="neutral">
                        <span className="tnum-strict">{activeFileSize.value}</span>{" "}
                        <span>{activeFileSize.unit}</span>
                      </Chip>
                    ) : null}
                    <Chip variant="teal">
                      <span>{cv.sourceType === "builder" ? "CV Builder ATS" : "PDF"}</span>
                    </Chip>
                    <Chip variant="match">
                      <span>Review Lengkap Aktif</span>
                    </Chip>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {cv.sourceType === "builder" ? (
                  <Link
                    href="/cv/builder"
                    prefetch={false}
                    className={buttonVariants({
                      variant: "soft",
                      size: "sm",
                      className: "min-h-[44px] sm:min-h-[38px]",
                    })}
                  >
                    <FilePenLine className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit di CV Builder</span>
                  </Link>
                ) : null}
                {cv.hasStoredFile !== false || pdfBytesCacheRef.current.has(cv.id) ? (
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => setPdfModalMode("active")}
                    className="min-h-[44px] sm:min-h-[38px]"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Lihat File PDF</span>
                  </Button>
                ) : (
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
                    <span>Lihat Teks PDF</span>
                  </Button>
                )}

                {cv.hasStoredFile !== false ? (
                  <a
                    href={`/api/cv/${encodeURIComponent(cv.id)}/file?download=1`}
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className: "min-h-[44px] sm:min-h-[38px]",
                    })}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Unduh</span>
                  </a>
                ) : null}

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
                      ? "Langkah 1/3: Mengekstrak teks dari file PDF..."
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
                  AI akan mengekstrak profilmu dari file PDF CV, menilai 4 pilar utama di bawah ini,
                  lalu mencocokkannya dengan lowongan kerja aktif.
                </p>
                <div className="mt-5 flex flex-wrap gap-2.5">
                  <Button
                    variant="soft"
                    size="lg"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px]"
                  >
                    <FileUp className="h-4 w-4" aria-hidden="true" />
                    <span>Pilih File PDF CV</span>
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

                  <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <div
                      role="tablist"
                      aria-label="Mode tampilan data CV"
                      className="grid w-full grid-cols-3 rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-1 sm:inline-flex sm:w-auto"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={extractTab === "structured"}
                        onClick={() => setExtractTab("structured")}
                        className={cn(
                          "inline-flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center rounded-md px-1.5 py-1.5 text-center text-[11px] font-semibold leading-tight transition-colors sm:min-h-[36px] sm:whitespace-nowrap sm:px-3 sm:text-xs",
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
                        aria-selected={extractTab === "pdf"}
                        onClick={() => setExtractTab("pdf")}
                        className={cn(
                          "inline-flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center rounded-md px-1.5 py-1.5 text-center text-[11px] font-semibold leading-tight transition-colors sm:min-h-[36px] sm:whitespace-nowrap sm:px-3 sm:text-xs",
                          extractTab === "pdf"
                            ? "bg-white text-[#0F766E] shadow-xs"
                            : "text-[#5B6779] hover:text-[#111827]",
                        )}
                      >
                        Dokumen PDF
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={extractTab === "raw"}
                        onClick={() => setExtractTab("raw")}
                        className={cn(
                          "inline-flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center rounded-md px-1.5 py-1.5 text-center text-[11px] font-semibold leading-tight transition-colors sm:min-h-[36px] sm:whitespace-nowrap sm:px-3 sm:text-xs",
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
                          setProfileSaveWarning(null);
                        }}
                        className="min-h-[44px] w-full sm:min-h-[36px] sm:w-auto"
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

                {profileSaveWarning ? (
                  <div
                    role="status"
                    className="mt-4 flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs font-medium text-[#B45309]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{profileSaveWarning}</span>
                  </div>
                ) : null}

                {extractTab === "pdf" && activeRemotePdfSource ? (
                  <PdfDocumentPreview
                    source={activeRemotePdfSource}
                    variant="panel"
                    openTabUrl={
                      cv.hasStoredFile !== false
                        ? `/api/cv/${encodeURIComponent(cv.id)}/file`
                        : null
                    }
                    downloadUrl={
                      cv.hasStoredFile !== false
                        ? `/api/cv/${encodeURIComponent(cv.id)}/file?download=1`
                        : null
                    }
                    onExpand={() => setPdfModalMode("active")}
                    onSwitchToRawText={() => setExtractTab("raw")}
                    className="mt-4"
                  />
                ) : extractTab === "raw" ? (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center justify-between text-xs text-[#5B6779]">
                      <span>Hasil konversi teks PDF</span>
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
                                <span className="text-[#5B6779]">Belum terdeteksi</span>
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
                            preferredSalaryMin={preferredSalaryMin}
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

      <CreditConfirmDialog
        open={confirmNewOpen}
        title="Konfirmasi AI CV Review"
        description={`File CV "${selectedFile?.name ?? "CV.pdf"}" akan diekstrak, dievaluasi 4 bagian oleh AI, dan langsung dicocokkan ke katalog lowongan aktif.`}
        costCredits={liveCvReviewCost}
        currentBalance={creditBalance}
        isSubmitting={isAnalyzing}
        confirmLabel={`Mulai Analisis (-${liveCvReviewCost} Kredit)`}
        onClose={() => {
          if (!isAnalyzing) {
            setConfirmNewOpen(false);
          }
        }}
        onConfirm={() => {
          if (selectedFile) {
            void executeAnalyzeCv(selectedFile, targetRoleInput.trim(), false);
          }
        }}
      />

      {duplicateDialogState ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cv-duplicate-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#042F2E]/50 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-proof sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                  <FileText className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="cv-duplicate-modal-title" className="text-base font-bold text-[#111827]">
                    File PDF Ini Pernah Kamu Analisis
                  </h2>
                  <p className="text-xs font-medium text-[#0F766E]">
                    Hemat kredit dengan memuat hasil yang sudah tersimpan
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isActivatingExisting || isAnalyzing}
                onClick={() => setDuplicateDialogState(null)}
                aria-label="Tutup dialog CV duplikat"
                className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#5B6779] hover:bg-[#F1F5F9] hover:text-[#111827] sm:h-10 sm:w-10"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 text-xs text-[#334155]">
              <p className="font-semibold text-[#111827]">
                {duplicateDialogState.existingCv.fileName ?? duplicateDialogState.file.name}
              </p>
              <p className="mt-1">
                Skor tersimpan:{" "}
                <strong className="tnum-strict text-[#0F766E]">
                  {Math.round(duplicateDialogState.existingCv.overallScore)}/100
                </strong>
                {duplicateDialogState.existingCv.targetRole
                  ? ` · Target: ${duplicateDialogState.existingCv.targetRole}`
                  : ""}
              </p>
              {!duplicateDialogState.sameTargetRole ? (
                <p className="mt-1.5 text-[11px] text-[#B45309]">
                  Target pekerjaan yang kamu ketik saat ini berbeda. Kamu tetap bisa membuka hasil
                  lama secara gratis, atau menjalankan analisis ulang untuk target baru (-
                  <span className="tnum-strict">{liveCvReviewCost}</span> kredit).
                </p>
              ) : null}
            </div>

            <div className="mt-5 space-y-2.5">
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={isActivatingExisting || isAnalyzing}
                onClick={() => void executeActivateExisting(duplicateDialogState.existingCv.id)}
                className="min-h-[44px] w-full"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isActivatingExisting
                    ? "Memuat Hasil Lama..."
                    : "Lihat Hasil Lama (Gratis · 0 Kredit)"}
                </span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={
                  isActivatingExisting ||
                  isAnalyzing ||
                  Boolean(liveAiDisabledMessage) ||
                  (typeof creditBalance === "number" && creditBalance < liveCvReviewCost)
                }
                onClick={() =>
                  void executeAnalyzeCv(
                    duplicateDialogState.file,
                    duplicateDialogState.targetRole,
                    true,
                  )
                }
                className="min-h-[44px] w-full"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Analisis Ulang Sekarang (-{liveCvReviewCost} Kredit)</span>
              </Button>

              {typeof creditBalance === "number" && creditBalance < liveCvReviewCost ? (
                <p className="text-center text-[11px] text-[#B45309]">
                  Saldo kreditmu (<span className="tnum-strict">{creditBalance}</span>) belum cukup
                  untuk analisis ulang berbayar.{" "}
                  <Link
                    href="/credits#misi"
                    className="inline-flex min-h-[44px] items-center font-semibold underline sm:min-h-0"
                  >
                    Klaim misi / Top up
                  </Link>
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <PdfReaderModal
        open={pdfModalMode !== null}
        title={
          pdfModalMode === "selected"
            ? (selectedFile?.name ?? "Pratinjau CV PDF")
            : (cv?.fileName ?? "Profil_CV.pdf")
        }
        subtitle={
          pdfModalMode === "selected"
            ? "Pratinjau file PDF sebelum analisis AI"
            : "Dokumen PDF CV aktif tersimpan"
        }
        source={modalSource}
        openTabUrl={
          pdfModalMode === "active" && cv && cv.hasStoredFile !== false
            ? `/api/cv/${encodeURIComponent(cv.id)}/file`
            : null
        }
        downloadUrl={
          pdfModalMode === "active" && cv && cv.hasStoredFile !== false
            ? `/api/cv/${encodeURIComponent(cv.id)}/file?download=1`
            : null
        }
        onClose={() => setPdfModalMode(null)}
      />
    </div>
  );
}
