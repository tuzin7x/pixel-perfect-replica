import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { PickTier } from "@/lib/pick-display";
import type { EvidenceLevel } from "@/lib/engine/evidence-level";
import { BotPickSignal } from "@/components/bot-pick-signal";
import type { BotPickVisual } from "@/lib/bot-pick-presentation";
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
  botVisual,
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
  lean,
  valueBadge,
  mlPick,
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
  botVisual?: BotPickVisual | null;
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
  /** Model lean shown UNDER "Skippar" when the bot abstains (never a pick, never green). */
  lean?: { name: string; percent: number | null } | null | undefined;
  /** Odds view of the chosen pick (display only): user's odds window and model EV. */
  valueBadge?: { inWindow: boolean; ev: number | null } | null | undefined;
  /** ML model forecast recorded before kickoff (own tier/WinRate, never the bot ledger pick). */
  mlPick?: import("@/lib/engine/ml-pick").MlPickView | null | undefined;
}) {
  const shown = botVisual ?? (pickName
    ? {name:pickName,percent:null,kind:"validated" as const,title:pickLabel} : null);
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

        {/* The pregame choice remains visible during LIVE; no score-driven changes. */}
        <div data-pick={shown ? "selected" : "none"}
          className={"min-w-0 rounded-lg border px-3 py-2 " +
            (shown ? (shown.kind === "ml" ? "border-fuchsia-400/45 bg-fuchsia-500/[0.07] shadow-[0_0_16px_-6px_rgba(232,121,249,0.7)]" : shown.kind === "consensus" ? "border-cyan-400/50 bg-cyan-400/[0.08] shadow-[0_0_18px_-6px_rgba(34,211,238,0.7)]" : shown.kind === "moderate" ? "border-amber-400/40 bg-amber-400/[0.07]" : "border-[#39FF88]/35 bg-[#39FF88]/[0.06]") : "border-border/60 bg-background/30")}>
          <p className="text-[10px] font-semibold text-muted-foreground">7x Bot</p>
          <div className="mt-1 min-w-0">
            <BotPickSignal visual={shown} compact/>
          </div>
          {!shown && lean && (
            <p className="mt-1 truncate text-[10px] text-amber-400/90"
              title="Leitura do modelo registrada antes do jogo, com evidência baixa. Não é palpite qualificado e não entra no WinRate.">
              tendência: <b className="font-semibold">{lean.name}</b>
              {lean.percent !== null && <span className="font-mono"> {lean.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>}
              <span className="text-muted-foreground"> · evidência baixa</span>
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
          {mlPick && (
            <p className="mt-1 text-[10px] font-semibold" title={"Modelo de Machine Learning (" + mlPick.version + "), previsão gravada antes do jogo. Em teste: WinRate próprio no Bot WinRate; não substitui o palpite do bot."}>
              {mlPick.name ? (
                <span className={"rounded px-1.5 py-0.5 " + (mlPick.strong ? "bg-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_10px_-3px_#e879f9]" : "bg-fuchsia-500/10 text-fuchsia-300")}>
                  🧠 ML: {mlPick.name} {mlPick.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
                </span>
              ) : (
                <span className="text-muted-foreground">🧠 ML: equilibrado ({mlPick.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)</span>
              )}
            </p>
          )}
          {valueBadge && (valueBadge.inWindow || (valueBadge.ev ?? 0) > 0) && (
            <p className="mt-1 flex flex-wrap gap-1 text-[10px] font-semibold">
              {valueBadge.inWindow && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">odd 1,60–2,20</span>}
              {valueBadge.ev !== null && valueBadge.ev > 0 && (
                <span className="rounded bg-success/15 px-1.5 py-0.5 text-success"
                  title="Valor esperado pelo modelo: probabilidade do bot × odd − 1. Simulação; não é garantia.">
                  Valor +{Math.round(valueBadge.ev * 100)}%
                </span>
              )}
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
  botVisual,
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
  lean,
  valueBadge,
  mlPick,
}: Omit<RowProps, "score" | "when" | "live"> & { time: string }) {
  const shown = botVisual ?? (pickName
    ? {name:pickName,percent:null,kind:"validated" as const,title:pickLabel} : null);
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
        <div data-pick={shown ? "selected" : "none"}
          className={"col-span-2 flex min-w-0 flex-col justify-center gap-0.5 rounded-md px-2 py-1 text-xs @2xl:col-span-1 " +
            (shown ? (shown.kind === "ml" ? "bg-fuchsia-500/[0.07]" : shown.kind === "consensus" ? "bg-cyan-400/[0.08]" : shown.kind === "moderate" ? "bg-amber-400/[0.07]" : "bg-[#39FF88]/[0.06]") : "bg-background/30")}>
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">7x Bot</span>
            <BotPickSignal visual={shown} compact/>
          </span>
          {!shown && lean && (
            <span className="flex min-w-0 items-baseline gap-1 text-[10px] text-amber-400/90"
              title="Leitura do modelo registrada antes do jogo, com evidência baixa. Não é palpite qualificado e não entra no WinRate.">
              <span className="shrink-0">tendência</span>
              <b className="min-w-0 truncate font-semibold">{lean.name}</b>
              {lean.percent !== null && <span className="shrink-0 font-mono">{lean.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>}
            </span>
          )}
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
          {mlPick && (
            <p className="mt-1 text-[10px] font-semibold" title={"Modelo de Machine Learning (" + mlPick.version + "), previsão gravada antes do jogo. Em teste: WinRate próprio no Bot WinRate; não substitui o palpite do bot."}>
              {mlPick.name ? (
                <span className={"rounded px-1.5 py-0.5 " + (mlPick.strong ? "bg-fuchsia-500/20 text-fuchsia-200 shadow-[0_0_10px_-3px_#e879f9]" : "bg-fuchsia-500/10 text-fuchsia-300")}>
                  🧠 ML: {mlPick.name} {mlPick.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
                </span>
              ) : (
                <span className="text-muted-foreground">🧠 ML: equilibrado ({mlPick.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)</span>
              )}
            </p>
          )}
          {valueBadge && (valueBadge.inWindow || (valueBadge.ev ?? 0) > 0) && (
            <p className="mt-1 flex flex-wrap gap-1 text-[10px] font-semibold">
              {valueBadge.inWindow && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">odd 1,60–2,20</span>}
              {valueBadge.ev !== null && valueBadge.ev > 0 && (
                <span className="rounded bg-success/15 px-1.5 py-0.5 text-success"
                  title="Valor esperado pelo modelo: probabilidade do bot × odd − 1. Simulação; não é garantia.">
                  Valor +{Math.round(valueBadge.ev * 100)}%
                </span>
              )}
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
