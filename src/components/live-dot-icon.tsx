import { forwardRef } from "react";
import type { LucideIcon } from "lucide-react";

/** Blinking red "live" signal used as the icon of the Ao vivo destination (owner 2026-11-24). */
export const LiveDotIcon = forwardRef<SVGSVGElement, { className?: string }>(function LiveDotIcon({ className }, ref) {
  return (
    <svg ref={ref} viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" className="animate-ping fill-red-500/40 [transform-origin:center] motion-reduce:animate-none" />
      <circle cx="12" cy="12" r="5" className="fill-red-500" />
    </svg>
  );
}) as unknown as LucideIcon;
