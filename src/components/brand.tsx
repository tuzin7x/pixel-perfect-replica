import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

/** Original vector identity: a cut 7 and intersecting X form a rising signal.
 * Pure SVG, no image download and no animation loops.
 */
export function Monogram({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="46" height="46" rx="12" fill="#111116" stroke="#37323a" />
      <path d="M11 13.5H32.5L21 34" fill="none" stroke="#f4f4f5"
        strokeWidth="5.2" strokeLinecap="square" strokeLinejoin="miter" />
      <path d="M27 24L38 35M38 24L27 35" fill="none" stroke="#ff454b"
        strokeWidth="4.2" strokeLinecap="square" />
      <path d="M10 39.5H19" stroke="#ff454b" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="37.5" cy="10.5" r="2.1" fill="#ff454b" />
    </svg>
  );
}

export function Brand({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link to="/" className={cn("group flex min-h-11 min-w-0 items-center gap-2.5", className)}>
      <Monogram className={cn("brand-mark shrink-0", compact ? "size-8" : "size-10")} />
      <span className="min-w-0 leading-tight">
        <span className={cn("block truncate font-bold tracking-[-0.035em] text-foreground", compact ? "text-base" : "text-lg")}>
          <span className="text-[#ff454b]">7x</span> Intelligence
        </span>
        {!compact && (
          <span className="block text-[10px] font-medium uppercase tracking-[0.19em] text-muted-foreground">
            Market Intelligence
          </span>
        )}
        <span className="sr-only"> — início</span>
      </span>
    </Link>
  );
}
