"use client";

import {
  buildInitialBuilderDoc,
  type CvBuilderLintReport,
  lintCvBuilderDocument,
  MAX_BUILDER_INPUT_CHARS,
  stripLeadingFirstPersonPronouns,
} from "@lamarin/ai/cv-builder-client";
import type {
  CvBuilderBulletItem,
  CvBuilderCertificationEntry,
  CvBuilderDocument,
  CvBuilderEducationEntry,
  CvBuilderExperienceEntry,
  CvBuilderProjectEntry,
  CvBuilderSectionKey,
  CvBuilderTemplateKey,
  CvProfileClientDto,
} from "@lamarin/db";
import { CREDIT_COSTS } from "@lamarin/db/credits";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Download,
  FileCheck2,
  FolderGit2,
  GraduationCap,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Wand2,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CreditConfirmDialog } from "@/components/credits/CreditConfirmDialog";
import { CvBuilderAtsPreview } from "@/components/cv/CvBuilderAtsPreview";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { CREDITS_UPDATED_EVENT, dispatchCreditsUpdated } from "@/lib/credits/client";
import { generateAndDownloadBuilderPdf } from "@/lib/cv/builder-fonts";

export interface ActiveSourceCvSummary {
  id: string;
  label: string;
  sourceType: string;
  targetRole: string | null;
}

export interface CvBuilderWorkspaceProps {
  initialBuilderDoc: CvBuilderDocument;
  initialActiveBuilderCv: CvProfileClientDto | null;
  activeSourceCvSummary: ActiveSourceCvSummary | null;
  freshPrefillFromActiveCvDoc: CvBuilderDocument | null;
  userEmail: string;
  initialCreditBalance: number | null;
  cvBuilderCost?: number;
  aiDisabledMessage?: string | null;
  preferredRoles?: readonly string[];
  preferFromActiveCvQuery?: boolean;
}

interface BuilderGenerateResponse {
  data?: {
    cv: CvProfileClientDto;
    builderDoc: CvBuilderDocument;
    lintReport: CvBuilderLintReport;
    creditsCharged?: number;
    creditBalance?: number;
    resolvedTargetRole?: string;
    flaggedNeedsReviewCount?: number;
    suggestedSkillsCount?: number;
    referralRewarded?: boolean;
    referralBonusCredits?: number;
  };
  error?: {
    code?: string;
    message?: string;
    details?: {
      refunded?: boolean;
      creditBalance?: number;
    };
  };
}

interface BuilderSaveOrPatchResponse {
  data?: {
    cv: CvProfileClientDto;
    builderDoc: CvBuilderDocument;
    lintReport: CvBuilderLintReport;
  };
  meta?: {
    reembedAttempted?: boolean;
    embeddingUpdated?: boolean;
    embeddingWarning?: string;
  };
  error?: {
    message?: string;
  };
}

const TEMPLATE_OPTIONS: ReadonlyArray<{
  key: CvBuilderTemplateKey;
  title: string;
  hint: string;
}> = [
  {
    key: "classic-ats",
    title: "Klasik ATS",
    hint: "Judul tengah formal · Cocok semua industri & korporat",
  },
  {
    key: "fresh-grad-project",
    title: "Fresh Grad Proyek",
    hint: "Pendidikan & proyek menonjol · Ideal mahasiswa/lulusan baru",
  },
  {
    key: "modern-minimal",
    title: "Minimalis Modern",
    hint: "Aksen teal tipis · Bersih untuk startup & digital",
  },
];

const QUICK_ROLES = [
  "Backend Engineer",
  "Frontend Developer",
  "Data Analyst",
  "UI/UX Designer",
  "Product Management",
  "Digital Marketing",
] as const;

const PLACEHOLDER_REGEX = /\[(?:isi\s+angka[^\]]*|fill\s+in\s+metric[^\]]*|X%)\]/i;

function computeClientCharTotal(doc: CvBuilderDocument): number {
  let total =
    doc.identity.fullName.length +
    doc.identity.email.length +
    doc.identity.phone.length +
    doc.identity.city.length +
    (doc.targetRole?.length ?? 0) +
    doc.summary.text.length;
  for (const exp of doc.experiences) {
    total += exp.company.length + exp.role.length + exp.rawNotes.length;
    total += exp.bullets.map((b) => b.text).join("").length;
  }
  for (const proj of doc.projects) {
    total += proj.name.length + proj.rawNotes.length;
    total += proj.bullets.map((b) => b.text).join("").length;
  }
  for (const edu of doc.educations) {
    total += edu.institution.length + edu.degreeMajor.length + (edu.achievements?.length ?? 0);
  }
  total +=
    doc.skills.technical.join(" ").length +
    doc.skills.tools.join(" ").length +
    doc.skills.softOrDomain.join(" ").length;
  return total;
}

function makeLocalDraftStorageKey(email: string): string {
  return `lamarin_cv_builder_draft_v1_${email.trim().toLowerCase() || "user"}`;
}

