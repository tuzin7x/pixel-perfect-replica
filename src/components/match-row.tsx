import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { PickTier } from "@/lib/pick-display";
import type { EvidenceLevel } from "@/lib/engine/evidence-level";
import { EvidenceBars, EVIDENCE_TEXT } from "@/components/evidence-bars";
import { TeamLogo } from "@/components/pick-card";

export type RowTeam = { name: string; logo?: string | null | undefined };
export type OddsLine = { name: string; odd: string; picked: boolean };

/**
 * 7x HUD match row (sportsbook-style). Presentational only: every value comes
 * from the caller's existing rules — pick only from `pickName`, model % only
 * when a recorded model exists, odds only for a fresh tradeable quote.
 * The whole row opens the detail via `overlay` (a stretched link/button);
 * `action` sits above it so it stays independently clickable.
 */
export function MatchRowView({
  tournament,
  stage,
  format,
  badges,
  team1,
  team2,
  score,
  when,
  timer,
  live,
  highlight,
  pickName,
  pickTier,
  pickLabel,
  pickLevel,
  pickPending,
  pickCaption,
  modelPct,
  modelHint,
  odds,
  oddsLabel,
  oddsNote,
  oddsSource = "Polymarket",
  overlay,
  action,
}: {
  tournament: string;
  stage?: string | null | undefined;
  format: string | null | undefined;
  badges?: ReactNode;
  team1: RowTeam;
  team2: RowTeam;
  score: string | null;
  when: ReactNode;
  timer?: ReactNode;
  live?: boolean | undefined;
  highlight?: boolean | undefined;
  pickName: string | null;
  pickTier: PickTier;
  pickLabel: string;
  pickLevel: EvidenceLevel;
  pickPending?: string | null | undefined;
  pickCaption?: string | undefined;
  modelPct: string | null;
  modelHint?: string | undefined;
  odds: OddsLine[] | null;
  oddsLabel: string;
  /** Risk label (e.g. bot pick is the market underdog); never a value claim. */
  oddsNote?: { short: string; long: string } | null | undefined;
  oddsSource?: string;
  overlay: ReactNode;
  action?: ReactNode;
}) {
  const level: EvidenceLevel = pickTier === "none" ? 0 : pickLevel;
  const pickTeam =
    pickName === null
      ? null
      : pickName === team1.name
        ? team1
        : pickName === team2.name
          ? team2
          : { name: pickName };
  const side = (t: RowTeam, reverse?: boolean) => (
    <div
      className={
        "flex min-w-0 items-center gap-2.5 " + (reverse ? "flex-row-reverse text-right" : "")
      }
    >
      <TeamLogo url={t.logo} name={t.name} size="size-8" />
      <span
        className={
          "min-w-0 truncate font-display text-[15px] font-bold " +
          (pickName === t.name ? "text-pick" : "text-foreground")
        }
        title={t.name}
      >
        {t.name}
      </span>
    </div>
  );
  return (
    <div
      className={
        "group @container relative isolate rounded-xl border bg-hud px-3 py-3 transition-[border-color,box-shadow] hover:border-primary/60 hover:shadow-glow focus-within:border-primary/60 md:px-4 " +
        (live ? "border-destructive/35" : highlight ? "border-primary/45" : "border-border/70")
      }
    >
      {overlay}
      <div className="pointer-events-none relative grid min-w-0 grid-cols-1 gap-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @2xl:items-center @3xl:grid-cols-[minmax(0,1fr)_minmax(0,11.5rem)_minmax(0,9.5rem)_auto] @3xl:gap-3 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,13rem)_minmax(0,11rem)_auto] @5xl:gap-4">
        {/* match */}
        <div className="min-w-0 @2xl:col-span-3 @3xl:col-span-1">
          <div className="flex min-w-0 items-center gap-1.5">
            {badges}
            {format && (
              <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground/90">
                {format}
              </span>
            )}
            <span
              className="min-w-0 truncate text-[11px] text-muted-foreground"
              title={tournament + (stage ? " — " + stage : "")}
            >
              <span className="font-medium text-foreground/85">{tournament}</span>
              {stage ? " — " + stage : ""}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-3">
            {side(team1)}
            <div className="flex flex-col items-center">
              <span
                className={
                  "min-w-[4.25rem] rounded-lg border px-2.5 py-1 text-center font-mono text-lg font-bold tabular-nums " +
                  (score
                    ? "border-border/80 bg-background/70 text-foreground"
                    : "border-border/50 bg-background/40 text-sm text-muted-foreground")
                }
              >
                {score ?? "vs"}
              </span>
            </div>
            {side(team2, true)}
          </div>
          <div className="mt-1.5 flex min-w-0 items-center justify-center gap-2 text-[11px] text-muted-foreground">
            <span className="truncate tabular-nums">{when}</span>
            {timer}
            {live && (
              <span className="inline-flex items-center gap-1 font-semibold text-success">
                <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                Live
              </span>
            )}
          </div>
        </div>

        {/* 7x Bot pick */}
        <div
          data-pick={pickName ? "selected" : "none"}
          className={
            "min-w-0 rounded-lg border px-3 py-2 " +
            (pickName ? "border-pick/45 bg-pick/[0.08]" : "border-border/60 bg-background/30")
          }
        >
          <p className="truncate text-[11px] font-semibold text-foreground/90">
            {pickPending?.startsWith("Tendência:") ? "Leitura 7x Bot" : "Palpite 7x Bot"}
            {pickCaption ? (
              <span className="font-normal text-muted-foreground"> · {pickCaption}</span>
            ) : null}
          </p>
          <div className="mt-1 flex min-w-0 items-center gap-2">
            {pickTeam && <TeamLogo url={pickTeam.logo} name={pickTeam.name} size="size-6" />}
            <span
              className={
                "min-w-0 flex-1 truncate font-display text-sm font-bold " +
                (pickName ? "text-pick" : "text-muted-foreground")
              }
            >
              {pickName ?? pickPending ?? "Sem palpite fundamentado"}
            </span>
            {pickName && modelPct && (
              <span
                className="shrink-0 rounded-md bg-success/15 px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums text-success"
                title={modelHint}
              >
                {modelPct}
              </span>
            )}
          </div>
          {pickName && (
            <p
              className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"
              title={EVIDENCE_TEXT[level] + " · " + pickLabel}
            >
              <EvidenceBars level={level} detail={pickLabel} />
              <span className="truncate">{modelPct ? "Modelo · não usa odds" : pickLabel}</span>
            </p>
          )}
        </div>

        {/* market odds */}
        <div className="min-w-0 rounded-lg border border-border/60 bg-background/30 px-3 py-2">
          <p className="text-[11px] font-semibold text-foreground/90">Odds ({oddsSource})</p>
          {odds ? (
            <dl className="mt-1 space-y-0.5">
              {odds.map((o) => (
                <div key={o.name} className="flex min-w-0 items-baseline justify-between gap-2">
                  <dt
                    className={
                      "min-w-0 truncate text-[11px] " +
                      (o.picked ? "font-semibold text-pick" : "text-muted-foreground")
                    }
                  >
                    {o.name}
                  </dt>
                  <dd className="font-mono text-xs font-bold tabular-nums">{o.odd}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">{oddsLabel}</p>
          )}
          {oddsNote && (
            <p className="mt-1 text-[10px] font-semibold text-warning" title={oddsNote.long}>
              ⚠ {oddsNote.short}
              <span className="sr-only">. {oddsNote.long}</span>
            </p>
          )}
        </div>

        {/* action */}
        <div className="pointer-events-auto relative z-10 flex items-center justify-end gap-2">
          {action}
          <ChevronRight
            className="hidden size-4 text-muted-foreground transition-colors group-hover:text-primary @5xl:block"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  );
}

type RowProps = Parameters<typeof MatchRowView>[0];

/**
 * Upcoming-schedule line: deliberately lighter than the live card — no card
 * frame (it lives in a day-grouped list), time first, teams on one line, the
 * 7x Bot pick as a compact chip, odds inline and a small "Palpitar" action.
 */
export function ScheduleRowView({
  tournament,
  stage,
  format,
  badges,
  team1,
  team2,
  time,
  timer,
  highlight,
  pickName,
  pickTier,
  pickLabel,
  pickLevel,
  pickPending,
  modelPct,
  modelHint,
  odds,
  oddsLabel,
  oddsNote,
  overlay,
  action,
}: Omit<RowProps, "score" | "when" | "live"> & { time: string }) {
  const level: EvidenceLevel = pickTier === "none" ? 0 : pickLevel;
  return (
    <div
      className={
        "group @container relative isolate px-3 py-2.5 transition-colors hover:bg-surface-raised focus-within:bg-surface-raised " +
        (highlight ? "bg-primary/[0.05]" : "")
      }
    >
      {overlay}
      <div className="pointer-events-none relative grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 @2xl:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,11rem)_minmax(0,8rem)_auto]">
        <div className="flex flex-col items-start">
          <span className="font-mono text-base font-bold tabular-nums leading-none">{time}</span>
          {timer && (
            <span className="mt-1 block max-w-full truncate whitespace-nowrap text-[10px] [&_*]:whitespace-nowrap">
              {timer}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
            {badges}
            {format && (
              <span className="shrink-0 rounded border border-border/70 px-1 font-mono font-bold text-foreground/80">
                {format}
              </span>
            )}
            <span className="min-w-0 truncate" title={tournament + (stage ? " — " + stage : "")}>
              {tournament}
              {stage ? " — " + stage : ""}
            </span>
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-2 text-sm">
            <TeamLogo url={team1.logo} name={team1.name} size="size-5" />
            <span
              className={
                "min-w-0 truncate " +
                (pickName === team1.name ? "font-bold text-pick" : "font-medium")
              }
            >
              {team1.name}
            </span>
            <span className="shrink-0 text-[10px] font-semibold uppercase text-muted-foreground">
              vs
            </span>
            <span
              className={
                "min-w-0 truncate " +
                (pickName === team2.name ? "font-bold text-pick" : "font-medium")
              }
            >
              {team2.name}
            </span>
            <TeamLogo url={team2.logo} name={team2.name} size="size-5" />
          </div>
        </div>
        <div
          className={
            "col-span-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-xs @2xl:col-span-1 " +
            (pickName ? "bg-pick/10" : "bg-background/30")
          }
          title={pickName ? EVIDENCE_TEXT[level] + " · " + pickLabel : undefined}
        >
          <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">
            {pickPending?.startsWith("Tendência:") ? "Leitura 7x" : "7x Bot"}
          </span>
          <span
            className={
              "min-w-0 flex-1 truncate font-display font-bold " +
              (pickName ? "text-pick" : "text-muted-foreground")
            }
          >
            {pickName ?? pickPending ?? "Sem palpite"}
          </span>
          {pickName &&
            (modelPct ? (
              <span
                className="shrink-0 rounded bg-success/15 px-1 font-mono text-[11px] font-bold text-success"
                title={modelHint}
              >
                {modelPct}
              </span>
            ) : (
              <EvidenceBars level={level} detail={pickLabel} />
            ))}
        </div>
        <div className="hidden min-w-0 text-[11px] @2xl:block">
          {odds ? (
            odds.map((o) => (
              <div key={o.name} className="flex justify-between gap-2">
                <span className={"truncate " + (o.picked ? "text-pick" : "text-muted-foreground")}>
                  {o.name}
                </span>
                <span className="font-mono font-semibold tabular-nums">{o.odd}</span>
              </div>
            ))
          ) : (
            <span className="font-mono text-muted-foreground">{oddsLabel}</span>
          )}
          {oddsNote && (
            <p className="mt-0.5 text-[10px] font-semibold text-warning" title={oddsNote.long}>
              ⚠ {oddsNote.short}
              <span className="sr-only">. {oddsNote.long}</span>
            </p>
          )}
        </div>
        <div className="pointer-events-auto relative z-10 col-span-2 flex justify-end @2xl:col-span-1">
          {action}
        </div>
      </div>
    </div>
  );
}

/** Live card or schedule line, same data contract. */
export function AdaptiveRow({
  variant,
  time,
  ...p
}: RowProps & { variant: "live" | "schedule"; time: string }) {
  if (variant === "schedule") {
    const { score: _s, when: _w, live: _l, ...rest } = p;
    return <ScheduleRowView {...rest} time={time} />;
  }
  return <MatchRowView {...p} />;
}
