"use client";

import { AlertCircle, ArrowRight, CheckCircle2, LoaderCircle, RotateCcw, Star } from "lucide-react";
import Link from "next/link";
import { type SyntheticEvent, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/components/ui/cn";
import {
  RATING_METRICS,
  RATING_SCALE_LABELS,
  RATING_SCORES,
  VISITOR_ROLE_LABELS,
  VISITOR_ROLES,
  type VisitorRoleKey,
} from "./feedback-constants";

type RatingFieldKey = "ratingUsability" | "ratingUi" | "ratingBusinessValue";

interface RatingControlProps {
  idPrefix: string;
  title: string;
  description: string;
  value: number | null;
  disabled: boolean;
  onChange: (value: number) => void;
}

function RatingScaleGroup({
  idPrefix,
  title,
  description,
  value,
  disabled,
  onChange,
}: RatingControlProps) {
  const labelId = `${idPrefix}-label`;
  const descId = `${idPrefix}-desc`;
  const selectedLabel = value ? RATING_SCALE_LABELS[value] : null;

  return (
    <div className="rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p id={labelId} className="text-sm font-bold text-[#111827]">
            {title} <span className="text-[#BE123C]">*</span>
          </p>
          <p id={descId} className="mt-0.5 text-xs leading-relaxed text-[#5B6779]">
            {description}
          </p>
        </div>

        {value && selectedLabel ? (
          <Chip variant="teal" className="shrink-0">
            <span className="tnum-strict font-bold">{value}</span>
            <span>/</span>
            <span className="tnum-strict font-bold">5</span>
            <span>· {selectedLabel}</span>
          </Chip>
        ) : (
          <Chip variant="neutral" className="shrink-0">
            Pilih nilai 1–5
          </Chip>
        )}
      </div>

      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={descId}
        aria-required="true"
        className="mt-3.5 grid grid-cols-5 gap-2"
      >
        {RATING_SCORES.map((score) => {
          const isSelected = value === score;
          const isFilled = value !== null && score <= value;
          const scaleLabel = RATING_SCALE_LABELS[score] ?? "";
          const inputId = `${idPrefix}-${score}`;

          return (
            <label
              key={score}
              htmlFor={inputId}
              className={cn(
                "relative flex min-h-[44px] min-w-[44px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[10px] border px-2 py-2 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#0F766E] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 sm:flex-row sm:gap-1.5",
                isSelected
                  ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E] ring-1 ring-[#0F766E]/20"
                  : isFilled
                    ? "border-[#99F6E4] bg-white text-[#0F766E] hover:border-[#0F766E]"
                    : "border-[#CBD5E1] bg-white text-[#334155] hover:border-[#0F766E]/60 hover:bg-[#F0FDFA]/50",
              )}
            >
              <input
                id={inputId}
                type="radio"
                name={idPrefix}
                value={score}
                checked={isSelected}
                disabled={disabled}
                aria-label={`${title}: Nilai ${score} dari 5 (${scaleLabel})`}
                onChange={() => onChange(score)}
                className="sr-only"
              />
              <Star
                className={cn(
                  "h-4 w-4 shrink-0 transition-colors",
                  isFilled ? "fill-[#0F766E] text-[#0F766E]" : "text-[#94A3B8]",
                )}
                aria-hidden="true"
              />
              <span className="tnum-strict text-sm font-bold">{score}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

interface SubmittedFeedbackSummary {
  id: string;
  visitorRoleLabel: string;
  visitorName: string | null;
  ratingUsability: number;
  ratingUi: number;
  ratingBusinessValue: number;
}

export function FeedbackForm() {
  const [visitorRole, setVisitorRole] = useState<VisitorRoleKey>("profesional");
  const [visitorName, setVisitorName] = useState("");
  const [ratings, setRatings] = useState<Record<RatingFieldKey, number | null>>({
    ratingUsability: null,
    ratingUi: null,
    ratingBusinessValue: null,
  });
  const [comment, setComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedFeedbackSummary | null>(null);

  function handleRatingChange(key: RatingFieldKey, value: number) {
    setRatings((prev) => ({
      ...prev,
      [key]: value,
    }));
    if (errorMessage) {
      setErrorMessage(null);
    }
  }

  function handleReset() {
    setVisitorRole("profesional");
    setVisitorName("");
    setRatings({
      ratingUsability: null,
      ratingUi: null,
      ratingBusinessValue: null,
    });
    setComment("");
    setErrorMessage(null);
    setSubmitted(null);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const missingLabels: string[] = [];
    if (!ratings.ratingUsability) {
      missingLabels.push("Kemudahan Penggunaan");
    }
    if (!ratings.ratingUi) {
      missingLabels.push("Tampilan & Kejelasan Antarmuka");
    }
    if (!ratings.ratingBusinessValue) {
      missingLabels.push("Manfaat untuk Pencari Kerja");
    }

    if (missingLabels.length > 0) {
      setErrorMessage(
        `Silakan pilih skor 1 sampai 5 terlebih dahulu untuk: ${missingLabels.join(", ")}.`,
      );
      return;
    }

    const trimmedName = visitorName.trim();
    if (trimmedName.length > 0 && trimmedName.length < 2) {
      setErrorMessage("Jika diisi, nama pengunjung minimal terdiri dari 2 karakter.");
      return;
    }

    const trimmedComment = comment.trim();
    if (trimmedComment.length > 1000) {
      setErrorMessage("Saran dan masukan maksimal 1000 karakter.");
      return;
    }

    const payload: {
      visitorRole: VisitorRoleKey;
      ratingUsability: number;
      ratingUi: number;
      ratingBusinessValue: number;
      visitorName?: string;
      comment?: string;
    } = {
      visitorRole,
      ratingUsability: ratings.ratingUsability as number,
      ratingUi: ratings.ratingUi as number,
      ratingBusinessValue: ratings.ratingBusinessValue as number,
    };

    if (trimmedName.length > 0) {
      payload.visitorName = trimmedName;
    }
    if (trimmedComment.length > 0) {
      payload.comment = trimmedComment;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      let parsedBody: {
        data?: { id?: string };
        error?: { code?: string; message?: string };
      } | null = null;

      try {
        parsedBody = (await response.json()) as {
          data?: { id?: string };
          error?: { code?: string; message?: string };
        };
      } catch {
        parsedBody = null;
      }

      if (!response.ok) {
        if (response.status === 429) {
          setErrorMessage(
            parsedBody?.error?.message ??
              "Terlalu banyak pengiriman masukan dari jaringan ini. Silakan coba beberapa menit lagi.",
          );
        } else {
          setErrorMessage(
            parsedBody?.error?.message ??
              "Maaf, masukan belum dapat disimpan saat ini. Silakan periksa isian dan coba lagi.",
          );
        }
        setIsSubmitting(false);
        return;
      }

      setSubmitted({
        id: parsedBody?.data?.id ?? "",
        visitorRoleLabel: VISITOR_ROLE_LABELS[visitorRole],
        visitorName: trimmedName.length > 0 ? trimmedName : null,
        ratingUsability: payload.ratingUsability,
        ratingUi: payload.ratingUi,
        ratingBusinessValue: payload.ratingBusinessValue,
      });
      setIsSubmitting(false);
    } catch {
      setErrorMessage(
        "Terjadi gangguan koneksi saat mengirim masukan. Periksa jaringan kamu dan coba lagi.",
      );
      setIsSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-[14px] border border-[#86EFAC] bg-white p-6 shadow-card sm:p-8"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>

        <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-[#111827]">
          Terima kasih atas masukanmu!
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[#334155]">
          {submitted.visitorName
            ? `Masukan dari ${submitted.visitorName} (${submitted.visitorRoleLabel}) telah kami catat untuk pengembangan LamarIn berikutnya.`
            : `Masukan kamu sebagai ${submitted.visitorRoleLabel} telah kami catat untuk pengembangan LamarIn berikutnya.`}
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-3">
            <p className="text-xs font-medium text-[#5B6779]">Kemudahan</p>
            <p className="mt-1 text-base font-extrabold text-[#0F766E]">
              <span className="tnum-strict">{submitted.ratingUsability}</span>
              <span className="text-xs font-semibold text-[#5B6779]"> / 5</span>
            </p>
          </div>
          <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-3">
            <p className="text-xs font-medium text-[#5B6779]">Tampilan UI/UX</p>
            <p className="mt-1 text-base font-extrabold text-[#0F766E]">
              <span className="tnum-strict">{submitted.ratingUi}</span>
              <span className="text-xs font-semibold text-[#5B6779]"> / 5</span>
            </p>
          </div>
          <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-3">
            <p className="text-xs font-medium text-[#5B6779]">Manfaat Karir</p>
            <p className="mt-1 text-base font-extrabold text-[#0F766E]">
              <span className="tnum-strict">{submitted.ratingBusinessValue}</span>
              <span className="text-xs font-semibold text-[#5B6779]"> / 5</span>
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 border-t border-[#E5E7EB] pt-5 sm:flex-row sm:flex-wrap sm:items-center">
          <Link
            href="/jobs"
            className={buttonVariants({
              variant: "primary",
              size: "lg",
              className: "min-h-[44px] w-full sm:w-auto",
            })}
          >
            <span>Jelajahi Lowongan</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/cv"
            className={buttonVariants({
              variant: "secondary",
              size: "lg",
              className: "min-h-[44px] w-full sm:w-auto",
            })}
          >
            <span>Coba AI CV Review</span>
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            onClick={handleReset}
            className="min-h-[44px] w-full sm:ml-auto sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Kirim Masukan Lain</span>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-6 rounded-[14px] border border-[#E5E7EB] bg-white p-5 shadow-card sm:p-7"
    >
      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[10px] border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {/* Visitor Role */}
      <div>
        <span id="feedback-role-label" className="block text-sm font-bold text-[#111827]">
          Peran Pengunjung <span className="text-[#BE123C]">*</span>
        </span>
        <p className="mt-0.5 text-xs text-[#5B6779]">
          Pilih profil yang paling menggambarkan dirimu saat mencoba LamarIn.
        </p>

        <div
          role="radiogroup"
          aria-labelledby="feedback-role-label"
          aria-required="true"
          className="mt-3 flex flex-wrap gap-2"
        >
          {VISITOR_ROLES.map((role) => {
            const isSelected = visitorRole === role.value;
            const roleInputId = `feedback-role-${role.value}`;
            return (
              <label
                key={role.value}
                htmlFor={roleInputId}
                className={cn(
                  "inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full border px-4 py-2 text-xs font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#0F766E] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 sm:text-sm",
                  isSelected
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-[#D1D5DB] bg-white text-[#334155] hover:border-[#0F766E]/60 hover:bg-[#F0FDFA]",
                )}
              >
                <input
                  id={roleInputId}
                  type="radio"
                  name="visitorRole"
                  value={role.value}
                  checked={isSelected}
                  disabled={isSubmitting}
                  onChange={() => {
                    setVisitorRole(role.value);
                    if (errorMessage) {
                      setErrorMessage(null);
                    }
                  }}
                  className="sr-only"
                />
                <span>{role.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* 3 Interactive 1-5 Rating Groups */}
      <div className="space-y-3.5">
        {RATING_METRICS.map((metric) => (
          <RatingScaleGroup
            key={metric.key}
            idPrefix={`feedback-${metric.key}`}
            title={metric.title}
            description={metric.description}
            value={ratings[metric.key]}
            disabled={isSubmitting}
            onChange={(score) => handleRatingChange(metric.key, score)}
          />
        ))}
      </div>

      {/* Optional Name */}
      <div>
        <label htmlFor="feedback-visitor-name" className="block text-sm font-bold text-[#111827]">
          Nama <span className="text-xs font-normal text-[#5B6779]">(opsional)</span>
        </label>
        <input
          id="feedback-visitor-name"
          name="visitorName"
          type="text"
          maxLength={100}
          value={visitorName}
          onChange={(event) => {
            setVisitorName(event.target.value);
            if (errorMessage) {
              setErrorMessage(null);
            }
          }}
          disabled={isSubmitting}
          placeholder="Contoh: Nadya Putri atau kosongkan untuk anonim"
          className="mt-1.5 min-h-[44px] w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
        />
      </div>

      {/* Optional Comment */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="feedback-comment" className="block text-sm font-bold text-[#111827]">
            Saran &amp; Masukan{" "}
            <span className="text-xs font-normal text-[#5B6779]">(opsional)</span>
          </label>
          <span className="text-xs text-[#5B6779]">
            <span className="tnum-strict font-semibold text-[#334155]">{comment.length}</span> /{" "}
            <span className="tnum-strict">1000</span> karakter
          </span>
        </div>
        <textarea
          id="feedback-comment"
          name="comment"
          rows={4}
          maxLength={1000}
          value={comment}
          onChange={(event) => {
            setComment(event.target.value);
            if (errorMessage) {
              setErrorMessage(null);
            }
          }}
          disabled={isSubmitting}
          placeholder="Ceritakan bagian yang paling membantu, kendala yang ditemui, atau ide fitur untuk LamarIn..."
          className="mt-1.5 w-full rounded-[9px] border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#111827] placeholder:text-[#5B6779]/80 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15 disabled:bg-[#F9FAFB]"
        />
      </div>

      <div className="flex flex-col justify-between gap-3 border-t border-[#E5E7EB] pt-5 sm:flex-row sm:items-center">
        <p className="text-xs leading-relaxed text-[#5B6779]">
          Masukan dapat dikirim langsung tanpa perlu masuk ke akun.
        </p>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={isSubmitting}
          className="min-h-[44px] w-full shrink-0 sm:w-auto"
        >
          {isSubmitting ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Mengirim masukan...</span>
            </>
          ) : (
            <>
              <span>Kirim Masukan</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
