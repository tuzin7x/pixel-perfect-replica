import { useId } from "react";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

/* Kept apart from app-shell so public pages (landing) can show the brand
 * without loading the signed-in shell, realtime stream and notifications. */

/** 7x emblem: faceted hexagon with crosshair ticks (own artwork). */
export function Monogram({ className }: { className?: string }) {
  // Unique per instance: a hidden copy must not own the gradient.
  const g = "mono-" + useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="0.55" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#4c1d95" />
        </linearGradient>
      </defs>
      <path d="M24 2 L43 13 L43 35 L24 46 L5 35 L5 13 Z" fill="#120b22" stroke={`url(#${g})`} strokeWidth="2.5" />
      <path d="M24 8 L38 16 L38 32 L24 40 L10 32 L10 16 Z" fill={`url(#${g})`} opacity="0.18" />
      <path d="M24 3v5M24 40v5M5.5 24h4.5M38 24h4.5" stroke="#c4b5fd" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M14 16h11l-7 17" fill="none" stroke="#f5f3ff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M26 23l8 9M34 23l-8 9" stroke="#c084fc" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}

export function Brand({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    // Accessible name = visible text + sr-only "início" (axe label-content-name-mismatch);
    // min-h-11: 44 px touch target on phones (designer v1).
    <Link to="/" className={cn("flex min-h-11 min-w-0 items-center gap-2.5", className)}>
      <Monogram className={cn("shrink-0 drop-shadow-[0_0_8px_#8b5cf6]", compact ? "size-8" : "size-10")} />
      <span className="min-w-0 leading-tight">
        <span className={cn("block truncate font-extrabold tracking-tight", compact ? "text-base" : "text-lg")}>
          <span className="bg-gradient-to-r from-violet-200 to-purple-500 bg-clip-text text-transparent">7x</span> Intelligence
        </span>
        {!compact && (
          <span className="block text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Terminal Pro · Arena
          </span>
        )}
        <span className="sr-only"> — início</span>
      </span>
    </Link>
  );
}
