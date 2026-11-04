import type { ReactNode } from "react";
import { CircleCheck, ChevronRight } from "lucide-react";
import type { PickTier } from "@/lib/pick-display";
import type { EvidenceLevel } from "@/lib/engine/evidence-level";
import { EvidenceBars, EVIDENCE_TEXT } from "@/components/evidence-bars";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export function TeamLogo({
  url,
  name,
  size = "size-8",
}: {
  url: string | null | undefined;
  name: string;
  size?: string;
}) {
  return url && /^https:\/\//i.test(url) ? (
    <img src={url} alt="" loading="lazy" className={size + " shrink-0 object-contain"} />
  ) : (
    <span
      aria-hidden="true"
      className={
        size +
        " flex shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted font-display text-[10px] font-bold text-muted-foreground"
      }
    >
      {name === "A definir" ? "?" : name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** One labelled metric in the card strip (model % vs market odds, never mixed). */
export function MetricCell({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: string | undefined;
  tone?: "default" | "muted";
}) {
  return (
    <div
      className="min-w-0 rounded-md border border-border/50 bg-background/40 px-2 py-1.5"
      title={hint}
    >
      <p className="truncate text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <div
        className={
          "truncate font-mono text-xs font-semibold tabular-nums " +
          (tone === "muted" ? "text-muted-foreground" : "text-foreground")
        }
      >
        {value}
      </div>
      {hint && <span className="sr-only">{hint}</span>}
    </div>
  );
}

/**
 * Shared closed-card body for fixtures and Polymarket-only games ("Pro
 * Terminal" layout): tournament/stage/format and status on top, teams with
 * logos, the dominant pick, then a strip with model probability and market
 * odds in separate cells. Evidence, history and explanations live in the
 * detail view opened by the wrapper.
 */
export function PickCardBody({
  tournament,
  stage,
  format,
  badges,
  team1,
  team2,
  center,
  pickName,
  pickTier,
  pickLabel,
  pickLevel,
  pickPending,
  pickCaption,
  metrics,
  when,
  timer,
  highlight,
  layout = "card",
  live,
}: {
  tournament: string;
  stage?: string | null | undefined;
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
  metrics?: ReactNode;
  when: ReactNode;
  timer?: ReactNode;
  highlight?: boolean | undefined;
  /** "row" = dense horizontal list line (Painel); "card" = grid card. */
  layout?: "card" | "row";
  live?: boolean | undefined;
}) {
  const pickedSide =
    pickName === null ? null : pickName === team1.name ? 1 : pickName === team2.name ? 2 : null;
  if (layout === "row")
    return (
      <PickRowBody
        {...{
          tournament,
          stage,
          format,
          badges,
          team1,
          team2,
          center,
          pickName,
          pickTier,
          pickLabel,
          pickLevel,
          pickPending,
          pickCaption,
          metrics,
          when,
          timer,
          highlight,
          live,
          pickedSide,
        }}
      />
    );
  return (
    <div
      className={
        "flex h-full min-w-0 flex-col gap-2.5 rounded-lg border bg-hud p-3 text-left shadow-[var(--shadow-card)] transition-[border-color,box-shadow] group-hover:border-primary/60 group-hover:shadow-glow " +
        (highlight ? "border-primary/50" : "border-border/70")
      }
    >
      <div className="flex min-w-0 items-center gap-2">
        {format && (
          <span className="shrink-0 rounded border border-border/70 bg-background/60 px-1.5 py-0.5 font-mono text-[9px] font-bold text-foreground/90">
            {format}
          </span>
        )}
        <span
          className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground"
          title={tournament + (stage ? " · " + stage : "")}
        >
          <span className="font-medium text-foreground/80">{tournament}</span>
          {stage ? " · " + stage : ""}
        </span>
        <div className="flex shrink-0 items-center gap-1">{badges}</div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <TeamSide name={team1.name} logo={team1.logo} picked={pickedSide === 1} />
        <span className="rounded bg-background/60 px-1.5 py-0.5 text-center font-mono text-[10px] font-bold tabular-nums text-muted-foreground">
          {center ?? "vs"}
        </span>
        <TeamSide name={team2.name} logo={team2.logo} picked={pickedSide === 2} reverse />
      </div>
      <PickBlock
        pickName={pickName}
        pickTier={pickTier}
        pickLabel={pickLabel}
        pickLevel={pickLevel}
        pickPending={pickPending}
        pickCaption={pickCaption}
      />
      {metrics && <div className="grid grid-cols-2 gap-1.5">{metrics}</div>}
      <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-2 text-[10px] text-muted-foreground">
        <span className="min-w-0 truncate tabular-nums">{when}</span>
        <div className="flex shrink-0 items-center gap-2">
          {timer}
          <span className="inline-flex items-center font-semibold text-primary">
            Análise
            <ChevronRight className="size-3" aria-hidden="true" />
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Dense horizontal match line (sportsbook-style list). Same data and rules
 * as the card: pick from `pickName` only, model vs market in separate cells.
 * Desktop: when/status | tournament + stacked teams | 7x Bot pick | metrics | open.
 * Mobile: meta line, stacked teams with score/time, then pick and metrics.
 */
function PickRowBody({
  tournament,
  stage,
  format,
  badges,
  team1,
  team2,
  center,
  pickName,
  pickTier,
  pickLabel,
  pickLevel,
  pickPending,
  pickCaption,
  metrics,
  when,
  timer,
  highlight,
  live,
  pickedSide,
}: {
  tournament: string;
  stage?: string | null | undefined;
  format: string | null | undefined;
  badges?: ReactNode;
  team1: { name: string; logo?: string | null | undefined };
  team2: { name: string; logo?: string | null | undefined };
  center?: ReactNode;
  pickName: string | null;
  pickTier: PickTier;
  pickLabel: string;
  pickLevel: EvidenceLevel;
  pickPending?: string | null | undefined;
  pickCaption?: string | undefined;
  metrics?: ReactNode;
  when: ReactNode;
  timer?: ReactNode;
  highlight?: boolean | undefined;
  live?: boolean | undefined;
  pickedSide: 1 | 2 | null;
}) {
  const level: EvidenceLevel = pickTier === "none" ? 0 : pickLevel;
  const score = center !== undefined && center !== null && center !== "vs" ? center : null;
  const meta = (
    <span className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
      {format && (
        <span className="shrink-0 rounded border border-border/70 bg-background/60 px-1 py-px font-mono text-[9px] font-bold text-foreground/90">
          {format}
        </span>
      )}
      <span className="min-w-0 truncate" title={tournament + (stage ? " · " + stage : "")}>
        <span className="font-medium text-foreground/80">{tournament}</span>
        {stage ? " · " + stage : ""}
      </span>
    </span>
  );
  return (
    <div
      className={
        "relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 px-3 py-2.5 text-left transition-colors group-hover:bg-surface-raised group-focus-visible:bg-surface-raised md:grid-cols-[6.75rem_minmax(0,1fr)_minmax(0,12.5rem)_minmax(0,13rem)_1rem] md:items-center md:gap-x-4 " +
        (highlight ? "bg-primary/[0.04]" : "")
      }
    >
      <span
        aria-hidden="true"
        className={
          "absolute inset-y-0 left-0 w-0.5 " +
          (live ? "bg-destructive" : pickName ? "bg-pick/70" : "bg-transparent")
        }
      />
      {/* mobile meta line */}
      <div className="col-span-2 flex min-w-0 items-center justify-between gap-2 md:hidden">
        {meta}
        <div className="flex shrink-0 items-center gap-1">{badges}</div>
      </div>
      {/* desktop: when / status */}
      <div className="hidden min-w-0 flex-col gap-1 md:flex">
        {score && (
          <span className="font-mono text-lg font-bold leading-none tabular-nums text-foreground">
            {score}
          </span>
        )}
        <span className="font-mono text-[11px] font-semibold leading-tight tabular-nums text-foreground/90">
          {when}
        </span>
        {timer && <span className="text-[10px]">{timer}</span>}
        <div className="flex flex-wrap gap-1">{badges}</div>
      </div>
      {/* teams */}
      <div className="min-w-0 space-y-1">
        <div className="hidden md:block">{meta}</div>
        {(
          [
            [team1, 1],
            [team2, 2],
          ] as const
        ).map(([t, side]) => (
          <div key={side} className="flex min-w-0 items-center gap-2">
            <TeamLogo url={t.logo} name={t.name} size="size-5" />
            <span
              className={
                "min-w-0 truncate text-sm " +
                (pickedSide === side ? "font-bold text-pick" : "font-medium text-foreground")
              }
              title={t.name}
            >
              {t.name}
            </span>
            {pickedSide === side && (
              <CircleCheck className="size-3.5 shrink-0 text-pick" aria-label="Escolha do 7x Bot" />
            )}
          </div>
        ))}
      </div>
      {/* mobile: score / time */}
      <div className="flex flex-col items-end justify-center gap-0.5 text-right md:hidden">
        {score ? (
          <span className="rounded bg-background/70 px-1.5 py-0.5 font-mono text-sm font-bold tabular-nums">
            {score}
          </span>
        ) : (
          <span className="font-mono text-[11px] font-semibold tabular-nums">{when}</span>
        )}
        {timer && <span className="text-[10px]">{timer}</span>}
      </div>
      {/* 7x Bot pick */}
      <div
        data-pick={pickName ? "selected" : "none"}
        className={
          "col-span-2 flex min-w-0 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 md:col-span-1 " +
          (pickName ? "border-pick/45 bg-pick/10" : "border-border/60 bg-background/30")
        }
      >
        <div className="min-w-0">
          <p className="truncate text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
            {pickPending?.startsWith("Tendência:") ? "Leitura 7x Bot" : "7x Bot"}
            {pickCaption ? " · " + pickCaption : ""}
          </p>
          <p
            className={
              "truncate font-display text-sm font-bold uppercase leading-tight " +
              (pickName ? "text-pick" : "text-muted-foreground")
            }
          >
            {pickName ?? pickPending ?? "Sem palpite fundamentado"}
          </p>
        </div>
        {pickName && (
          <TooltipProvider delayDuration={150}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <EvidenceBars level={level} detail={pickLabel} />
                </span>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                className="max-w-[16rem] border border-border bg-popover text-popover-foreground"
              >
                <p className="font-semibold">
                  {EVIDENCE_TEXT[level]} · {pickLabel}
                </p>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  Barras medem a evidência verificada antes do jogo, não a chance de vitória.
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </div>
      {metrics && (
        <div className="col-span-2 grid grid-cols-2 gap-1.5 md:col-span-1">{metrics}</div>
      )}
      <ChevronRight
        className="hidden size-4 text-muted-foreground transition-colors group-hover:text-primary md:block"
        aria-hidden="true"
      />
    </div>
  );
}

function TeamSide({
  name,
  logo,
  picked,
  reverse,
}: {
  name: string;
  logo?: string | null | undefined;
  picked: boolean;
  reverse?: boolean;
}) {
  return (
    <div
      className={
        "flex min-w-0 items-center gap-2 " + (reverse ? "flex-row-reverse text-right" : "")
      }
    >
      <TeamLogo url={logo} name={name} size="size-8" />
      <span
        className={
          "min-w-0 truncate text-sm font-semibold " + (picked ? "text-pick" : "text-foreground")
        }
        title={name}
      >
        {name}
      </span>
    </div>
  );
}

/** Class names for the pick: vivid violet ONLY when a team is selected. */
export function pickClasses(hasPick: boolean) {
  return hasPick
    ? { box: "border-pick/50 bg-pick/10", name: "text-pick text-lg sm:text-xl", icon: "text-pick" }
    : {
        box: "border-border/60 bg-muted/10",
        name: "text-muted-foreground text-sm",
        icon: "text-muted-foreground",
      };
}

export function PickBlock({
  pickName,
  pickTier,
  pickLabel,
  pickLevel,
  pickPending,
  pickCaption,
}: {
  pickName: string | null;
  pickTier: PickTier;
  pickLabel: string;
  pickLevel: EvidenceLevel;
  pickPending?: string | null | undefined;
  pickCaption?: string | undefined;
}) {
  const c = pickClasses(Boolean(pickName));
  const level: EvidenceLevel = pickTier === "none" ? 0 : pickLevel;
  return (
    <div
      data-pick={pickName ? "selected" : "none"}
      className={
        "flex min-h-[3.75rem] flex-1 flex-col justify-center rounded-md border px-2.5 py-2 " + c.box
      }
    >
      <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
        {pickPending?.startsWith("Tendência:") ? "Leitura do 7x Bot" : "Palpite 7x Intelligence"}
        {pickCaption ? " · " + pickCaption : ""}
      </p>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        {pickName && <CircleCheck className={"size-4 shrink-0 " + c.icon} aria-hidden="true" />}
        <p
          className={"min-w-0 break-words font-display font-bold uppercase leading-tight " + c.name}
        >
          {pickName ?? pickPending ?? "Sem palpite fundamentado"}
        </p>
        {pickName && (
          <TooltipProvider delayDuration={150}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="ml-auto inline-flex">
                  <EvidenceBars level={level} legend detail={pickLabel} />
                </span>
              </TooltipTrigger>
              <TooltipContent
                side="top"
                className="max-w-[16rem] border border-border bg-popover text-popover-foreground"
              >
                <p className="font-semibold">
                  {EVIDENCE_TEXT[level]} · {pickLabel}
                </p>
                <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                  Barras medem a evidência verificada antes do jogo, não a chance de vitória.
                  Detalhes na análise.
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </div>
    </div>
  );
}
