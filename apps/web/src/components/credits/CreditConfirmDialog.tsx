"use client";

import { AlertTriangle, ArrowRight, Coins, Gift, ShieldCheck, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";

export interface CreditConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  costCredits: number;
  currentBalance: number | null;
  confirmLabel?: string;
  isSubmitting?: boolean;
  allowSessionSkip?: boolean;
  onConfirm: (options: { skipFutureInSession: boolean }) => void;
  onClose: () => void;
}

export function CreditConfirmDialog({
  open,
  title,
  description,
  costCredits,
  currentBalance,
  confirmLabel,
  isSubmitting = false,
  allowSessionSkip = false,
  onConfirm,
  onClose,
}: CreditConfirmDialogProps) {
  const [skipChecked, setSkipChecked] = useState(false);

  useEffect(() => {
    if (!open) {
      setSkipChecked(false);
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isSubmitting) {
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isSubmitting, onClose]);

  if (!open) {
    return null;
  }

  const hasKnownBalance = typeof currentBalance === "number" && Number.isFinite(currentBalance);
  const insufficient = hasKnownBalance && currentBalance < costCredits;
  const remainingAfter = hasKnownBalance ? currentBalance - costCredits : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="credit-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#042F2E]/50 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-proof sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0F766E]">
              <Coins className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="credit-confirm-title" className="text-base font-bold text-[#111827]">
                {title}
              </h2>
              <p className="text-xs font-semibold text-[#0F766E]">
                Biaya: <span className="tnum-strict">{costCredits}</span> Kredit
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup dialog konfirmasi"
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#5B6779] hover:bg-[#F1F5F9] hover:text-[#111827] sm:h-10 sm:w-10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#334155]">{description}</p>

        <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 text-xs">
          <div className="flex items-center justify-between text-[#334155]">
            <span>Saldo kredit kamu saat ini</span>
            <span className="tnum-strict font-bold text-[#111827]">
              {hasKnownBalance ? `${currentBalance} kredit` : "Memuat..."}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[#334155]">
            <span>Kredit yang digunakan</span>
            <span className="tnum-strict font-bold text-[#B45309]">-{costCredits} kredit</span>
          </div>
          {remainingAfter !== null ? (
            <div className="mt-2 flex items-center justify-between border-t border-[#E5E7EB] pt-2 font-semibold">
              <span className="text-[#111827]">Sisa saldo setelah proses</span>
              <span
                className={
                  insufficient
                    ? "tnum-strict text-[#BE123C]"
                    : "tnum-strict font-bold text-[#0F766E]"
                }
              >
                {remainingAfter} kredit
              </span>
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-3 py-2.5 text-[11px] leading-relaxed text-[#115E59]">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F766E]" aria-hidden="true" />
          <span>
            Jika layanan AI gagal atau terjadi gangguan jaringan, kredit{" "}
            <strong className="font-semibold">otomatis dikembalikan</strong> ke saldomu.
          </span>
        </div>

        {insufficient ? (
          <div
            role="alert"
            className="mt-4 space-y-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5"
          >
            <div className="flex items-start gap-2 text-xs font-semibold text-[#B45309]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Kredit kamu belum mencukupi (kurang{" "}
                <span className="tnum-strict">{costCredits - (currentBalance ?? 0)}</span> kredit).
                Klaim misi gratis atau top up sekarang.
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Link
                href="/credits#misi"
                onClick={onClose}
                className={buttonVariants({
                  variant: "secondary",
                  size: "sm",
                  className: "min-h-[44px] w-full sm:min-h-[38px]",
                })}
              >
                <Gift className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                <span>Klaim Misi Gratis</span>
              </Link>
              <Link
                href="/credits#topup"
                onClick={onClose}
                className={buttonVariants({
                  variant: "primary",
                  size: "sm",
                  className: "min-h-[44px] w-full sm:min-h-[38px]",
                })}
              >
                <span>Top Up Kredit</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : (
          <>
            {allowSessionSkip ? (
              <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs text-[#334155]">
                <input
                  type="checkbox"
                  checked={skipChecked}
                  onChange={(e) => setSkipChecked(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
                />
                <span>Jangan tanya lagi selama sesi ini untuk Pencarian Pintar AI</span>
              </label>
            ) : null}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={isSubmitting}
                onClick={onClose}
                className="min-h-[44px] w-full sm:w-auto"
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="primary"
                size="md"
                disabled={isSubmitting}
                onClick={() => onConfirm({ skipFutureInSession: skipChecked })}
                className="min-h-[44px] w-full sm:w-auto"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>{confirmLabel ?? `Lanjutkan (-${costCredits} Kredit)`}</span>
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
