import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { PickTier } from "@/lib/pick-display";
import type { EvidenceLevel } from "@/lib/engine/evidence-level";
import { BotPickSignal, pendingFallback } from "@/components/bot-pick-signal";
import type { BotPickVisual } from "@/lib/bot-pick-presentation";
import { TeamLogo } from "@/components/pick-card";
import type { PickOddsView } from "@/lib/board-view";
import { financialLabel } from "@/lib/engine/financial-eligibility";

// One formatter for the module: `toLocaleString` with options builds a new one on every call
// (34 ms of the Painel's renders on a phone; performance v2, 2026-11-10). Same text.
const ONE_DECIMAL = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const signedPct = (x: number) => `${x >= 0 ? "+" : "−"}${ONE_DECIMAL.format(Math.abs(Math.round(x * 1000) / 10))}%`;
const odd2 = (x: number) => x.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const usd0 = (x: number) => "US$ " + Math.floor(x).toLocaleString("pt-BR");
const pp = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 1000) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} pp`;
/** Smallest stake of the active banks (agressiva-v2): a book below it cannot take a bet. */
const MIN_BANK_STAKE_USD = 10;

/** Display-only odds/EV chips of the chosen pick (board-view `pickOddsView`/`pickValueView`), the
 * ONE value reading shared by the Painel card, the Painel highlight and the match page. At most
 * THREE chips (designer v1: a phone card showed up to 6 chips; the limit is 4 per card counting
 * the red-flag chip), with the same texts and numbers as before, only grouped:
 *  1. main: for a pick recorded under fin-v1, the FINANCIAL CONDITION frozen at recording (entry in
 *     simulation, or "sem entrada" with the first auditable reason; all reasons in the title), separate
 *     from the pick and never hiding it; for older records the MARKET EV (fair price without margin /
 *     (ask + fee) - 1) or the paper ledger's "spread largo" guard, with the odds window "odd 1,60–2,20";
 *  2. secondary: the model's EV labelled "modelo, não validado (β=0)", or "diverge do mercado"
 *     (wide spread hides both numbers; model too far from the market hides the model's);
 *  3. book: the US$ at the best ask (does a stake fit the book?) and the line move since the
 *     market's first executable price, in one chip.
 * Never chooses a side.
 * `compact` (Painel highlights): ONE fixed-height line; below the @md container width only the
 * main chip shows, so a quote that arrives after the first paint never moves the page (CLS,
 * performance v3, 2026-11-10). The other chips stay on the fixture's card and match page. */
export const VALUE_SLOT_CLASS = "h-6";
export function ValueBadge({ v, className, compact = false }: { v: PickOddsView | null | undefined; className?: string; compact?: boolean }) {
  if (!v) return null;
  const main = compact ? " min-w-0 truncate" : "";
  const extra = compact ? " hidden @md:inline" : "";
  const windowText = v.inWindow ? (
    <span className="font-normal text-info" title="Odd dentro da sua faixa de 1,60 a 2,20.">odd 1,60–2,20</span>
  ) : null;
  const sep = <span aria-hidden="true" className="text-muted-foreground"> · </span>;
  const lowBook = v.askUsd !== null && v.askUsd < MIN_BANK_STAKE_USD;
  const lineAgainst = v.lineMove !== null && v.lineMove <= -0.02;
  const fin = v.financial ? financialLabel(v.financial) : null;
  return (
    <p className={"mt-1 flex gap-1 text-[10px] font-semibold " + (compact ? VALUE_SLOT_CLASS + " flex-nowrap overflow-hidden @md:h-auto @md:min-h-6 @md:flex-wrap" : "flex-wrap") + (className ? " " + className : "")} data-value-badge="">
      {fin ? (
        <span data-chip="" data-financial={fin.eligible ? "entry" : "none"} title={fin.title}
          className={"rounded px-1.5 py-0.5 " + (fin.eligible ? "bg-success/10 text-success" : "bg-muted font-normal text-muted-foreground") + main}>
          {fin.short}
        </span>
      ) : v.guard === "spread" ? (
        <span data-chip="" className={"rounded bg-warning/10 px-1.5 py-0.5 text-warning" + main}
          title="Diferença entre compra e venda acima de 5 centavos: o preço não é confiável e o livro de papel não aposta.">
          spread largo{windowText && <>{sep}{windowText}</>}
        </span>
      ) : v.marketEv !== null ? (
        // Main number (quant review round 2): the market's own EV at the ask, net of the fee.
        <span data-chip="" className={"rounded px-1.5 py-0.5 " + (v.marketEv > 0 ? "bg-success/10 text-success" : "bg-muted text-foreground") + main}
          title="Preço justo sem margem do mercado (meio do livro dos dois lados, normalizado) dividido por (ask + taxa da Polymarket de 0,05 × p × (1 − p) por share), menos 1. Nenhuma correção do modelo foi validada contra o fechamento (β = 0), então este é o valor esperado honesto da aposta: em geral negativo (meio spread + taxa).">
          EV de mercado {signedPct(v.marketEv)} (líquido da taxa){windowText && <>{sep}{windowText}</>}
        </span>
      ) : windowText ? (
        <span data-chip="" className={"rounded bg-info/10 px-1.5 py-0.5" + main}>{windowText}</span>
      ) : null}
      {v.guard !== "spread" && v.ev !== null && (v.guard === "divergence" ? (
        <span data-chip="" className={"rounded bg-warning/10 px-1.5 py-0.5 text-warning" + extra}
          title="O modelo está a mais de 15 pontos do preço justo do mercado. O livro de papel não aposta nesses casos (o bot errou metade deles): sem número de EV do modelo.">
          diverge do mercado
        </span>
      ) : (
        <span data-chip="" className={"rounded bg-muted/60 px-1.5 py-0.5 font-normal text-muted-foreground" + extra}
          title={"Probabilidade do bot × odd − 1, bruto e líquido da taxa da Polymarket. Secundário: o modelo ainda não bate o fechamento do mercado, então a correção validada é β = 0 e este número não vale como valor." +
            (v.minOdds !== null ? ` Odd mínima para valor ≥ 3% pelo modelo: ${odd2(v.minOdds)}${v.minOddsNet !== null ? ` (${odd2(v.minOddsNet)} após a taxa)` : ""}.` : "")}>
          modelo, não validado (β=0): EV {signedPct(v.ev)} bruto{v.evNet !== null && <> · {signedPct(v.evNet)} após taxa</>}
          {v.minOdds !== null && <> · odd mín. {odd2(v.minOdds)}</>}
        </span>
      ))}
      {/* Book chip: liquidity at the ask + line move in ONE secondary chip (designer v1). */}
      <span data-chip="" className={"rounded px-1.5 py-0.5 font-normal " + (lowBook || lineAgainst ? "bg-warning/10" : "bg-muted") + extra}>
        {v.askUsd !== null ? (
          <span className={lowBook ? "text-warning" : "text-muted-foreground"}
            title={"Valor oferecido no melhor preço do livro ao vivo da Polymarket (shares × ask). Uma stake maior que isso pega preço pior." +
              (lowBook ? " Abaixo de US$ 10, a stake mínima das bancas fictícias." : "")}>
            liquidez {usd0(v.askUsd)} no ask
          </span>
        ) : (
          <span className="text-muted-foreground" title="O livro ao vivo não informou o tamanho no melhor preço.">liquidez desconhecida</span>
        )}
        {v.lineMove !== null && (
          <>
            {sep}
            <span className={lineAgainst ? "text-warning" : "text-muted-foreground"}
              title="Meio do livro do lado do palpite agora menos o do primeiro preço executável deste mercado (spread ≤ 0,10). Negativo: o mercado se afastou do palpite. Só exibição: nunca muda o palpite.">
              linha {pp(v.lineMove)} desde a abertura
            </span>
          </>
        )}
      </span>
    </p>
  );
}

/** Fixture status as plain text in the card's metadata line (designer v1: status and format were
 * two more chips per card). Same labels as before; never a chip. */
export function StatusText({ tone, title, children }: { tone: "live" | "warning" | "info"; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={"inline-flex shrink-0 items-center gap-1 font-bold uppercase " +
      (tone === "live" ? "text-destructive" : tone === "warning" ? "text-warning" : "text-info")}>
      {tone === "live" && <span className="size-1.5 rounded-full bg-destructive" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** All qualified 7x picks use one visual tone, independent of the model kind. */
const QUALIFIED_PICK_TONE = "border-[#39FF88]/35 bg-[#39FF88]/[0.08]";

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
  flags,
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
  valueBadge?: PickOddsView | null | undefined;
  /** ML model forecast recorded before kickoff (own tier/WinRate, never the bot ledger pick). */
  mlPick?: import("@/lib/engine/ml-pick").MlPickView | null | undefined;
  /** Red-flag chips (display only; never change the pick). */
  flags?: ReactNode;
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
          {/* Metadata line: status and format are text, not chips (designer v1). */}
          <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
            {badges}
            {format && <span className="shrink-0 font-mono font-bold text-foreground/90">{format}</span>}
            <span
              className="min-w-0 truncate text-muted-foreground"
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
                  "min-w-[4.25rem] rounded-lg border px-2.5 py-1 text-center font-mono text-base font-bold tabular-nums " +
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
                Ao vivo
              </span>
            )}
          </div>
          {flags && <div className="mt-1.5 flex justify-center">{flags}</div>}
        </div>

        {/* The pregame choice remains visible during LIVE; no score-driven changes. */}
        <div data-pick={shown ? "selected" : "none"} data-pick-tone={shown ? "green" : "neutral"}
          className={"min-w-0 rounded-lg border px-3 py-2 " +
            (shown ? QUALIFIED_PICK_TONE : "border-border/60 bg-background/30")}>
          <p className="text-[10px] font-semibold text-muted-foreground">7x Bot</p>
          <div className="mt-1 min-w-0">
            <BotPickSignal visual={shown} compact fallback={pendingFallback(pickPending)}/>
          </div>
          {!shown && lean && (
            <p className="mt-1 truncate text-[10px] text-warning"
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
          <ValueBadge v={valueBadge} />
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
  flags,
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
      <div className="pointer-events-none relative grid min-w-0 grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 @4xl:grid-cols-[5.25rem_minmax(0,1fr)_minmax(11.5rem,13rem)_minmax(8rem,9rem)_7rem] @4xl:gap-x-3">
        <div className="flex min-w-0 flex-col items-start justify-center">
          {/* 14px/600: the kickoff time stays below the pick (16px/800) in weight (designer v1). */}
          <span className="font-mono text-sm font-semibold tabular-nums leading-none">{time}</span>
          {timer && (
            <span className="mt-1 block max-w-full truncate whitespace-nowrap text-[10px] [&_*]:whitespace-nowrap">
              {timer}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
            {badges}
            {format && <span className="shrink-0 font-mono font-bold text-foreground/80">{format}</span>}
            <span className="min-w-0 truncate" title={tournament + (stage ? " — " + stage : "")}>
              {tournament}
              {stage ? " — " + stage : ""}
            </span>
          </div>
          <div className="mt-1 grid min-w-0 grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1fr)] items-center gap-1.5 text-[12px] @5xl:text-[13px]">
            <span className="flex min-w-0 items-center gap-1.5">
              <TeamLogo url={team1.logo} name={team1.name} size="size-5" />
              <span
                className={
                  "block min-w-0 flex-1 truncate " +
                  (pickName === team1.name ? "font-bold text-pick" : "font-medium")
                }
                title={team1.name}
              >
                {team1.name}
              </span>
            </span>
            <span className="text-center text-[10px] font-semibold uppercase text-muted-foreground">
              vs
            </span>
            <span className="flex min-w-0 flex-row-reverse items-center gap-1.5">
              <TeamLogo url={team2.logo} name={team2.name} size="size-5" />
              <span
                className={
                  "block min-w-0 flex-1 truncate text-right " +
                  (pickName === team2.name ? "font-bold text-pick" : "font-medium")
                }
                title={team2.name}
              >
                {team2.name}
              </span>
            </span>
          </div>
          {flags && <div className="mt-1">{flags}</div>}
        </div>
        <div data-pick={shown ? "selected" : "none"} data-pick-tone={shown ? "green" : "neutral"}
          className={"col-span-2 grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 rounded-md border px-2 py-1.5 @4xl:col-span-1 " +
            (shown ? QUALIFIED_PICK_TONE : "border-border/60 bg-background/30")}>
          <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">7x Bot</span>
          <span className="min-w-0">
            <BotPickSignal visual={shown} compact fill fallback={pendingFallback(pickPending)} />
          </span>
          {!shown && lean && (
            <span className="col-span-2 flex min-w-0 items-baseline gap-1 text-[10px] text-warning"
              title="Leitura do modelo registrada antes do jogo, com evidência baixa. Não é palpite qualificado e não entra no WinRate.">
              <span className="shrink-0">tendência</span>
              <b className="min-w-0 truncate font-semibold">{lean.name}</b>
              {lean.percent !== null && <span className="shrink-0 font-mono">{lean.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>}
            </span>
          )}
        </div>
        <div className="col-span-2 flex min-w-0 flex-col justify-center gap-0.5 text-[11px] @4xl:col-span-1">
          {odds ? (
            odds.map((o) => (
              <div key={o.name} className="grid min-w-0 grid-cols-[minmax(0,1fr)_3rem] items-center gap-1.5">
                <span className={"min-w-0 truncate " + (o.picked ? "text-pick" : "text-muted-foreground")} title={o.name}>
                  {o.name}
                </span>
                <span className="text-right font-mono font-semibold tabular-nums">{o.odd}</span>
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
          <ValueBadge v={valueBadge} />
        </div>
        <div className="pointer-events-auto relative z-10 col-span-2 flex min-w-0 items-center justify-center @4xl:col-span-1 [&>*]:max-w-full [&>*]:min-w-0">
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
