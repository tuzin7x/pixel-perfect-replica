import type { HistoricGame } from "@/components/match-live-team-history";
import { Placeholder, SummaryCell } from "@/components/match-live-panels";
import { BotPickSignal } from "@/components/bot-pick-signal";
import { FactSource } from "@/components/fact-source";
import { ValueBadge } from "@/components/match-row";
import { EVIDENCE_TEXT } from "@/components/evidence-bars";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { ColdStartResult } from "@/lib/engine/cold-start";
import { teamSeriesHistory, headToHeadSeries } from "@/lib/engine/team-history";
import { matchSummaryFacts } from "@/lib/dossier-facts";
import { ledgerPickDisplay, pickDisplay } from "@/lib/pick-display";
import { botPickVisual, type BotPickVisual } from "@/lib/bot-pick-presentation";
import { marketCell, pickValueView, formatDecimalOdds, type PickOddsView } from "@/lib/board-view";
import type { ClosedMatchPick } from "@/lib/closed-match-pick";
import { formatDateTime, formatPct } from "@/lib/format";

/** Concise, verifiable pre-game summary. Missing items say "não disponível"
 * individually; history is strictly before kickoff. */
/** The "7x Bot" box: the one pick, its % and the picked side's odd. Same content
 * wherever it is placed (designer review 2026-11-09: on phones it moves above the
 * odds card so the pick is inside the first screen). */
export type ClosedPickBox = { pick: ClosedMatchPick | null; pending: boolean; failed: boolean };
export function BotPickBox({ botVisual, pending, failed, team1Name, cell, value, className = "", closed, openLabel }: {
  botVisual: ReturnType<typeof botPickVisual>; pending: boolean; failed: boolean; team1Name: string;
  cell?: ReturnType<typeof marketCell> | undefined; value?: ReturnType<typeof pickValueView> | undefined; className?: string;
  /** Closed fixture: the ledger reading (label instead of "Skippar", result instead of the odd). */
  closed?: ClosedMatchPick | null | undefined;
  /** Open fixture without a pick: its publication state (audit Z3), instead of "Skippar". */
  openLabel?: string | undefined;
}) {
  // While the dossier loads, phones reserve the height of a pick without a value badge
  // (95 px at 393 px wide; Skippar is 60, a pick with odd and badge 141). 64% of the
  // fixtures of 2026-11-06..09 had a pick, so this is the smallest expected shift of the
  // content below (performance review round 2, CLS). md+ is unchanged.
  const reserve = pending && !botVisual ? "min-h-[95px] md:min-h-0 " : "";
  return <div data-bot-pick-box="" className={"rounded-md border px-3 py-2 " + reserve +
    (botVisual?"border-[#39FF88]/35 bg-[#39FF88]/[0.06] ":"border-border/60 bg-muted/10 ") + className}>
    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">7x Bot</p>
    <div className="mt-1">
      {/* Same inline line box as the "Skippar" span (the old block <p> was 8 px shorter). */}
      {pending && !botVisual ? <span className="text-xs text-muted-foreground">Analisando…</span> :
        failed && !botVisual ? <span className="text-xs text-muted-foreground" role="status">Análise indisponível</span> :
        <BotPickSignal visual={botVisual} fallback={closed ? closed.label : openLabel}/>}
    </div>
    {botVisual && (closed ? closed.note && <p className="mt-1 text-[11px] text-muted-foreground">{closed.note}</p>
      : <PickOddLine visual={botVisual} team1={team1Name} cell={cell} value={value} />)}
  </div>;
}

