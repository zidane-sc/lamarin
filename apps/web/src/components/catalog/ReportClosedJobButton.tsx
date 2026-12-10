"use client";

import type { JobClosureReportReason } from "@lamarin/db";
import { CheckCircle2, Flag, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

export interface ReportClosedJobButtonProps {
  jobId: string;
  initialArchived?: boolean;
  className?: string;
}

const REPORT_REASON_OPTIONS: ReadonlyArray<{
  value: JobClosureReportReason;
  label: string;
}> = [
  { value: "closed_on_portal", label: "Lowongan sudah ditutup di portal resmi" },
  { value: "broken_link", label: "Tautan lamaran rusak atau tidak bisa dibuka" },
  { value: "duplicate", label: "Duplikat atau informasi tidak sesuai" },
];

export function ReportClosedJobButton({
  jobId,
  initialArchived = false,
  className,
}: ReportClosedJobButtonProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState<JobClosureReportReason>("closed_on_portal");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resultMessage, setResultMessage] = useState<string | null>(null);

  if (initialArchived && !resultMessage) {
    return null;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) {
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/report-closed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason,
          note: note.trim() ? note.trim() : null,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        data?: {
          alreadyReported?: boolean;
          autoArchived?: boolean;
        };
        error?: { message?: string };
      } | null;

      if (!response.ok) {
        setErrorMessage(
          payload?.error?.message ?? "Gagal mengirim laporan. Silakan coba lagi nanti.",
        );
        return;
      }

      if (payload?.data?.autoArchived) {
        setResultMessage(
          "Terima kasih! Beberapa pelamar melaporkan hal yang sama, sehingga lowongan ini otomatis diarsipkan dari katalog aktif.",
        );
        setIsOpen(false);
        router.refresh();
        return;
      }

      if (payload?.data?.alreadyReported) {
        setResultMessage("Kamu sudah melaporkan lowongan ini sebelumnya.");
        setIsOpen(false);
        return;
      }

      setResultMessage(
        "Terima kasih! Laporanmu tercatat dan akan dipakai untuk memperbarui status katalog.",
      );
      setIsOpen(false);
    } catch {
      setErrorMessage("Koneksi bermasalah saat mengirim laporan. Silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  if (resultMessage) {
    return (
      <div
        role="status"
        className={cn(
          "mt-3 flex items-start gap-2 rounded-xl border border-[#86EFAC] bg-[#DCFCE7]/60 px-3.5 py-2.5 text-xs font-medium text-[#15803D]",
          className,
        )}
      >
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{resultMessage}</span>
      </div>
    );
  }

  return (
    <div className={cn("mt-3", className)}>
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[#5B6779] transition-colors hover:bg-[#F1F5F9] hover:text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
        >
          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Lowongan sudah tutup? Laporkan</span>
        </button>
      ) : (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#111827]">Laporkan Status Lowongan</p>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setErrorMessage(null);
              }}
              aria-label="Tutup form laporan"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#5B6779] hover:bg-[#E5E7EB]/60 hover:text-[#111827]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <fieldset className="mt-2.5 space-y-2">
            <legend className="sr-only">Alasan pelaporan lowongan</legend>
            {REPORT_REASON_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className="flex cursor-pointer items-center gap-2 text-xs text-[#334155]"
              >
                <input
                  type="radio"
                  name={`report-reason-${jobId}`}
                  value={opt.value}
                  checked={reason === opt.value}
                  onChange={() => setReason(opt.value)}
                  className="h-3.5 w-3.5 accent-[#0F766E]"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </fieldset>

          <div className="mt-3">
            <label htmlFor={`report-note-${jobId}`} className="sr-only">
              Catatan tambahan (opsional)
            </label>
            <input
              id={`report-note-${jobId}`}
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Catatan singkat (opsional, mis. tertulis closed di halaman portal)"
              className="w-full rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          {errorMessage ? (
            <p role="alert" className="mt-2 text-xs font-medium text-[#BE123C]">
              {errorMessage}
            </p>
          ) : null}

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setIsOpen(false);
                setErrorMessage(null);
              }}
              disabled={submitting}
            >
              Batal
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={submitting}>
              {submitting ? "Mengirim..." : "Kirim Laporan"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
