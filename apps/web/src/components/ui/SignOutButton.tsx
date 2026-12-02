"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";

export interface SignOutButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  iconClassName?: string;
  ariaLabel?: string;
  onAfterSignOut?: () => void;
}

export function SignOutButton({
  variant = "ghost",
  size = "sm",
  className,
  iconClassName = "h-3.5 w-3.5",
  ariaLabel,
  onAfterSignOut,
}: SignOutButtonProps) {
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) {
      return;
    }
    setIsSigningOut(true);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
    } catch {
      // Proceed with client refresh so stale UI state is cleared
    } finally {
      setIsSigningOut(false);
      onAfterSignOut?.();
      router.push("/");
      router.refresh();
    }
  }

  return (
    <Button
      variant={variant}
      size={size}
      disabled={isSigningOut}
      onClick={handleSignOut}
      aria-label={ariaLabel}
      className={className}
    >
      <LogOut className={iconClassName} aria-hidden="true" />
      <span>{isSigningOut ? "Keluar..." : "Keluar"}</span>
    </Button>
  );
}
