"use client";

import type {
  CreditOrderDto,
  CreditOverviewDto,
  CreditPackageDefinition,
  CreditPackageKey,
  CreditTxType,
} from "@lamarin/db";
import { CREDIT_COSTS, CREDIT_MISSIONS, MAX_MISSION_PROOF_BYTES } from "@lamarin/db/credits";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  FilePenLine,
  Flame,
  Gift,
  History,
  Info,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  ScanText,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
  Video,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type DragEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip, type ChipVariant } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import { resolvePublicAppOrigin } from "@/lib/auth/client-config";
import {
  clearPendingReferralCode,
  dispatchCreditsUpdated,
  readPendingReferralCode,
} from "@/lib/credits/client";
import type { MidtransPublicConfig } from "@/lib/payments/midtrans";

interface MidtransSnapCallbacks {
  onSuccess?: (result: unknown) => void;
  onPending?: (result: unknown) => void;
  onError?: (result: unknown) => void;
  onClose?: () => void;
}

interface MidtransWindow extends Window {
  snap?: {
    pay: (snapToken: string, callbacks?: MidtransSnapCallbacks) => void;
  };
}

export interface CreditsWorkspaceProps {
  initialOverview: CreditOverviewDto;
  packages: readonly CreditPackageDefinition[];
  costs?: {
    CV_REVIEW: number;
    CV_BUILDER?: number;
    NL_SEARCH: number;
    DEEP_MATCH: number;
  };
  youtubeIntroUrl: string | null;
  midtrans: MidtransPublicConfig;
  cspNonce?: string | null;
}

const ORDER_STATUS_META: Readonly<Record<string, { label: string; variant: ChipVariant }>> = {
  created: { label: "Menyiapkan", variant: "neutral" },
  pending: { label: "Menunggu Bayar", variant: "amber" },
  paid: { label: "Lunas", variant: "match" },
  failed: { label: "Gagal", variant: "rose" },
  expired: { label: "Kedaluwarsa", variant: "neutral" },
  canceled: { label: "Dibatalkan", variant: "neutral" },
  refunded: { label: "Refund", variant: "rose" },
};

const PACKAGE_META: Readonly<
  Record<
    CreditPackageKey,
    {
      subtitle: string;
      paymentHint: string;
      ctaLabel: string;
    }
  >
> = {
  mini: {
    subtitle: "Tambah saldo cepat",
    paymentHint: "QRIS & E-Wallet instan",
    ctaLabel: "Beli Paket Mini",
  },
  starter: {
    subtitle: "Siap bedah CV pertama",
    paymentHint: "QRIS & E-Wallet instan",
    ctaLabel: "Beli Paket Starter",
  },
  pejuang: {
    subtitle: "Pilihan paling populer",
    paymentHint: "QRIS, E-Wallet & Virtual Account",
    ctaLabel: "Pilih Paket Pejuang",
  },
  allout: {
    subtitle: "Pencarian karier & lamaran intensif",
    paymentHint: "Semua metode pembayaran aktif",
    ctaLabel: "Beli All-Out Karier",
  },
};

function buildPackageHighlights(
  pkg: CreditPackageDefinition,
  costs: { cvReviewCost: number; nlSearchCost: number; deepMatchCost: number },
): string[] {
  const meta = PACKAGE_META[pkg.key];
  const { cvReviewCost, nlSearchCost, deepMatchCost } = costs;

  if (pkg.key === "mini") {
    return [
      nlSearchCost > 0
        ? `${Math.floor(pkg.credits / nlSearchCost)}x Pencarian Pintar AI (${nlSearchCost} cr)`
        : "Pencarian Pintar AI (Gratis)",
      deepMatchCost > 0
        ? `${Math.floor(pkg.credits / deepMatchCost)}x Saran Taktis Lamaran (${deepMatchCost} cr)`
        : "Saran Taktis Lamaran (Gratis)",
      meta.paymentHint,
    ];
  }

  if (pkg.key === "starter") {
    const cvCount = cvReviewCost > 0 ? Math.floor(pkg.credits / cvReviewCost) : 0;
    const remainder = cvReviewCost > 0 ? pkg.credits - cvCount * cvReviewCost : pkg.credits;
    const remainderSearchCount = nlSearchCost > 0 ? Math.floor(remainder / nlSearchCost) : 0;
    return [
      cvReviewCost > 0
        ? `${cvCount}x AI CV Review Lengkap (${cvReviewCost} cr)`
        : "AI CV Review Lengkap (Gratis)",
      nlSearchCost > 0
        ? remainderSearchCount > 0
          ? `Plus ${remainderSearchCount}x Pencarian Pintar AI (${nlSearchCost} cr)`
          : `${Math.floor(pkg.credits / nlSearchCost)}x Pencarian Pintar AI (${nlSearchCost} cr)`
        : "Pencarian Pintar AI (Gratis)",
      meta.paymentHint,
    ];
  }

  const cvCount = cvReviewCost > 0 ? Math.floor(pkg.credits / cvReviewCost) : 0;
  const deepCount = deepMatchCost > 0 ? Math.floor(pkg.credits / deepMatchCost) : 0;
  const searchCount = nlSearchCost > 0 ? Math.floor(pkg.credits / nlSearchCost) : 0;

  return [
    cvReviewCost > 0
      ? `${cvCount}x AI CV Review Lengkap (${cvCount * cvReviewCost} cr)`
      : "AI CV Review Lengkap (Gratis)",
    deepMatchCost > 0 && nlSearchCost > 0
      ? `Atau ${deepCount}x Saran Taktis / ${searchCount}x AI Search`
      : "Fleksibel untuk AI Search & Saran Taktis",
    meta.paymentHint,
  ];
}

const MIDTRANS_CHANNEL_LABELS = [
  "QRIS Instan",
  "GoPay",
  "ShopeePay",
  "BCA VA",
  "BNI VA",
  "BRI VA",
  "Mandiri",
] as const;

