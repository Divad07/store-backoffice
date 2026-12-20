import { cn } from "@/lib/utils";

/**
 * The AST logo: a solid A on deep teal, with the gold family seal in the corner.
 * `inverse` is the white tile for use on the brand colour.
 */
export function StoreMark({ size = 28, inverse, className }: { size?: number; inverse?: boolean; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={cn("shrink-0", className)} aria-hidden>
      <rect width="40" height="40" rx="9" fill={inverse ? "#FFFFFF" : "var(--brand)"} />
      <path fill={inverse ? "var(--brand)" : "#FFFFFF"} fillRule="evenodd" d="M17.6 8H22.4L32 32H26.4L24.5 27H15.5L13.6 32H8ZM17.1 22.6H22.9L20 15Z" />
      <rect x="27" y="8" width="5" height="5" rx="1.2" fill="var(--brand-gold)" />
    </svg>
  );
}
