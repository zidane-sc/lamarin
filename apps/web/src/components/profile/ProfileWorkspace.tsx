"use client";

import type { CategoryCluster, WorkMode } from "@lamarin/db";
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  MapPin,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SyntheticEvent, useEffect, useMemo, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { Monogram } from "@/components/ui/Monogram";
import { SignOutButton } from "@/components/ui/SignOutButton";
import {
  buildCatalogQueryString,
  CATEGORY_CLUSTERS,
  CLUSTER_META,
  DEFAULT_CATALOG_FILTER_QUERY,
  WORK_MODE_LABELS,
  WORK_MODES,
} from "@/lib/catalog/format";
import type { ProfileOverviewDto, ProfileSettingsClientDto } from "@/lib/profile/overview";
import { isValidEmail, MIN_PASSWORD_LENGTH } from "@/lib/validation/auth";

export type ProfileTab = "profil" | "preferensi" | "keamanan" | "privasi";

export type EmailChangeQueryStatus = "step1" | "updated" | "error" | null;

export interface ProfileWorkspaceProps {
  initialOverview: ProfileOverviewDto;
  initialTab?: ProfileTab;
  initialEmailChangeStatus?: EmailChangeQueryStatus;
}

interface ApiErrorPayload {
  error?: {
    message?: unknown;
  };
}

interface PatchProfileApiResponse extends ApiErrorPayload {
  data?: {
    profile?: ProfileSettingsClientDto;
    matchesRecalculated?: boolean;
  };
}

interface PasswordChangeApiResponse extends ApiErrorPayload {
  data?: {
    updated?: boolean;
    hadPasswordProvider?: boolean;
    hasPasswordProvider?: boolean;
    otherSessionsRevoked?: boolean;
  };
}

interface EmailChangeApiResponse extends ApiErrorPayload {
  data?: {
    pendingEmail?: string;
    message?: string;
  };
}

interface RevokeSessionsApiResponse extends ApiErrorPayload {
  data?: {
    revoked?: boolean;
  };
}

interface DeleteCvApiResponse extends ApiErrorPayload {
  data?: {
    deletedCvCount?: number;
    deletedStorageFilesCount?: number;
  };
}

const POPULAR_CITIES = [
  "Jakarta",
  "Bandung",
  "Surabaya",
  "Yogyakarta",
  "Tangerang",
  "Semarang",
] as const;

const SECTION_TABS: ReadonlyArray<{
  id: ProfileTab;
  label: string;
  description: string;
  icon: typeof User;
}> = [
  {
    id: "profil",
    label: "Profil & Akun",
    description: "Nama tampilan dan email masuk",
    icon: User,
  },
  {
    id: "preferensi",
    label: "Preferensi Lowongan",
    description: "Kota, sistem kerja, dan bidang karier",
    icon: Briefcase,
  },
  {
    id: "keamanan",
    label: "Keamanan & Kata Sandi",
    description: "Ubah kata sandi dan kelola sesi",
    icon: KeyRound,
  },
  {
    id: "privasi",
    label: "Privasi & Data CV",
    description: "Arsip CV tersimpan dan kontrol hapus",
    icon: ShieldCheck,
  },
];

function extractApiErrorMessage(payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object" &&
    "message" in payload.error &&
    typeof payload.error.message === "string" &&
    payload.error.message.trim().length > 0
  ) {
    return payload.error.message;
  }
  return fallback;
}

function formatDateId(isoString: string): string {
  const parsed = Date.parse(isoString);
  if (Number.isNaN(parsed)) {
    return "Baru saja";
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(parsed));
}

function formatQuotaResetTime(isoString: string): string {
  const parsed = Date.parse(isoString);
  if (Number.isNaN(parsed)) {
    return "";
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(parsed));
}

function buildEmailChangeBannerFromStatus(
  status: EmailChangeQueryStatus,
): { tone: "amber" | "match" | "danger"; message: string } | null {
  if (status === "step1") {
    return {
      tone: "amber",
      message:
        "Konfirmasi tahap pertama diterima. Sekarang klik tautan konfirmasi di inbox email barumu untuk menyelesaikan perubahan.",
    };
  }
  if (status === "updated") {
    return {
      tone: "match",
      message: "Alamat email akunmu berhasil diperbarui dan sudah aktif digunakan.",
    };
  }
  if (status === "error") {
    return {
      tone: "danger",
      message:
        "Tautan konfirmasi perubahan email sudah kedaluwarsa atau tidak valid. Silakan kirim ulang permintaan ganti email.",
    };
  }
  return null;
}