function formatRupiah(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(Math.round(amount))}`;
}

function formatWibDateTime(value: Date | string | null): string {
  if (!value) {
    return "—";
  }
  const timestamp = value instanceof Date ? value.getTime() : Date.parse(String(value));
  if (!Number.isFinite(timestamp)) {
    return "—";
  }
  return `${new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(timestamp))} WIB`;
}

function formatWibDateOnly(dateString: string | null): string | null {
  if (!dateString) {
    return null;
  }
  const timestamp = Date.parse(`${dateString}T00:00:00+07:00`);
  if (!Number.isFinite(timestamp)) {
    return null;
  }
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(timestamp));
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  return false;
}

function resolveDocumentScriptNonce(fallbackNonce?: string | null): string | null {
  if (typeof document !== "undefined") {
    const existingWithNonce = document.querySelector<HTMLScriptElement>("script[nonce]");
    const domNonce = existingWithNonce?.nonce || existingWithNonce?.getAttribute("nonce");
    if (domNonce && domNonce.trim().length > 0) {
      return domNonce.trim();
    }
  }
  const cleanFallback = fallbackNonce?.trim();
  return cleanFallback && cleanFallback.length > 0 ? cleanFallback : null;
}

function loadMidtransSnapScript(
  scriptUrl: string,
  clientKey: string,
  cspNonce?: string | null,
): Promise<boolean> {
  if (typeof window === "undefined") {
    return Promise.resolve(false);
  }
  const snapWin = window as MidtransWindow;
  if (snapWin.snap && typeof snapWin.snap.pay === "function") {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-lamarin-midtrans="1"]`);
    if (existing) {
      if (snapWin.snap && typeof snapWin.snap.pay === "function") {
        resolve(true);
        return;
      }
      existing.addEventListener("load", () => resolve(Boolean(snapWin.snap)), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement("script");
    const activeNonce = resolveDocumentScriptNonce(cspNonce);
    if (activeNonce) {
      script.nonce = activeNonce;
      script.setAttribute("nonce", activeNonce);
    }
    script.src = scriptUrl;
    script.async = true;
    script.dataset.clientKey = clientKey;
    script.dataset.lamarinMidtrans = "1";
    script.onload = () => resolve(Boolean((window as MidtransWindow).snap));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

function getTxVisualMeta(txType: CreditTxType, amount: number) {
  if (txType === "topup_refund") {
    return {
      icon: RotateCcw,
      wrapClass: "bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]",
      badgeClass: "bg-[#FFF1F2] text-[#BE123C]",
    };
  }
  if (txType === "ai_refund") {
    return {
      icon: RotateCcw,
      wrapClass: "bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4]",
      badgeClass: "bg-[#F0FDFA] text-[#0F766E]",
    };
  }
  if (amount > 0) {
    return {
      icon: ArrowDownLeft,
      wrapClass: "bg-[#DCFCE7] text-[#15803D] border border-[#86EFAC]",
      badgeClass: "bg-[#DCFCE7] text-[#15803D]",
    };
  }
  return {
    icon: ArrowUpRight,
    wrapClass: "bg-[#F1F5F9] text-[#334155] border border-[#E5E7EB]",
    badgeClass: "bg-[#F1F5F9] text-[#334155]",
  };
}

export function CreditsWorkspace({
  initialOverview,
  packages,
  costs = CREDIT_COSTS,
  youtubeIntroUrl,
  midtrans,
  cspNonce = null,
}: CreditsWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const syncedCallbackOrderRef = useRef<string | null>(null);

  const [overview, setOverview] = useState<CreditOverviewDto>(initialOverview);
  const [banner, setBanner] = useState<{
    tone: "match" | "amber" | "danger";
    message: string;
  } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Daily check-in state
  const [isCheckingIn, setIsCheckingIn] = useState(false);

  // Auto-mission claim state
  const [claimingMissionKey, setClaimingMissionKey] = useState<string | null>(null);

  // YouTube proof upload state
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofNote, setProofNote] = useState("");
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [isDraggingProof, setIsDraggingProof] = useState(false);

  // Referral state
  const [copiedKey, setCopiedKey] = useState<"code" | "link" | null>(null);
  const [referralInput, setReferralInput] = useState("");
  const [isApplyingReferral, setIsApplyingReferral] = useState(false);

  // Midtrans checkout state
  const [buyingPackageKey, setBuyingPackageKey] = useState<CreditPackageKey | null>(null);
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [fallbackCheckoutOrder, setFallbackCheckoutOrder] = useState<{
    orderId: string;
    redirectUrl: string;
  } | null>(null);

  // History sub-tab
  const [historyTab, setHistoryTab] = useState<"transactions" | "orders">("transactions");

  const appOrigin = useMemo(() => resolvePublicAppOrigin(), []);
  const inviteLink = useMemo(
    () => `${appOrigin}/register?ref=${encodeURIComponent(overview.referrals.referralCode)}`,
    [appOrigin, overview.referrals.referralCode],
  );
  const whatsappShareUrl = useMemo(() => {
    const shareText = `Yuk cek kecocokan CV & cari lowongan kerja di LamarIn! Daftar pakai link ini biar dapat bonus +5 kredit gratis setelah AI CV Review pertama: ${inviteLink}`;
    return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  }, [inviteLink]);

  useEffect(() => {
    dispatchCreditsUpdated(overview.wallet.balance);
  }, [overview.wallet.balance]);

  useEffect(() => {
    if (overview.referrals.canApplyReferralCode) {
      const pending = readPendingReferralCode();
      if (pending) {
        setReferralInput((prev) => prev || pending);
      }
    }
  }, [overview.referrals.canApplyReferralCode]);

  useEffect(() => {
    return () => {
      if (proofPreviewUrl) {
        URL.revokeObjectURL(proofPreviewUrl);
      }
    };
  }, [proofPreviewUrl]);

  const refreshOverview = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/credits", { method: "GET", cache: "no-store" });
      const json = (await res.json().catch(() => null)) as {
        data?: { overview?: CreditOverviewDto };
      } | null;
      if (res.ok && json?.data?.overview) {
        setOverview(json.data.overview);
        dispatchCreditsUpdated(json.data.overview.wallet.balance);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const syncOrderStatus = useCallback(
    async (orderId: string, options: { silentPending?: boolean } = {}) => {
      setSyncingOrderId(orderId);
      try {
        const res = await fetch(`/api/credits/orders/${encodeURIComponent(orderId)}/sync`, {
          method: "POST",
        });
        const json = (await res.json().catch(() => null)) as {
          data?: {
            order?: CreditOrderDto;
            synced?: boolean;
            creditsGranted?: number;
            walletBalance?: number | null;
            statusMessage?: string;
          };
          error?: { message?: string };
        } | null;

        if (!res.ok || !json?.data) {
          setBanner({
            tone: "danger",
            message: json?.error?.message ?? "Gagal memeriksa status pembayaran.",
          });
          return;
        }

        const { order, creditsGranted, statusMessage } = json.data;
        if (order?.status === "paid") {
          setFallbackCheckoutOrder(null);
          setBanner({
            tone: "match",
            message:
              creditsGranted && creditsGranted > 0
                ? `Pembayaran berhasil! +${creditsGranted} kredit sudah masuk ke saldomu.`
                : (statusMessage ?? "Pembayaran terkonfirmasi dan kredit sudah aktif."),
          });
          await refreshOverview();
          router.refresh();
        } else if (!options.silentPending) {
          setBanner({
            tone: order?.status === "failed" || order?.status === "expired" ? "danger" : "amber",
            message: statusMessage ?? "Status pesanan diperbarui.",
          });
          await refreshOverview();
        }
      } catch {
        setBanner({
          tone: "danger",
          message: "Koneksi terputus saat memverifikasi status pembayaran.",
        });
      } finally {
        setSyncingOrderId(null);
      }
    },
    [refreshOverview, router],
  );

  // Sync automatically if returning from Midtrans redirect (?order_id=...)
  useEffect(() => {
    const callbackOrderId = searchParams.get("order_id")?.trim();
    if (!callbackOrderId || syncedCallbackOrderRef.current === callbackOrderId) {
      return;
    }
    syncedCallbackOrderRef.current = callbackOrderId;
    void syncOrderStatus(callbackOrderId);
  }, [searchParams, syncOrderStatus]);

  async function handleDailyCheckin() {
    if (isCheckingIn || overview.wallet.checkedInTodayWib) {
      return;
    }
    setIsCheckingIn(true);
    setBanner(null);
    try {
      const res = await fetch("/api/credits/checkin", { method: "POST" });
      const json = (await res.json().catch(() => null)) as {
        data?: {
          alreadyClaimed: boolean;
          creditsAwarded: number;
          balance: number;
          streak: number;
          isStreakBonus: boolean;
          streakResetFrom?: number | null;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        setBanner({
          tone: "danger",
          message: json?.error?.message ?? "Gagal melakukan check-in harian.",
        });
        return;
      }

      if (json.data.alreadyClaimed) {
        setBanner({
          tone: "amber",
          message: "Kamu sudah check-in hari ini (WIB). Kembali lagi besok untuk lanjut streak!",
        });
      } else if (json.data.streakResetFrom && json.data.streakResetFrom > 0) {
        setBanner({
          tone: "match",
          message: `Check-in hari ke-${json.data.streak} berhasil (+${json.data.creditsAwarded} kredit)! Streak sebelumnya (${json.data.streakResetFrom} hari) terputus karena terlewat 1+ hari WIB.`,
        });
      } else {
        setBanner({
          tone: "match",
          message: json.data.isStreakBonus
            ? `Selamat! Streak hari ke-${json.data.streak} berhadiah +${json.data.creditsAwarded} kredit!`
            : `Check-in hari ke-${json.data.streak} berhasil! +${json.data.creditsAwarded} kredit ditambahkan.`,
        });
      }
      await refreshOverview();
    } catch {
      setBanner({
        tone: "danger",
        message: "Koneksi terputus saat memproses check-in harian.",
      });
    } finally {
      setIsCheckingIn(false);
    }
  }

  async function handleClaimAutoMission(missionKey: "complete_profile" | "share_cv_score") {
    if (claimingMissionKey) {
      return;
    }
    setClaimingMissionKey(missionKey);
    setBanner(null);
    try {
      const res = await fetch("/api/credits/missions/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ missionKey }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { alreadyClaimed: boolean; creditsAwarded: number; balance: number };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        setBanner({
          tone: "danger",
          message: json?.error?.message ?? "Misi belum memenuhi syarat untuk diklaim.",
        });
        return;
      }

      setBanner({
        tone: json.data.alreadyClaimed ? "amber" : "match",
        message: json.data.alreadyClaimed
          ? "Bonus misi ini sudah pernah kamu klaim sebelumnya."
          : `Misi selesai! +${json.data.creditsAwarded} kredit masuk ke saldomu.`,
      });
      await refreshOverview();
    } catch {
      setBanner({
        tone: "danger",
        message: "Koneksi terputus saat mengklaim misi.",
      });
    } finally {
      setClaimingMissionKey(null);
    }
  }

  function handleProofFilePicked(file: File | null) {
    setBanner(null);
    if (proofPreviewUrl) {
      URL.revokeObjectURL(proofPreviewUrl);
      setProofPreviewUrl(null);
    }
    if (!file) {
      setProofFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    const allowedMimes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedMimes.includes(file.type)) {
      setProofFile(null);
      setBanner({
        tone: "danger",
        message: "Format screenshot wajib PNG, JPG/JPEG, atau WEBP.",
      });
      return;
    }
    if (file.size <= 0 || file.size > MAX_MISSION_PROOF_BYTES) {
      setProofFile(null);
      setBanner({
        tone: "danger",
        message: "Ukuran file screenshot maksimal 3 MB.",
      });
      return;
    }

    setProofFile(file);
    setProofPreviewUrl(URL.createObjectURL(file));
  }

  function handleProofDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDraggingProof(false);
    const droppedFile = event.dataTransfer.files?.[0] ?? null;
    if (droppedFile) {
      handleProofFilePicked(droppedFile);
    }
  }

  async function handleSubmitYoutubeProof(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proofFile || isUploadingProof) {
      return;
    }

    setIsUploadingProof(true);
    setBanner(null);
    try {
      const formData = new FormData();
      formData.append("file", proofFile);
      if (proofNote.trim().length > 0) {
        formData.append("note", proofNote.trim());
      }

      const res = await fetch("/api/credits/missions/youtube", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { submission?: unknown };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        setBanner({
          tone: "danger",
          message: json?.error?.message ?? "Gagal mengirim screenshot bukti misi YouTube.",
        });
        return;
      }

      setProofFile(null);
      if (proofPreviewUrl) {
        URL.revokeObjectURL(proofPreviewUrl);
        setProofPreviewUrl(null);
      }
      setProofNote("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      setBanner({
        tone: "match",
        message:
          "Screenshot berhasil dikirim! Admin akan memverifikasi dan mencairkan +15 kredit ke akunmu.",
      });
      await refreshOverview();
    } catch {
      setBanner({
        tone: "danger",
        message: "Koneksi terputus saat mengunggah screenshot.",
      });
    } finally {
      setIsUploadingProof(false);
    }
  }

  async function handleApplyReferral(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isApplyingReferral) {
      return;
    }
    const cleanCode = referralInput.trim().toUpperCase();
    if (!cleanCode) {
      setBanner({
        tone: "danger",
        message: "Masukkan kode referral teman terlebih dahulu.",
      });
      return;
    }

    setIsApplyingReferral(true);
    setBanner(null);
    try {
      const res = await fetch("/api/credits/referrals/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ referralCode: cleanCode }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { inviterCode: string };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data) {
        setBanner({
          tone: "danger",
          message: json?.error?.message ?? "Kode referral gagal diterapkan.",
        });
        return;
      }

      clearPendingReferralCode();
      setReferralInput("");
      setBanner({
        tone: "match",
        message: `Kode referral ${json.data.inviterCode} berhasil ditautkan! Bonus +5 kredit akan cair otomatis setelah kamu menyelesaikan AI CV Review pertama.`,
      });
      await refreshOverview();
    } catch {
      setBanner({
        tone: "danger",
        message: "Koneksi terputus saat menerapkan kode referral.",
      });
    } finally {
      setIsApplyingReferral(false);
    }
  }

  async function openSnapPopup(params: {
    orderId: string;
    snapToken: string;
    redirectUrl: string | null;
    clientKey: string;
    snapScriptUrl: string;
  }) {
    const loaded = await loadMidtransSnapScript(params.snapScriptUrl, params.clientKey, cspNonce);
    const snapWin = window as MidtransWindow;

    if (loaded && snapWin.snap && typeof snapWin.snap.pay === "function") {
      snapWin.snap.pay(params.snapToken, {
        onSuccess: () => {
          void syncOrderStatus(params.orderId);
        },
        onPending: () => {
          setBanner({
            tone: "amber",
            message:
              "Pembayaran tercatat menunggu penyelesaian. Setelah transfer/QRIS selesai, saldo otomatis terisi atau tekan Cek Status.",
          });
          void syncOrderStatus(params.orderId, { silentPending: true });
          void refreshOverview();
        },
        onError: () => {
          setBanner({
            tone: "danger",
            message:
              "Pembayaran belum berhasil di Midtrans. Kamu bisa mencoba lagi atau pilih metode lain.",
          });
          void refreshOverview();
        },
        onClose: () => {
          void syncOrderStatus(params.orderId, { silentPending: true });
          void refreshOverview();
        },
      });
      return;
    }

    if (params.redirectUrl) {
      setFallbackCheckoutOrder({
        orderId: params.orderId,
        redirectUrl: params.redirectUrl,
      });
      setBanner({
        tone: "amber",
        message:
          "Jendela popup pembayaran diblokir browser/ekstensi. Klik tombol Lanjut Bayar di Halaman Midtrans.",
      });
    } else {
      setBanner({
        tone: "danger",
        message: "Gagal memuat modul pembayaran Midtrans Snap.",
      });
    }
  }

  async function handleBuyPackage(packageKey: CreditPackageKey) {
    if (buyingPackageKey || !midtrans.enabled) {
      return;
    }
    setBuyingPackageKey(packageKey);
    setBanner(null);
    setFallbackCheckoutOrder(null);

    try {
      const res = await fetch("/api/credits/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packageKey }),
      });

      const json = (await res.json().catch(() => null)) as {
        data?: {
          order?: CreditOrderDto;
          snapToken?: string;
          redirectUrl?: string | null;
          clientKey?: string;
          snapScriptUrl?: string;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.data?.snapToken || !json.data.order) {
        setBanner({
          tone: "danger",
          message: json?.error?.message ?? "Gagal membuat pesanan top-up Midtrans.",
        });
        return;
      }

      await refreshOverview();
      await openSnapPopup({
        orderId: json.data.order.orderId,
        snapToken: json.data.snapToken,
        redirectUrl: json.data.redirectUrl ?? null,
        clientKey: json.data.clientKey || midtrans.clientKey || "",
        snapScriptUrl: json.data.snapScriptUrl || midtrans.snapScriptUrl,
      });
    } catch {
      setBanner({
        tone: "danger",
        message: "Koneksi terputus saat memulai pembayaran Midtrans.",
      });
    } finally {
      setBuyingPackageKey(null);
    }
  }

  const missionSignup = overview.missions.find((m) => m.key === "signup_verified");
  const missionProfile = overview.missions.find((m) => m.key === "complete_profile");
  const missionShare = overview.missions.find((m) => m.key === "share_cv_score");
  const missionYoutube = overview.missions.find((m) => m.key === "youtube_engagement");

  const effectiveStreak = overview.wallet.effectiveCheckinStreak;
  const streakStepInCycle = effectiveStreak % CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_CYCLE;
  const completedDaysInCycle =
    effectiveStreak === 0
      ? 0
      : streakStepInCycle === 0
        ? overview.wallet.checkedInTodayWib
          ? CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_CYCLE
          : 0
        : streakStepInCycle;
  const nextClaimDayInCycle = overview.wallet.checkedInTodayWib
    ? null
    : streakStepInCycle === 0
      ? 1
      : streakStepInCycle + 1;
  const missedPreviousStreak =
    !overview.wallet.checkedInTodayWib &&
    effectiveStreak === 0 &&
    overview.wallet.lastCheckinDate !== null &&
    overview.wallet.currentCheckinStreak > 0
      ? overview.wallet.currentCheckinStreak
      : null;
  const lastCheckinDateLabel = formatWibDateOnly(overview.wallet.lastCheckinDate);

  // Balance capability breakdown
  const currentBalance = overview.wallet.balance;
  const cvReviewCost = Math.max(0, costs.CV_REVIEW);
  const cvBuilderCost = Math.max(0, costs.CV_BUILDER ?? CREDIT_COSTS.CV_BUILDER);
  const nlSearchCost = Math.max(0, costs.NL_SEARCH);
  const deepMatchCost = Math.max(0, costs.DEEP_MATCH);
  const cvReviewQuota = cvReviewCost > 0 ? Math.floor(currentBalance / cvReviewCost) : 99;
  const cvBuilderQuota = cvBuilderCost > 0 ? Math.floor(currentBalance / cvBuilderCost) : 99;
  const nlSearchQuota = nlSearchCost > 0 ? Math.floor(currentBalance / nlSearchCost) : 99;
  const deepMatchQuota = deepMatchCost > 0 ? Math.floor(currentBalance / deepMatchCost) : 99;
  const creditsShortForCv = Math.max(0, cvReviewCost - currentBalance);
  const cvProgressPct =
    cvReviewCost > 0 ? Math.min(100, Math.round((currentBalance / cvReviewCost) * 100)) : 100;

  // Free onboarding mission progress (max 50 cr across 4 one-time missions)
  const totalMissionPool =
    CREDIT_MISSIONS.SIGNUP_VERIFIED +
    CREDIT_MISSIONS.COMPLETE_PROFILE +
    CREDIT_MISSIONS.SHARE_CV_SCORE +
    CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT;
  const earnedMissionCredits =
    (missionSignup?.claimed ? CREDIT_MISSIONS.SIGNUP_VERIFIED : 0) +
    (missionProfile?.claimed ? CREDIT_MISSIONS.COMPLETE_PROFILE : 0) +
    (missionShare?.claimed ? CREDIT_MISSIONS.SHARE_CV_SCORE : 0) +
    (missionYoutube?.claimed ? CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT : 0);
  const remainingMissionCredits = Math.max(0, totalMissionPool - earnedMissionCredits);
  const missionProgressPct = Math.min(
    100,
    Math.round((earnedMissionCredits / totalMissionPool) * 100),
  );

  // Baseline price per credit from lowest tier for transparent discount %
  const baselineUnitPrice = packages[0]?.pricePerCreditIdr ?? 556;

  // Referral quota progress
  const referralProgressPct =
    overview.referrals.maxReferrals > 0
      ? Math.min(
          100,
          Math.round((overview.referrals.rewardedCount / overview.referrals.maxReferrals) * 100),
        )
      : 0;

  return (
    <div className="bg-[#F5F7FA] pb-16">
      {/* Band 0: Midnight Petrol Wallet Command Center */}
      <section className="mx-auto w-full max-w-[1640px] px-4 pt-5 sm:px-5 lg:px-6">
        <div className="bg-midnight-petrol shadow-proof relative overflow-clip rounded-2xl border border-[#134E4A] p-5 text-white sm:p-7 lg:p-8">
          {/* Subtle atmospheric radial accents matching LamarIn ShareScoreStudio */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(45,212,191,0.18)_0%,transparent_70%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(15,118,110,0.28)_0%,transparent_70%)]"
          />

          <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
            {/* Left: Balance + AI Capability Runway */}
            <div className="flex min-w-0 flex-col justify-between gap-5 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#2DD4BF]/35 bg-[#2DD4BF]/15 text-[#2DD4BF]">
                      <Wallet className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h1 className="text-lg font-extrabold tracking-tight text-white sm:text-xl">
                      Dompet Kredit AI
                    </h1>
                  </div>

                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-white/90">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
                    <span>Katalog, Tracker &amp; Cover Letter 100% Gratis</span>
                  </span>
                </div>

                <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <span className="tnum-strict text-5xl font-extrabold leading-none tracking-tight text-white sm:text-[56px]">
                      {currentBalance}
                    </span>
                    <div>
                      <span className="block text-base font-bold text-[#99F6E4]">
                        Kredit Tersedia
                      </span>
                      <span className="text-xs text-white/70">
                        Berlaku selamanya · Refund otomatis jika AI error
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => void refreshOverview()}
                    className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DD4BF]"
                  >
                    <RefreshCw
                      className={cn("h-3.5 w-3.5", isRefreshing ? "animate-spin" : "")}
                      aria-hidden="true"
                    />
                    <span>{isRefreshing ? "Menyegarkan..." : "Segarkan Saldo"}</span>
                  </button>
                </div>

                {/* Live AI Capability & Runway Tray */}
                <div className="mt-5 rounded-xl border border-white/15 bg-[#022322]/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white/90">
                      Kesiapan Saldo untuk AI CV Review ({cvReviewCost} cr)
                    </span>
                    {creditsShortForCv === 0 ? (
                      <span className="inline-flex items-center gap-1 font-bold text-[#4ADE80]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Siap <span className="tnum-strict">{cvReviewQuota}</span>x AI CV Review
                        </span>
                      </span>
                    ) : (
                      <span className="font-bold text-[#FDE68A]">
                        Kurang <span className="tnum-strict">{creditsShortForCv}</span> cr lagi
                      </span>
                    )}
                  </div>

                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500",
                        creditsShortForCv === 0 ? "bg-[#4ADE80]" : "bg-[#2DD4BF]",
                      )}
                      style={{ width: `${cvProgressPct}%` }}
                    />
                  </div>

                  <div className="mt-3.5 grid grid-cols-1 gap-2 border-t border-white/10 pt-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 sm:block">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
                        <ScanText className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                        <span>AI CV Review</span>
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-white">
                        <span className="tnum-strict text-sm text-[#4ADE80]">{cvReviewQuota}</span>x{" "}
                        <span className="font-normal text-white/65">({cvReviewCost} cr)</span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 sm:block">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
                        <FilePenLine className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                        <span>AI CV Builder</span>
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-white">
                        <span className="tnum-strict text-sm text-[#4ADE80]">{cvBuilderQuota}</span>
                        x <span className="font-normal text-white/65">({cvBuilderCost} cr)</span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 sm:block">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
                        <Search className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                        <span>AI Search (2 jam)</span>
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-white">
                        <span className="tnum-strict text-sm text-[#2DD4BF]">{nlSearchQuota}</span>x{" "}
                        <span className="font-normal text-white/65">({nlSearchCost} cr)</span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 sm:block">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
                        <Zap className="h-3.5 w-3.5 text-[#FBBF24]" aria-hidden="true" />
                        <span>Saran Taktis</span>
                      </div>
                      <p className="mt-0.5 text-xs font-bold text-white">
                        <span className="tnum-strict text-sm text-[#FDE68A]">{deepMatchQuota}</span>
                        x <span className="font-normal text-white/65">({deepMatchCost} cr)</span>
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4 text-xs">
                <div className="flex flex-wrap items-center gap-3 text-white/85">
                  <span>
                    Total diperoleh:{" "}
                    <strong className="tnum-strict text-[#4ADE80]">
                      +{overview.wallet.lifetimeEarned}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-white/30">
                    •
                  </span>
                  <span>
                    Total terpakai:{" "}
                    <strong className="tnum-strict text-white">
                      {overview.wallet.lifetimeSpent}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {remainingMissionCredits > 0 ? (
                    <a
                      href="#misi"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 font-semibold text-white transition-colors hover:bg-white/20"
                    >
                      <Gift className="h-3.5 w-3.5 text-[#2DD4BF]" aria-hidden="true" />
                      <span>Klaim +{remainingMissionCredits} cr Gratis</span>
                    </a>
                  ) : null}
                  <a
                    href="#topup"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2DD4BF] px-3.5 py-1.5 font-bold text-[#042F2E] transition-colors hover:bg-[#5EEAD4]"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Top Up Paket</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Right: 7-Day Daily Check-In Streak Module */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#2DD4BF]/25 bg-[#022322]/70 p-4 sm:p-5 lg:col-span-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2DD4BF]">
                      <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Check-In Harian (WIB)</span>
                    </p>
                    <p className="mt-1.5 text-base font-bold text-white">
                      {overview.wallet.checkedInTodayWib
                        ? "Check-in hari ini selesai"
                        : `Klaim +${overview.wallet.nextCheckinReward} Kredit Hari Ini`}
                    </p>
                  </div>

                  <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#FDE68A]/35 bg-[#FBBF24]/15 px-3 py-1 text-xs font-bold text-[#FDE68A]">
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tnum-strict">{effectiveStreak}</span>
                    <span>hari</span>
                  </div>
                </div>

                {missedPreviousStreak !== null ? (
                  <div
                    role="status"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-[#FBBF24]/35 bg-[#FBBF24]/10 px-3 py-2 text-[11px] leading-relaxed text-[#FDE68A]"
                  >
                    <Info
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FBBF24]"
                      aria-hidden="true"
                    />
                    <span>
                      Streak <strong>{missedPreviousStreak} hari</strong> terputus
                      {lastCheckinDateLabel ? ` (terakhir check-in ${lastCheckinDateLabel})` : ""}.
                      Klaim hari ini mulai ulang dari H1 (+{CREDIT_MISSIONS.DAILY_CHECKIN_BASE}{" "}
                      kredit) — saldomu tetap aman.
                    </span>
                  </div>
                ) : null}

                {/* 7-day interactive visual track */}
                <div className="mt-4 grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
                    const isCompletedDay = dayNum <= completedDaysInCycle;
                    const isClaimableToday = nextClaimDayInCycle === dayNum;
                    const isDay7 = dayNum === 7;
                    const rewardLabel = isDay7
                      ? `+${CREDIT_MISSIONS.DAILY_CHECKIN_BASE + CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS}`
                      : `+${CREDIT_MISSIONS.DAILY_CHECKIN_BASE}`;

                    return (
                      <div
                        key={dayNum}
                        className={cn(
                          "relative flex flex-col items-center justify-center rounded-xl border py-2 text-center transition-all",
                          isCompletedDay
                            ? "border-[#4ADE80]/55 bg-[#22C55E]/20 text-[#86EFAC]"
                            : isClaimableToday
                              ? "border-[#2DD4BF] bg-[#2DD4BF]/20 text-white ring-2 ring-[#2DD4BF]/35"
                              : isDay7
                                ? "border-[#FBBF24]/45 bg-[#FBBF24]/15 text-[#FDE68A]"
                                : "border-white/15 bg-white/5 text-white/75",
                        )}
                      >
                        <span className="text-[10px] font-medium opacity-85">H{dayNum}</span>
                        <span className="tnum-strict mt-0.5 text-xs font-extrabold">
                          {rewardLabel}
                        </span>
                        {isCompletedDay ? (
                          <Check className="mt-0.5 h-3 w-3 text-[#4ADE80]" aria-hidden="true" />
                        ) : isDay7 ? (
                          <Crown className="mt-0.5 h-3 w-3 text-[#FBBF24]" aria-hidden="true" />
                        ) : isClaimableToday ? (
                          <span className="mt-1 h-1.5 w-1.5 rounded-full bg-[#2DD4BF]" />
                        ) : (
                          <span className="mt-1 h-1.5 w-1.5 rounded-full bg-white/20" />
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3.5 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[11px] text-white/80">
                  <span>
                    Progres siklus bonus +
                    {CREDIT_MISSIONS.DAILY_CHECKIN_BASE +
                      CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS}{" "}
                    cr
                  </span>
                  <strong className="tnum-strict text-[#FDE68A]">
                    {completedDaysInCycle} / {CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_CYCLE} hari
                  </strong>
                </div>
              </div>

              <div>
                <Button
                  type="button"
                  variant={overview.wallet.checkedInTodayWib ? "secondary" : "soft"}
                  size="lg"
                  disabled={isCheckingIn || overview.wallet.checkedInTodayWib}
                  onClick={() => void handleDailyCheckin()}
                  className={cn(
                    "min-h-[46px] w-full font-bold",
                    overview.wallet.checkedInTodayWib
                      ? "border-white/20 bg-white/10 text-white/75 hover:bg-white/10"
                      : "border-transparent bg-[#2DD4BF] text-[#042F2E] shadow-[0_6px_18px_rgba(45,212,191,0.25)] hover:bg-[#5EEAD4]",
                  )}
                >
                  {isCheckingIn ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Mencatat Check-In...</span>
                    </>
                  ) : overview.wallet.checkedInTodayWib ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Check-In Hari Ini Selesai</span>
                    </>
                  ) : (
                    <>
                      <Gift className="h-4 w-4" aria-hidden="true" />
                      <span>Check-In Sekarang (+{overview.wallet.nextCheckinReward} Kredit)</span>
                    </>
                  )}
                </Button>
                <p className="mt-2 text-center text-[11px] text-white/65">
                  Reset 00:00 WIB · Lewat 1 hari streak mulai dari H1 · Hari ke-7 beruntun +
                  {CREDIT_MISSIONS.DAILY_CHECKIN_BASE + CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS}{" "}
                  kredit
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Band 1: Sticky Quick Section Navigation Bar */}
      <nav
        aria-label="Navigasi bagian Dompet Kredit"
        className="sticky top-16 z-30 mt-6 border-y border-[#E5E7EB] bg-white/95 backdrop-blur-sm"
      >
        <div className="mx-auto flex w-full max-w-[1640px] items-center gap-2 overflow-x-auto px-4 py-2.5 sm:px-5 lg:px-6">
          <a
            href="#topup"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[#99F6E4] bg-[#F0FDFA] px-3 py-1.5 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#CCFBF1] sm:gap-2 sm:px-3.5"
          >
            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Paket Kredit</span>
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#0F766E]">
              Mulai 10rb
            </span>
          </a>

          <a
            href="#misi"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:border-[#CBD5E1] hover:bg-white hover:text-[#111827] sm:gap-2 sm:px-3.5"
          >
            <Gift className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
            <span>Misi Gratis</span>
            <span className="tnum-strict rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#111827]">
              {earnedMissionCredits}/{totalMissionPool}
            </span>
          </a>

          <a
            href="#referral"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:border-[#CBD5E1] hover:bg-white hover:text-[#111827] sm:gap-2 sm:px-3.5"
          >
            <Users className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
            <span>Referral</span>
            <span className="tnum-strict rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#111827]">
              {overview.referrals.rewardedCount}/{overview.referrals.maxReferrals}
            </span>
          </a>

          <a
            href="#riwayat"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:border-[#CBD5E1] hover:bg-white hover:text-[#111827] sm:gap-2 sm:px-3.5"
          >
            <History className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
            <span>Mutasi</span>
            <span className="tnum-strict rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#111827]">
              {overview.recentTransactions.length + overview.recentOrders.length}
            </span>
          </a>
        </div>
      </nav>

      <div className="mx-auto mt-7 w-full max-w-[1640px] space-y-10 px-4 sm:px-5 lg:px-6">
        {/* Band 2: Section 1 — Eye-Catching Top-Up Package Showcase */}
        <section id="topup" aria-labelledby="topup-heading" className="scroll-mt-32 space-y-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <h2
                id="topup-heading"
                className="text-2xl font-extrabold tracking-tight text-[#111827] sm:text-[28px]"
              >
                Pilih Paket Kredit
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#5B6779]">
                Kredit aktif selamanya tanpa masa kedaluwarsa. Saldo otomatis masuk setelah
                pembayaran Midtrans terkonfirmasi.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs text-[#334155]">
                <span>
                  CV Review{" "}
                  <strong className="tnum-strict font-bold text-[#111827]">{cvReviewCost}</strong>{" "}
                  cr
                </span>
                <span aria-hidden="true" className="text-[#CBD5E1]">
                  ·
                </span>
                <span>
                  AI Search{" "}
                  <strong className="tnum-strict font-bold text-[#111827]">{nlSearchCost}</strong>{" "}
                  cr
                </span>
                <span aria-hidden="true" className="text-[#CBD5E1]">
                  ·
                </span>
                <span>
                  Saran Taktis{" "}
                  <strong className="tnum-strict font-bold text-[#111827]">{deepMatchCost}</strong>{" "}
                  cr
                </span>
              </div>

              {midtrans.enabled && !midtrans.isProduction ? (
                <Chip variant="amber">Mode Midtrans Sandbox</Chip>
              ) : null}
            </div>
          </div>

          {!midtrans.enabled ? (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#B45309]">
              Pembayaran online Midtrans sedang dalam konfigurasi server. Sementara kamu tetap dapat
              mengumpulkan kredit gratis lewat check-in harian dan misi di bawah.
            </div>
          ) : null}

          {fallbackCheckoutOrder ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#B45309]">
              <span>
                Popup pembayaran Midtrans diblokir oleh browser/ekstensi. Klik tombol di kanan untuk
                melanjutkan pembayaran pesanan{" "}
                <strong className="font-mono">{fallbackCheckoutOrder.orderId}</strong>.
              </span>
              <a
                href={fallbackCheckoutOrder.redirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({
                  variant: "primary",
                  size: "sm",
                  className: "min-h-[40px] shrink-0",
                })}
              >
                <span>Lanjut Bayar di Midtrans</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-5 pt-1 md:grid-cols-2 xl:grid-cols-4 xl:items-stretch">
            {packages.map((pkg) => {
              const isPopular = pkg.key === "pejuang";
              const isMaxTier = pkg.key === "allout";
              const isBuying = buyingPackageKey === pkg.key;
              const copy = PACKAGE_META[pkg.key];
              const highlights = buildPackageHighlights(pkg, {
                cvReviewCost,
                nlSearchCost,
                deepMatchCost,
              });
              const savingsPct =
                baselineUnitPrice > pkg.pricePerCreditIdr
                  ? Math.round(
                      ((baselineUnitPrice - pkg.pricePerCreditIdr) / baselineUnitPrice) * 100,
                    )
                  : 0;

              if (isPopular) {
                return (
                  <article
                    key={pkg.key}
                    className="bg-midnight-petrol shadow-proof relative flex flex-col justify-between overflow-clip rounded-2xl border-2 border-[#2DD4BF] p-6 text-white transition-transform duration-200 hover:-translate-y-1 xl:-translate-y-1.5 xl:hover:-translate-y-2.5"
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(45,212,191,0.24)_0%,transparent_70%)]"
                    />

                    <div className="relative">
                      <div className="flex min-h-[26px] items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#99F6E4]">
                          {copy.subtitle}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#2DD4BF] px-2.5 py-0.5 text-[11px] font-extrabold text-[#042F2E]">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          <span>{pkg.badge ?? "Paling Hemat"}</span>
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-lg font-extrabold tracking-tight text-white">
                        {pkg.name}
                      </h3>

                      <div className="mt-5 flex flex-wrap items-baseline gap-2">
                        <span className="tnum-strict text-[44px] font-extrabold leading-none tracking-tight text-white">
                          {pkg.credits}
                        </span>
                        <span className="text-sm font-bold text-[#99F6E4]">Kredit</span>
                        {savingsPct > 0 ? (
                          <span className="ml-auto inline-flex items-center rounded-full border border-[#4ADE80]/45 bg-[#22C55E]/20 px-2.5 py-0.5 text-[11px] font-extrabold text-[#86EFAC]">
                            Hemat <span className="tnum-strict ml-1">{savingsPct}%</span>
                          </span>
                        ) : null}
                      </div>

                      <div className="my-4 flex items-baseline justify-between gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-3">
                        <span className="text-2xl font-extrabold tracking-tight text-white">
                          {formatRupiah(pkg.priceIdr)}
                        </span>
                        <span className="text-xs font-bold text-[#2DD4BF]">
                          {formatRupiah(pkg.pricePerCreditIdr)}/cr
                        </span>
                      </div>

                      <ul className="space-y-2.5 text-xs text-white/90">
                        {highlights.map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <CheckCircle2
                              className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]"
                              aria-hidden="true"
                            />
                            <span className="leading-snug">{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Button
                      type="button"
                      variant="soft"
                      size="lg"
                      disabled={!midtrans.enabled || buyingPackageKey !== null}
                      onClick={() => void handleBuyPackage(pkg.key)}
                      aria-label={`${copy.ctaLabel} (${pkg.credits} kredit, ${formatRupiah(pkg.priceIdr)})`}
                      className="relative mt-6 min-h-[46px] w-full border-transparent bg-[#2DD4BF] font-extrabold text-[#042F2E] shadow-[0_8px_22px_rgba(45,212,191,0.28)] hover:bg-[#5EEAD4]"
                    >
                      {isBuying ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          <span>Membuka Pembayaran...</span>
                        </>
                      ) : (
                        <>
                          <span>{copy.ctaLabel}</span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </>
                      )}
                    </Button>
                  </article>
                );
              }

              return (
                <article
                  key={pkg.key}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl p-6 transition-all duration-200 hover:-translate-y-0.5",
                    isMaxTier
                      ? "border-2 border-[#99F6E4] bg-gradient-to-b from-[#F0FDFA] via-white to-white shadow-capsule hover:border-[#0F766E]"
                      : "border border-[#E5E7EB] bg-white shadow-card hover:border-[#99F6E4] hover:shadow-capsule",
                  )}
                >
                  <div>
                    <div className="flex min-h-[26px] items-center justify-between gap-2">
                      <span
                        className={cn(
                          "text-[11px] font-semibold",
                          isMaxTier ? "text-[#0F766E]" : "text-[#5B6779]",
                        )}
                      >
                        {copy.subtitle}
                      </span>

                      {pkg.badge ? (
                        <Chip variant={isMaxTier ? "match" : "teal"}>{pkg.badge}</Chip>
                      ) : pkg.key === "starter" && savingsPct > 0 ? (
                        <Chip variant="teal">Hemat {savingsPct}%</Chip>
                      ) : null}
                    </div>
                    <h3 className="mt-1.5 text-lg font-extrabold tracking-tight text-[#111827]">
                      {pkg.name}
                    </h3>

                    <div className="mt-5 flex flex-wrap items-baseline gap-2">
                      <span
                        className={cn(
                          "tnum-strict text-[40px] font-extrabold leading-none tracking-tight",
                          pkg.key === "mini" ? "text-[#111827]" : "text-[#0F766E]",
                        )}
                      >
                        {pkg.credits}
                      </span>
                      <span className="text-sm font-semibold text-[#334155]">Kredit</span>
                      {isMaxTier && savingsPct > 0 ? (
                        <span className="ml-auto inline-flex items-center rounded-full border border-[#86EFAC] bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-bold text-[#15803D]">
                          Hemat <span className="tnum-strict ml-1">{savingsPct}%</span>
                        </span>
                      ) : null}
                    </div>

                    <div
                      className={cn(
                        "my-4 flex items-baseline justify-between gap-2 border-y py-3.5",
                        isMaxTier ? "border-[#99F6E4]/70" : "border-[#F1F5F9]",
                      )}
                    >
                      <span className="text-2xl font-extrabold tracking-tight text-[#111827]">
                        {formatRupiah(pkg.priceIdr)}
                      </span>
                      <span
                        className={cn(
                          "text-xs font-semibold",
                          isMaxTier ? "text-[#15803D]" : "text-[#5B6779]",
                        )}
                      >
                        {formatRupiah(pkg.pricePerCreditIdr)}/cr
                      </span>
                    </div>

                    <ul className="space-y-2.5 text-xs text-[#334155]">
                      {highlights.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <Check
                            className={cn(
                              "mt-0.5 h-4 w-4 shrink-0",
                              isMaxTier ? "text-[#15803D]" : "text-[#0F766E]",
                            )}
                            aria-hidden="true"
                          />
                          <span className="leading-snug">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Button
                    type="button"
                    variant={isMaxTier ? "primary" : pkg.key === "starter" ? "soft" : "secondary"}
                    size="lg"
                    disabled={!midtrans.enabled || buyingPackageKey !== null}
                    onClick={() => void handleBuyPackage(pkg.key)}
                    aria-label={`${copy.ctaLabel} (${pkg.credits} kredit, ${formatRupiah(pkg.priceIdr)})`}
                    className={cn(
                      "mt-6 min-h-[46px] w-full",
                      pkg.key === "mini"
                        ? "hover:border-[#0F766E] hover:bg-[#F0FDFA] hover:text-[#0F766E]"
                        : "",
                    )}
                  >
                    {isBuying ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Membuka Pembayaran...</span>
                      </>
                    ) : (
                      <>
                        <span>{copy.ctaLabel}</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </Button>
                </article>
              );
            })}
          </div>

          {/* Midtrans Payment Trust & Channel Bar */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center">
            <div className="flex items-center gap-2.5 text-xs text-[#334155]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
              <span>
                Pembayaran resmi via <strong className="text-[#111827]">Midtrans</strong> · Saldo
                otomatis masuk · Tanpa biaya berulang
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {MIDTRANS_CHANNEL_LABELS.map((channel) => (
                <span
                  key={channel}
                  className="rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-semibold text-[#334155]"
                >
                  {channel}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Band 3: Section 2 — Misi Kredit Gratis (Progress-Driven Asymmetric Quest Hub) */}
        <section id="misi" aria-labelledby="missions-heading" className="scroll-mt-32 space-y-5">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E5E7EB] bg-white p-5 sm:flex-row sm:items-center sm:p-6">
            <div>
              <h2
                id="missions-heading"
                className="text-xl font-extrabold tracking-tight text-[#111827] sm:text-2xl"
              >
                Misi Kredit Gratis
              </h2>
              <p className="mt-1 text-sm text-[#5B6779]">
                Kumpulkan hingga{" "}
                <strong className="text-[#111827]">
                  <span className="tnum-strict">{totalMissionPool}</span> kredit
                </strong>{" "}
                bonus satu kali dari misi perkenalan akun.
              </p>
            </div>

            <div className="w-full shrink-0 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 sm:w-72">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-[#334155]">Progres Bonus Misi</span>
                <span
                  className={cn(
                    "tnum-strict",
                    remainingMissionCredits === 0 ? "text-[#15803D]" : "text-[#0F766E]",
                  )}
                >
                  {earnedMissionCredits} / {totalMissionPool} cr
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-500",
                    remainingMissionCredits === 0 ? "bg-[#22C55E]" : "bg-[#0F766E]",
                  )}
                  style={{ width: `${missionProgressPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] font-medium text-[#5B6779]">
                {remainingMissionCredits === 0
                  ? "Semua bonus misi satu kali sudah cair!"
                  : `Sisa +${remainingMissionCredits} kredit siap diklaim`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Unified Automated Missions Checklist */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-[#F1F5F9] pb-3.5">
                  <h3 className="text-base font-bold text-[#111827]">Misi Otomatis &amp; Akun</h3>
                  <Chip variant="teal">Langsung Cair</Chip>
                </div>

                <ul className="divide-y divide-[#F1F5F9]">
                  {/* 1. Signup Verified */}
                  <li className="py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#111827]">
                            {missionSignup?.title ?? "Buat Akun & Verifikasi Email"}
                          </span>
                          <Chip variant="match">+{CREDIT_MISSIONS.SIGNUP_VERIFIED} cr</Chip>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                          {missionSignup?.description}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Sudah Cair (+20 Kredit)</span>
                    </div>
                  </li>

                  {/* 2. Complete Profile */}
                  <li className="py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#111827]">
                            {missionProfile?.title ?? "Lengkapi Profil & Preferensi Kerja"}
                          </span>
                          <Chip variant={missionProfile?.claimed ? "match" : "teal"}>
                            +{CREDIT_MISSIONS.COMPLETE_PROFILE} cr
                          </Chip>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                          {missionProfile?.description}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3">
                      {missionProfile?.claimed ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Sudah Diklaim (+10 Kredit)</span>
                        </span>
                      ) : missionProfile?.eligible ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={claimingMissionKey === "complete_profile"}
                          onClick={() => void handleClaimAutoMission("complete_profile")}
                          className="min-h-[42px] w-full sm:min-h-[38px]"
                        >
                          <span>
                            {claimingMissionKey === "complete_profile"
                              ? "Mengklaim..."
                              : "Klaim +10 Kredit Sekarang"}
                          </span>
                        </Button>
                      ) : (
                        <Link
                          href="/profile?tab=preferensi"
                          className={buttonVariants({
                            variant: "soft",
                            size: "sm",
                            className: "min-h-[42px] w-full sm:min-h-[38px]",
                          })}
                        >
                          <span>Isi Profil &amp; Preferensi</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </li>

                  {/* 3. Share CV Score */}
                  <li className="pt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#111827]">
                            {missionShare?.title ?? "Bagikan Kartu Skor AI CV Review"}
                          </span>
                          <Chip variant={missionShare?.claimed ? "match" : "teal"}>
                            +{CREDIT_MISSIONS.SHARE_CV_SCORE} cr
                          </Chip>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                          {missionShare?.description}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3">
                      {missionShare?.claimed ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Sudah Diklaim (+5 Kredit)</span>
                        </span>
                      ) : missionShare?.eligible ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={claimingMissionKey === "share_cv_score"}
                          onClick={() => void handleClaimAutoMission("share_cv_score")}
                          className="min-h-[42px] w-full sm:min-h-[38px]"
                        >
                          <span>
                            {claimingMissionKey === "share_cv_score"
                              ? "Mengklaim..."
                              : "Klaim +5 Kredit Sekarang"}
                          </span>
                        </Button>
                      ) : (
                        <Link
                          href="/cv"
                          className={buttonVariants({
                            variant: "soft",
                            size: "sm",
                            className: "min-h-[42px] w-full sm:min-h-[38px]",
                          })}
                        >
                          <span>Buka Studio CV</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </li>
                </ul>
              </div>

              <div className="mt-5 flex items-start gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs leading-relaxed text-[#115E59]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
                <span>
                  Butuh tambahan rutin? Check-in harian di atas memberi <strong>+2 cr/hari</strong>{" "}
                  (total <strong>+20 cr/minggu</strong> dengan streak).
                </span>
              </div>
            </div>

            {/* Right: Spotlight YouTube Mission */}
            <article className="flex flex-col gap-5 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6 lg:col-span-7">
              <div>
                <div className="flex flex-col justify-between gap-4 border-b border-[#F1F5F9] pb-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF1F2] text-[#BE123C]">
                      <Video className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#111827]">
                          Misi Video YouTube LamarIn
                        </h3>
                        <Chip variant={missionYoutube?.claimed ? "match" : "amber"}>
                          +{CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT} Kredit
                        </Chip>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                        Tonton video perkenalan, tekan Like + tulis komentar nyata, lalu unggah
                        tangkapan layarnya untuk verifikasi admin.
                      </p>
                    </div>
                  </div>

                  {youtubeIntroUrl ? (
                    <a
                      href={youtubeIntroUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonVariants({
                        variant: "secondary",
                        size: "sm",
                        className: "min-h-[40px] shrink-0",
                      })}
                    >
                      <span>Tonton Video</span>
                      <ExternalLink className="h-3.5 w-3.5 text-[#BE123C]" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>

                {/* 3-step micro-guide */}
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-xs">
                    <span className="font-bold text-[#0F766E]">Langkah 1</span>
                    <p className="mt-0.5 font-medium text-[#334155]">
                      Tonton video &amp; tekan tombol Like
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-xs">
                    <span className="font-bold text-[#0F766E]">Langkah 2</span>
                    <p className="mt-0.5 font-medium text-[#334155]">
                      Tulis komentar tentang fitur LamarIn
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-xs">
                    <span className="font-bold text-[#0F766E]">Langkah 3</span>
                    <p className="mt-0.5 font-medium text-[#334155]">
                      Screenshot &amp; unggah di form ini
                    </p>
                  </div>
                </div>
              </div>

              {missionYoutube?.claimed ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-4 text-sm font-semibold text-[#15803D]">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>
                    Selamat! Bukti misi YouTube kamu telah disetujui dan +15 kredit sudah masuk ke
                    dompetmu.
                  </span>
                </div>
              ) : missionYoutube?.submission?.status === "pending" ? (
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-2.5 text-sm text-[#B45309]">
                    <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-bold">Screenshot sedang dalam antrean review admin</p>
                      <p className="mt-0.5 text-xs">
                        Dikirim pada {formatWibDateTime(missionYoutube.submission.createdAt)}. Bonus
                        +15 kredit otomatis cair setelah disetujui.
                      </p>
                    </div>
                  </div>
                  <Chip variant="amber">Menunggu Verifikasi</Chip>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmitYoutubeProof}
                  className="flex flex-1 flex-col justify-between gap-4"
                >
                  {missionYoutube?.submission?.status === "rejected" ? (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-xs text-[#BE123C]"
                    >
                      <p className="font-bold">Pengajuan sebelumnya ditolak:</p>
                      <p className="mt-0.5">
                        {missionYoutube.submission.rejectionReason ??
                          "Screenshot belum memperlihatkan komentar dan tombol Like dengan jelas."}
                      </p>
                      <p className="mt-1 font-medium">
                        Silakan ambil ulang tangkapan layar yang jelas lalu kirim kembali di bawah
                        ini.
                      </p>
                    </div>
                  ) : null}

                  <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-12">
                    <div className="flex flex-col sm:col-span-6">
                      <input
                        ref={fileInputRef}
                        id="youtube-proof-input"
                        type="file"
                        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                        className="sr-only"
                        onChange={(e) => handleProofFilePicked(e.target.files?.[0] ?? null)}
                      />
                      <label
                        htmlFor="youtube-proof-input"
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingProof(true);
                        }}
                        onDragLeave={() => setIsDraggingProof(false)}
                        onDrop={handleProofDrop}
                        className={cn(
                          "flex min-h-[168px] flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition-colors",
                          isDraggingProof
                            ? "border-[#0F766E] bg-[#F0FDFA]"
                            : proofFile
                              ? "border-[#86EFAC] bg-[#DCFCE7]/30"
                              : "border-[#CBD5E1] bg-[#F9FAFB] hover:border-[#0F766E]/60",
                        )}
                      >
                        <UploadCloud className="h-7 w-7 text-[#0F766E]" aria-hidden="true" />
                        <p className="mt-2.5 line-clamp-2 text-xs font-bold text-[#111827]">
                          {proofFile
                            ? proofFile.name
                            : "Tarik & letakkan screenshot di sini, atau klik pilih"}
                        </p>
                        <p className="mt-1 text-[11px] text-[#5B6779]">
                          PNG / JPG / WEBP · Maksimal 3 MB
                        </p>
                      </label>

                      {proofPreviewUrl ? (
                        <div className="mt-2.5 overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-2">
                          {/* biome-ignore lint/performance/noImgElement: local File object URL preview */}
                          <img
                            src={proofPreviewUrl}
                            alt="Pratinjau screenshot misi YouTube"
                            className="max-h-40 w-full rounded-lg object-contain"
                          />
                          <div className="mt-2 flex items-center justify-between gap-2 px-1">
                            <span className="truncate text-[11px] font-medium text-[#5B6779]">
                              {proofFile?.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleProofFilePicked(null)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[#BE123C] hover:bg-[#FFF1F2]"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-col justify-between space-y-3 sm:col-span-6">
                      <div>
                        <label
                          htmlFor="youtube-proof-note"
                          className="block text-xs font-semibold text-[#111827]"
                        >
                          Nama Channel / Catatan Singkat{" "}
                          <span className="font-normal text-[#5B6779]">(opsional)</span>
                        </label>
                        <input
                          id="youtube-proof-note"
                          type="text"
                          maxLength={300}
                          value={proofNote}
                          onChange={(e) => setProofNote(e.target.value)}
                          placeholder="Contoh: @nadia_dev — sudah komentar & like"
                          className="mt-1.5 h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                        />
                        <p className="mt-1.5 text-[11px] leading-relaxed text-[#5B6779]">
                          Pastikan komentar dan tombol Like aktif terlihat jelas agar cepat
                          disetujui. Satu gambar hanya berlaku untuk satu akun.
                        </p>
                      </div>

                      <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        disabled={!proofFile || isUploadingProof}
                        className="min-h-[44px] w-full"
                      >
                        {isUploadingProof ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            <span>Mengirim Screenshot...</span>
                          </>
                        ) : (
                          <>
                            <UploadCloud className="h-4 w-4" aria-hidden="true" />
                            <span>Kirim Bukti Screenshot (+15 Kredit)</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </article>
          </div>
        </section>

        {/* Band 4: Section 3 — Program Referral Teman */}
        <section
          id="referral"
          aria-labelledby="referral-heading"
          className="scroll-mt-32 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-4 lg:flex-row lg:items-center">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="referral-heading" className="text-lg font-extrabold text-[#111827]">
                    Program Referral Teman
                  </h2>
                  <Chip variant="teal">
                    +{CREDIT_MISSIONS.REFERRAL_INVITER} Pengundang · +
                    {CREDIT_MISSIONS.REFERRAL_INVITEE} Teman
                  </Chip>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                  Bagikan kode atau link pendaftaranmu. Bonus cair otomatis setelah teman verifikasi
                  email dan menyelesaikan{" "}
                  <strong className="text-[#111827]">1x AI CV Review</strong> pertama.
                </p>
              </div>
            </div>

            <div className="w-full shrink-0 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2.5 text-xs lg:w-64">
              <div className="flex items-center justify-between">
                <span className="text-[#5B6779]">Kuota referral berhasil</span>
                <strong className="tnum-strict text-sm font-extrabold text-[#0F766E]">
                  {overview.referrals.rewardedCount} / {overview.referrals.maxReferrals}
                </strong>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                <div
                  className="h-full rounded-full bg-[#0F766E] transition-all duration-500"
                  style={{ width: `${referralProgressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* 3-step visual flow */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs">
              <span className="font-bold text-[#0F766E]">1. Bagikan Link / Kode</span>
              <p className="mt-0.5 text-[#5B6779]">Kirim tautan pribadimu ke teman atau rekan</p>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs">
              <span className="font-bold text-[#0F766E]">2. Teman Daftar &amp; CV Review</span>
              <p className="mt-0.5 text-[#5B6779]">Verifikasi email lalu jalankan AI CV Review</p>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs">
              <span className="font-bold text-[#15803D]">3. Kedua Akun Dapat Bonus</span>
              <p className="mt-0.5 text-[#5B6779]">
                Kamu +{CREDIT_MISSIONS.REFERRAL_INVITER} cr · Teman +
                {CREDIT_MISSIONS.REFERRAL_INVITEE} cr otomatis
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              <div className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#115E59]">Kode Referral Pribadimu</p>
                  <span className="text-[11px] font-medium text-[#0F766E]">
                    Potensi hingga +{overview.referrals.maxReferrals * 15} cr
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <code className="rounded-lg border border-[#99F6E4] bg-white px-4 py-2 font-mono text-base font-extrabold tracking-wider text-[#0F766E]">
                    {overview.referrals.referralCode}
                  </code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const ok = await copyText(overview.referrals.referralCode);
                      if (ok) {
                        setCopiedKey("code");
                        window.setTimeout(() => setCopiedKey(null), 2000);
                      }
                    }}
                    className="min-h-[40px]"
                  >
                    {copiedKey === "code" ? (
                      <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedKey === "code" ? "Kode Disalin!" : "Salin Kode"}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={async () => {
                      const ok = await copyText(inviteLink);
                      if (ok) {
                        setCopiedKey("link");
                        window.setTimeout(() => setCopiedKey(null), 2000);
                      }
                    }}
                    className="min-h-[40px]"
                  >
                    {copiedKey === "link" ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedKey === "link" ? "Link Disalin!" : "Salin Link Daftar"}</span>
                  </Button>
                  <a
                    href={whatsappShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({
                      variant: "secondary",
                      size: "sm",
                      className: "min-h-[40px]",
                    })}
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              </div>

              {overview.referrals.canApplyReferralCode ? (
                <form
                  onSubmit={handleApplyReferral}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
                >
                  <label
                    htmlFor="apply-referral-input"
                    className="block text-xs font-bold text-[#111827]"
                  >
                    Punya Kode Referral dari Teman?
                  </label>
                  <p className="mt-0.5 text-[11px] text-[#5B6779]">
                    Masukkan sebelum kamu melakukan AI CV Review pertama untuk mendapat bonus +5
                    kredit.
                  </p>
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                    <input
                      id="apply-referral-input"
                      type="text"
                      maxLength={20}
                      value={referralInput}
                      onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
                      placeholder="Contoh: LMR-AB12CD"
                      className="h-11 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 font-mono text-sm text-[#111827] uppercase placeholder:normal-case focus:border-[#0F766E] focus:outline-none"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={isApplyingReferral}
                      className="min-h-[44px] shrink-0"
                    >
                      <span>{isApplyingReferral ? "Menerapkan..." : "Terapkan Kode"}</span>
                    </Button>
                  </div>
                </form>
              ) : overview.referrals.wasReferred ? (
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-xs text-[#334155]">
                  Kamu terdaftar dengan kode referral{" "}
                  <strong className="font-mono text-[#111827]">
                    {overview.referrals.referredCodeUsed}
                  </strong>{" "}
                  · Status:{" "}
                  <strong className="text-[#0F766E]">
                    {overview.referrals.referredStatus === "rewarded"
                      ? "Bonus +5 Kredit Sudah Cair"
                      : "Menunggu AI CV Review Pertama"}
                  </strong>
                </div>
              ) : null}
            </div>

            <div className="lg:col-span-6">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#5B6779]">
                Daftar Teman yang Kamu Undang ({overview.referrals.items.length})
              </h3>
              {overview.referrals.items.length === 0 ? (
                <div className="mt-2 flex min-h-[168px] flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-6 text-center">
                  <Users className="h-7 w-7 text-[#94A3B8]" aria-hidden="true" />
                  <p className="mt-2 text-xs font-semibold text-[#334155]">
                    Belum ada teman yang memakai kodemu
                  </p>
                  <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-[#5B6779]">
                    Bagikan tautan referral ke teman, rekan kerja, atau komunitas pencari kerja
                    untuk mengumpulkan hingga +150 kredit gratis.
                  </p>
                </div>
              ) : (
                <ul className="mt-2 divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]">
                  {overview.referrals.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#111827]">
                          {item.inviteeDisplay}
                        </p>
                        <p className="text-[11px] text-[#5B6779]">
                          {formatWibDateTime(item.rewardedAt ?? item.createdAt)}
                        </p>
                      </div>
                      {item.status === "rewarded" ? (
                        <Chip variant="match">+{item.inviterCredits} Kredit</Chip>
                      ) : item.status === "pending" ? (
                        <Chip variant="amber">Menunggu CV Review</Chip>
                      ) : (
                        <Chip variant="rose">Tidak Valid</Chip>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* Band 5: Section 4 — Riwayat Transaksi & Top-Up */}
        <section
          id="riwayat"
          aria-labelledby="riwayat-heading"
          className="scroll-mt-32 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
        >
          <div className="flex flex-col justify-between gap-3 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                <History className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 id="riwayat-heading" className="text-base font-extrabold text-[#111827]">
                  Mutasi Kredit &amp; Riwayat Top-Up
                </h2>
                <p className="text-xs text-[#5B6779]">
                  Setiap penambahan, pemakaian, dan refund kredit tercatat transparan.
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F1F5F9] p-1">
              <button
                type="button"
                onClick={() => setHistoryTab("transactions")}
                className={cn(
                  "inline-flex min-h-[38px] cursor-pointer items-center rounded-lg px-3.5 text-xs font-semibold transition-all",
                  historyTab === "transactions"
                    ? "bg-white text-[#0F766E] shadow-xs"
                    : "text-[#5B6779] hover:text-[#111827]",
                )}
              >
                Mutasi Kredit (
                <span className="tnum-strict">{overview.recentTransactions.length}</span>)
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab("orders")}
                className={cn(
                  "inline-flex min-h-[38px] cursor-pointer items-center rounded-lg px-3.5 text-xs font-semibold transition-all",
                  historyTab === "orders"
                    ? "bg-white text-[#0F766E] shadow-xs"
                    : "text-[#5B6779] hover:text-[#111827]",
                )}
              >
                Pesanan Top-Up (<span className="tnum-strict">{overview.recentOrders.length}</span>)
              </button>
            </div>
          </div>

          {historyTab === "transactions" ? (
            overview.recentTransactions.length === 0 ? (
              <p className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-6 text-center text-xs text-[#5B6779]">
                Belum ada riwayat transaksi kredit.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[#F1F5F9]">
                {overview.recentTransactions.map((tx) => {
                  const isCredit = tx.amount > 0;
                  const txMeta = getTxVisualMeta(tx.txType, tx.amount);
                  const TxIcon = txMeta.icon;
                  return (
                    <li
                      key={tx.id}
                      className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                            txMeta.wrapClass,
                          )}
                        >
                          <TxIcon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#111827]">
                            {tx.description}
                          </p>
                          <p className="text-xs text-[#5B6779]">
                            {formatWibDateTime(tx.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 pl-12 text-xs sm:pl-0">
                        <span
                          className={cn(
                            "tnum-strict rounded-full px-2.5 py-1 font-extrabold",
                            txMeta.badgeClass,
                          )}
                        >
                          {isCredit ? `+${tx.amount}` : tx.amount} cr
                        </span>
                        <span className="text-[#5B6779]">
                          Saldo:{" "}
                          <strong className="tnum-strict text-[#111827]">{tx.balanceAfter}</strong>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : overview.recentOrders.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F9FAFB] p-6 text-center">
              <Coins className="h-6 w-6 text-[#94A3B8]" aria-hidden="true" />
              <p className="mt-2 text-xs font-semibold text-[#334155]">Belum ada pesanan top-up</p>
              <p className="mt-0.5 text-[11px] text-[#5B6779]">
                Pilih salah satu paket di atas jika membutuhkan kredit tambahan.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#F1F5F9]">
              {overview.recentOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status] ?? {
                  label: order.status,
                  variant: "neutral" as const,
                };
                const canResume =
                  (order.status === "pending" || order.status === "created") &&
                  Boolean(order.midtransSnapToken) &&
                  (!order.expiresAt || new Date(order.expiresAt).getTime() > Date.now());
                const canSync = order.status === "pending" || order.status === "created";
                const isSyncing = syncingOrderId === order.orderId;

                return (
                  <li
                    key={order.id}
                    className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#111827]">
                          {order.packageName} (+
                          <span className="tnum-strict">{order.creditsAmount}</span> kredit)
                        </span>
                        <Chip variant={meta.variant}>{meta.label}</Chip>
                      </div>
                      <p className="text-xs text-[#5B6779]">
                        {formatRupiah(order.grossAmountIdr)} · Order{" "}
                        <code className="font-mono text-[11px]">{order.orderId}</code> ·{" "}
                        {formatWibDateTime(order.paidAt ?? order.createdAt)}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {canResume && order.midtransSnapToken && midtrans.clientKey ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() =>
                            void openSnapPopup({
                              orderId: order.orderId,
                              snapToken: order.midtransSnapToken ?? "",
                              redirectUrl: order.midtransRedirectUrl,
                              clientKey: midtrans.clientKey ?? "",
                              snapScriptUrl: midtrans.snapScriptUrl,
                            })
                          }
                          className="min-h-[38px]"
                        >
                          Bayar Sekarang
                        </Button>
                      ) : null}

                      {canSync ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isSyncing}
                          onClick={() => void syncOrderStatus(order.orderId)}
                          className="min-h-[38px]"
                        >
                          <RefreshCw
                            className={cn("h-3.5 w-3.5", isSyncing ? "animate-spin" : "")}
                            aria-hidden="true"
                          />
                          <span>{isSyncing ? "Mengecek..." : "Cek Status"}</span>
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs text-[#115E59]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
            <span>
              Pembayaran diproses aman lewat Midtrans. Jika saldo belum bertambah setelah membayar,
              klik tombol <strong>Cek Status</strong> pada daftar pesanan di atas.
            </span>
          </div>
        </section>
      </div>

      {/* Floating Scroll-Independent Action Banner */}
      {banner ? (
        <div
          role={banner.tone === "danger" ? "alert" : "status"}
          className={cn(
            "shadow-proof fixed inset-x-4 bottom-4 z-50 flex items-start justify-between gap-3 rounded-2xl border p-4 text-xs font-medium sm:inset-x-auto sm:right-5 sm:bottom-5 sm:max-w-md sm:text-sm",
            banner.tone === "match"
              ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
              : banner.tone === "amber"
                ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
          )}
        >
          <div className="flex items-start gap-2.5">
            {banner.tone === "match" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <div className="space-y-2">
              <p className="leading-snug">{banner.message}</p>
              {fallbackCheckoutOrder ? (
                <a
                  href={fallbackCheckoutOrder.redirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({
                    variant: "primary",
                    size: "sm",
                    className: "min-h-[36px]",
                  })}
                >
                  <span>Lanjut Bayar di Midtrans</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Tutup notifikasi"
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg opacity-75 transition-opacity hover:bg-black/5 hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
