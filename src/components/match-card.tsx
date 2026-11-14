import { memo } from "react";
import { PUBLICATION_LABEL, publicationState, type LedgerState } from "@/lib/publication-state";
import { mlPickView } from "@/lib/engine/ml-pick";
import { fallbackPickSampleOk } from "@/lib/engine/sample-gate";
import { ensemblePickView } from "@/lib/engine/ensemble-pick";
import { Link } from "@tanstack/react-router";
import { Coins } from "lucide-react";
import { formatClockTime, formatDateTime } from "@/lib/format";
import type { MatchRow } from "@/lib/queries";
import { displayMatchStatus, matchSeriesScore } from "@/lib/match-status";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { effectiveFixtureStatus, pregamePickEligible, scheduleState } from "@/lib/schedule-board";
import { KickoffCountdown } from "@/components/kickoff-countdown";
import { MetricCell, PickCardBody } from "@/components/pick-card";
import { AdaptiveRow, StatusText } from "@/components/match-row";
import { ledgerPickDisplay, pickDisplay } from "@/lib/pick-display";
import { botPickVisual, unifiedPickVisual } from "@/lib/bot-pick-presentation";
import { formatDecimalOdds, marketCell, modelCell, pickValueView } from "@/lib/board-view";
import { useLineOpenFor } from "@/lib/use-line-openings";
import { orientLineOpen, type LineOpen, type OrientedLineOpen } from "@/lib/line-open";
import { arenaCardAction, underdogPickNote } from "@/lib/arena/card-action";
import { useMyArenaPickNames } from "@/lib/use-my-arena-picks";
import { redFlagChips } from "@/lib/engine/red-flags";
import { RedFlagChips } from "@/components/red-flag-chips";

/**
 * Closed fixture card: the odds-independent pick dominates; below it the
 * recorded model probability and the current market odds sit in separate
 * cells. Evidence, history and explanations live only in the match page.
 */
type MatchCardProps = {
  match: MatchRow;
  tz: string;
  insight?: PregameInsight | undefined;
  insightLoading?: boolean | undefined;
  /** Display-only market price; never an input to the pick. */
  quote?: QuoteResult | undefined;
  highlight?: boolean | undefined;
  layout?: "card" | "row" | "schedule";
  /**
   * The board's 15-s clock. The card is memoised (performance v2, 2026-11-10: the live odds
   * stream re-rendered every card of the Painel once per second), so its time-based labels
   * (status, "started", eligibility) are refreshed by this value changing, at the same cadence
   * the board itself reclassifies fixtures. It carries no data.
   */
  clock?: number | null | undefined;
};

/** Self-contained card: reads the member's own Arena pick and the opening line by itself. */
export const MatchCard = memo(function MatchCard(props: MatchCardProps) {
  const myPicks = useMyArenaPickNames();
  const lineOpen = useLineOpenFor(props.match.id, props.match.team1_id, props.match.team2_id);
  return <MatchCardView {...props} myPickName={myPicks.get(props.match.id)} orientedLineOpen={lineOpen} />;
});

/**
 * The same card fed by the board (Painel lists): the Arena pick and the opening line come as
 * props from ONE read of the board instead of a subscription per card, so an answer that
 * touches every row (60 of them) is rendered by React in slices, not in one long task.
 */
export const BoardMatchCard = memo(MatchCardView);

