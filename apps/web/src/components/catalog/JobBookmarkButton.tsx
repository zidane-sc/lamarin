"use client";

import type { ApplicationStatus } from "@lamarin/db";
import { Bookmark, BookmarkCheck, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@/components/ui/cn";

export interface SavedBookmarkRef {
  id: string;
  status: ApplicationStatus;
}

export interface JobBookmarkButtonProps {
  jobId: string;
  initialSaved?: SavedBookmarkRef | null;
  canBookmark?: boolean;
  loginHref?: string;
  onSavedChange?: (jobId: string, next: SavedBookmarkRef | null) => void;
  className?: string;
}

export function JobBookmarkButton({
  jobId,
  initialSaved = null,
  canBookmark = false,
  loginHref,
  onSavedChange,
  className,
}: JobBookmarkButtonProps) {
  const [saved, setSaved] = useState<SavedBookmarkRef | null>(initialSaved);
  const [isPending, setIsPending] = useState(false);

  useEffect(() => {
    setSaved(initialSaved);
  }, [initialSaved]);

  if (!canBookmark) {
    return (
      <Link
        href={loginHref ?? `/login?next=${encodeURIComponent(`/jobs/${jobId}`)}`}
        prefetch={false}
        aria-label="Masuk untuk menyimpan lowongan ke Pelacak"
        title="Simpan ke Pelacak Lamaran"
        className={cn(
          "inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] text-[#5B6779] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] lg:h-9 lg:w-9 lg:min-h-[36px] lg:min-w-[36px]",
          className,
        )}
      >
        <Bookmark className="h-4 w-4" aria-hidden="true" />
      </Link>
    );
  }

  async function handleToggle() {
    if (isPending) {
      return;
    }

    if (!saved) {
      const optimistic: SavedBookmarkRef = { id: "pending", status: "saved" };
      setIsPending(true);
      setSaved(optimistic);

      try {
        const res = await fetch("/api/applications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId, status: "saved" }),
        });
        const json = (await res.json().catch(() => null)) as {
          data?: { id?: string; status?: ApplicationStatus };
        } | null;

        if (!res.ok || !json?.data?.id) {
          setSaved(null);
          return;
        }
        const confirmed: SavedBookmarkRef = {
          id: json.data.id,
          status: json.data.status ?? "saved",
        };
        setSaved(confirmed);
        onSavedChange?.(jobId, confirmed);
      } catch {
        setSaved(null);
      } finally {
        setIsPending(false);
      }
      return;
    }

    if (saved.id === "pending") {
      return;
    }

    const previous = saved;
    setIsPending(true);
    setSaved(null);

    try {
      const res = await fetch(`/api/applications/${encodeURIComponent(previous.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setSaved(previous);
        return;
      }
      onSavedChange?.(jobId, null);
    } catch {
      setSaved(previous);
    } finally {
      setIsPending(false);
    }
  }

  const isSaved = Boolean(saved);

  return (
    <button
      type="button"
      onClick={() => void handleToggle()}
      disabled={isPending}
      aria-pressed={isSaved}
      aria-label={isSaved ? "Hapus dari lowongan tersimpan" : "Simpan lowongan ke Pelacak"}
      title={isSaved ? "Tersimpan di Pelacak (klik untuk lepas)" : "Simpan ke Pelacak Lamaran"}
      className={cn(
        "inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-60 lg:h-9 lg:w-9 lg:min-h-[36px] lg:min-w-[36px]",
        isSaved
          ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"
          : "border-[#E5E7EB] bg-[#F9FAFB] text-[#5B6779] hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E]",
        className,
      )}
    >
      {isPending ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : isSaved ? (
        <BookmarkCheck className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Bookmark className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
