import { useId } from "react";
import { Chip } from "./Chip";
import { cn } from "./cn";

/**
 * Shared 64×64 vector geometry for the LamarIn brand mark:
 * Architectural "L" frame cradling a precision upward-right career launch arrow.
 * Reused across React UI components and Canvas share cards so all surfaces stay in sync.
 */
export const BRAND_MARK_VIEWBOX = "0 0 64 64";

export const BRAND_MARK_L_PATH =
  "M14 16.5C14 15.12 15.12 14 16.5 14H21C22.38 14 23.5 15.12 23.5 16.5V38.75C23.5 39.72 24.28 40.5 25.25 40.5H47.5C48.88 40.5 50 41.62 50 43V47.5C50 48.88 48.88 50 47.5 50H18.5C16.01 50 14 47.99 14 45.5V16.5Z";

export const BRAND_MARK_ARROW_PATH =
  "M31 17.1C31 15.39 32.39 14 34.1 14H47.5C48.88 14 50 15.12 50 16.5V29.9C50 31.61 48.61 33 46.9 33C45.19 33 43.8 31.61 43.8 29.9V24.58L35.89 32.49C34.68 33.7 32.72 33.7 31.51 32.49C30.3 31.28 30.3 29.32 31.51 28.11L39.42 20.2H34.1C32.39 20.2 31 18.81 31 17.1Z";

const BRAND_MARK_KNOCKOUT_OUTER_PATH =
  "M15 0H49C57.284 0 64 6.716 64 15V49C64 57.284 57.284 64 49 64H15C6.716 64 0 57.284 0 49V15C0 6.716 6.716 0 15 0Z";

export type BrandMarkVariant = "primary" | "dark" | "mono-dark" | "mono-white";

export interface BrandMarkProps {
  size?: number;
  variant?: BrandMarkVariant;
  decorative?: boolean;
  label?: string;
  className?: string;
}

export function BrandMark({
  size = 36,
  variant = "primary",
  decorative = false,
  label = "LamarIn",
  className,
}: BrandMarkProps) {
  const uid = useId();
  const bgGradientId = `${uid}-bg`;
  const arrowGradientId = `${uid}-arrow`;

  if (variant === "mono-dark" || variant === "mono-white") {
    const fillColor = variant === "mono-dark" ? "#111827" : "#FFFFFF";
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={BRAND_MARK_VIEWBOX}
        width={size}
        height={size}
        fill="none"
        className={cn("shrink-0", className)}
        aria-hidden={decorative ? true : undefined}
        focusable={decorative ? "false" : undefined}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : label}
      >
        {!decorative ? <title>{label}</title> : null}
        <path
          fill={fillColor}
          fillRule="evenodd"
          clipRule="evenodd"
          d={`${BRAND_MARK_KNOCKOUT_OUTER_PATH} ${BRAND_MARK_L_PATH} ${BRAND_MARK_ARROW_PATH}`}
        />
      </svg>
    );
  }

  const isDark = variant === "dark";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={BRAND_MARK_VIEWBOX}
      width={size}
      height={size}
      fill="none"
      className={cn("shrink-0", className)}
      aria-hidden={decorative ? true : undefined}
      focusable={decorative ? "false" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
    >
      {!decorative ? <title>{label}</title> : null}
      <defs>
        {isDark ? (
          <linearGradient
            id={bgGradientId}
            x1="0"
            y1="0"
            x2="64"
            y2="64"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#042F2E" />
            <stop offset="100%" stopColor="#134E4A" />
          </linearGradient>
        ) : (
          <linearGradient
            id={bgGradientId}
            x1="4"
            y1="2"
            x2="60"
            y2="62"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#148F85" />
            <stop offset="52%" stopColor="#0F766E" />
            <stop offset="100%" stopColor="#0A5A54" />
          </linearGradient>
        )}
        <linearGradient
          id={arrowGradientId}
          x1="31"
          y1="33"
          x2="50"
          y2="14"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2DD4BF" />
          <stop offset="100%" stopColor="#99F6E4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${bgGradientId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="14.25"
        fill="none"
        stroke={isDark ? "#99F6E4" : "#FFFFFF"}
        strokeOpacity={isDark ? 0.28 : 0.14}
        strokeWidth="1.5"
      />
      <path d={BRAND_MARK_L_PATH} fill="#FFFFFF" />
      <path d={BRAND_MARK_ARROW_PATH} fill={`url(#${arrowGradientId})`} />
    </svg>
  );
}

export type BrandWordmarkSize = "xs" | "sm" | "md" | "lg";

const WORDMARK_SIZE_CLASSES: Record<BrandWordmarkSize, string> = {
  xs: "text-[14px]",
  sm: "text-[16px]",
  md: "text-[17px]",
  lg: "text-[22px]",
};

export interface BrandWordmarkProps {
  surface?: "light" | "dark";
  size?: BrandWordmarkSize;
  className?: string;
}

export function BrandWordmark({ surface = "light", size = "md", className }: BrandWordmarkProps) {
  const isDark = surface === "dark";
  return (
    <span
      className={cn(
        "font-extrabold leading-none tracking-[-0.03em]",
        WORDMARK_SIZE_CLASSES[size],
        isDark ? "text-white" : "text-[#111827]",
        className,
      )}
    >
      Lamar
      <span className={isDark ? "text-[#2DD4BF]" : "text-[#0F766E]"}>In</span>
    </span>
  );
}

export interface BrandLogoProps {
  surface?: "light" | "dark";
  markSize?: number;
  wordmarkSize?: BrandWordmarkSize;
  showBadge?: boolean;
  badgeClassName?: string;
  className?: string;
}

export function BrandLogo({
  surface = "light",
  markSize = 36,
  wordmarkSize = "md",
  showBadge = false,
  badgeClassName,
  className,
}: BrandLogoProps) {
  return (
    <span className={cn("inline-flex min-w-0 shrink-0 items-center gap-2.5", className)}>
      <BrandMark size={markSize} variant="primary" decorative />
      <BrandWordmark surface={surface} size={wordmarkSize} />
      {showBadge ? (
        <Chip variant="teal" className={badgeClassName}>
          AI Karir
        </Chip>
      ) : null}
    </span>
  );
}