export function ProfileWorkspace({
  initialOverview,
  initialTab = "profil",
  initialEmailChangeStatus = null,
}: ProfileWorkspaceProps) {
  const router = useRouter();
  const [overview, setOverview] = useState<ProfileOverviewDto>(initialOverview);
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);

  // Profile identity state
  const [fullNameInput, setFullNameInput] = useState<string>(
    initialOverview.profile.fullName ?? "",
  );
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    tone: "match" | "danger";
    message: string;
  } | null>(null);

  // Email change state
  const [newEmailInput, setNewEmailInput] = useState("");
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [showEmailCurrentPassword, setShowEmailCurrentPassword] = useState(false);
  const [isChangingEmail, setIsChangingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{
    tone: "match" | "amber" | "danger";
    message: string;
  } | null>(() => buildEmailChangeBannerFromStatus(initialEmailChangeStatus));

  // Job preferences state
  const [preferredCityInput, setPreferredCityInput] = useState<string>(
    initialOverview.profile.preferredCity ?? "",
  );
  const [preferredWorkModeInput, setPreferredWorkModeInput] = useState<WorkMode | null>(
    initialOverview.profile.preferredWorkMode,
  );
  const [preferredClustersInput, setPreferredClustersInput] = useState<CategoryCluster[]>(
    initialOverview.profile.preferredClusters,
  );
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [prefsFeedback, setPrefsFeedback] = useState<{
    tone: "match" | "danger";
    message: string;
  } | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    tone: "match" | "danger";
    message: string;
  } | null>(null);

  // Session revocation state
  const [isRevokingSessions, setIsRevokingSessions] = useState(false);
  const [sessionFeedback, setSessionFeedback] = useState<{
    tone: "match" | "danger";
    message: string;
  } | null>(null);

  // CV privacy delete state
  const [confirmDeleteCvOpen, setConfirmDeleteCvOpen] = useState(false);
  const [isDeletingCv, setIsDeletingCv] = useState(false);
  const [cvDeleteFeedback, setCvDeleteFeedback] = useState<{
    tone: "match" | "danger";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const rawHash = window.location.hash;
    if (!rawHash || rawHash.length <= 1) {
      return;
    }
    const hashParams = new URLSearchParams(rawHash.slice(1));
    const hashMessage = hashParams.get("message");
    const hashError = hashParams.get("error_description") ?? hashParams.get("error");
    if (hashMessage) {
      setEmailFeedback({
        tone: "amber",
        message:
          "Konfirmasi tahap pertama diterima. Sekarang klik tautan konfirmasi di inbox email barumu untuk menyelesaikan perubahan.",
      });
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    } else if (hashError) {
      setEmailFeedback({
        tone: "danger",
        message:
          "Tautan konfirmasi perubahan email sudah kedaluwarsa atau tidak valid. Silakan coba kirim ulang.",
      });
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }, []);

  const displayName = useMemo(() => {
    const trimmed = overview.profile.fullName?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : overview.profile.email;
  }, [overview.profile.fullName, overview.profile.email]);

  const savedPreferencesCatalogHref = useMemo(() => {
    const hasSaved = Boolean(
      overview.profile.preferredCity ||
        overview.profile.preferredWorkMode ||
        overview.profile.preferredClusters.length > 0,
    );
    if (!hasSaved) {
      return "/jobs";
    }
    const qs = buildCatalogQueryString(
      {
        ...DEFAULT_CATALOG_FILTER_QUERY,
        cluster: overview.profile.preferredClusters[0] ?? "all",
        city: overview.profile.preferredCity ?? "",
        workModes: overview.profile.preferredWorkMode ? [overview.profile.preferredWorkMode] : [],
      },
      { includeCursor: false },
    );
    return qs ? `/jobs?${qs}` : "/jobs";
  }, [
    overview.profile.preferredCity,
    overview.profile.preferredWorkMode,
    overview.profile.preferredClusters,
  ]);

  const hasSavedPreferences = Boolean(
    overview.profile.preferredCity ||
      overview.profile.preferredWorkMode ||
      overview.profile.preferredClusters.length > 0,
  );

  const hasPasswordProvider = overview.auth.hasPasswordProvider;
  const hasGoogleProvider = overview.auth.providers.includes("google");
  const pendingEmail = overview.auth.pendingEmail ?? null;

  function handleTabChange(nextTab: ProfileTab) {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextTab === "profil") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", nextTab);
      }
      url.searchParams.delete("email_change");
      const nextSearch = url.searchParams.toString();
      window.history.replaceState(
        null,
        "",
        nextSearch ? `${url.pathname}?${nextSearch}` : url.pathname,
      );
    }
  }

  async function handleSaveProfileIdentity(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingProfile) {
      return;
    }

    const trimmedName = fullNameInput.trim();
    if (trimmedName.length > 120) {
      setProfileFeedback({
        tone: "danger",
        message: "Nama lengkap maksimal 120 karakter.",
      });
      return;
    }

    setIsSavingProfile(true);
    setProfileFeedback(null);

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: trimmedName.length > 0 ? trimmedName : null,
        }),
      });
      const json = (await res.json().catch(() => null)) as PatchProfileApiResponse | null;
      if (!res.ok || !json?.data?.profile) {
        setProfileFeedback({
          tone: "danger",
          message: extractApiErrorMessage(json, "Gagal menyimpan perubahan profil akun."),
        });
        return;
      }

      const updatedProfile = json.data.profile;
      setOverview((prev) => ({
        ...prev,
        profile: updatedProfile,
      }));
      setFullNameInput(updatedProfile.fullName ?? "");
      setProfileFeedback({
        tone: "match",
        message: "Nama tampilan akun berhasil diperbarui.",
      });
      router.refresh();
    } catch {
      setProfileFeedback({
        tone: "danger",
        message: "Koneksi terputus saat menyimpan perubahan profil.",
      });
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function handleRequestEmailChange(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isChangingEmail) {
      return;
    }

    const normalizedEmail = newEmailInput.trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      setEmailFeedback({
        tone: "danger",
        message: "Masukkan alamat email baru dengan format yang valid.",
      });
      return;
    }

    if (normalizedEmail === overview.profile.email.trim().toLowerCase()) {
      setEmailFeedback({
        tone: "danger",
        message: "Alamat email baru harus berbeda dari alamat email saat ini.",
      });
      return;
    }

    if (hasPasswordProvider && emailCurrentPassword.length === 0) {
      setEmailFeedback({
        tone: "danger",
        message: "Masukkan kata sandi saat ini untuk memverifikasi perubahan email.",
      });
      return;
    }

    setIsChangingEmail(true);
    setEmailFeedback(null);

    try {
      const res = await fetch("/api/profile/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: normalizedEmail,
          ...(hasPasswordProvider ? { currentPassword: emailCurrentPassword } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as EmailChangeApiResponse | null;

      if (!res.ok || !json?.data) {
        setEmailFeedback({
          tone: "danger",
          message: extractApiErrorMessage(json, "Gagal mengirim tautan konfirmasi ganti email."),
        });
        return;
      }

      const nextPending = json.data.pendingEmail ?? normalizedEmail;
      setOverview((prev) => ({
        ...prev,
        auth: {
          ...prev.auth,
          pendingEmail: nextPending,
        },
      }));
      setNewEmailInput("");
      setEmailCurrentPassword("");
      setEmailFeedback({
        tone: "amber",
        message:
          json.data.message ??
          "Tautan konfirmasi telah dikirim. Periksa inbox email lama dan email barumu.",
      });
    } catch {
      setEmailFeedback({
        tone: "danger",
        message: "Koneksi terputus saat mengirim permintaan ganti email.",
      });
    } finally {
      setIsChangingEmail(false);
    }
  }

  async function savePreferencesPayload(payload: {
    preferredCity: string | null;
    preferredWorkMode: WorkMode | null;
    preferredClusters: CategoryCluster[];
  }) {
    setIsSavingPrefs(true);
    setPrefsFeedback(null);

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as PatchProfileApiResponse | null;

      if (!res.ok || !json?.data?.profile) {
        setPrefsFeedback({
          tone: "danger",
          message: extractApiErrorMessage(json, "Gagal menyimpan preferensi lowongan."),
        });
        return;
      }

      const updatedProfile = json.data.profile;
      setOverview((prev) => ({
        ...prev,
        profile: updatedProfile,
      }));
      setPreferredCityInput(updatedProfile.preferredCity ?? "");
      setPreferredWorkModeInput(updatedProfile.preferredWorkMode);
      setPreferredClustersInput(updatedProfile.preferredClusters);

      const recalculatedNote = json.data.matchesRecalculated
        ? " Skor kecocokan CV aktifmu sudah diperbarui otomatis."
        : "";
      setPrefsFeedback({
        tone: "match",
        message: `Preferensi lowongan tersimpan.${recalculatedNote}`,
      });
    } catch {
      setPrefsFeedback({
        tone: "danger",
        message: "Koneksi terputus saat menyimpan preferensi lowongan.",
      });
    } finally {
      setIsSavingPrefs(false);
    }
  }

  async function handleSavePreferences(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSavingPrefs) {
      return;
    }

    const trimmedCity = preferredCityInput.trim();
    if (trimmedCity.length > 80) {
      setPrefsFeedback({
        tone: "danger",
        message: "Nama kota preferensi maksimal 80 karakter.",
      });
      return;
    }

    await savePreferencesPayload({
      preferredCity: trimmedCity.length > 0 ? trimmedCity : null,
      preferredWorkMode: preferredWorkModeInput,
      preferredClusters: preferredClustersInput,
    });
  }

  async function handleResetPreferences() {
    if (isSavingPrefs) {
      return;
    }
    setPreferredCityInput("");
    setPreferredWorkModeInput(null);
    setPreferredClustersInput([]);
    await savePreferencesPayload({
      preferredCity: null,
      preferredWorkMode: null,
      preferredClusters: [],
    });
  }

  function handleToggleCluster(cluster: CategoryCluster) {
    setPreferredClustersInput((prev) =>
      prev.includes(cluster) ? prev.filter((item) => item !== cluster) : [...prev, cluster],
    );
  }

  async function handleSubmitPassword(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isChangingPassword) {
      return;
    }

    if (hasPasswordProvider && currentPassword.length === 0) {
      setPasswordFeedback({
        tone: "danger",
        message: "Kata sandi saat ini wajib diisi.",
      });
      return;
    }

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setPasswordFeedback({
        tone: "danger",
        message: `Kata sandi baru minimal harus terdiri dari ${MIN_PASSWORD_LENGTH} karakter.`,
      });
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordFeedback({
        tone: "danger",
        message: "Konfirmasi kata sandi baru belum cocok.",
      });
      return;
    }

    if (hasPasswordProvider && currentPassword === newPassword) {
      setPasswordFeedback({
        tone: "danger",
        message: "Kata sandi baru harus berbeda dari kata sandi saat ini.",
      });
      return;
    }

    setIsChangingPassword(true);
    setPasswordFeedback(null);

    try {
      const res = await fetch("/api/profile/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(hasPasswordProvider ? { currentPassword } : {}),
          newPassword,
        }),
      });
      const json = (await res.json().catch(() => null)) as PasswordChangeApiResponse | null;

      if (!res.ok || !json?.data?.updated) {
        setPasswordFeedback({
          tone: "danger",
          message: extractApiErrorMessage(json, "Gagal memperbarui kata sandi."),
        });
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");

      setOverview((prev) => ({
        ...prev,
        auth: {
          ...prev.auth,
          hasPasswordProvider: true,
          providers: prev.auth.providers.includes("email")
            ? prev.auth.providers
            : [...prev.auth.providers, "email"],
        },
      }));

      setPasswordFeedback({
        tone: "match",
        message: json.data.otherSessionsRevoked
          ? "Kata sandi berhasil diperbarui dan sesi di perangkat lain sudah dikeluarkan."
          : "Kata sandi berhasil diperbarui.",
      });
    } catch {
      setPasswordFeedback({
        tone: "danger",
        message: "Koneksi terputus saat memperbarui kata sandi.",
      });
    } finally {
      setIsChangingPassword(false);
    }
  }

  async function handleRevokeOtherSessions() {
    if (isRevokingSessions) {
      return;
    }
    setIsRevokingSessions(true);
    setSessionFeedback(null);

    try {
      const res = await fetch("/api/profile/sessions/revoke", {
        method: "POST",
      });
      const json = (await res.json().catch(() => null)) as RevokeSessionsApiResponse | null;

      if (!res.ok || !json?.data?.revoked) {
        setSessionFeedback({
          tone: "danger",
          message: extractApiErrorMessage(json, "Gagal mengeluarkan sesi di perangkat lain."),
        });
        return;
      }

      setSessionFeedback({
        tone: "match",
        message: "Seluruh sesi masuk di perangkat lain berhasil dikeluarkan.",
      });
    } catch {
      setSessionFeedback({
        tone: "danger",
        message: "Koneksi terputus saat mengeluarkan sesi perangkat lain.",
      });
    } finally {
      setIsRevokingSessions(false);
    }
  }

  async function handleDeleteAllCvData() {
    if (isDeletingCv) {
      return;
    }
    setIsDeletingCv(true);
    setCvDeleteFeedback(null);

    try {
      const res = await fetch("/api/account/cv-data", {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as DeleteCvApiResponse | null;

      if (!res.ok || !json?.data) {
        setCvDeleteFeedback({
          tone: "danger",
          message: extractApiErrorMessage(json, "Gagal menghapus data CV dari akun."),
        });
        return;
      }

      setConfirmDeleteCvOpen(false);
      setOverview((prev) => ({
        ...prev,
        activeCvSummary: null,
        storedCvFileCount: 0,
      }));
      setCvDeleteFeedback({
        tone: "match",
        message:
          "Seluruh file PDF, profil CV, dan riwayat skor kecocokan telah dihapus permanen dari akunmu.",
      });
      router.refresh();
    } catch {
      setCvDeleteFeedback({
        tone: "danger",
        message: "Koneksi terputus saat menghapus data CV.",
      });
    } finally {
      setIsDeletingCv(false);
    }
  }

  const quotaRows = [
    {
      label: "AI CV Review",
      period: "Harian",
      quota: overview.quotas.cvReview,
    },
    {
      label: "Saran Taktis Mendalam",
      period: "Harian",
      quota: overview.quotas.deepMatch,
    },
    {
      label: "Pencarian Pintar AI",
      period: "Per jam",
      quota: overview.quotas.nlSearch,
    },
  ];

  return (
    <div className="min-h-[calc(100vh-144px)] bg-[#F5F7FA]">
      {/* Header Band */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-4 px-4 py-7 sm:flex-row sm:items-center sm:px-6 lg:px-[52px]">
          <div className="flex min-w-0 items-center gap-4">
            <Monogram name={displayName} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-2xl font-extrabold tracking-tight text-[#111827]">
                  {displayName}
                </h1>
                <Chip variant="match">Email Terverifikasi</Chip>
                {overview.profile.role === "admin" ? (
                  <Link
                    href="/admin/scraper"
                    className="inline-flex items-center rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-2.5 py-0.5 text-[11px] font-semibold text-[#0F766E] hover:bg-[#CCFBF1]"
                  >
                    Admin Kurasi
                  </Link>
                ) : null}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B6779]">
                <span className="truncate font-medium text-[#334155]">
                  {overview.profile.email}
                </span>
                <span aria-hidden="true" className="hidden sm:inline">
                  ·
                </span>
                <span>Bergabung {formatDateId(overview.profile.createdAt)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/cv"
              className={buttonVariants({
                variant: "secondary",
                size: "sm",
                className: "min-h-[44px] sm:min-h-[38px]",
              })}
            >
              <FileText className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
              <span>AI CV Review</span>
            </Link>
            <Link
              href={savedPreferencesCatalogHref}
              className={buttonVariants({
                variant: "soft",
                size: "sm",
                className: "min-h-[44px] sm:min-h-[38px]",
              })}
            >
              <span>{hasSavedPreferences ? "Loker Sesuai Preferensi" : "Jelajahi Lowongan"}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Main Workspace */}
      <section className="mx-auto max-w-[1200px] px-4 py-7 sm:px-6 lg:px-[52px]">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:grid-rows-[auto_1fr]">
          {/* Navigation Rail (top on mobile, top-left on desktop) */}
          <nav
            aria-label="Navigasi pengaturan akun"
            className="rounded-[12px] border border-[#E5E7EB] bg-white p-2 shadow-card lg:col-span-4 lg:col-start-1 lg:row-start-1"
          >
            <div
              role="tablist"
              aria-label="Bagian pengaturan akun"
              className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-1"
            >
              {SECTION_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleTabChange(tab.id)}
                    className={cn(
                      "flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                      active
                        ? "bg-[#F0FDFA] text-[#0F766E]"
                        : "text-[#334155] hover:bg-[#F9FAFB] hover:text-[#111827]",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                        active
                          ? "border-[#99F6E4] bg-white text-[#0F766E]"
                          : "border-[#E5E7EB] bg-[#F9FAFB] text-[#5B6779]",
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{tab.label}</span>
                      <span
                        className={cn(
                          "block truncate text-xs",
                          active ? "text-[#115E59]" : "text-[#5B6779]",
                        )}
                      >
                        {tab.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Right Main Content Area (middle on mobile directly under tabs, right column on desktop) */}
          <div className="space-y-5 lg:col-span-8 lg:col-start-5 lg:row-span-2 lg:row-start-1">
            {activeTab === "profil" ? (
              <div className="space-y-5" role="tabpanel" aria-label="Profil dan Akun">
                {/* Identity Form Card */}
                <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                  <div>
                    <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                      Informasi Profil
                    </h2>
                    <p className="mt-1 text-sm text-[#5B6779]">
                      Atur nama tampilan yang muncul di bilah navigasi dan ringkasan akunmu.
                    </p>
                  </div>

                  <form onSubmit={handleSaveProfileIdentity} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="profile-full-name"
                        className="block text-xs font-semibold text-[#334155]"
                      >
                        Nama Lengkap
                      </label>
                      <input
                        id="profile-full-name"
                        type="text"
                        autoComplete="name"
                        maxLength={120}
                        value={fullNameInput}
                        onChange={(event) => setFullNameInput(event.target.value)}
                        placeholder="Contoh: Budi Santoso"
                        className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                      />
                      <p className="mt-1.5 text-xs text-[#5B6779]">
                        Kosongkan jika ingin menampilkan alamat email sebagai nama profil.
                      </p>
                    </div>

                    {profileFeedback ? (
                      <div
                        role="status"
                        aria-live="polite"
                        className={cn(
                          "flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium",
                          profileFeedback.tone === "match"
                            ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                            : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                        )}
                      >
                        {profileFeedback.tone === "match" ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{profileFeedback.message}</span>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={isSavingProfile}
                        className="min-h-[44px]"
                      >
                        <span>{isSavingProfile ? "Menyimpan..." : "Simpan Profil"}</span>
                      </Button>
                    </div>
                  </form>
                </section>

                {/* Account Email Form Card */}
                <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                        Alamat Email Akun
                      </h2>
                      <p className="mt-1 text-sm text-[#5B6779]">
                        Digunakan untuk masuk, notifikasi verifikasi, dan pemulihan kata sandi.
                      </p>
                    </div>
                    <Chip variant="match">Terverifikasi</Chip>
                  </div>

                  <div className="mt-4 flex items-center gap-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-3">
                    <Mail className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-[#5B6779]">Email Aktif</p>
                      <p className="truncate text-sm font-bold text-[#111827]">
                        {overview.profile.email}
                      </p>
                    </div>
                  </div>

                  {pendingEmail ? (
                    <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#B45309]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          Menunggu konfirmasi perubahan ke{" "}
                          <span className="break-all font-bold">{pendingEmail}</span>
                        </p>
                        <p className="mt-0.5">
                          Cek inbox email lama dan email barumu untuk menyelesaikan proses ini.
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <form onSubmit={handleRequestEmailChange} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="profile-new-email"
                        className="block text-xs font-semibold text-[#334155]"
                      >
                        Alamat Email Baru
                      </label>
                      <input
                        id="profile-new-email"
                        type="email"
                        autoComplete="email"
                        maxLength={254}
                        value={newEmailInput}
                        onChange={(event) => setNewEmailInput(event.target.value)}
                        placeholder="nama.baru@email.com"
                        className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                      />
                    </div>

                    {hasPasswordProvider ? (
                      <div>
                        <label
                          htmlFor="profile-email-current-password"
                          className="block text-xs font-semibold text-[#334155]"
                        >
                          Kata Sandi Saat Ini (Verifikasi Keamanan)
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="profile-email-current-password"
                            type={showEmailCurrentPassword ? "text" : "password"}
                            autoComplete="current-password"
                            maxLength={128}
                            value={emailCurrentPassword}
                            onChange={(event) => setEmailCurrentPassword(event.target.value)}
                            placeholder="Masukkan kata sandi saat ini"
                            className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white pl-3.5 pr-12 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEmailCurrentPassword((prev) => !prev)}
                            aria-label={
                              showEmailCurrentPassword
                                ? "Sembunyikan kata sandi"
                                : "Tampilkan kata sandi"
                            }
                            className="absolute top-0 right-0 inline-flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-r-[9px] text-[#5B6779] hover:text-[#111827]"
                          >
                            {showEmailCurrentPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#5B6779]">
                        Akunmu saat ini terhubung melalui Google. Setelah mengirim permintaan, klik
                        tautan konfirmasi di inbox email untuk mengaktifkan email baru.
                      </p>
                    )}

                    {emailFeedback ? (
                      <div
                        role="status"
                        aria-live="polite"
                        className={cn(
                          "flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium",
                          emailFeedback.tone === "match"
                            ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                            : emailFeedback.tone === "amber"
                              ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                              : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                        )}
                      >
                        {emailFeedback.tone === "match" ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{emailFeedback.message}</span>
                      </div>
                    ) : null}

                    <Button
                      type="submit"
                      variant="secondary"
                      size="md"
                      disabled={isChangingEmail}
                      className="min-h-[44px]"
                    >
                      <span>
                        {isChangingEmail ? "Mengirim Tautan..." : "Kirim Konfirmasi Ganti Email"}
                      </span>
                    </Button>
                  </form>
                </section>
              </div>
            ) : null}

            {activeTab === "preferensi" ? (
              <section
                role="tabpanel"
                aria-label="Preferensi Lowongan"
                className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
              >
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                    Preferensi Lowongan &amp; Pencocokan AI
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-[#5B6779]">
                    Preferensi ini ikut menghitung skor kecocokan lowongan dan menyediakan filter
                    cepat satu klik di halaman Lowongan, tetap tersimpan meski kamu mengganti file
                    CV.
                  </p>
                </div>

                <form onSubmit={handleSavePreferences} className="mt-6 space-y-6">
                  {/* Preferred City */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="profile-preferred-city"
                        className="flex items-center gap-1.5 text-xs font-semibold text-[#334155]"
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                        <span>Kota atau Wilayah Target</span>
                      </label>
                      {preferredCityInput.trim().length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setPreferredCityInput("")}
                          className="min-h-[44px] cursor-pointer px-1 text-xs font-semibold text-[#5B6779] hover:text-[#111827] hover:underline lg:min-h-[28px]"
                        >
                          Kosongkan
                        </button>
                      ) : null}
                    </div>

                    <input
                      id="profile-preferred-city"
                      type="text"
                      maxLength={80}
                      value={preferredCityInput}
                      onChange={(event) => setPreferredCityInput(event.target.value)}
                      placeholder="Contoh: Jakarta Selatan, Bandung, Yogyakarta"
                      className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                    />

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {POPULAR_CITIES.map((city) => {
                        const selected =
                          preferredCityInput.trim().toLowerCase() === city.toLowerCase();
                        return (
                          <button
                            key={city}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setPreferredCityInput(selected ? "" : city)}
                            className={cn(
                              "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors lg:min-h-[34px]",
                              selected
                                ? "border-[#0F766E] bg-[#0F766E] text-white"
                                : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E]",
                            )}
                          >
                            {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                            <span>{city}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preferred Work Mode */}
                  <div className="border-t border-[#F1F5F9] pt-5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
                      <Laptop className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                      <span>Sistem Kerja Pilihan</span>
                    </p>
                    <p className="mt-1 text-xs text-[#5B6779]">
                      Pilih satu sistem kerja utama atau biarkan fleksibel untuk semua opsi.
                    </p>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        aria-pressed={preferredWorkModeInput === null}
                        onClick={() => setPreferredWorkModeInput(null)}
                        className={cn(
                          "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors lg:min-h-[36px]",
                          preferredWorkModeInput === null
                            ? "border-[#0F766E] bg-[#0F766E] text-white"
                            : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E]",
                        )}
                      >
                        {preferredWorkModeInput === null ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : null}
                        <span>Semua / Fleksibel</span>
                      </button>

                      {WORK_MODES.map((mode) => {
                        const selected = preferredWorkModeInput === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setPreferredWorkModeInput(selected ? null : mode)}
                            className={cn(
                              "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors lg:min-h-[36px]",
                              selected
                                ? "border-[#0F766E] bg-[#0F766E] text-white"
                                : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E]",
                            )}
                          >
                            {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                            <span>{WORK_MODE_LABELS[mode]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preferred Clusters */}
                  <div className="border-t border-[#F1F5F9] pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#334155]">
                          Bidang Karier Diminati
                        </p>
                        <p className="mt-1 text-xs text-[#5B6779]">
                          Pilih satu atau lebih bidang karier yang paling sesuai dengan rencanamu.
                        </p>
                      </div>
                      <span className="text-xs font-medium text-[#5B6779]">
                        <span className="tnum-strict font-bold text-[#111827]">
                          {preferredClustersInput.length}
                        </span>{" "}
                        dari <span className="tnum-strict">6</span> dipilih
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {CATEGORY_CLUSTERS.map((cluster) => {
                        const selected = preferredClustersInput.includes(cluster);
                        return (
                          <button
                            key={cluster}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleToggleCluster(cluster)}
                            className={cn(
                              "flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]",
                              selected
                                ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                                : "border-[#E5E7EB] bg-[#F9FAFB] text-[#334155] hover:border-[#99F6E4] hover:bg-white",
                            )}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-bold">
                                {CLUSTER_META[cluster].label}
                              </span>
                            </span>
                            <span
                              className={cn(
                                "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                                selected
                                  ? "border-[#0F766E] bg-[#0F766E] text-white"
                                  : "border-[#CBD5E1] bg-white",
                              )}
                            >
                              {selected ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {prefsFeedback ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className={cn(
                        "flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium",
                        prefsFeedback.tone === "match"
                          ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                          : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                      )}
                    >
                      {prefsFeedback.tone === "match" ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{prefsFeedback.message}</span>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F1F5F9] pt-4">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={isSavingPrefs}
                        className="min-h-[44px]"
                      >
                        <span>{isSavingPrefs ? "Menyimpan..." : "Simpan Preferensi"}</span>
                      </Button>

                      {hasSavedPreferences ||
                      preferredCityInput.trim().length > 0 ||
                      preferredWorkModeInput !== null ||
                      preferredClustersInput.length > 0 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="md"
                          disabled={isSavingPrefs}
                          onClick={handleResetPreferences}
                          className="min-h-[44px]"
                        >
                          Reset Preferensi
                        </Button>
                      ) : null}
                    </div>

                    {hasSavedPreferences ? (
                      <Link
                        href={savedPreferencesCatalogHref}
                        className={buttonVariants({
                          variant: "soft",
                          size: "sm",
                          className: "min-h-[44px] sm:min-h-[38px]",
                        })}
                      >
                        <span>Lihat Lowongan Sesuai Preferensi</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                </form>
              </section>
            ) : null}

            {activeTab === "keamanan" ? (
              <div className="space-y-5" role="tabpanel" aria-label="Keamanan dan Kata Sandi">
                {/* Sign-in Providers Card */}
                <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                  <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                    Metode Masuk Akun
                  </h2>
                  <p className="mt-1 text-sm text-[#5B6779]">
                    Metode autentikasi yang saat ini aktif terhubung dengan akun LamarIn kamu.
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2.5">
                    {hasPasswordProvider ? (
                      <div className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#86EFAC] bg-[#DCFCE7] px-3.5 py-2 text-xs font-semibold text-[#15803D]">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Email &amp; Kata Sandi Aktif</span>
                      </div>
                    ) : null}

                    {hasGoogleProvider ? (
                      <div className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2 text-xs font-semibold text-[#0F766E]">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Akun Google Terhubung</span>
                      </div>
                    ) : null}

                    {!hasPasswordProvider && !hasGoogleProvider ? (
                      <div className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2 text-xs font-semibold text-[#334155]">
                        <span>Sesi Terverifikasi</span>
                      </div>
                    ) : null}
                  </div>
                </section>

                {/* Change or Create Password Card */}
                <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                        {hasPasswordProvider ? "Ubah Kata Sandi" : "Buat Kata Sandi Akun"}
                      </h2>
                      <p className="mt-1 text-sm text-[#5B6779]">
                        {hasPasswordProvider
                          ? "Masukkan kata sandi saat ini untuk mengatur kata sandi baru yang lebih aman."
                          : "Akunmu dibuat lewat Google. Tambahkan kata sandi agar kamu juga bisa masuk dengan email dan kata sandi."}
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleSubmitPassword} className="mt-5 space-y-4">
                    {hasPasswordProvider ? (
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="profile-current-password"
                            className="block text-xs font-semibold text-[#334155]"
                          >
                            Kata Sandi Saat Ini
                          </label>
                          <Link
                            href="/forgot-password"
                            className="text-xs font-semibold text-[#0F766E] hover:underline"
                          >
                            Lupa kata sandi?
                          </Link>
                        </div>
                        <div className="relative mt-1.5">
                          <input
                            id="profile-current-password"
                            type={showCurrentPassword ? "text" : "password"}
                            autoComplete="current-password"
                            maxLength={128}
                            value={currentPassword}
                            onChange={(event) => setCurrentPassword(event.target.value)}
                            placeholder="Masukkan kata sandi saat ini"
                            className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white pl-3.5 pr-12 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCurrentPassword((prev) => !prev)}
                            aria-label={
                              showCurrentPassword
                                ? "Sembunyikan kata sandi saat ini"
                                : "Tampilkan kata sandi saat ini"
                            }
                            className="absolute top-0 right-0 inline-flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-r-[9px] text-[#5B6779] hover:text-[#111827]"
                          >
                            {showCurrentPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="profile-new-password"
                          className="block text-xs font-semibold text-[#334155]"
                        >
                          Kata Sandi Baru
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="profile-new-password"
                            type={showNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={MIN_PASSWORD_LENGTH}
                            maxLength={128}
                            value={newPassword}
                            onChange={(event) => setNewPassword(event.target.value)}
                            placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`}
                            className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white pl-3.5 pr-12 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((prev) => !prev)}
                            aria-label={
                              showNewPassword
                                ? "Sembunyikan kata sandi baru"
                                : "Tampilkan kata sandi baru"
                            }
                            className="absolute top-0 right-0 inline-flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-r-[9px] text-[#5B6779] hover:text-[#111827]"
                          >
                            {showNewPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="profile-confirm-new-password"
                          className="block text-xs font-semibold text-[#334155]"
                        >
                          Konfirmasi Kata Sandi Baru
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="profile-confirm-new-password"
                            type={showConfirmNewPassword ? "text" : "password"}
                            autoComplete="new-password"
                            minLength={MIN_PASSWORD_LENGTH}
                            maxLength={128}
                            value={confirmNewPassword}
                            onChange={(event) => setConfirmNewPassword(event.target.value)}
                            placeholder="Ulangi kata sandi baru"
                            className="min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white pl-3.5 pr-12 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#99F6E4]/60"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                            aria-label={
                              showConfirmNewPassword
                                ? "Sembunyikan konfirmasi kata sandi"
                                : "Tampilkan konfirmasi kata sandi"
                            }
                            className="absolute top-0 right-0 inline-flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-r-[9px] text-[#5B6779] hover:text-[#111827]"
                          >
                            {showConfirmNewPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-[#5B6779]">
                      Gunakan minimal <span className="tnum-strict">{MIN_PASSWORD_LENGTH}</span>{" "}
                      karakter kombinasi huruf dan angka. Setelah diperbarui, sesi di perangkat lain
                      akan otomatis dikeluarkan.
                    </p>

                    {passwordFeedback ? (
                      <div
                        role="status"
                        aria-live="polite"
                        className={cn(
                          "flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium",
                          passwordFeedback.tone === "match"
                            ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                            : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                        )}
                      >
                        {passwordFeedback.tone === "match" ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{passwordFeedback.message}</span>
                      </div>
                    ) : null}

                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={isChangingPassword}
                      className="min-h-[44px]"
                    >
                      <span>
                        {isChangingPassword
                          ? "Memperbarui..."
                          : hasPasswordProvider
                            ? "Perbarui Kata Sandi"
                            : "Simpan Kata Sandi Baru"}
                      </span>
                    </Button>
                  </form>
                </section>

                {/* Active Sessions Card */}
                <section className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
                  <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                    Sesi Masuk &amp; Perangkat
                  </h2>
                  <p className="mt-1 text-sm text-[#5B6779]">
                    Jika kamu pernah masuk di komputer lab atau perangkat bersama, keluarkan sesi
                    lain agar akunmu tetap aman.
                  </p>

                  {sessionFeedback ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className={cn(
                        "mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium",
                        sessionFeedback.tone === "match"
                          ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                          : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                      )}
                    >
                      {sessionFeedback.tone === "match" ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{sessionFeedback.message}</span>
                    </div>
                  ) : null}

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      disabled={isRevokingSessions}
                      onClick={handleRevokeOtherSessions}
                      className="min-h-[44px]"
                    >
                      <span>
                        {isRevokingSessions ? "Mengeluarkan..." : "Keluar dari Perangkat Lain"}
                      </span>
                    </Button>
                    <SignOutButton
                      variant="ghost"
                      size="md"
                      className="min-h-[44px] border border-[#E5E7EB]"
                    />
                  </div>
                </section>
              </div>
            ) : null}

            {activeTab === "privasi" ? (
              <section
                role="tabpanel"
                aria-label="Privasi dan Data CV"
                className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
              >
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-[#111827]">
                    Privasi &amp; Data CV Tersimpan
                  </h2>
                  <p className="mt-1 text-sm text-[#5B6779]">
                    Kendali penuh atas file CV PDF, hasil analisis AI, dan riwayat kecocokan
                    lowongan di akunmu.
                  </p>
                </div>

                <div className="mt-4 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-4">
                  <ul className="space-y-2 text-xs leading-relaxed text-[#115E59]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                      <span>
                        File PDF CV disimpan di penyimpanan privat khusus akunmu dan hanya dapat
                        diakses oleh sesi terverifikasi milikmu.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
                      <span>
                        Skor kecocokan bersifat estimasi pendukung keputusan. Untuk menjaga privasi,
                        hindari mencantumkan NIK/KTP pada file CV.
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-[#111827]">Arsip CV &amp; File PDF</p>
                      <p className="mt-0.5 text-xs text-[#5B6779]">
                        <span className="tnum-strict font-bold text-[#111827]">
                          {overview.storedCvFileCount}
                        </span>{" "}
                        file PDF CV tersimpan ·{" "}
                        {overview.activeCvSummary
                          ? `CV aktif: ${overview.activeCvSummary.fileName ?? overview.activeCvSummary.label}`
                          : "Belum ada CV aktif"}
                      </p>
                    </div>

                    {overview.storedCvFileCount > 0 || overview.activeCvSummary ? (
                      !confirmDeleteCvOpen ? (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setConfirmDeleteCvOpen(true);
                            setCvDeleteFeedback(null);
                          }}
                          className="min-h-[44px] sm:min-h-[38px]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>Hapus Semua Data CV</span>
                        </Button>
                      ) : null
                    ) : (
                      <Link
                        href="/cv"
                        className={buttonVariants({
                          variant: "secondary",
                          size: "sm",
                          className: "min-h-[44px] sm:min-h-[38px]",
                        })}
                      >
                        <span>Buka Studio CV</span>
                      </Link>
                    )}
                  </div>

                  {confirmDeleteCvOpen ? (
                    <div className="mt-4 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-4">
                      <p className="text-xs font-semibold leading-relaxed text-[#BE123C]">
                        Hapus permanen seluruh file PDF CV, hasil AI CV Review, dan riwayat skor
                        kecocokan lowongan dari akunmu? Lamaran tersimpan di Tracker tetap aman.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={isDeletingCv}
                          onClick={handleDeleteAllCvData}
                          className="min-h-[44px] bg-[#BE123C] text-white hover:bg-[#9F1239] sm:min-h-[36px]"
                        >
                          <span>{isDeletingCv ? "Menghapus..." : "Ya, Hapus Semua"}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isDeletingCv}
                          onClick={() => setConfirmDeleteCvOpen(false)}
                          className="min-h-[44px] sm:min-h-[36px]"
                        >
                          <span>Batal</span>
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {cvDeleteFeedback ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className={cn(
                      "mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium",
                      cvDeleteFeedback.tone === "match"
                        ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                        : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
                    )}
                  >
                    {cvDeleteFeedback.tone === "match" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{cvDeleteFeedback.message}</span>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>

          {/* Account Summary Cards (bottom on mobile, bottom-left on desktop) */}
          <aside className="space-y-4 lg:col-span-4 lg:col-start-1 lg:row-start-2">
            {/* Active CV Summary Card */}
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#111827]">Status CV Aktif</h2>
                {overview.activeCvSummary ? (
                  <Chip variant="match">
                    <span className="tnum-strict">{overview.activeCvSummary.overallScore}</span>
                    <span>/</span>
                    <span className="tnum-strict">100</span>
                  </Chip>
                ) : (
                  <Chip variant="neutral">Belum Ada</Chip>
                )}
              </div>

              {overview.activeCvSummary ? (
                <div className="mt-3 space-y-3">
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                    <p className="truncate text-sm font-semibold text-[#111827]">
                      {overview.activeCvSummary.fileName ?? overview.activeCvSummary.label}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#5B6779]">
                      {overview.activeCvSummary.targetRole
                        ? `Target: ${overview.activeCvSummary.targetRole}`
                        : overview.activeCvSummary.readinessLabel}
                    </p>
                  </div>
                  <Link
                    href="/cv"
                    className={buttonVariants({
                      variant: "soft",
                      size: "sm",
                      className: "min-h-[44px] w-full sm:min-h-[38px]",
                    })}
                  >
                    <span>Kelola di AI CV Review</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <p className="text-xs leading-relaxed text-[#5B6779]">
                    Unggah file CV PDF untuk membuka skor kesiapan kerja dan kecocokan otomatis di
                    setiap kartu lowongan.
                  </p>
                  <Link
                    href="/cv"
                    className={buttonVariants({
                      variant: "primary",
                      size: "sm",
                      className: "min-h-[44px] w-full sm:min-h-[38px]",
                    })}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Unggah CV Sekarang</span>
                  </Link>
                </div>
              )}
            </div>

            {/* AI Quota Card */}
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#111827]">Kuota Fitur AI</h2>
                <span className="text-xs font-medium text-[#5B6779]">100% Gratis</span>
              </div>

              <div className="mt-3.5 space-y-3.5">
                {quotaRows.map((row) => {
                  const pct =
                    row.quota.limit > 0
                      ? Math.min(100, Math.round((row.quota.used / row.quota.limit) * 100))
                      : 0;
                  return (
                    <div key={row.label} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#334155]">{row.label}</span>
                        <span className="text-[#5B6779]">
                          Sisa{" "}
                          <span className="tnum-strict font-bold text-[#111827]">
                            {row.quota.remaining}
                          </span>{" "}
                          dari <span className="tnum-strict">{row.quota.limit}</span> ({row.period})
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            row.quota.remaining === 0 ? "bg-[#F59E0B]" : "bg-[#0F766E]",
                          )}
                          style={{ width: `${Math.max(pct, row.quota.used > 0 ? 6 : 0)}%` }}
                        />
                      </div>
                      {row.quota.remaining === 0 ? (
                        <p className="text-[11px] text-[#B45309]">
                          Reset pada {formatQuotaResetTime(row.quota.resetAt)} WIB
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
