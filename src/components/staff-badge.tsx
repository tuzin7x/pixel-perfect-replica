import type { ReactNode } from "react";
import { Crown, ShieldCheck } from "lucide-react";
import { TITLE_LABEL, TITLE_NAME, isMemberTitle } from "@/lib/staff";
import { cn } from "@/lib/utils";

/** "DEV" (owner), "ADMIN" (7x Bot) or a cosmetic cargo badge next to a nickname. */
export function StaffBadge({ owner, bot, title, className }: { owner?: boolean | undefined; bot?: boolean | undefined; title?: string | null | undefined; className?: string | undefined }) {
  if (owner) return (
    <span title="Dono e desenvolvedor do 7x Intelligence"
      className={cn("owner-badge ml-1.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 align-middle text-[9px] font-black uppercase tracking-wider text-white shadow-[0_0_10px_-1px_#d946ef]", className)}>
      <Crown className="size-2.5" aria-hidden="true" /> DEV
    </span>
  );
  if (bot) return (
    <span title="Bot oficial da plataforma"
      className={cn("ml-1.5 inline-flex items-center gap-0.5 rounded bg-fuchsia-500/20 px-1.5 py-0.5 align-middle text-[9px] font-black uppercase tracking-wider text-fuchsia-200 ring-1 ring-fuchsia-400/50", className)}>
      <ShieldCheck className="size-2.5" aria-hidden="true" /> ADMIN
    </span>
  );
  if (!isMemberTitle(title)) return null;
  const tone = { moderador: "bg-emerald-500/20 text-emerald-300 ring-emerald-400/40", vip: "bg-amber-500/20 text-amber-300 ring-amber-400/40",
    analista: "bg-sky-500/20 text-sky-300 ring-sky-400/40", membro: "bg-muted text-muted-foreground ring-border" }[title];
  return <span title={TITLE_NAME[title]} className={cn("ml-1.5 inline-flex rounded px-1.5 py-0.5 align-middle text-[9px] font-black uppercase tracking-wider ring-1", tone, className)}>{TITLE_LABEL[title]}</span>;
}

/** Animated rainbow ring + crown around the owner's avatar; passthrough for others. */
export function OwnerFrame({ owner, size, children }: { owner: boolean; size: number; children: ReactNode }) {
  if (!owner) return <>{children}</>;
  const crown = Math.max(12, Math.round(size * 0.42));
  return (
    <span className="owner-frame shrink-0" style={{ width: size, height: size }}>
      {children}
      <Crown aria-hidden="true" className="pointer-events-none absolute left-1/2 -translate-x-1/2 fill-amber-400 text-amber-300 drop-shadow-[0_0_6px_#f59e0b]"
        style={{ width: crown, height: crown, top: -crown * 0.78 }} />
    </span>
  );
}