export function MatchSummary({ tz, status, live, isLan, format, tournament, kickoff, team1, team2, games, h2h, insight, pending, failed = false, marketCellView, valueView, closedPick = null, earlyPick = null, openLabel, full = true, hidePick = false }: {
  tz: string; status: string; live:boolean; isLan: boolean | null; format: string | null; tournament: string | null;
  kickoff: string | null; team1: { id: string | null; name: string }; team2: { id: string | null; name: string };
  games: HistoricGame[]; h2h: HistoricGame[]; insight: PregameInsight | undefined; pending: boolean;
  /** The dossier request failed: show "Análise indisponível", never a false "Skippar". */
  failed?: boolean;
  /** Fresh tradeable Polymarket odds of both sides (display only; never chooses the pick). */
  marketCellView?: ReturnType<typeof marketCell> | undefined;
  valueView?: PickOddsView | null | undefined;
  /** Finished/cancelled fixture: the ledger pick replaces the dossier reading. */
  closedPick?: ClosedPickBox | null;
  /** Recorded pick of an open fixture, shown while the dossier loads. */
  earlyPick?: BotPickVisual | null;
  /** Publication state of an open fixture without a pick (audit Z3). */
  openLabel?: string | undefined;
  /** Clean view (owner, 2026-11-16: "só o necessário"): no evidence text and no per-fact source line;
   * the full analysis shows both. */
  full?: boolean;
  /** Match page without picks (owner 2026-11-23). */
  hidePick?: boolean;
}) {
  const botVisual=botPickVisual({
    insight,team1:team1.name,team2:team2.name,live,
    // Live keeps the pick recorded before kickoff (botPickVisual never recomputes one).
    eligible:Boolean(insight),
  });
  // Policy p8: only the pick recorded in the ledger is presented as a pick.
  const pick = ledgerPickDisplay(pickDisplay(insight?.assessment),
    botVisual ? { side: botVisual.name === team1.name ? "team1" : "team2", kind: botVisual.kind } : null);
  const last1 = teamSeriesHistory(games, team1.id, kickoff, 5);
  const last2 = teamSeriesHistory(games, team2.id, kickoff, 5);
  // The engine's count (verified base, 24h embargo) is canonical whenever the
  // pre-game analysis exists, so the summary never disagrees with the bars.
  const local = headToHeadSeries(h2h, team1.id, team2.id, kickoff);
  // Every line carries its source and date (Analista Esportivo v1, dossier-facts.ts).
  const facts = matchSummaryFacts({ team1: team1.name, team2: team2.name, last1, last2, kickoff, tz,
    h2h: insight ? insight.h2h : local,
    rank: insight ? { team1: insight.rank1?.position ?? null, team2: insight.rank2?.position ?? null, date: insight.rankingDate } : null });
  return <div className="space-y-2.5">
    {/* md+: the pick box leads the summary; phones get the same box above the odds card. */}
    {!hidePick && <BotPickBox className="hidden md:block" botVisual={closedPick?closedPick.pick?.visual??null:(!insight&&earlyPick)||botVisual} pending={closedPick?closedPick.pending:pending&&!earlyPick}
      failed={closedPick?closedPick.failed:failed} team1Name={team1.name} cell={marketCellView} value={valueView} closed={closedPick?.pick} openLabel={openLabel}/>}
    {/* Evidence detail sits outside the pick box: one label per pick (designer review 2026-11-09). */}
    {!hidePick && full && pick.side && <EvidenceDetails pick={pick} leanOf={pick.tier === "lean" && botVisual ? { name: botVisual.name, percent: botVisual.percent } : null}/>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <SummaryCell label="Torneio" value={tournament ?? "não disponível"} />
      <SummaryCell label="Formato" value={format ?? "não disponível"} />
      <SummaryCell label="Horário" value={kickoff ? formatDateTime(kickoff, tz) : "a confirmar"} />
      <SummaryCell label="Status" value={status + (isLan === null ? "" : isLan ? " · LAN" : " · Online")} />
    </div>
    <ul className="space-y-1 text-[11px] leading-5 text-muted-foreground">
      {facts.map((x) => <li key={x.id} data-fact={"summary:" + x.id}>
        <strong className="text-foreground">{x.label}:</strong> {x.text}
        {full && <FactSource source={x.source} date={x.date} />}
      </li>)}
    </ul>
  </div>;
}

/** Odd of the shown pick; the value reading is the shared `ValueBadge` (board-view `pickValueView`),
 * identical to the Painel card and highlight, never an ad-hoc % × odd. */
function PickOddLine({ visual, team1, cell, value }: { visual: { name: string; percent: number | null }; team1: string;
  cell?: ReturnType<typeof marketCell> | undefined; value?: PickOddsView | null | undefined }) {
  if (!cell || cell.kind !== "odds") return <p className="mt-1 text-[11px] text-muted-foreground">Sem odd verificada da Polymarket agora.</p>;
  const odd = value?.odd ?? (visual.name === team1 ? cell.odds1 : cell.odds2);
  return (
    <div className="mt-1 text-[11px]">
      <span className="font-mono font-semibold">@{formatDecimalOdds(odd)}</span>
      {value && <ValueBadge v={value} />}
    </div>
  );
}

/** Data-based explanation of the evidence bars; level is not a probability. */
function EvidenceDetails({ pick, leanOf = null }: { pick: ReturnType<typeof pickDisplay>;
  /** p11 lean: the chosen team and its frozen model % (null when R15 hides it). */
  leanOf?: { name: string; percent: number | null } | null }) {
  // Consensus and moderate picks are also recorded model forecasts: never call them exploratory.
  const recorded = pick.tier === "model" || pick.tier === "consensus" || pick.tier === "moderate" || pick.tier === "lean";
  return <div className="space-y-1 px-1 text-[10px] leading-4 text-muted-foreground">
    <p>Cobertura de dados: <strong className="text-foreground">{EVIDENCE_TEXT[pick.level].toLowerCase()}</strong> · origem: {pick.tier === "lean" ? "inclinação registrada antes do jogo pela regra p11 (abaixo dos limiares de confiança)" : recorded ? "previsão do modelo registrada antes do jogo" : pick.tier === "preliminary" ? "estimativa preliminar (amostra mínima)" : "opinião exploratória de forma"}. As barras medem a evidência verificada antes do jogo, não a chance de vitória.</p>
    {leanOf && <p data-lean-note="">Baixa confiança aqui quer dizer jogo equilibrado para os modelos
      {leanOf.percent !== null ? <> ({leanOf.name} com {leanOf.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%, abaixo de 58%)</> : null}, não falta de dados:
      as barras medem os dados verificados do lado escolhido.</p>}
    {pick.evidence?.reasons.map((r) => <p key={r}>{r}</p>)}
    {!recorded && <p>Não é probabilidade calibrada, previsão registrada nem sugestão de stake.</p>}
  </div>;
}

export function ColdStartBox({ result, team1, team2, games1, games2, samples }: {
  result: ColdStartResult; team1: string; team2: string; games1: number; games2: number; samples: number;
}) {
  const lean = result.lean === "team1" ? team1 : result.lean === "team2" ? team2 : null;
  if (result.tier === "none") return <Placeholder title="Sem palpite fundamentado"
    detail={(games1 === 0 ? team1 : team2) + " não tem séries encerradas no histórico importado. Sem viés e sem percentual (0u)."} />;
  if (result.tier === "calibrated" && result.probability1 !== null) return <div className="space-y-3">
    <p className="text-xs leading-5 text-muted-foreground">
      Estimativa exploratória do Elo a partir de séries encerradas reais ({samples} no total). Não usa odds e não é previsão registrada.
    </p>
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-lg bg-muted/20 p-3"><p className="truncate text-xs text-muted-foreground">{team1}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-team-a">{formatPct(result.probability1)}</p>
        <p className="text-xs text-muted-foreground">{games1} séries</p></div>
      <div className="rounded-lg bg-muted/20 p-3"><p className="truncate text-xs text-muted-foreground">{team2}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums text-team-b">{formatPct(1 - result.probability1)}</p>
        <p className="text-xs text-muted-foreground">{games2} séries</p></div>
    </div>
  </div>;
  return <div className="space-y-2">
    <p className="text-xs font-semibold text-warning">Estimativa preliminar · não validada nem calibrada</p>
    <p className="text-sm font-bold">{lean ? "Viés: " + lean : "Sem vantagem identificável"}</p>
    <p className="text-[11px] leading-5 text-muted-foreground">
      Elo com amostra pequena ({team1}: {games1} séries · {team2}: {games2} séries · {samples} séries no total).
      O resultado é encolhido em direção a 50% com peso {Math.round(result.weight * 100)}% (m/(m+10), m = menor amostra),
      por isso não mostramos percentual. A projeção completa exige 50 séries no total e 5 por equipe.
      Não usa odds; só resultados com mais de 24h antes de agora.
    </p>
  </div>;
}
