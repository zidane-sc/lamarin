"use client";

import { useCallback, useEffect, useState } from "react";

export function useCooldown(initialSeconds = 0) {
  const safeInitial =
    Number.isFinite(initialSeconds) && initialSeconds > 0 ? Math.floor(initialSeconds) : 0;
  const [cooldown, setCooldown] = useState(safeInitial);

  const isActive = cooldown > 0;

  useEffect(() => {
    if (!isActive) {
      return;
    }

    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isActive]);

  const startCooldown = useCallback((seconds = 60) => {
    const normalized = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    setCooldown(normalized);
  }, []);

  return { cooldown, startCooldown };
}
