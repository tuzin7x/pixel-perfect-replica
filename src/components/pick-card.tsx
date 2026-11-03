import type { ReactNode } from "react";
import { CircleCheck, ChevronRight } from "lucide-react";
import type { PickTier } from "@/lib/pick-display";
import type { EvidenceLevel } from "@/lib/engine/evidence-level";
import { EvidenceBars } from "@/components/evidence-bars";

export function TeamLogo({ url, name, size = "size-8" }: { url: string | null | undefined; name: string; size?: string }) {
  return url && /^https:\/\//i.test(url) ? (
    <img src={url} alt="" loading="lazy" className={size + " shrink-0 object-contain"} />
  ) : <span aria-hidden="true" className={size + " flex shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-semibold text-muted-foreground"}>
    {name === "A definir" ? "?" : name.slice(0, 2).toUpperCase()}
  </span>;
}

/**
 * Shared closed-card body for fixtures and Polymarket-only games. Contains
 * only: tournament/format/status, teams, the dominant pick, a short time.
 * Everything else lives in the details view opened by the wrapper.
 */
export function PickCardBody({
  tournament, format, badges, team1, team2, center, pickName, pickTier, pickLabel, pickLevel, pickPending,
  pickCaption, when, timer, highlight,
}: {
  tournament: string;
  format: string | null | undefined;
  badges?: ReactNode;
  team1: { name: string; logo?: string | null | undefined };
  team2: { name: string; logo?: string | null | undefined };
  center?: ReactNode;
  pickName: string | null;
  pickTier: PickTier;
  pickLabel: string;
  pickLevel: EvidenceLevel;
  pickPending?: string | null;
  pickCaption?: string | undefined;
  when: ReactNode;
  timer?: ReactNode;
  highlight?: boolean | undefined;
}) {
  return (
    <div className={"flex h-full min-w-0 flex-col gap-2 rounded-lg border bg-surface p-3 text-left transition-colors group-hover:border-primary/50 group-hover:bg-surface-raised " +
      (highlight ? "border-primary/50" : "border-border/70")}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[10px] text-muted-foreground" title={tournament}>
          {tournament}{format ? " · " + format : ""}
        </span>
        <div className="flex shrink-0 items-center gap-1">{badges}</div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <TeamLogo url={team1.logo} name={team1.name} size="size-6" />
          <span className="min-w-0 truncate text-xs font-semibold" title={team1.name}>{team1.name}</span>
        </div>
        <span className="text-center text-[10px] font-semibold tabular-nums text-muted-foreground">{center ?? "vs"}</span>
        <div className="flex min-w-0 flex-row-reverse items-center gap-1.5">
          <TeamLogo url={team2.logo} name={team2.name} size="size-6" />
          <span className="min-w-0 truncate text-right text-xs font-semibold" title={team2.name}>{team2.name}</span>
        </div>
      </div>
      <PickBlock pickName={pickName} pickTier={pickTier} pickLabel={pickLabel} pickLevel={pickLevel}
        pickPending={pickPending} pickCaption={pickCaption} />
      <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span className="min-w-0 truncate tabular-nums">{when}</span>
        <div className="flex shrink-0 items-center gap-2">
          {timer}
          <span className="inline-flex items-center font-semibold text-primary">Ver análise<ChevronRight className="size-3" aria-hidden="true" /></span>
        </div>
      </div>
    </div>
  );
}

/** Class names for the pick: vivid green ONLY when a team is selected. */
export function pickClasses(hasPick: boolean) {
  return hasPick
    ? { box: "border-pick/50 bg-pick/10", name: "text-pick text-lg sm:text-xl", icon: "text-pick" }
    : { box: "border-border/60 bg-muted/10", name: "text-muted-foreground text-sm", icon: "text-muted-foreground" };
}

export function PickBlock({ pickName, pickTier, pickLabel, pickLevel, pickPending, pickCaption }: {
  pickName: string | null; pickTier: PickTier; pickLabel: string; pickLevel: EvidenceLevel;
  pickPending?: string | null | undefined; pickCaption?: string | undefined;
}) {
  const c = pickClasses(Boolean(pickName));
  return (
    <div data-pick={pickName ? "selected" : "none"}
      className={"flex min-h-[4.25rem] flex-1 flex-col justify-center rounded-md border px-2.5 py-2 " + c.box}>
      <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
        Palpite CS2 Intelligence{pickCaption ? " · " + pickCaption : ""}
      </p>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        {pickName && <CircleCheck className={"size-4 shrink-0 " + c.icon} aria-hidden="true" />}
        <p className={"min-w-0 break-words font-display font-bold uppercase leading-tight " + c.name}>
          {pickName ?? pickPending ?? "Sem palpite fundamentado"}
        </p>
        {pickName && <EvidenceBars level={pickTier === "none" ? 0 : pickLevel} legend detail={pickLabel} />}
      </div>
    </div>
  );
}
