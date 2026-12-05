"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/components/ui/cn";

export interface CopyJobLinkButtonProps {
  jobTitle: string;
  companyName: string;
  className?: string;
}

export function CopyJobLinkButton({ jobTitle, companyName, className }: CopyJobLinkButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleShareOrCopy() {
    if (typeof window === "undefined") {
      return;
    }
    const url = window.location.href;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${jobTitle} — ${companyName} | LamarIn`,
          url,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user dismissed native share or browser blocked it
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      } catch {
        // Ignore clipboard denial cleanly
      }
    }
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="lg"
      onClick={() => void handleShareOrCopy()}
      className={cn("min-h-[44px] w-full sm:w-auto", className)}
    >
      {copied ? (
        <>
          <Check className="h-4 w-4 text-[#15803D]" aria-hidden="true" />
          <span>Tautan Disalin</span>
        </>
      ) : (
        <>
          <Share2 className="h-4 w-4" aria-hidden="true" />
          <span>Bagikan Lowongan</span>
        </>
      )}
    </Button>
  );
}
