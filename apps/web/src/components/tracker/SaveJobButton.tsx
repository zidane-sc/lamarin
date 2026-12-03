"use client";

import type { ApplicationStatus } from "@lamarin/db";
import { ArrowRight, Bookmark, BookmarkCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

export interface SaveJobButtonProps {
  jobId: string;
  initialApplication?: {
    id: string;
    status: ApplicationStatus;
  } | null;
  canSave?: boolean;
  loginHref?: string;
  className?: string;
}

interface SavedApplicationRef {
  id: string;
  status: ApplicationStatus;
}

function parseSavedApplicationPayload(payload: unknown): SavedApplicationRef | null {
  if (!payload || typeof payload !== "object" || !("data" in payload)) {
    return null;
  }
  const data = payload.data;
  if (!data || typeof data !== "object" || !("id" in data) || typeof data.id !== "string") {
    return null;
  }
  const status: ApplicationStatus =
    "status" in data &&
    (data.status === "saved" ||
      data.status === "applied" ||
      data.status === "interview" ||
      data.status === "offer" ||
      data.status === "rejected")
      ? data.status
      : "saved";

  return {
    id: data.id,
    status,
  };
}

function parseErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object" || !("error" in payload)) {
    return fallback;
  }
  const errObj = payload.error;
  if (errObj && typeof errObj === "object" && "message" in errObj) {
    if (typeof errObj.message === "string" && errObj.message.trim().length > 0) {
      return errObj.message;
    }
  }
  return fallback;
}

export function SaveJobButton({
  jobId,
  initialApplication = null,
  canSave = true,
  loginHref,
  className,
}: SaveJobButtonProps) {
  const [savedApp, setSavedApp] = useState<SavedApplicationRef | null>(initialApplication);
  const [confirmingDelete, setConfirmingDelete] = useState<boolean>(false);
  const [isPending, setIsPending] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!canSave) {
    return (
      <Link
        href={loginHref ?? `/login?next=${encodeURIComponent(`/jobs/${jobId}`)}`}
        className={buttonVariants({
          variant: "secondary",
          size: "lg",
          className: cn("min-h-[44px] w-full sm:w-auto", className),
        })}
      >
        <Bookmark className="h-4 w-4" aria-hidden="true" />
        <span>Simpan ke Tracker</span>
      </Link>
    );
  }

  async function handleSave() {
    if (isPending || savedApp) {
      return;
    }

    setErrorMessage(null);
    setConfirmingDelete(false);
    setIsPending(true);
    setSavedApp({ id: "pending", status: "saved" });

    try {
      const response = await fetch("/api/applications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jobId,
          status: "saved",
        }),
      });

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setSavedApp(null);
        setErrorMessage(parseErrorMessage(payload, "Gagal menyimpan lowongan ke Tracker."));
        return;
      }

      const parsed = parseSavedApplicationPayload(payload);
      if (!parsed) {
        setSavedApp(null);
        setErrorMessage("Gagal memproses respons penyimpanan Tracker.");
        return;
      }

      setSavedApp(parsed);
    } catch {
      setSavedApp(null);
      setErrorMessage("Koneksi terputus saat menyimpan ke Tracker.");
    } finally {
      setIsPending(false);
    }
  }

  async function handleConfirmDelete() {
    if (isPending || !savedApp || savedApp.id === "pending") {
      return;
    }

    const previous = savedApp;
    setErrorMessage(null);
    setConfirmingDelete(false);
    setIsPending(true);
    setSavedApp(null);

    try {
      const response = await fetch(`/api/applications/${previous.id}`, {
        method: "DELETE",
      });

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setSavedApp(previous);
        setErrorMessage(parseErrorMessage(payload, "Gagal menghapus lowongan dari Tracker."));
        return;
      }
    } catch {
      setSavedApp(previous);
      setErrorMessage("Koneksi terputus saat memperbarui Tracker.");
    } finally {
      setIsPending(false);
    }
  }

  const isSaved = Boolean(savedApp);

  return (
    <div className={cn("flex flex-col gap-2 sm:w-auto", className)}>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {!isSaved ? (
          <Button
            variant="secondary"
            size="lg"
            onClick={() => void handleSave()}
            disabled={isPending}
            aria-pressed={false}
            className="min-h-[44px] w-full sm:w-auto"
          >
            <Bookmark className="h-4 w-4" aria-hidden="true" />
            <span>Simpan ke Tracker</span>
          </Button>
        ) : confirmingDelete ? (
          <fieldset className="flex w-full flex-col gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-2.5 sm:w-auto sm:flex-row sm:items-center">
            <legend className="sr-only">Konfirmasi hapus lowongan dari Tracker</legend>
            <span className="text-xs font-semibold text-[#BE123C]">
              Hapus? Catatan &amp; progres lamaran akan hilang.
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="danger"
                size="sm"
                onClick={() => void handleConfirmDelete()}
                disabled={isPending}
                className="h-auto min-h-[44px] flex-1 sm:min-h-[36px] sm:flex-initial"
              >
                Konfirmasi Hapus
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirmingDelete(false)}
                disabled={isPending}
                className="h-auto min-h-[44px] flex-1 sm:min-h-[36px] sm:flex-initial"
              >
                Batal
              </Button>
            </div>
          </fieldset>
        ) : (
          <Button
            variant="soft"
            size="lg"
            onClick={() => {
              setErrorMessage(null);
              setConfirmingDelete(true);
            }}
            disabled={isPending}
            aria-pressed={true}
            className="min-h-[44px] w-full sm:w-auto"
          >
            <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
            <span>Tersimpan di Tracker ✓</span>
          </Button>
        )}

        {isSaved ? (
          <Link
            href="/tracker"
            className={buttonVariants({
              variant: "ghost",
              size: "lg",
              className: "min-h-[44px] w-full text-[#0F766E] hover:bg-[#F0FDFA] sm:w-auto",
            })}
          >
            <span>Lihat di Tracker</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {errorMessage ? (
        <p role="alert" className="text-xs font-medium text-[#BE123C]">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