function MatchCardView({
  match,
  tz,
  insight,
  insightLoading,
  quote,
  highlight,
  layout = "card",
  myPickName,
  lineOpen: lineOpenRaw,
  orientedLineOpen,
}: MatchCardProps & {
  /** Name of the team this member picked in the Arena, if any. */
  myPickName?: string | undefined;
  /** Opening line of the fixture's market (display only), as read; oriented here. */
  lineOpen?: LineOpen | undefined;
  /** Already oriented to this fixture's team order (self-contained card). */
  orientedLineOpen?: OrientedLineOpen | undefined;
}) {
  const now = Date.now();
  const lineOpen = orientedLineOpen !== undefined ? orientedLineOpen : orientLineOpen(lineOpenRaw, match.team1_id, match.team2_id);
  const t1 = match.team1?.name ?? "A definir";
  const t2 = match.team2?.name ?? "A definir";
  const effectiveStatus = displayMatchStatus(match, now);
  const schedule = scheduleState(match, now);
  const fixtureStatus = effectiveFixtureStatus(match, now);
  const isLive = effectiveStatus === "live";
  // Status labels the card; it never erases a pre-game pick (frozen at kickoff).
  const eligible = pregamePickEligible(match, now);
  // A live match displays the immutable registered opinion, even when the
  // current selective model abstains. Never recompute a new live winner.
  const botOwn = botPickVisual({insight,team1:t1,team2:t2,live:isLive,eligible});
  // ONE pick per fixture: the bot's own pick, else the ML pick (>= 60%) in the same cell.
  const sampleOk = fallbackPickSampleOk(insight?.form1, insight?.form2);
  const botVisual = unifiedPickVisual(botOwn, eligible ? mlPickView(insight?.mlForecast, t1, t2, sampleOk) : null,
    eligible ? ensemblePickView(insight?.ensembleP1, t1, t2, insight?.agreementGate?.removed === true, sampleOk) : null);
  // Policy p8: the highlighted side is the pick RECORDED in the ledger, never one derived here.
  const pickName = botVisual ? botVisual.name : null;
  const pick = ledgerPickDisplay(pickDisplay(insight?.assessment),
    botVisual ? { side: botVisual.name === t1 ? "team1" : "team2", kind: botVisual.kind } : null);
  const kickoff = match.scheduled_at ? Date.parse(match.scheduled_at) : NaN;
  const started = isLive || (Number.isFinite(kickoff) && kickoff <= now);
  const readingSide = pick.side ?? pick.researchSide;
  const readingName = readingSide === "team1" ? t1 : readingSide === "team2" ? t2 : null;
  const experimental = eligible && !pick.side && Boolean(pick.researchSide);
  // This is a model *estimate*, never a certified pick or a stake.
  const model = modelCell(insight?.assessment, eligible ? readingSide : null);
  // Shown under "Skippar" only: the abstention stays the official answer.
  const lean = experimental && readingName && !started && !botVisual
    ? { name: readingName, percent: model.kind === "percent" ? model.value : null } : null;
  const market = marketCell(quote, match.id, now);
  const pickPending = pickPendingText({
    hasPick: Boolean(botVisual), eligible, teamsKnown: Boolean(match.team1_id && match.team2_id),
    hasInsight: Boolean(insight), insightLoading: Boolean(insightLoading), side: Boolean(pick.side),
    lean: experimental && readingName ? readingName : null,
    kickoffMs: kickoff, now, ledger: insight?.ledgerState ?? null, priceReadFailed: quote?.readFailed === true,
  });
  // Red flags: display only, frozen with the recorded pick; hidden once the fixture started.
  const chips = !started && (match.team1_id && match.team2_id) ? redFlagChips(insight?.redFlags, t1, t2) : [];
  const flags = chips.length ? <RedFlagChips flags={chips} /> : null;
  const ariaLabel =
    "Ver análise de " +
    t1 +
    " contra " +
    t2 +
    (botVisual ? ". Leitura pré-jogo: " + botVisual.name : "");

  if (layout !== "card") {
    const compact = layout === "schedule";
    const time = match.scheduled_at ? formatClockTime(match.scheduled_at, tz) : "--:--";
    const sc = isLive ? matchSeriesScore(match, now) : null;
    // Same rule as the server/DB trigger (ledger v3: open while live, only with a market odd).
    const arena = arenaCardAction(match, now, myPickName, market.kind === "odds");
    const valueBadge = eligible && !started ? pickValueView(insight, quote, match.id, now, lineOpen) : null;
    const risk = underdogPickNote(
      eligible ? pick.side : null,
      market.kind === "odds" ? market : null,
      model.kind === "percent",
    );
    return (
      <AdaptiveRow
        variant={compact ? "schedule" : "live"}
        time={time}
        tournament={match.tournament?.name ?? "Torneio não informado"}
        stage={match.stage}
        format={match.format}
        live={isLive}
        highlight={highlight}
        badges={
          <>
            {/* Status is text in the metadata line, never a chip (designer v1). */}
            {isLive && <StatusText tone="live">AO VIVO</StatusText>}
            {effectiveStatus === "unconfirmed" && <StatusText tone="warning">A CONFIRMAR</StatusText>}
            {schedule === "rescheduled" && <StatusText tone="info">REAGENDADA</StatusText>}
            {schedule === "verifying" && <StatusText tone="warning">EM VERIFICAÇÃO</StatusText>}
            {schedule === "tbd" && <StatusText tone="warning">ADIADA</StatusText>}
          </>
        }
        team1={{ name: t1, logo: match.team1?.logo_url }}
        team2={{ name: t2, logo: match.team2?.logo_url }}
        score={sc && sc !== "vs" ? String(sc).replace(/\s*:\s*/, " – ") : null}
        when={schedule === "tbd" ? "Horário a confirmar" : formatDateTime(match.scheduled_at, tz)}
        timer={
          fixtureStatus === "upcoming" && schedule !== "tbd" ? (
            <KickoffCountdown kickoff={match.scheduled_at} />
          ) : null
        }
        pickName={eligible ? pickName : null}
        botVisual={botVisual}
        flags={flags}
        lean={lean}
        valueBadge={valueBadge}
        pickTier={pick.tier}
        pickLabel={pick.label}
        pickLevel={pick.level}
        pickCaption={experimental ? "leitura experimental" :
          isLive ? "pré-jogo congelado" : started ? "pré-jogo" : undefined}
        pickPending={pickPending}
        modelPct={
          model.kind === "percent"
            ? model.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
            : null
        }
        modelHint={experimental
          ? "Estimativa Elo registrada antes do jogo. Não validada para apostas; não usa odds."
          : "Probabilidade registrada pelo modelo para o time do palpite. Não usa odds."}
        odds={
          market.kind === "odds"
            ? [
                {
                  name: t1,
                  odd: formatDecimalOdds(market.odds1),
                  picked: eligible && pick.side === "team1",
                },
                {
                  name: t2,
                  odd: formatDecimalOdds(market.odds2),
                  picked: eligible && pick.side === "team2",
                },
              ]
            : null
        }
        oddsLabel={market.kind === "odds" ? "" : market.label}
        oddsNote={risk}
        overlay={
          <Link
            to="/partidas/$matchId"
            params={{ matchId: match.id }}
            aria-label={ariaLabel}
            className="absolute inset-0 z-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          />
        }
        action={
          arena.kind === "open" ? (
            <Link
              to="/partidas/$matchId"
              params={{ matchId: match.id }}
              hash="arena-pick-title"
              // No aria-label: the name is the visible text plus an sr-only suffix, so it always
              // starts with "Palpitar"/"Fazer palpite" (axe label-content-name-mismatch, designer v1).
              className={
                compact
                  ? "inline-flex h-11 items-center gap-1.5 rounded-lg bg-primary/15 px-3 sm:h-8 font-display text-xs font-bold text-primary ring-1 ring-primary/40 hover:bg-primary hover:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                  : "inline-flex min-h-11 flex-col items-center justify-center rounded-lg bg-primary px-4 py-1.5 text-center text-primary-foreground shadow-glow transition-transform hover:-translate-y-px focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              }
            >
              <span className="font-display text-sm font-semibold leading-tight">
                {compact ? "Palpitar" : "Fazer palpite"}
                <span className="sr-only">{" virtual em " + t1 + " contra " + t2}</span>
              </span>
              {!compact && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium opacity-85">
                  <Coins className="size-3" aria-hidden="true" />
                  Coins virtuais
                </span>
              )}
            </Link>
          ) : arena.kind === "picked" ? (
            <Link
              to="/meus-palpites"
              className="inline-flex min-h-11 max-w-[11rem] flex-col items-end justify-center rounded-lg border border-pick/50 bg-pick/10 px-3 py-1 text-right focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                Seu palpite
              </span>
              <span className="max-w-full truncate font-display text-xs font-bold text-pick">
                {arena.teamName}
              </span>
              <span className="sr-only">. Ver em Meus Palpites</span>
            </Link>
          ) : (
            <span className="flex flex-col items-end gap-0.5">
            <Link
              to="/partidas/$matchId"
              params={{ matchId: match.id }}
              tabIndex={-1}
              aria-hidden="true"
              className={
                compact
                  ? "inline-flex h-11 items-center rounded-lg px-3 text-xs font-semibold text-muted-foreground sm:h-8"
                  : "inline-flex min-h-11 items-center rounded-lg border border-border/70 px-4 text-xs font-semibold text-muted-foreground hover:text-foreground"
              }
            >
              {isLive ? "Acompanhar" : "Ver ficha"}
            </Link>
              <span className="max-w-[11rem] text-right text-[10px] leading-tight text-muted-foreground">
                {arena.reason}
              </span>
            </span>
          )
        }
      />
    );
  }

  return (
    <Link
      to="/partidas/$matchId"
      params={{ matchId: match.id }}
      aria-label={
        "Ver análise de " +
        t1 +
        " contra " +
        t2 +
        (botVisual ? ". Leitura pré-jogo: " + botVisual.name : "")
      }
      className={
        "group block h-full rounded-lg " +
        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      }
    >
      <PickCardBody
        tournament={match.tournament?.name ?? "Torneio não informado"}
        stage={match.stage}
        format={match.format}
        highlight={highlight}
        badges={
          <>
            {/* Status is text in the metadata line, never a chip (designer v1). */}
            {isLive && <StatusText tone="live">AO VIVO</StatusText>}
            {effectiveStatus === "unconfirmed" && <StatusText tone="warning">A CONFIRMAR</StatusText>}
            {schedule === "rescheduled" && <StatusText tone="info">REAGENDADA</StatusText>}
            {schedule === "verifying" && <StatusText tone="warning">EM VERIFICAÇÃO</StatusText>}
            {schedule === "tbd" && <StatusText tone="warning">ADIADA</StatusText>}
          </>
        }
        team1={{ name: t1, logo: match.team1?.logo_url }}
        team2={{ name: t2, logo: match.team2?.logo_url }}
        center={isLive ? matchSeriesScore(match, now) : "vs"}
        flags={flags}
        pickName={eligible ? pickName : null}
        botVisual={botVisual}
        pickTier={pick.tier}
        pickLabel={pick.label}
        pickLevel={pick.level}
        pickCaption={experimental ? "leitura experimental" :
          isLive ? "pré-jogo congelado" : started ? "pré-jogo" : undefined}
        pickPending={pickPending}
        metrics={
          <>
            <MetricCell
              label={experimental ? "Elo · experimental" : "Modelo · prob."}
              tone={model.kind === "percent" ? "default" : "muted"}
              value={
                model.kind === "percent"
                  ? model.value.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"
                  : model.label
              }
              hint={
                model.kind === "percent"
                  ? experimental
                    ? "Estimativa Elo registrada antes do jogo, sem validação estatística. Não usa odds."
                    : "Probabilidade registrada pelo modelo para o time do palpite. Não usa odds."
                  : model.hint
              }
            />
            <MetricCell
              label="Mercado · odd"
              tone={market.kind === "odds" ? "default" : "muted"}
              value={
                market.kind === "odds" ? (
                  <span className="grid gap-px">
                    {(
                      [
                        [t1, market.odds1, pick.side === "team1"],
                        [t2, market.odds2, pick.side === "team2"],
                      ] as const
                    ).map(([n, o, picked]) => (
                      <span key={n} className="flex min-w-0 items-baseline justify-between gap-2">
                        <span
                          className={
                            "min-w-0 truncate font-sans text-[10px] " +
                            (picked && eligible ? "text-pick" : "text-muted-foreground")
                          }
                        >
                          {n}
                        </span>
                        <span>{formatDecimalOdds(o)}</span>
                      </span>
                    ))}
                  </span>
                ) : (
                  market.label
                )
              }
              hint={
                market.kind === "odds"
                  ? "Odd decimal pelo melhor preço de compra (ask) na Polymarket CLOB, sem taxas. Não entra no modelo."
                  : "Sem cotação negociável e atual para este jogo; nenhuma odd é presumida."
              }
            />
          </>
        }
        when={schedule === "tbd" ? "Horário a confirmar" : formatDateTime(match.scheduled_at, tz)}
        timer={
          fixtureStatus === "upcoming" && schedule !== "tbd" ? (
            <KickoffCountdown kickoff={match.scheduled_at} />
          ) : null
        }
      />
    </Link>
  );
}

/** Text shown in the bot cell when there is no pick: the fixture's publication state (audit Z3,
 * `publication-state.ts`), so waiting for the T-3h window, waiting for the record, a failed odds
 * read and each kind of recorded abstention read differently (all used to read "Skippar"). A fixture
 * without both teams is never sent to the dossier, so it is a plain "—", never "loading" or
 * "unavailable" (designer review round 8); loading is only a request really in flight. */
export function pickPendingText(x: { hasPick: boolean; eligible: boolean; teamsKnown: boolean; hasInsight: boolean;
  insightLoading: boolean; side?: boolean; lean?: string | null; kickoffMs?: number; now?: number;
  ledger?: LedgerState | null; priceReadFailed?: boolean }): string | null {
  if (x.hasPick) return null;
  if (!x.eligible || !x.teamsKnown) return "—";
  const state = publicationState({ hasPick: false, applicable: true, kickoffMs: x.kickoffMs ?? NaN, now: x.now ?? Date.now(),
    ledger: x.ledger, read: x.hasInsight, loading: x.insightLoading, priceReadFailed: x.priceReadFailed === true });
  return state === "pick" ? null : PUBLICATION_LABEL[state];
}
