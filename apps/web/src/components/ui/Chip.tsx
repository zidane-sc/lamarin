import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type ChipVariant = "neutral" | "teal" | "match" | "amber" | "rose";

const CHIP_VARIANT_CLASSES: Record<ChipVariant, string> = {
  neutral: "bg-[#EEF2F6] text-[#334155] border-transparent",
  teal: "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]",
  match: "bg-[#DCFCE7] text-[#15803D] border-[#86EFAC]",
  amber: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
  rose: "bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]",
};

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: ChipVariant;
}

export function Chip({ className, variant = "neutral", children, ...props }: ChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-5 whitespace-nowrap",
        CHIP_VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
