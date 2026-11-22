import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowUpRight, CircleHelp, Info, ScanEye } from "lucide-react";

/** A single approachable information hierarchy shared by all six Terminal tabs.
 * Neutral surfaces carry facts; colour is reserved for meaningful direction/state.
 */
export const friendlyCard =
  "rounded-2xl border border-border/75 bg-card/90 p-4 shadow-sm transition-colors hover:border-primary/25 sm:p-5";
export const friendlySubcard =
  "rounded-xl border border-border/65 bg-background/55 p-3.5";
export const friendlyAction =
  "inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:border-foreground/40 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function TerminalPageIntro({
  eyebrow, title, description, icon: Icon, actions, children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  icon?: LucideIcon;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="intel-hero relative overflow-hidden rounded-2xl border border-border/70 bg-[#111318] px-5 py-6 sm:px-7 sm:py-7">
      <div className="pointer-events-none absolute right-0 top-0 h-full w-1/3 bg-gradient-to-l from-primary/[0.08] to-transparent" />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-primary">
            {Icon && <Icon className="size-4" aria-hidden="true" />} {eyebrow}
          </p>
          <h1 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl">{title}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">{description}</p>
          {children}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function TerminalExplain({
  title, children, variant = "info",
}: { title: string; children: ReactNode; variant?: "info" | "attention" }) {
  const warn = variant === "attention";
  return (
    <aside className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed ${warn
      ? "border-amber-500/25 bg-amber-500/[0.06]"
      : "border-border/70 bg-muted/25"}`}>
      {warn
        ? <CircleHelp className="mt-0.5 size-4 shrink-0 text-amber-400" aria-hidden="true" />
        : <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />}
      <div>
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 text-muted-foreground">{children}</p>
      </div>
    </aside>
  );
}

export function TerminalStat({
  label, value, footnote, icon: Icon,
}: { label: string; value: ReactNode; footnote: string; icon?: LucideIcon }) {
  return (
    <div className={friendlySubcard}>
      <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {Icon && <Icon className="size-3.5 text-primary" aria-hidden="true" />} {label}
      </p>
      <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight">{value}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{footnote}</p>
    </div>
  );
}

export function TerminalEmpty({
  title, children, action,
}: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-2xl border border-dashed border-border bg-muted/20 p-5">
      <ScanEye className="size-5 text-muted-foreground" aria-hidden="true" />
      <p className="font-semibold">{title}</p>
      <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">{children}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function TerminalMore({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 font-semibold text-primary">{children}<ArrowUpRight className="size-3.5" aria-hidden="true" /></span>;
}

export function TerminalActionLabel({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">{children}<ArrowUpRight className="size-3" aria-hidden="true" /></span>;
}
