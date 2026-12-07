"use client";

import type {
  CreditOrderDto,
  CreditOverviewDto,
  CreditPackageDefinition,
  CreditPackageKey,
} from "@lamarin/db";
import { CREDIT_COSTS, CREDIT_MISSIONS, MAX_MISSION_PROOF_BYTES } from "@lamarin/db/credits";
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  CreditCard,
  ExternalLink,
  Flame,
  Gift,
  History,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Users,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type SyntheticEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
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

export function CreditsWorkspace({
  initialOverview,
  packages,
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

  return (
    <div className="bg-[#F5F7FA] pb-14">
      {/* Midnight Petrol Wallet Hero */}
      <section className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto w-full max-w-[1640px] px-4 py-6 sm:px-5 lg:px-6">
          <div className="bg-midnight-petrol shadow-proof grid grid-cols-1 gap-6 rounded-2xl border border-[#134E4A] p-5 text-white sm:p-7 lg:grid-cols-12 lg:items-center">
            <div className="min-w-0 lg:col-span-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2DD4BF]/35 bg-[#2DD4BF]/10 px-3 py-1 text-xs font-semibold text-[#2DD4BF]">
                  <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dompet Kredit AI LamarIn</span>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-white/90">
                  Katalog Loker, Tracker &amp; Cover Letter: 100% Gratis
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-baseline gap-3">
                <span className="tnum-strict text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                  {overview.wallet.balance}
                </span>
                <span className="text-base font-semibold text-[#99F6E4]">Kredit Tersedia</span>
              </div>

              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-white/80 sm:text-sm">
                Kredit hanya digunakan saat menjalankan proses AI (CV Review{" "}
                <strong className="text-white">{CREDIT_COSTS.CV_REVIEW} cr</strong>, Pencarian
                Pintar AI <strong className="text-white">{CREDIT_COSTS.NL_SEARCH} cr</strong>, Saran
                Taktis <strong className="text-white">{CREDIT_COSTS.DEEP_MATCH} cr</strong>). Jika
                proses AI gagal, kredit otomatis dikembalikan.
              </p>

              <div className="mt-4 flex flex-wrap gap-3 text-xs text-white/85">
                <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5">
                  Total diperoleh:{" "}
                  <strong className="tnum-strict text-[#4ADE80]">
                    +{overview.wallet.lifetimeEarned}
                  </strong>
                </span>
                <span className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5">
                  Total terpakai:{" "}
                  <strong className="tnum-strict text-white">
                    {overview.wallet.lifetimeSpent}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => void refreshOverview()}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 font-semibold text-white transition-colors hover:bg-white/20"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", isRefreshing ? "animate-spin" : "")}
                    aria-hidden="true"
                  />
                  <span>Segarkan Saldo</span>
                </button>
              </div>
            </div>

            {/* Daily Check-In Streak Card */}
            <div className="rounded-xl border border-white/15 bg-black/20 p-4 sm:p-5 lg:col-span-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2DD4BF]">
                    <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Check-In Harian (WIB)</span>
                  </p>
                  <p className="mt-1 text-sm font-bold text-white">
                    {overview.wallet.checkedInTodayWib
                      ? "Sudah Check-In Hari Ini"
                      : `Klaim +${overview.wallet.nextCheckinReward} Kredit Hari Ini`}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A]/35 bg-[#FBBF24]/15 px-2.5 py-1 text-xs font-bold text-[#FDE68A]">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="tnum-strict">{effectiveStreak}</span>
                  <span>hari</span>
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-7 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
                  const isCompletedDay =
                    effectiveStreak > 0 &&
                    (streakStepInCycle === 0 ? true : dayNum <= streakStepInCycle);
                  const rewardLabel =
                    dayNum === 7
                      ? `+${CREDIT_MISSIONS.DAILY_CHECKIN_BASE + CREDIT_MISSIONS.DAILY_CHECKIN_STREAK_BONUS}`
                      : `+${CREDIT_MISSIONS.DAILY_CHECKIN_BASE}`;

                  return (
                    <div
                      key={dayNum}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-lg border py-1.5 text-center",
                        isCompletedDay
                          ? "border-[#4ADE80]/50 bg-[#22C55E]/20 text-[#86EFAC]"
                          : dayNum === 7
                            ? "border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FDE68A]"
                            : "border-white/15 bg-white/5 text-white/75",
                      )}
                    >
                      <span className="text-[10px] font-medium">H{dayNum}</span>
                      <span className="tnum-strict text-[11px] font-bold">{rewardLabel}</span>
                    </div>
                  );
                })}
              </div>

              <Button
                type="button"
                variant={overview.wallet.checkedInTodayWib ? "secondary" : "soft"}
                size="md"
                disabled={isCheckingIn || overview.wallet.checkedInTodayWib}
                onClick={() => void handleDailyCheckin()}
                className={cn(
                  "mt-4 min-h-[44px] w-full font-bold",
                  overview.wallet.checkedInTodayWib
                    ? "border-white/20 bg-white/10 text-white/75 hover:bg-white/10"
                    : "bg-[#2DD4BF] text-[#042F2E] hover:bg-[#5EEAD4]",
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
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto mt-6 w-full max-w-[1640px] space-y-8 px-4 sm:px-5 lg:px-6">
        {banner ? (
          <div
            role={banner.tone === "danger" ? "alert" : "status"}
            className={cn(
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm font-medium",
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
              <span>{banner.message}</span>
            </div>

            {fallbackCheckoutOrder ? (
              <a
                href={fallbackCheckoutOrder.redirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({
                  variant: "primary",
                  size: "sm",
                  className: "min-h-[40px]",
                })}
              >
                <span>Lanjut Bayar di Midtrans</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        ) : null}

        {/* Section 1: Misi Kredit Gratis */}
        <section id="misi" aria-labelledby="missions-heading" className="scroll-mt-24 space-y-4">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <Chip variant="teal">Dapatkan Kredit Gratis</Chip>
              <h1
                id="missions-heading"
                className="mt-2 text-xl font-bold tracking-tight text-[#111827] sm:text-2xl"
              >
                Misi Kredit &amp; Bonus Pengguna Baru
              </h1>
              <p className="mt-1 text-sm text-[#5B6779]">
                Selesaikan misi satu kali berikut untuk mengumpulkan hingga{" "}
                <strong className="text-[#111827]">50 kredit</strong> gratis tanpa biaya.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Mission 1: Signup */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Chip variant={missionSignup?.claimed ? "match" : "teal"}>
                    +{CREDIT_MISSIONS.SIGNUP_VERIFIED} Kredit
                  </Chip>
                  <span className="text-xs font-semibold text-[#15803D]">Otomatis</span>
                </div>
                <h2 className="mt-3 text-base font-bold text-[#111827]">
                  {missionSignup?.title ?? "Buat Akun & Verifikasi Email"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                  {missionSignup?.description}
                </p>
              </div>
              <div className="mt-4 border-t border-[#F1F5F9] pt-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Sudah Cair (+20 Kredit)</span>
                </span>
              </div>
            </article>

            {/* Mission 2: Complete Profile */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Chip variant={missionProfile?.claimed ? "match" : "teal"}>
                    +{CREDIT_MISSIONS.COMPLETE_PROFILE} Kredit
                  </Chip>
                  <span className="text-xs font-medium text-[#5B6779]">1x Klaim</span>
                </div>
                <h2 className="mt-3 text-base font-bold text-[#111827]">
                  {missionProfile?.title ?? "Lengkapi Profil & Preferensi Kerja"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                  {missionProfile?.description}
                </p>
              </div>
              <div className="mt-4 border-t border-[#F1F5F9] pt-3">
                {missionProfile?.claimed ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Sudah Diklaim (+10 Kredit)</span>
                  </span>
                ) : missionProfile?.eligible ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={claimingMissionKey === "complete_profile"}
                    onClick={() => void handleClaimAutoMission("complete_profile")}
                    className="min-h-[44px] w-full sm:min-h-[38px]"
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
                      className: "min-h-[44px] w-full sm:min-h-[38px]",
                    })}
                  >
                    <span>Isi Profil &amp; Preferensi</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </article>

            {/* Mission 3: Share CV Score */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <Chip variant={missionShare?.claimed ? "match" : "teal"}>
                    +{CREDIT_MISSIONS.SHARE_CV_SCORE} Kredit
                  </Chip>
                  <span className="text-xs font-medium text-[#5B6779]">1x Klaim</span>
                </div>
                <h2 className="mt-3 text-base font-bold text-[#111827]">
                  {missionShare?.title ?? "Bagikan Kartu Skor AI CV Review"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                  {missionShare?.description}
                </p>
              </div>
              <div className="mt-4 border-t border-[#F1F5F9] pt-3">
                {missionShare?.claimed ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D]">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Sudah Diklaim (+5 Kredit)</span>
                  </span>
                ) : missionShare?.eligible ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={claimingMissionKey === "share_cv_score"}
                    onClick={() => void handleClaimAutoMission("share_cv_score")}
                    className="min-h-[44px] w-full sm:min-h-[38px]"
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
                      className: "min-h-[44px] w-full sm:min-h-[38px]",
                    })}
                  >
                    <span>Buka Studio CV</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </article>
          </div>

          {/* Featured Mission 4: YouTube Screenshot Proof */}
          <article className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
            <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-4 lg:flex-row lg:items-center">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF1F2] text-[#BE123C]">
                  <Video className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[#111827]">
                      Misi Video YouTube LamarIn (Screenshot Komentar &amp; Like)
                    </h2>
                    <Chip variant={missionYoutube?.claimed ? "match" : "amber"}>
                      +{CREDIT_MISSIONS.YOUTUBE_ENGAGEMENT} Kredit
                    </Chip>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                    Tonton video perkenalan LamarIn di YouTube, tinggalkan komentar nyata tentang
                    pengalamanmu + tekan tombol Like, lalu unggah tangkapan layar untuk diverifikasi
                    admin.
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
                    size: "md",
                    className: "min-h-[44px] shrink-0",
                  })}
                >
                  <Video className="h-4 w-4 text-[#BE123C]" aria-hidden="true" />
                  <span>Tonton Video di YouTube</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-medium text-[#5B6779]">
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tautan YouTube menyusul setelah rilis video</span>
                </span>
              )}
            </div>

            {missionYoutube?.claimed ? (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#86EFAC] bg-[#DCFCE7] p-4 text-sm font-semibold text-[#15803D]">
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  Selamat! Bukti misi YouTube kamu telah disetujui dan +15 kredit sudah masuk ke
                  dompetmu.
                </span>
              </div>
            ) : missionYoutube?.submission?.status === "pending" ? (
              <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 sm:flex-row sm:items-center">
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
              <form onSubmit={handleSubmitYoutubeProof} className="mt-4 space-y-4">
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

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-6">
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
                      className={cn(
                        "flex min-h-[120px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center transition-colors",
                        proofFile
                          ? "border-[#86EFAC] bg-[#DCFCE7]/30"
                          : "border-[#CBD5E1] bg-[#F9FAFB] hover:border-[#0F766E]/60",
                      )}
                    >
                      <UploadCloud className="h-6 w-6 text-[#0F766E]" aria-hidden="true" />
                      <p className="mt-2 text-xs font-bold text-[#111827]">
                        {proofFile
                          ? proofFile.name
                          : "Pilih Screenshot Komentar & Like (PNG / JPG / WEBP)"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5B6779]">Maksimal 3 MB</p>
                    </label>

                    {proofPreviewUrl ? (
                      <div className="mt-3 overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-2">
                        {/* biome-ignore lint/performance/noImgElement: local File object URL preview */}
                        <img
                          src={proofPreviewUrl}
                          alt="Pratinjau screenshot misi YouTube"
                          className="max-h-44 w-full rounded-lg object-contain"
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-col justify-between space-y-3 lg:col-span-6">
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
                        Pastikan komentar dan ikon Like biru/aktif terlihat jelas di gambar agar
                        cepat disetujui. File gambar yang sama tidak bisa dipakai oleh 2 akun.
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
        </section>

        {/* Section 2: Referral Teman */}
        <section
          id="referral"
          aria-labelledby="referral-heading"
          className="scroll-mt-24 rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6"
        >
          <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-4 lg:flex-row lg:items-center">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id="referral-heading" className="text-lg font-bold text-[#111827]">
                    Program Referral Teman
                  </h2>
                  <Chip variant="teal">
                    +{CREDIT_MISSIONS.REFERRAL_INVITER} Pengundang · +
                    {CREDIT_MISSIONS.REFERRAL_INVITEE} Teman
                  </Chip>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#5B6779]">
                  Bagikan kodemu. Bonus cair otomatis setelah teman verifikasi email dan
                  menyelesaikan <strong className="text-[#111827]">1x AI CV Review</strong> pertama
                  (maksimal {overview.referrals.maxReferrals} teman per akun).
                </p>
              </div>
            </div>

            <div className="shrink-0 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2.5 text-xs">
              <span className="text-[#5B6779]">Referral berhasil: </span>
              <strong className="tnum-strict text-sm font-extrabold text-[#0F766E]">
                {overview.referrals.rewardedCount}
              </strong>
              <span className="text-[#5B6779]">
                {" "}
                / <span className="tnum-strict">{overview.referrals.maxReferrals}</span>
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              <div className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-4">
                <p className="text-xs font-semibold text-[#115E59]">Kode Referral Pribadimu</p>
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  <code className="rounded-lg border border-[#99F6E4] bg-white px-3.5 py-2 font-mono text-base font-extrabold tracking-wider text-[#0F766E]">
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
                    <span>{copiedKey === "code" ? "Disalin" : "Salin Kode"}</span>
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
                      className="h-11 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 font-mono text-sm text-[#111827] uppercase focus:border-[#0F766E] focus:outline-none"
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
                <div className="mt-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-6 text-center text-xs text-[#5B6779]">
                  Belum ada teman yang menggunakan kode referral kamu. Bagikan link di samping ke
                  teman kampus!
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

        {/* Section 3: Top-Up Paket Kredit (Midtrans Snap) */}
        <section id="topup" aria-labelledby="topup-heading" className="scroll-mt-24 space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <Chip variant="teal">Top Up Instan · Midtrans</Chip>
              <h2
                id="topup-heading"
                className="mt-2 text-xl font-bold tracking-tight text-[#111827] sm:text-2xl"
              >
                Pilih Paket Kredit
              </h2>
              <p className="mt-1 text-sm text-[#5B6779]">
                Kredit tidak memiliki masa kedaluwarsa. Pembayaran diproses resmi melalui Midtrans
                (QRIS, E-Wallet, atau Virtual Account).
              </p>
            </div>

            {midtrans.enabled && !midtrans.isProduction ? (
              <Chip variant="amber">Mode Midtrans Sandbox</Chip>
            ) : null}
          </div>

          {!midtrans.enabled ? (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#B45309]">
              Pembayaran online Midtrans sedang dalam konfigurasi server. Sementara kamu tetap dapat
              mengumpulkan kredit gratis lewat check-in harian dan misi di atas.
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {packages.map((pkg) => {
              const isPopular = pkg.key === "pejuang";
              const isBuying = buyingPackageKey === pkg.key;
              return (
                <article
                  key={pkg.key}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-card transition-shadow hover:shadow-proof",
                    isPopular ? "border-[#0F766E] ring-1 ring-[#0F766E]/25" : "border-[#E5E7EB]",
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-[#111827]">{pkg.name}</h3>
                      {pkg.badge ? (
                        <Chip variant={isPopular ? "teal" : "match"}>{pkg.badge}</Chip>
                      ) : null}
                    </div>

                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span className="tnum-strict text-3xl font-extrabold text-[#0F766E]">
                        {pkg.credits}
                      </span>
                      <span className="text-sm font-semibold text-[#111827]">Kredit</span>
                    </div>

                    <p className="mt-1 text-lg font-extrabold text-[#111827]">
                      {formatRupiah(pkg.priceIdr)}{" "}
                      <span className="text-xs font-medium text-[#5B6779]">
                        ({formatRupiah(pkg.pricePerCreditIdr)}/cr)
                      </span>
                    </p>

                    <p className="mt-2.5 text-xs leading-relaxed text-[#5B6779]">{pkg.tagline}</p>

                    <div className="mt-3 flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-[11px] font-medium text-[#334155]">
                      <CreditCard className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
                      <span>{pkg.paymentSummary}</span>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant={isPopular ? "primary" : "soft"}
                    size="lg"
                    disabled={!midtrans.enabled || buyingPackageKey !== null}
                    onClick={() => void handleBuyPackage(pkg.key)}
                    className="mt-5 min-h-[44px] w-full"
                  >
                    {isBuying ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Membuka Pembayaran...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        <span>Beli Paket Ini</span>
                      </>
                    )}
                  </Button>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 4: Riwayat Transaksi & Top-Up */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-6">
          <div className="flex flex-col justify-between gap-3 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
                <History className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-bold text-[#111827]">
                  Mutasi Kredit &amp; Riwayat Top-Up
                </h2>
                <p className="text-xs text-[#5B6779]">
                  Setiap penambahan, pemakaian, dan refund kredit tercatat transparan.
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setHistoryTab("transactions")}
                className={cn(
                  "inline-flex min-h-[40px] cursor-pointer items-center rounded-lg border px-3 text-xs font-semibold transition-colors",
                  historyTab === "transactions"
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]",
                )}
              >
                Mutasi Kredit ({overview.recentTransactions.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab("orders")}
                className={cn(
                  "inline-flex min-h-[40px] cursor-pointer items-center rounded-lg border px-3 text-xs font-semibold transition-colors",
                  historyTab === "orders"
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-[#E5E7EB] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]",
                )}
              >
                Pesanan Top-Up ({overview.recentOrders.length})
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
                  return (
                    <li
                      key={tx.id}
                      className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111827]">{tx.description}</p>
                        <p className="text-xs text-[#5B6779]">{formatWibDateTime(tx.createdAt)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs">
                        <span
                          className={cn(
                            "tnum-strict rounded-full px-2.5 py-0.5 font-extrabold",
                            isCredit
                              ? "bg-[#DCFCE7] text-[#15803D]"
                              : "bg-[#F1F5F9] text-[#334155]",
                          )}
                        >
                          {isCredit ? `+${tx.amount}` : tx.amount} cr
                        </span>
                        <span className="text-[#5B6779]">
                          Saldo: <strong className="tnum-strict">{tx.balanceAfter}</strong>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : overview.recentOrders.length === 0 ? (
            <p className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-6 text-center text-xs text-[#5B6779]">
              Belum ada pesanan top-up. Pilih salah satu paket di atas jika membutuhkan kredit
              tambahan.
            </p>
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
    </div>
  );
}