function makeRandomId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function CvBuilderWorkspace({
  initialBuilderDoc,
  initialActiveBuilderCv,
  activeSourceCvSummary,
  freshPrefillFromActiveCvDoc,
  userEmail,
  initialCreditBalance,
  cvBuilderCost = CREDIT_COSTS.CV_BUILDER,
  aiDisabledMessage = null,
  preferredRoles = [],
  preferFromActiveCvQuery = false,
}: CvBuilderWorkspaceProps) {
  const [doc, setDoc] = useState<CvBuilderDocument>(initialBuilderDoc);
  const [savedCv, setSavedCv] = useState<CvProfileClientDto | null>(initialActiveBuilderCv);
  const [creditBalance, setCreditBalance] = useState<number | null>(initialCreditBalance);
  const [mobilePane, setMobilePane] = useState<"editor" | "preview">("editor");

  // Local draft restore state
  const storageKey = useMemo(() => makeLocalDraftStorageKey(userEmail), [userEmail]);
  const [pendingRestorableDraft, setPendingRestorableDraft] = useState<CvBuilderDocument | null>(
    null,
  );
  const [localSavedLabel, setLocalSavedLabel] = useState<string | null>(null);
  const [hasUnsavedServerChanges, setHasUnsavedServerChanges] = useState<boolean>(false);

  // Progressive disclosure toggles (Anti-fatigue Level 2)
  const [showSocialLinks, setShowSocialLinks] = useState<boolean>(
    Boolean(
      initialBuilderDoc.identity.linkedinUrl?.trim() ||
        initialBuilderDoc.identity.portfolioUrl?.trim(),
    ),
  );
  const [showSummaryEditor, setShowSummaryEditor] = useState<boolean>(
    Boolean(initialBuilderDoc.summary.text.trim() || initialBuilderDoc.lastAiGeneratedAt),
  );
  const [showProjectsSection, setShowProjectsSection] = useState<boolean>(
    initialBuilderDoc.projects.length > 0,
  );
  const [showCertificationsSection, setShowCertificationsSection] = useState<boolean>(
    initialBuilderDoc.certifications.length > 0,
  );
  const [expandedToolsExpIds, setExpandedToolsExpIds] = useState<Record<string, boolean>>({});
  const [expandedGpaEduIds, setExpandedGpaEduIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const edu of initialBuilderDoc.educations) {
      if (edu.gpa?.trim() || edu.achievements?.trim()) {
        initial[edu.id] = true;
      }
    }
    return initial;
  });

  // Tag input states
  const [skillInput, setSkillInput] = useState("");
  const [toolInput, setToolInput] = useState("");
  const [languageInput, setLanguageInput] = useState("");
  const [expToolInputs, setExpToolInputs] = useState<Record<string, string>>({});

  // Action states
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);

  const firstUnverifiedRef = useRef<HTMLDivElement | null>(null);

  const quickRoles = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const role of [...preferredRoles, ...QUICK_ROLES]) {
      const clean = role.trim();
      const lower = clean.toLowerCase();
      if (clean && !seen.has(lower)) {
        seen.add(lower);
        merged.push(clean);
      }
    }
    return merged.slice(0, 7);
  }, [preferredRoles]);

  const lintReport = useMemo(() => lintCvBuilderDocument(doc), [doc]);
  const totalInputChars = useMemo(() => computeClientCharTotal(doc), [doc]);
  const isEducationFirst = useMemo(() => {
    const eduIdx = doc.sectionOrder.indexOf("education");
    const expIdx = doc.sectionOrder.indexOf("experience");
    return eduIdx >= 0 && expIdx >= 0 && eduIdx < expIdx;
  }, [doc.sectionOrder]);

  useEffect(() => {
    function handleCreditsUpdated(event: Event) {
      const detail = (event as CustomEvent<{ balance?: number }>).detail;
      if (typeof detail?.balance === "number" && Number.isFinite(detail.balance)) {
        setCreditBalance(detail.balance);
      }
    }
    window.addEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
    return () => window.removeEventListener(CREDITS_UPDATED_EVENT, handleCreditsUpdated);
  }, []);

  // Check localStorage on mount for unsaved local draft
  useEffect(() => {
    if (preferFromActiveCvQuery) {
      return;
    }
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as { savedAt?: string; document?: CvBuilderDocument };
      if (parsed.document?.version !== 1) {
        return;
      }
      if (JSON.stringify(parsed.document) !== JSON.stringify(initialBuilderDoc)) {
        setPendingRestorableDraft(parsed.document);
      }
    } catch {
      // Ignore corrupt storage
    }
  }, [initialBuilderDoc, preferFromActiveCvQuery, storageKey]);

  // Debounced autosave to localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            savedAt: new Date().toISOString(),
            document: doc,
          }),
        );
        setLocalSavedLabel("Tersimpan lokal di perangkat");
      } catch {
        // Ignore quota errors
      }
    }, 450);

    return () => window.clearTimeout(timer);
  }, [doc, storageKey]);

  const updateDoc = useCallback((updater: (prev: CvBuilderDocument) => CvBuilderDocument) => {
    setDoc((prev) => updater(prev));
    setHasUnsavedServerChanges(true);
    setActionError(null);
  }, []);

  const handleToggleEducationFirst = (preferEduFirst: boolean) => {
    updateDoc((prev) => {
      const filtered = prev.sectionOrder.filter((s) => s !== "education" && s !== "experience");
      const summaryIndex = filtered.indexOf("summary");
      const insertAt = summaryIndex >= 0 ? summaryIndex + 1 : 0;
      const pair: CvBuilderSectionKey[] = preferEduFirst
        ? ["education", "experience"]
        : ["experience", "education"];
      const nextOrder = [...filtered.slice(0, insertAt), ...pair, ...filtered.slice(insertAt)];
      return {
        ...prev,
        sectionOrder: nextOrder,
      };
    });
  };

  const handleApplyFix = (
    fixAction: NonNullable<CvBuilderLintReport["checks"][number]["fixAction"]>,
  ) => {
    if (fixAction === "enable_compact") {
      updateDoc((prev) => ({ ...prev, density: "compact" }));
      setActionNotice("Mode Kompak diaktifkan agar CV lebih hemat ruang ke 1 halaman.");
      return;
    }
    if (fixAction === "remove_pronouns") {
      updateDoc((prev) => ({
        ...prev,
        summary: {
          ...prev.summary,
          text: stripLeadingFirstPersonPronouns(prev.summary.text),
        },
        experiences: prev.experiences.map((exp) => ({
          ...exp,
          bullets: exp.bullets.map((b) => ({
            ...b,
            text: stripLeadingFirstPersonPronouns(b.text),
          })),
        })),
        projects: prev.projects.map((proj) => ({
          ...proj,
          bullets: proj.bullets.map((b) => ({
            ...b,
            text: stripLeadingFirstPersonPronouns(b.text),
          })),
        })),
      }));
      setActionNotice("Kata ganti 'Saya/Kami/I' di awal poin berhasil dirapikan.");
      return;
    }
    if (fixAction === "verify_metrics") {
      setMobilePane("editor");
      window.setTimeout(() => {
        firstUnverifiedRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return;
    }
    if (fixAction === "add_target_role") {
      setMobilePane("editor");
      document.getElementById("builder-target-role")?.focus();
    }
  };

  const handleResetToActiveSource = () => {
    if (!freshPrefillFromActiveCvDoc) {
      return;
    }
    setDoc(freshPrefillFromActiveCvDoc);
    setHasUnsavedServerChanges(true);
    setPendingRestorableDraft(null);
    setShowProjectsSection(freshPrefillFromActiveCvDoc.projects.length > 0);
    setShowCertificationsSection(freshPrefillFromActiveCvDoc.certifications.length > 0);
    setShowSummaryEditor(Boolean(freshPrefillFromActiveCvDoc.summary.text.trim()));
    setActionNotice("Data dari CV aktif berhasil dimuat ulang ke editor.");
    setActionError(null);
  };

  const handleResetBlank = () => {
    const cleanBlank = buildInitialBuilderDoc({
      profileDefaults: {
        fullName: doc.identity.fullName,
        email: doc.identity.email,
        preferredCity: doc.identity.city,
        preferredRole: null,
      },
    });
    setDoc(cleanBlank);
    setSavedCv(null);
    setHasUnsavedServerChanges(false);
    setPendingRestorableDraft(null);
    setShowProjectsSection(false);
    setShowCertificationsSection(false);
    setShowSummaryEditor(false);
    setActionNotice("Editor direset ke draf baru dengan identitas utamamu.");
    setActionError(null);
  };

  const validateBeforeSubmit = (): boolean => {
    if (doc.identity.fullName.trim().length < 2) {
      setActionError("Isi Nama Lengkap terlebih dahulu pada bagian Identitas.");
      setMobilePane("editor");
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(doc.identity.email.trim())) {
      setActionError("Pastikan alamat Email Aktif valid.");
      setMobilePane("editor");
      return false;
    }
    if (totalInputChars > MAX_BUILDER_INPUT_CHARS) {
      setActionError(
        `Total panjang teks (${totalInputChars.toLocaleString("id-ID")} karakter) melebihi batas aman ${MAX_BUILDER_INPUT_CHARS.toLocaleString("id-ID")} karakter.`,
      );
      return false;
    }
    const hasContent =
      doc.experiences.some(
        (e) =>
          e.role.trim() ||
          e.company.trim() ||
          e.rawNotes.trim() ||
          e.bullets.some((b) => b.text.trim()),
      ) ||
      doc.projects.some(
        (p) => p.name.trim() || p.rawNotes.trim() || p.bullets.some((b) => b.text.trim()),
      ) ||
      doc.educations.some((edu) => edu.institution.trim() || edu.degreeMajor.trim()) ||
      doc.skills.technical.length > 0 ||
      doc.skills.tools.length > 0;
    if (!hasContent) {
      setActionError(
        "Isi minimal satu pengalaman, proyek, pendidikan, atau keahlian sebelum melanjutkan.",
      );
      setMobilePane("editor");
      return false;
    }
    return true;
  };

  const handleOpenGenerateConfirm = () => {
    setActionError(null);
    setActionNotice(null);
    if (!validateBeforeSubmit()) {
      return;
    }
    setConfirmOpen(true);
  };

  const executeAiGenerate = async () => {
    setIsGeneratingAi(true);
    setActionError(null);
    setActionNotice(null);
    setActionWarning(null);

    try {
      const clientRequestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : makeRandomId("req");

      const response = await fetch("/api/cv/builder/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRequestId,
          document: doc,
        }),
      });

      const payload = (await response.json()) as BuilderGenerateResponse;

      if (!response.ok || !payload.data) {
        if (typeof payload.error?.details?.creditBalance === "number") {
          setCreditBalance(payload.error.details.creditBalance);
          dispatchCreditsUpdated(payload.error.details.creditBalance);
        }
        setActionError(payload.error?.message ?? "Gagal menyusun CV dengan AI. Silakan coba lagi.");
        return;
      }

      const nextDoc = payload.data.builderDoc;
      setDoc(nextDoc);
      setSavedCv(payload.data.cv);
      setHasUnsavedServerChanges(false);
      setShowSummaryEditor(true);
      setShowProjectsSection(nextDoc.projects.length > 0);
      setShowCertificationsSection(nextDoc.certifications.length > 0);

      if (typeof payload.data.creditBalance === "number") {
        setCreditBalance(payload.data.creditBalance);
        dispatchCreditsUpdated(payload.data.creditBalance);
      }

      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }

      const verifyNote =
        (payload.data.flaggedNeedsReviewCount ?? 0) > 0
          ? ` Periksa ${payload.data.flaggedNeedsReviewCount} poin bertanda kuning sebelum ekspor PDF.`
          : " Seluruh poin siap ditinjau dan diunduh.";
      const referralNote = payload.data.referralRewarded
        ? ` Bonus referral +${payload.data.referralBonusCredits ?? 0} kredit berhasil masuk!`
        : "";

      setActionNotice(
        `CV ATS selesai disusun & disimpan sebagai profil aktif.${verifyNote}${referralNote}`,
      );
      setMobilePane("preview");
    } catch {
      setActionError(
        "Koneksi terputus saat menghubungi server AI. Periksa jaringanmu lalu coba lagi.",
      );
    } finally {
      setIsGeneratingAi(false);
      setConfirmOpen(false);
    }
  };

  const handleSaveManual = async (): Promise<boolean> => {
    setActionError(null);
    setActionNotice(null);
    setActionWarning(null);
    if (!validateBeforeSubmit()) {
      return false;
    }

    setIsSavingManual(true);
    try {
      const endpoint = savedCv
        ? `/api/cv/builder/${encodeURIComponent(savedCv.id)}`
        : "/api/cv/builder/save";
      const method = savedCv ? "PATCH" : "POST";

      const response = await fetch(endpoint, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ document: doc }),
      });

      const payload = (await response.json()) as BuilderSaveOrPatchResponse;
      if (!response.ok || !payload.data) {
        setActionError(
          payload.error?.message ?? "Gagal menyimpan perubahan CV. Silakan coba lagi.",
        );
        return false;
      }

      setDoc(payload.data.builderDoc);
      setSavedCv(payload.data.cv);
      setHasUnsavedServerChanges(false);
      if (payload.meta?.embeddingWarning) {
        setActionWarning(payload.meta.embeddingWarning);
      }
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }
      setActionNotice("Perubahan CV tersimpan ke akun LamarIn (0 kredit).");
      return true;
    } catch {
      setActionError("Gagal terhubung ke server saat menyimpan CV. Draf lokalmu tetap aman.");
      return false;
    } finally {
      setIsSavingManual(false);
    }
  };

  const handleDownloadPdf = async () => {
    setActionError(null);
    if (doc.identity.fullName.trim().length < 2) {
      setActionError("Isi Nama Lengkap sebelum mengunduh file PDF.");
      return;
    }

    setIsDownloadingPdf(true);
    try {
      const filename = await generateAndDownloadBuilderPdf(doc);
      if (lintReport.unverifiedBulletsCount > 0) {
        setActionWarning(
          `File ${filename} terunduh. Ingat: masih ada ${lintReport.unverifiedBulletsCount} poin bertanda kuning yang perlu dicek.`,
        );
      } else {
        setActionNotice(`File ${filename} berhasil dibuat (format PDF ATS 1-kolom).`);
      }
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : "Gagal membuat file PDF di browser. Silakan coba lagi.",
      );
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Array helpers
  const addExperience = () => {
    updateDoc((prev) => ({
      ...prev,
      experiences: [
        ...prev.experiences,
        {
          id: makeRandomId("exp"),
          role: "",
          company: "",
          location: null,
          startDate: "",
          endDate: "",
          isCurrent: false,
          entryType: "work",
          rawNotes: "",
          toolsUsed: [],
          bullets: [],
        },
      ],
    }));
  };

  const updateExperience = (expId: string, patch: Partial<CvBuilderExperienceEntry>) => {
    updateDoc((prev) => ({
      ...prev,
      experiences: prev.experiences.map((exp) => (exp.id === expId ? { ...exp, ...patch } : exp)),
    }));
  };

  const removeExperience = (expId: string) => {
    updateDoc((prev) => ({
      ...prev,
      experiences: prev.experiences.filter((exp) => exp.id !== expId),
    }));
  };

  const addExperienceBullet = (expId: string) => {
    updateDoc((prev) => ({
      ...prev,
      experiences: prev.experiences.map((exp) =>
        exp.id === expId
          ? {
              ...exp,
              bullets: [
                ...exp.bullets,
                {
                  id: makeRandomId(`${exp.id}_b`),
                  text: "",
                  provenance: "user",
                  verifiedByUser: true,
                },
              ],
            }
          : exp,
      ),
    }));
  };

  const updateBulletInExperience = (
    expId: string,
    bulletId: string,
    patch: Partial<CvBuilderBulletItem>,
  ) => {
    updateDoc((prev) => ({
      ...prev,
      experiences: prev.experiences.map((exp) =>
        exp.id === expId
          ? {
              ...exp,
              bullets: exp.bullets.map((b) => (b.id === bulletId ? { ...b, ...patch } : b)),
            }
          : exp,
      ),
    }));
  };

  const removeBulletFromExperience = (expId: string, bulletId: string) => {
    updateDoc((prev) => ({
      ...prev,
      experiences: prev.experiences.map((exp) =>
        exp.id === expId
          ? {
              ...exp,
              bullets: exp.bullets.filter((b) => b.id !== bulletId),
            }
          : exp,
      ),
    }));
  };

  const addProject = () => {
    setShowProjectsSection(true);
    updateDoc((prev) => ({
      ...prev,
      projects: [
        ...prev.projects,
        {
          id: makeRandomId("proj"),
          name: "",
          role: null,
          url: null,
          period: null,
          rawNotes: "",
          toolsUsed: [],
          bullets: [],
        },
      ],
    }));
  };

  const updateProject = (projId: string, patch: Partial<CvBuilderProjectEntry>) => {
    updateDoc((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id === projId ? { ...p, ...patch } : p)),
    }));
  };

  const removeProject = (projId: string) => {
    updateDoc((prev) => ({
      ...prev,
      projects: prev.projects.filter((p) => p.id !== projId),
    }));
  };

  const addEducation = () => {
    updateDoc((prev) => ({
      ...prev,
      educations: [
        ...prev.educations,
        {
          id: makeRandomId("edu"),
          institution: "",
          degreeMajor: "",
          location: null,
          startYear: null,
          endYear: null,
          gpa: null,
          showGpa: false,
          achievements: null,
        },
      ],
    }));
  };

  const updateEducation = (eduId: string, patch: Partial<CvBuilderEducationEntry>) => {
    updateDoc((prev) => ({
      ...prev,
      educations: prev.educations.map((e) => (e.id === eduId ? { ...e, ...patch } : e)),
    }));
  };

  const removeEducation = (eduId: string) => {
    updateDoc((prev) => ({
      ...prev,
      educations: prev.educations.filter((e) => e.id !== eduId),
    }));
  };

  const addCertification = () => {
    setShowCertificationsSection(true);
    updateDoc((prev) => ({
      ...prev,
      certifications: [
        ...prev.certifications,
        {
          id: makeRandomId("cert"),
          name: "",
          issuer: null,
          year: null,
        },
      ],
    }));
  };

  const updateCertification = (certId: string, patch: Partial<CvBuilderCertificationEntry>) => {
    updateDoc((prev) => ({
      ...prev,
      certifications: prev.certifications.map((c) => (c.id === certId ? { ...c, ...patch } : c)),
    }));
  };

  const removeCertification = (certId: string) => {
    updateDoc((prev) => ({
      ...prev,
      certifications: prev.certifications.filter((c) => c.id !== certId),
    }));
  };

  const addSkillTag = (category: "technical" | "tools" | "languages", rawValue: string) => {
    const items = rawValue
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= 60);
    if (items.length === 0) {
      return;
    }
    updateDoc((prev) => {
      const existing = prev.skills[category];
      const seen = new Set(existing.map((s) => s.toLowerCase()));
      const merged = [...existing];
      for (const item of items) {
        if (!seen.has(item.toLowerCase())) {
          seen.add(item.toLowerCase());
          merged.push(item);
        }
      }
      return {
        ...prev,
        skills: {
          ...prev.skills,
          [category]: merged.slice(0, 40),
        },
      };
    });
  };

  const removeSkillTag = (
    category: "technical" | "tools" | "softOrDomain" | "languages",
    value: string,
  ) => {
    updateDoc((prev) => ({
      ...prev,
      skills: {
        ...prev.skills,
        [category]: prev.skills[category].filter((item) => item !== value),
      },
    }));
  };

  const acceptSuggestedSkill = (skill: string) => {
    updateDoc((prev) => {
      const seen = new Set(prev.skills.technical.map((s) => s.toLowerCase()));
      const nextTechnical = seen.has(skill.toLowerCase())
        ? prev.skills.technical
        : [...prev.skills.technical, skill];
      return {
        ...prev,
        skills: {
          ...prev.skills,
          technical: nextTechnical,
          suggestedFromAi: prev.skills.suggestedFromAi.filter((s) => s !== skill),
        },
      };
    });
  };

  const handleTagInputKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    category: "technical" | "tools" | "languages",
    value: string,
    clearFn: () => void,
  ) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addSkillTag(category, value);
      clearFn();
    }
  };

  let assignedFirstUnverifiedRef = false;

  return (
    <div className="mx-auto w-full max-w-[1640px] overflow-x-clip px-4 py-5 pb-24 sm:px-5 lg:px-6 lg:py-6 lg:pb-10">
      {/* Header Band */}
      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/cv"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#F8FAFC] hover:text-[#111827]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Studio CV</span>
              </Link>

              <Chip variant="teal">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  <span className="tnum-strict">{cvBuilderCost}</span> Kredit AI · Edit &amp; PDF
                  Gratis
                </span>
              </Chip>

              <Link
                href="/credits"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3 py-1 text-xs font-bold text-[#92400E] transition-colors hover:bg-[#FEF3C7]"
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

              {localSavedLabel || savedCv ? (
                <span className="text-[11px] font-medium text-[#5B6779]">
                  {savedCv && !hasUnsavedServerChanges
                    ? "Tersimpan di profil LamarIn"
                    : (localSavedLabel ?? "Draf lokal")}
                </span>
              ) : null}
            </div>

            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl">
              AI CV Builder ATS
            </h1>
            <p className="mt-1.5 max-w-[740px] text-sm leading-relaxed text-[#5B6779]">
              Isi catatan pengalamanmu dengan singkat—AI merapikan kalimat bergaya rekruter tanpa
              mengarang fakta. Bebas ganti 3 template ATS, edit ulang, dan unduh PDF asli{" "}
              <strong className="text-[#111827]">0 kredit</strong>.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {savedCv || doc.identity.fullName.trim().length >= 2 ? (
              <Button
                variant="secondary"
                size="md"
                disabled={isSavingManual || isGeneratingAi}
                onClick={() => void handleSaveManual()}
                className="min-h-[44px] sm:min-h-[40px]"
              >
                {isSavingManual ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{savedCv ? "Simpan Edit (0 cr)" : "Simpan Draf (0 cr)"}</span>
              </Button>
            ) : null}

            <Button
              variant="primary"
              size="md"
              disabled={isDownloadingPdf}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[44px] sm:min-h-[40px]"
            >
              {isDownloadingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Unduh PDF ATS</span>
            </Button>
          </div>
        </div>
      </section>

      {/* Restorable Local Draft Prompt */}
      {pendingRestorableDraft ? (
        <div
          role="status"
          className="mt-4 flex flex-col gap-3 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0F766E]">Draf Lokal Belum Disimpan Ditemukan</p>
            <p className="mt-0.5 text-xs text-[#115E59]">
              Kamu memiliki suntingan terakhir di perangkat ini yang belum dikirim ke server.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setDoc(pendingRestorableDraft);
                setPendingRestorableDraft(null);
                setHasUnsavedServerChanges(true);
              }}
              className="min-h-[40px]"
            >
              <span>Pulihkan Draf Lokal</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPendingRestorableDraft(null);
                try {
                  window.localStorage.removeItem(storageKey);
                } catch {
                  // Ignore
                }
              }}
              className="min-h-[40px]"
            >
              <span>Abaikan</span>
            </Button>
          </div>
        </div>
      ) : null}

      {/* Feedback Banners */}
      {actionError ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs font-medium text-[#BE123C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-relaxed">{actionError}</span>
        </div>
      ) : null}

      {actionWarning ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs font-medium text-[#B45309]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-relaxed">{actionWarning}</span>
        </div>
      ) : null}

      {actionNotice ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-3.5 text-xs font-medium text-[#15803D]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-relaxed">{actionNotice}</span>
        </div>
      ) : null}

      {aiDisabledMessage ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs font-medium text-[#92400E]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-relaxed">
            {aiDisabledMessage} Kamu tetap bisa mengedit manual dan mengunduh PDF ATS secara gratis.
          </span>
        </div>
      ) : null}

      {/* Mobile Tab Switcher (< lg) */}
      <div
        role="tablist"
        aria-label="Tampilan CV Builder"
        className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-[#E5E7EB] bg-white p-1 shadow-card lg:hidden"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "editor"}
          onClick={() => setMobilePane("editor")}
          className={cn(
            "min-h-[44px] cursor-pointer rounded-lg text-xs font-bold transition-colors",
            mobilePane === "editor"
              ? "bg-[#0F766E] text-white"
              : "text-[#5B6779] hover:text-[#111827]",
          )}
        >
          1. Isi &amp; Edit CV
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "preview"}
          onClick={() => setMobilePane("preview")}
          className={cn(
            "min-h-[44px] cursor-pointer rounded-lg text-xs font-bold transition-colors",
            mobilePane === "preview"
              ? "bg-[#0F766E] text-white"
              : "text-[#5B6779] hover:text-[#111827]",
          )}
        >
          2. Pratinjau &amp; PDF ({lintReport.overallScore}/100)
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: STRUCTURED EDITOR */}
        <div
          className={cn(
            "min-w-0 space-y-5 lg:col-span-7",
            mobilePane === "preview" ? "hidden lg:block" : "block",
          )}
        >
          {/* Active Source Utility Bar */}
          {activeSourceCvSummary || savedCv ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3 text-xs shadow-card">
              <div className="min-w-0">
                <span className="font-semibold text-[#111827]">
                  Sumber awal:{" "}
                  {activeSourceCvSummary
                    ? `${activeSourceCvSummary.label} (${activeSourceCvSummary.sourceType === "builder" ? "Builder" : "PDF"})`
                    : "Draf Baru"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {freshPrefillFromActiveCvDoc ? (
                  <button
                    type="button"
                    onClick={handleResetToActiveSource}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                    <span>Muat Data CV Aktif</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleResetBlank}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 text-xs font-semibold text-[#5B6779] hover:bg-[#F1F5F9] hover:text-[#111827]"
                >
                  <span>Mulai Draf Kosong</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* SECTION 1: BAHASA & TARGET POSISI */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                  <Layers className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    1. Target Posisi &amp; Bahasa CV
                  </h2>
                  <p className="text-xs text-[#5B6779]">
                    Menentukan bahasa judul CV, gaya kalimat AI, dan prioritas kata kunci.
                  </p>
                </div>
              </div>

              {/* Language Segmented Control */}
              <fieldset
                aria-label="Bahasa output CV"
                className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-1"
              >
                <button
                  type="button"
                  onClick={() => updateDoc((prev) => ({ ...prev, language: "id" }))}
                  className={cn(
                    "min-h-[38px] cursor-pointer rounded-md px-3 text-xs font-bold transition-colors sm:min-h-[34px]",
                    doc.language === "id"
                      ? "bg-white text-[#0F766E] shadow-xs"
                      : "text-[#5B6779] hover:text-[#111827]",
                  )}
                >
                  Bahasa Indonesia
                </button>
                <button
                  type="button"
                  onClick={() => updateDoc((prev) => ({ ...prev, language: "en" }))}
                  className={cn(
                    "min-h-[38px] cursor-pointer rounded-md px-3 text-xs font-bold transition-colors sm:min-h-[34px]",
                    doc.language === "en"
                      ? "bg-white text-[#0F766E] shadow-xs"
                      : "text-[#5B6779] hover:text-[#111827]",
                  )}
                >
                  English
                </button>
              </fieldset>
            </div>

            <div className="mt-4">
              <label
                htmlFor="builder-target-role"
                className="block text-xs font-semibold text-[#111827]"
              >
                Target Posisi yang Dilamar
              </label>
              <input
                id="builder-target-role"
                type="text"
                maxLength={140}
                value={doc.targetRole ?? ""}
                onChange={(e) =>
                  updateDoc((prev) => ({
                    ...prev,
                    targetRole: e.target.value,
                  }))
                }
                placeholder="Contoh: Backend Engineer, Data Analyst, Staff Administrasi"
                className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {quickRoles.map((role) => {
                  const isSelected =
                    (doc.targetRole ?? "").trim().toLowerCase() === role.toLowerCase();
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => updateDoc((prev) => ({ ...prev, targetRole: role }))}
                      className={cn(
                        "min-h-[34px] cursor-pointer rounded-full border px-2.5 text-[11px] font-semibold transition-colors",
                        isSelected
                          ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                          : "border-[#E5E7EB] bg-[#F9FAFB] text-[#5B6779] hover:border-[#CBD5E1] hover:text-[#111827]",
                      )}
                    >
                      {role}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* SECTION 2: IDENTITAS & KONTAK */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <User className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#111827]">2. Identitas &amp; Kontak</h2>
                <p className="text-xs text-[#5B6779]">
                  Tanpa foto, tanggal lahir, maupun NIK agar lolos penyaringan ATS bebas bias.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="builder-full-name"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  Nama Lengkap *
                </label>
                <input
                  id="builder-full-name"
                  type="text"
                  maxLength={160}
                  value={doc.identity.fullName}
                  onChange={(e) =>
                    updateDoc((prev) => ({
                      ...prev,
                      identity: { ...prev.identity, fullName: e.target.value },
                    }))
                  }
                  placeholder="Nama sesuai ijazah/profesional"
                  className="mt-1 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="builder-email"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  Email Aktif *
                </label>
                <input
                  id="builder-email"
                  type="email"
                  maxLength={200}
                  value={doc.identity.email}
                  onChange={(e) =>
                    updateDoc((prev) => ({
                      ...prev,
                      identity: { ...prev.identity, email: e.target.value },
                    }))
                  }
                  placeholder="nama@email.com"
                  className="mt-1 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="builder-phone"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  No. HP / WhatsApp
                </label>
                <input
                  id="builder-phone"
                  type="tel"
                  maxLength={50}
                  value={doc.identity.phone}
                  onChange={(e) =>
                    updateDoc((prev) => ({
                      ...prev,
                      identity: { ...prev.identity, phone: e.target.value },
                    }))
                  }
                  placeholder="0812-3456-7890"
                  className="mt-1 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="builder-city"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  Kota Domisili
                </label>
                <input
                  id="builder-city"
                  type="text"
                  maxLength={120}
                  value={doc.identity.city}
                  onChange={(e) =>
                    updateDoc((prev) => ({
                      ...prev,
                      identity: { ...prev.identity, city: e.target.value },
                    }))
                  }
                  placeholder="Jakarta Selatan"
                  className="mt-1 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>

            {!showSocialLinks ? (
              <button
                type="button"
                onClick={() => setShowSocialLinks(true)}
                className="mt-3 inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tambah Tautan LinkedIn / Portofolio (Opsional)</span>
              </button>
            ) : (
              <div className="mt-3.5 grid grid-cols-1 gap-3.5 border-t border-[#F1F5F9] pt-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="builder-linkedin"
                    className="block text-xs font-semibold text-[#111827]"
                  >
                    URL / Handle LinkedIn
                  </label>
                  <input
                    id="builder-linkedin"
                    type="text"
                    maxLength={240}
                    value={doc.identity.linkedinUrl ?? ""}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        identity: { ...prev.identity, linkedinUrl: e.target.value || null },
                      }))
                    }
                    placeholder="linkedin.com/in/nama-kamu"
                    className="mt-1 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="builder-portfolio"
                    className="block text-xs font-semibold text-[#111827]"
                  >
                    Portofolio / GitHub
                  </label>
                  <input
                    id="builder-portfolio"
                    type="text"
                    maxLength={240}
                    value={doc.identity.portfolioUrl ?? ""}
                    onChange={(e) =>
                      updateDoc((prev) => ({
                        ...prev,
                        identity: { ...prev.identity, portfolioUrl: e.target.value || null },
                      }))
                    }
                    placeholder="github.com/username atau domain.com"
                    className="mt-1 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </section>

          {/* SECTION 3: PENGALAMAN KERJA / MAGANG / ORGANISASI */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                  <Briefcase className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-[#111827]">
                    3. Pengalaman Kerja, Magang &amp; Organisasi
                  </h2>
                  <p className="text-xs text-[#5B6779]">
                    Tulis kegiatan nyata di kolom catatan—AI akan merapikannya dengan pola kata
                    kerja aktif + hasil.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {doc.experiences.map((exp, idx) => {
                const showExpTools = expandedToolsExpIds[exp.id] || exp.toolsUsed.length > 0;
                const toolDraft = expToolInputs[exp.id] ?? "";

                return (
                  <article
                    key={exp.id}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-[#111827]">
                          Pengalaman #{idx + 1}
                        </span>
                        {(
                          [
                            { value: "work", label: "Kerja" },
                            { value: "internship", label: "Magang" },
                            { value: "organization", label: "Organisasi" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => updateExperience(exp.id, { entryType: opt.value })}
                            className={cn(
                              "min-h-[30px] cursor-pointer rounded-full border px-2.5 text-[11px] font-semibold transition-colors",
                              exp.entryType === opt.value
                                ? "border-[#0F766E] bg-[#0F766E] text-white"
                                : "border-[#CBD5E1] bg-white text-[#5B6779] hover:text-[#111827]",
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {doc.experiences.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => removeExperience(exp.id)}
                          aria-label={`Hapus pengalaman ${idx + 1}`}
                          className="inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-lg text-[#BE123C] hover:bg-[#FFF1F2]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`exp-role-${exp.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Jabatan / Peran
                        </label>
                        <input
                          id={`exp-role-${exp.id}`}
                          type="text"
                          maxLength={160}
                          value={exp.role}
                          onChange={(e) => updateExperience(exp.id, { role: e.target.value })}
                          placeholder="Contoh: Staff Operasional / Frontend Intern"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`exp-company-${exp.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Perusahaan / Organisasi
                        </label>
                        <input
                          id={`exp-company-${exp.id}`}
                          type="text"
                          maxLength={160}
                          value={exp.company}
                          onChange={(e) => updateExperience(exp.id, { company: e.target.value })}
                          placeholder="Contoh: PT Maju Bersama / Himpunan SI"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`exp-start-${exp.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Mulai
                        </label>
                        <input
                          id={`exp-start-${exp.id}`}
                          type="text"
                          maxLength={40}
                          value={exp.startDate}
                          onChange={(e) => updateExperience(exp.id, { startDate: e.target.value })}
                          placeholder="Jan 2025"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor={`exp-end-${exp.id}`}
                            className="block text-[11px] font-semibold text-[#334155]"
                          >
                            Selesai
                          </label>
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#0F766E]">
                            <input
                              type="checkbox"
                              checked={exp.isCurrent}
                              onChange={(e) =>
                                updateExperience(exp.id, {
                                  isCurrent: e.target.checked,
                                  endDate: e.target.checked ? "Sekarang" : exp.endDate,
                                })
                              }
                            />
                            <span>Masih aktif</span>
                          </label>
                        </div>
                        <input
                          id={`exp-end-${exp.id}`}
                          type="text"
                          maxLength={40}
                          disabled={exp.isCurrent}
                          value={exp.isCurrent ? "Sekarang" : exp.endDate}
                          onChange={(e) => updateExperience(exp.id, { endDate: e.target.value })}
                          placeholder="Jun 2025"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] disabled:bg-[#F1F5F9] disabled:text-[#5B6779] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="mt-3">
                      <label
                        htmlFor={`exp-notes-${exp.id}`}
                        className="block text-[11px] font-semibold text-[#334155]"
                      >
                        Catatan Kegiatan, Proyek &amp; Dampak Nyata (Masukan Untuk AI)
                      </label>
                      <textarea
                        id={`exp-notes-${exp.id}`}
                        rows={3}
                        maxLength={2500}
                        value={exp.rawNotes}
                        onChange={(e) => updateExperience(exp.id, { rawNotes: e.target.value })}
                        placeholder="Ceritakan apa yang kamu kerjakan dengan bahasamu sendiri. Contoh: bikin dashboard stok barang pakai Excel & SQL supaya tim gudang cek barang lebih cepat."
                        className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white p-3 text-sm leading-relaxed text-[#111827] focus:border-[#0F766E] focus:outline-none"
                      />
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6779]">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedToolsExpIds((prev) => ({
                                ...prev,
                                [exp.id]: !showExpTools,
                              }))
                            }
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0F766E] hover:underline"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            <span>Alat / Skill yang dipakai ({exp.toolsUsed.length})</span>
                          </button>
                        </div>
                        <span>Tip: sertakan angka nyata bila ada</span>
                      </div>

                      {showExpTools ? (
                        <div className="mt-2 rounded-lg border border-[#E5E7EB] bg-white p-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {exp.toolsUsed.map((tool) => (
                              <span
                                key={tool}
                                className="inline-flex items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E]"
                              >
                                <span>{tool}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExperience(exp.id, {
                                      toolsUsed: exp.toolsUsed.filter((t) => t !== tool),
                                    })
                                  }
                                  className="cursor-pointer hover:text-[#111827]"
                                  aria-label={`Hapus ${tool}`}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="mt-2 flex gap-2">
                            <input
                              type="text"
                              value={toolDraft}
                              onChange={(e) =>
                                setExpToolInputs((prev) => ({ ...prev, [exp.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === ",") {
                                  e.preventDefault();
                                  const clean = toolDraft.trim();
                                  if (clean && !exp.toolsUsed.includes(clean)) {
                                    updateExperience(exp.id, {
                                      toolsUsed: [...exp.toolsUsed, clean].slice(0, 20),
                                    });
                                  }
                                  setExpToolInputs((prev) => ({ ...prev, [exp.id]: "" }));
                                }
                              }}
                              placeholder="Ketik alat lalu Enter (mis. PostgreSQL, Excel)"
                              className="h-9 min-w-0 flex-1 rounded-md border border-[#CBD5E1] px-2.5 text-xs focus:border-[#0F766E] focus:outline-none"
                            />
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {/* HITL Structured Bullets Editor */}
                    {exp.bullets.length > 0 ? (
                      <div className="mt-4 space-y-2 border-t border-[#E5E7EB] pt-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                            Poin CV Tersusun ({exp.bullets.length})
                          </p>
                          <button
                            type="button"
                            onClick={() => addExperienceBullet(exp.id)}
                            className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:underline"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            <span>Tambah Poin</span>
                          </button>
                        </div>

                        {exp.bullets.map((bullet) => {
                          const needsReview =
                            bullet.provenance === "ai_needs_review" && !bullet.verifiedByUser;
                          const hasPlaceholder = PLACEHOLDER_REGEX.test(bullet.text);

                          let assignRef = false;
                          if (needsReview && !assignedFirstUnverifiedRef) {
                            assignedFirstUnverifiedRef = true;
                            assignRef = true;
                          }

                          return (
                            <div
                              key={bullet.id}
                              ref={assignRef ? firstUnverifiedRef : undefined}
                              className={cn(
                                "rounded-lg border p-2.5",
                                needsReview
                                  ? "border-[#FDE68A] bg-[#FFFBEB]"
                                  : "border-[#CBD5E1] bg-white",
                              )}
                            >
                              {needsReview ? (
                                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#92400E]">
                                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                    {hasPlaceholder
                                      ? "Ganti [isi angka jika ada] atau hapus tanda kurung siku jika tanpa angka"
                                      : "AI menandai poin ini — cek kesesuaian faktanya"}
                                  </span>
                                  {!hasPlaceholder ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateBulletInExperience(exp.id, bullet.id, {
                                          verifiedByUser: true,
                                          provenance: "user",
                                        })
                                      }
                                      className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-md bg-white px-2 text-[11px] font-bold text-[#15803D] shadow-xs hover:bg-[#DCFCE7]"
                                    >
                                      <Check className="h-3 w-3" aria-hidden="true" />
                                      <span>Tandai Sesuai</span>
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}

                              <div className="flex items-start gap-2">
                                <textarea
                                  rows={2}
                                  maxLength={400}
                                  value={bullet.text}
                                  onChange={(e) => {
                                    const nextText = e.target.value;
                                    const stillPlaceholder = PLACEHOLDER_REGEX.test(nextText);
                                    updateBulletInExperience(exp.id, bullet.id, {
                                      text: nextText,
                                      verifiedByUser: !stillPlaceholder,
                                      provenance: stillPlaceholder ? "ai_needs_review" : "user",
                                    });
                                  }}
                                  className="min-w-0 flex-1 rounded-md border border-[#E5E7EB] bg-white p-2 text-xs leading-relaxed text-[#111827] focus:border-[#0F766E] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => removeBulletFromExperience(exp.id, bullet.id)}
                                  aria-label="Hapus poin CV"
                                  className="inline-flex min-h-[36px] min-w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>

            <button
              type="button"
              onClick={addExperience}
              className="mt-4 inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] px-4 text-xs font-bold text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Pengalaman Kerja / Magang / Organisasi</span>
            </button>
          </section>

          {/* SECTION 4: PENDIDIKAN */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <GraduationCap className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#111827]">4. Riwayat Pendidikan</h2>
                <p className="text-xs text-[#5B6779]">
                  Cantumkan kampus/sekolah terakhir beserta jurusan. IPK opsional.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {doc.educations.map((edu, idx) => {
                const showGpaBlock = Boolean(
                  expandedGpaEduIds[edu.id] || edu.gpa?.trim() || edu.achievements?.trim(),
                );
                return (
                  <article
                    key={edu.id}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#111827]">
                        Pendidikan #{idx + 1}
                      </span>
                      {doc.educations.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => removeEducation(edu.id)}
                          aria-label={`Hapus pendidikan ${idx + 1}`}
                          className="inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-lg text-[#BE123C] hover:bg-[#FFF1F2]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`edu-inst-${edu.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Nama Institusi / Universitas
                        </label>
                        <input
                          id={`edu-inst-${edu.id}`}
                          type="text"
                          maxLength={160}
                          value={edu.institution}
                          onChange={(e) => updateEducation(edu.id, { institution: e.target.value })}
                          placeholder="Universitas Bina Sarana Informatika"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`edu-degree-${edu.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Jenjang &amp; Jurusan
                        </label>
                        <input
                          id={`edu-degree-${edu.id}`}
                          type="text"
                          maxLength={160}
                          value={edu.degreeMajor}
                          onChange={(e) => updateEducation(edu.id, { degreeMajor: e.target.value })}
                          placeholder="S1 Sistem Informasi"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`edu-start-${edu.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Tahun Masuk
                        </label>
                        <input
                          id={`edu-start-${edu.id}`}
                          type="text"
                          maxLength={24}
                          value={edu.startYear ?? ""}
                          onChange={(e) =>
                            updateEducation(edu.id, { startYear: e.target.value || null })
                          }
                          placeholder="2023"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`edu-end-${edu.id}`}
                          className="block text-[11px] font-semibold text-[#334155]"
                        >
                          Tahun Lulus / Perkiraan
                        </label>
                        <input
                          id={`edu-end-${edu.id}`}
                          type="text"
                          maxLength={24}
                          value={edu.endYear ?? ""}
                          onChange={(e) =>
                            updateEducation(edu.id, { endYear: e.target.value || null })
                          }
                          placeholder="2027"
                          className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                    </div>

                    {!showGpaBlock ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGpaEduIds((prev) => ({ ...prev, [edu.id]: true }))
                        }
                        className="mt-3 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tambah IPK &amp; Prestasi Akademik (Opsional)</span>
                      </button>
                    ) : (
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[#E5E7EB] pt-3 sm:grid-cols-2">
                        <div>
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor={`edu-gpa-${edu.id}`}
                              className="block text-[11px] font-semibold text-[#334155]"
                            >
                              IPK / Nilai (Opsional)
                            </label>
                            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[#0F766E]">
                              <input
                                type="checkbox"
                                checked={edu.showGpa}
                                onChange={(e) =>
                                  updateEducation(edu.id, { showGpa: e.target.checked })
                                }
                              />
                              <span>Tampilkan di PDF</span>
                            </label>
                          </div>
                          <input
                            id={`edu-gpa-${edu.id}`}
                            type="text"
                            maxLength={24}
                            value={edu.gpa ?? ""}
                            onChange={(e) =>
                              updateEducation(edu.id, {
                                gpa: e.target.value || null,
                                showGpa: Boolean(e.target.value.trim()) && edu.showGpa,
                              })
                            }
                            placeholder="3.82/4.00"
                            className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edu-ach-${edu.id}`}
                            className="block text-[11px] font-semibold text-[#334155]"
                          >
                            Prestasi / Mata Kuliah Relevan
                          </label>
                          <input
                            id={`edu-ach-${edu.id}`}
                            type="text"
                            maxLength={600}
                            value={edu.achievements ?? ""}
                            onChange={(e) =>
                              updateEducation(edu.id, { achievements: e.target.value || null })
                            }
                            placeholder="Juara 2 Hackathon Kampus · Asisten Lab Basis Data"
                            className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            <button
              type="button"
              onClick={addEducation}
              className="mt-4 inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] px-4 text-xs font-bold text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Riwayat Pendidikan Lain</span>
            </button>
          </section>

          {/* SECTION 5: KEAHLIAN & SARAN OPT-IN AI */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0F766E]">
                <Wrench className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#111827]">
                  5. Keahlian Inti, Alat &amp; Bahasa
                </h2>
                <p className="text-xs text-[#5B6779]">
                  Ketik lalu tekan Enter atau tanda koma (,) untuk menambahkan item.
                </p>
              </div>
            </div>

            {/* Technical / Core Skills */}
            <div className="mt-4">
              <label
                htmlFor="builder-skill-input"
                className="block text-xs font-semibold text-[#111827]"
              >
                Keahlian Teknis &amp; Kompetensi Utama
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {doc.skills.technical.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-1 text-xs font-semibold text-[#0F766E]"
                  >
                    <span>{skill}</span>
                    <button
                      type="button"
                      onClick={() => removeSkillTag("technical", skill)}
                      aria-label={`Hapus ${skill}`}
                      className="cursor-pointer hover:text-[#111827]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  id="builder-skill-input"
                  type="text"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={(e) =>
                    handleTagInputKeyDown(e, "technical", skillInput, () => setSkillInput(""))
                  }
                  placeholder="Contoh: TypeScript, Analisis Data, Manajemen Inventaris"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    addSkillTag("technical", skillInput);
                    setSkillInput("");
                  }}
                  className="min-h-[40px]"
                >
                  Tambah
                </Button>
              </div>
            </div>

            {/* Tools */}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="builder-tool-input"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  Alat / Software / Framework
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {doc.skills.tools.map((tool) => (
                    <span
                      key={tool}
                      className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#334155]"
                    >
                      <span>{tool}</span>
                      <button
                        type="button"
                        onClick={() => removeSkillTag("tools", tool)}
                        aria-label={`Hapus ${tool}`}
                        className="cursor-pointer hover:text-[#111827]"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    id="builder-tool-input"
                    type="text"
                    value={toolInput}
                    onChange={(e) => setToolInput(e.target.value)}
                    onKeyDown={(e) =>
                      handleTagInputKeyDown(e, "tools", toolInput, () => setToolInput(""))
                    }
                    placeholder="Contoh: PostgreSQL, Excel, Figma"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      addSkillTag("tools", toolInput);
                      setToolInput("");
                    }}
                    className="min-h-[40px]"
                  >
                    +
                  </Button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="builder-language-input"
                  className="block text-xs font-semibold text-[#111827]"
                >
                  Bahasa Dikuasai
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {doc.skills.languages.map((lang) => (
                    <span
                      key={lang}
                      className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#334155]"
                    >
                      <span>{lang}</span>
                      <button
                        type="button"
                        onClick={() => removeSkillTag("languages", lang)}
                        aria-label={`Hapus ${lang}`}
                        className="cursor-pointer hover:text-[#111827]"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    id="builder-language-input"
                    type="text"
                    value={languageInput}
                    onChange={(e) => setLanguageInput(e.target.value)}
                    onKeyDown={(e) =>
                      handleTagInputKeyDown(e, "languages", languageInput, () =>
                        setLanguageInput(""),
                      )
                    }
                    placeholder="Contoh: Bahasa Indonesia, English (TOEFL 550)"
                    className="h-10 min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] focus:border-[#0F766E] focus:outline-none"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      addSkillTag("languages", languageInput);
                      setLanguageInput("");
                    }}
                    className="min-h-[40px]"
                  >
                    +
                  </Button>
                </div>
              </div>
            </div>

            {/* Suggested Skills from AI (Opt-in Career Changer Guardrail) */}
            {doc.skills.suggestedFromAi.length > 0 ? (
              <div className="mt-4 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#0F766E]">
                    Saran Skill AI untuk Target Posisi (Opsional)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      updateDoc((prev) => ({
                        ...prev,
                        skills: { ...prev.skills, suggestedFromAi: [] },
                      }))
                    }
                    className="cursor-pointer text-[11px] font-semibold text-[#5B6779] hover:text-[#111827]"
                  >
                    Abaikan semua
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-[#115E59]">
                  Klik hanya jika kamu benar-benar menguasainya agar CV tetap jujur saat wawancara.
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {doc.skills.suggestedFromAi.map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      onClick={() => acceptSuggestedSkill(skill)}
                      className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-[#0F766E]/40 bg-white px-2.5 text-xs font-semibold text-[#0F766E] hover:bg-[#CCFBF1]"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      <span>{skill}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          {/* SECTION 6: PROGRESSIVE DISCLOSURE OPTIONAL BLOCKS */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <h2 className="text-sm font-bold text-[#111827]">
              6. Bagian Tambahan (Proyek, Sertifikasi, &amp; Ringkasan)
            </h2>
            <p className="mt-1 text-xs text-[#5B6779]">
              Buka bagian di bawah hanya jika kamu punya proyek portofolio, sertifikat, atau ingin
              menyunting ringkasan profil secara manual.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!showProjectsSection && doc.projects.length === 0) {
                    addProject();
                  } else {
                    setShowProjectsSection((prev) => !prev);
                  }
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F9FAFB] px-3 text-xs font-semibold text-[#111827] hover:bg-[#F1F5F9]"
              >
                <FolderGit2 className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Proyek / Portofolio ({doc.projects.length})</span>
                {showProjectsSection ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!showCertificationsSection && doc.certifications.length === 0) {
                    addCertification();
                  } else {
                    setShowCertificationsSection((prev) => !prev);
                  }
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F9FAFB] px-3 text-xs font-semibold text-[#111827] hover:bg-[#F1F5F9]"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Sertifikasi ({doc.certifications.length})</span>
                {showCertificationsSection ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowSummaryEditor((prev) => !prev)}
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F9FAFB] px-3 text-xs font-semibold text-[#111827] hover:bg-[#F1F5F9]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Ringkasan Profil</span>
                {showSummaryEditor ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Summary Drawer */}
            {showSummaryEditor ? (
              <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="builder-summary-text"
                    className="text-xs font-bold text-[#111827]"
                  >
                    Ringkasan Profil (2–3 kalimat padat)
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#334155]">
                    <input
                      type="checkbox"
                      checked={doc.summary.visible}
                      onChange={(e) =>
                        updateDoc((prev) => ({
                          ...prev,
                          summary: { ...prev.summary, visible: e.target.checked },
                        }))
                      }
                    />
                    <span>Tampilkan di CV</span>
                  </label>
                </div>
                <textarea
                  id="builder-summary-text"
                  rows={3}
                  maxLength={1200}
                  value={doc.summary.text}
                  onChange={(e) =>
                    updateDoc((prev) => ({
                      ...prev,
                      summary: {
                        ...prev.summary,
                        text: e.target.value,
                        provenance: "user",
                      },
                    }))
                  }
                  placeholder="Biarkan kosong jika ingin disusun otomatis oleh AI CV Builder dari data pengalaman & keahlianmu."
                  className="mt-2 w-full rounded-lg border border-[#CBD5E1] bg-white p-3 text-sm leading-relaxed text-[#111827] focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            ) : null}

            {/* Projects Drawer */}
            {showProjectsSection ? (
              <div className="mt-4 space-y-3 border-t border-[#F1F5F9] pt-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#111827]">Daftar Proyek / Portofolio</p>
                  <button
                    type="button"
                    onClick={addProject}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Proyek</span>
                  </button>
                </div>

                {doc.projects.map((proj, idx) => (
                  <div
                    key={proj.id}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#111827]">Proyek #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => removeProject(proj.id)}
                        aria-label={`Hapus proyek ${idx + 1}`}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#BE123C] hover:bg-[#FFF1F2]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <input
                        type="text"
                        maxLength={160}
                        value={proj.name}
                        onChange={(e) => updateProject(proj.id, { name: e.target.value })}
                        placeholder="Nama Proyek (mis. Aplikasi Pelacak Lamaran)"
                        className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                      />
                      <input
                        type="text"
                        maxLength={120}
                        value={proj.role ?? ""}
                        onChange={(e) => updateProject(proj.id, { role: e.target.value || null })}
                        placeholder="Peran (mis. Fullstack Developer)"
                        className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827]"
                      />
                    </div>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={proj.rawNotes}
                      onChange={(e) => updateProject(proj.id, { rawNotes: e.target.value })}
                      placeholder="Apa masalahnya, teknologi/alat yang dipakai, dan hasilnya?"
                      className="mt-2.5 w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-sm text-[#111827]"
                    />
                    {proj.bullets.length > 0 ? (
                      <div className="mt-2.5 space-y-2 border-t border-[#E5E7EB] pt-2.5">
                        {proj.bullets.map((b) => (
                          <div key={b.id} className="flex items-start gap-2">
                            <textarea
                              rows={2}
                              maxLength={400}
                              value={b.text}
                              onChange={(e) =>
                                updateProject(proj.id, {
                                  bullets: proj.bullets.map((item) =>
                                    item.id === b.id
                                      ? {
                                          ...item,
                                          text: e.target.value,
                                          verifiedByUser: !PLACEHOLDER_REGEX.test(e.target.value),
                                          provenance: PLACEHOLDER_REGEX.test(e.target.value)
                                            ? "ai_needs_review"
                                            : "user",
                                        }
                                      : item,
                                  ),
                                })
                              }
                              className="min-w-0 flex-1 rounded-md border border-[#E5E7EB] bg-white p-2 text-xs text-[#111827]"
                            />
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Certifications Drawer */}
            {showCertificationsSection ? (
              <div className="mt-4 space-y-3 border-t border-[#F1F5F9] pt-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-[#111827]">Sertifikasi &amp; Pelatihan</p>
                  <button
                    type="button"
                    onClick={addCertification}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Sertifikasi</span>
                  </button>
                </div>

                {doc.certifications.map((cert) => (
                  <div
                    key={cert.id}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      maxLength={180}
                      value={cert.name}
                      onChange={(e) => updateCertification(cert.id, { name: e.target.value })}
                      placeholder="Nama Sertifikat / Kursus"
                      className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm sm:col-span-6"
                    />
                    <input
                      type="text"
                      maxLength={140}
                      value={cert.issuer ?? ""}
                      onChange={(e) =>
                        updateCertification(cert.id, { issuer: e.target.value || null })
                      }
                      placeholder="Penerbit (Dicoding, BNSP)"
                      className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm sm:col-span-3"
                    />
                    <input
                      type="text"
                      maxLength={24}
                      value={cert.year ?? ""}
                      onChange={(e) =>
                        updateCertification(cert.id, { year: e.target.value || null })
                      }
                      placeholder="2025"
                      className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={() => removeCertification(cert.id)}
                      aria-label="Hapus sertifikasi"
                      className="inline-flex h-10 items-center justify-center rounded-lg text-[#BE123C] hover:bg-[#FFF1F2] sm:col-span-1"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          {/* SECTION 7: GENERATE AI CTA BAR */}
          <section className="bg-midnight-petrol rounded-2xl border border-[#134E4A] p-5 text-white shadow-proof sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wide text-[#5EEAD4]">
                  Langkah Utama AI CV Builder
                </p>
                <h2 className="mt-1 text-base font-extrabold text-white">
                  Susun Ringkasan &amp; Poin Pengalaman Bergaya Rekruter
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#CCFBF1]">
                  AI memoles catatan mentahmu dengan kata kerja aktif tanpa mengarang fakta. Jika
                  layanan AI gagal, <strong className="text-white">{cvBuilderCost} kredit</strong>{" "}
                  otomatis kembali. Edit manual &amp; ganti template setelahnya selalu 0 kredit.
                </p>
                <p className="mt-1.5 text-[11px] text-[#99F6E4]">
                  Kapasitas teks:{" "}
                  <span className="tnum-strict font-bold">
                    {totalInputChars.toLocaleString("id-ID")}
                  </span>{" "}
                  / {MAX_BUILDER_INPUT_CHARS.toLocaleString("id-ID")} karakter
                </p>
              </div>

              <div className="flex shrink-0 flex-col gap-2 sm:items-end">
                <Button
                  variant="primary"
                  size="lg"
                  disabled={Boolean(aiDisabledMessage) || isGeneratingAi || isSavingManual}
                  onClick={handleOpenGenerateConfirm}
                  className="min-h-[46px] w-full bg-[#2DD4BF] text-[#042F2E] hover:bg-[#5EEAD4] sm:w-auto"
                >
                  {isGeneratingAi ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isGeneratingAi
                      ? "Menyusun CV dengan AI..."
                      : `Susun CV ATS dengan AI (${cvBuilderCost} Kredit)`}
                  </span>
                </Button>

                <button
                  type="button"
                  disabled={isSavingManual || isGeneratingAi}
                  onClick={() => void handleSaveManual()}
                  className="inline-flex min-h-[36px] cursor-pointer items-center justify-center text-xs font-semibold text-[#99F6E4] underline-offset-4 hover:text-white hover:underline"
                >
                  <span>Atau Simpan &amp; Pakai Mode Manual (0 Kredit)</span>
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: HYGIENE METER, TEMPLATE SWITCHER, & LIVE A4 PREVIEW */}
        <aside
          className={cn(
            "min-w-0 space-y-4 lg:col-span-5",
            mobilePane === "editor" ? "hidden lg:block" : "block",
          )}
        >
          {/* Hygiene Meter */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                  Pemeriksa Kesiapan ATS (Real-Time · 0 Kredit)
                </p>
                <h2 className="mt-0.5 text-lg font-extrabold text-[#111827]">
                  Skor Kesiapan:{" "}
                  <span className="tnum-strict text-[#0F766E]">{lintReport.overallScore}</span>/100
                </h2>
              </div>
              <Chip
                variant={
                  lintReport.readinessLabel === "Siap Melamar"
                    ? "match"
                    : lintReport.readinessLabel === "Perlu Poles"
                      ? "teal"
                      : "amber"
                }
              >
                <span>{lintReport.readinessLabel}</span>
              </Chip>
            </div>

            <div className="mt-3 space-y-2">
              {lintReport.checks.map((item) => {
                const fixAction = item.fixAction;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                      item.severity === "pass"
                        ? "border-[#86EFAC] bg-[#DCFCE7]/40 text-[#15803D]"
                        : item.severity === "warn"
                          ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                          : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155]",
                    )}
                  >
                    <span className="min-w-0 flex-1 font-medium">{item.message}</span>
                    {fixAction ? (
                      <button
                        type="button"
                        onClick={() => handleApplyFix(fixAction)}
                        className="shrink-0 cursor-pointer rounded-md border border-current bg-white px-2 py-1 text-[11px] font-bold hover:opacity-85"
                      >
                        {fixAction === "enable_compact"
                          ? "Mode Kompak"
                          : fixAction === "remove_pronouns"
                            ? "Hapus Saya/Kami"
                            : fixAction === "verify_metrics"
                              ? "Cek Poin"
                              : "Isi Target"}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3 Template & Layout Controls (0 Credits) */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#111827]">
                Pilih Template ATS &amp; Tata Letak (0 Kredit)
              </h2>
              <span className="text-[11px] font-semibold text-[#5B6779]">
                Est.{" "}
                {lintReport.estimatedPages <= 1
                  ? "1 halaman"
                  : `${Math.ceil(lintReport.estimatedPages)} halaman`}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {TEMPLATE_OPTIONS.map((tpl) => {
                const selected = doc.templateKey === tpl.key;
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => updateDoc((prev) => ({ ...prev, templateKey: tpl.key }))}
                    className={cn(
                      "min-h-[54px] cursor-pointer rounded-xl border p-2.5 text-left transition-colors",
                      selected
                        ? "border-[#0F766E] bg-[#F0FDFA]"
                        : "border-[#E5E7EB] bg-[#F9FAFB] hover:border-[#CBD5E1]",
                    )}
                  >
                    <p className="text-xs font-bold text-[#111827]">{tpl.title}</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-[#5B6779]">{tpl.hint}</p>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3">
              <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-1">
                <button
                  type="button"
                  onClick={() => updateDoc((prev) => ({ ...prev, density: "comfortable" }))}
                  className={cn(
                    "min-h-[34px] cursor-pointer rounded-md px-2.5 text-[11px] font-bold transition-colors",
                    doc.density === "comfortable"
                      ? "bg-white text-[#0F766E] shadow-xs"
                      : "text-[#5B6779]",
                  )}
                >
                  Nyaman
                </button>
                <button
                  type="button"
                  onClick={() => updateDoc((prev) => ({ ...prev, density: "compact" }))}
                  className={cn(
                    "min-h-[34px] cursor-pointer rounded-md px-2.5 text-[11px] font-bold transition-colors",
                    doc.density === "compact"
                      ? "bg-white text-[#0F766E] shadow-xs"
                      : "text-[#5B6779]",
                  )}
                >
                  Kompak 1 Hal
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F1F5F9] p-1">
                <button
                  type="button"
                  onClick={() => handleToggleEducationFirst(false)}
                  className={cn(
                    "min-h-[34px] cursor-pointer rounded-md px-2.5 text-[11px] font-bold transition-colors",
                    !isEducationFirst ? "bg-white text-[#0F766E] shadow-xs" : "text-[#5B6779]",
                  )}
                >
                  Pengalaman Dulu
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleEducationFirst(true)}
                  className={cn(
                    "min-h-[34px] cursor-pointer rounded-md px-2.5 text-[11px] font-bold transition-colors",
                    isEducationFirst ? "bg-white text-[#0F766E] shadow-xs" : "text-[#5B6779]",
                  )}
                >
                  Pendidikan Dulu
                </button>
              </div>
            </div>
          </section>

          {/* Live A4 Sheet */}
          <CvBuilderAtsPreview
            document={doc}
            onHighlightUnverified={() => {
              setMobilePane("editor");
              window.setTimeout(() => {
                firstUnverifiedRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              }, 60);
            }}
          />

          {/* Download & Match Next Step */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
            <div className="flex flex-col gap-2.5">
              <Button
                variant="primary"
                size="lg"
                disabled={isDownloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="min-h-[44px] w-full"
              >
                {isDownloadingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Unduh PDF ATS (Gratis · 0 Kredit)</span>
              </Button>

              {savedCv ? (
                <Link
                  href="/jobs?sort=match_desc"
                  className={buttonVariants({
                    variant: "soft",
                    size: "md",
                    className: "min-h-[44px] w-full justify-between",
                  })}
                >
                  <span>Lihat Lowongan Paling Cocok (45/35/20)</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
          </section>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Action Bar (< lg) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5E7EB] bg-white/95 px-4 py-2.5 backdrop-blur-xs lg:hidden">
        <div className="mx-auto flex max-w-[600px] items-center gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={isDownloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="min-h-[44px] flex-1"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Unduh PDF</span>
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={Boolean(aiDisabledMessage) || isGeneratingAi}
            onClick={handleOpenGenerateConfirm}
            className="min-h-[44px] flex-1"
          >
            <Wand2 className="h-4 w-4" aria-hidden="true" />
            <span>Susun AI ({cvBuilderCost} cr)</span>
          </Button>
        </div>
      </div>

      {/* Credit Confirmation Dialog */}
      <CreditConfirmDialog
        open={confirmOpen}
        title="Konfirmasi AI CV Builder ATS"
        description={`AI akan menyusun ringkasan profil & poin pengalaman bergaya ATS tanpa mengarang fakta (${doc.language === "en" ? "Bahasa Inggris" : "Bahasa Indonesia"}). Edit manual, ganti 3 template, dan unduh PDF berikutnya 0 kredit. Jika layanan AI error, kredit dikembalikan otomatis.`}
        costCredits={cvBuilderCost}
        currentBalance={creditBalance}
        confirmLabel={
          cvBuilderCost > 0 ? `Susun Sekarang (-${cvBuilderCost} Kredit)` : "Susun Sekarang"
        }
        isSubmitting={isGeneratingAi}
        onConfirm={() => void executeAiGenerate()}
        onClose={() => {
          if (!isGeneratingAi) {
            setConfirmOpen(false);
          }
        }}
      />
    </div>
  );
}
