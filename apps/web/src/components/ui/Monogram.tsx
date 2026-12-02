import { cn } from "./cn";
import { extractInitials } from "./initials";

export type MonogramSize = "sm" | "md" | "lg";

interface MonogramPalette {
  name: "teal" | "sky" | "emerald" | "slate" | "amber";
  classes: string;
}

const MONOGRAM_PALETTES: readonly [
  MonogramPalette,
  MonogramPalette,
  MonogramPalette,
  MonogramPalette,
  MonogramPalette,
] = [
  { name: "teal", classes: "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]/70" },
  { name: "sky", classes: "bg-[#E0F2FE] text-[#0369A1] border-[#BAE6FD]" },
  { name: "emerald", classes: "bg-[#DCFCE7] text-[#15803D] border-[#86EFAC]/70" },
  { name: "slate", classes: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]/70" },
  { name: "amber", classes: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]" },
];

const SIZE_CLASSES: Record<MonogramSize, string> = {
  sm: "h-10 w-10 text-xs rounded-[10px]",
  md: "h-[42px] w-[42px] text-sm rounded-[10px]",
  lg: "h-[58px] w-[58px] text-lg rounded-xl",
};

function selectPalette(name: string): MonogramPalette {
  const normalized = name.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % MONOGRAM_PALETTES.length;
  return MONOGRAM_PALETTES[index] ?? MONOGRAM_PALETTES[0];
}

export interface MonogramProps {
  name: string;
  size?: MonogramSize;
  className?: string;
}

export function Monogram({ name, size = "md", className }: MonogramProps) {
  const palette = selectPalette(name);
  const initials = extractInitials(name);

  return (
    <div
      aria-hidden="true"
      data-palette={palette.name}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center border font-bold tracking-tight",
        palette.classes,
        SIZE_CLASSES[size],
        className,
      )}
    >
      {initials}
    </div>
  );
}
