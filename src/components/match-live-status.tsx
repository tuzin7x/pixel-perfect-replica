import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowDown, ExternalLink, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatClockSeconds } from "@/lib/format";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { divergence, marketChance, scoreWinProb } from "@/lib/engine/live-win-prob";
import { liveFreshness, type LiveIdentity, type LiveReject } from "@/lib/polymarket/sports-live";
import { SPORTS_POLL_MS, useSportsLive, type SportsLiveDeps, type SportsLiveView } from "@/lib/polymarket/use-sports-live";
const LiveLogPanel = lazy(() => import("@/components/live-log-panel").then((m) => ({ default: m.LiveLogPanel })));

/**
 * "Acompanhamento ao vivo": the official sports state (series in maps, current map, rounds when the
 * source has them) of a linked Polymarket event, with the changes observed while the page is open.
 * Not the odds (their own card) and not a kill feed: no authorized free source has in-game events
 * (docs/research/live-log-fontes-2026-11-14.md). Display only (R52): it never changes a pick, a
 * probability, a result or a statistic, and a failure here leaves the rest of the page as it was.
 */
export function liveIdentityFromQuote(q: QuoteResult | undefined | null): LiveIdentity | null {
  const prefix = "https://polymarket.com/event/";
  if (!q || !q.eventId || !q.marketUrl?.startsWith(prefix) || !q.team1Label || !q.team2Label) return null;
  return { eventId: q.eventId, slug: q.marketUrl.slice(prefix.length), gameId: q.gameId ?? null,
    team1Label: q.team1Label, team2Label: q.team2Label, format: q.format ?? null };
}

const PROBLEM: Record<LiveReject, string> = {
  other_event: "O evento lido na fonte não é o vinculado a esta partida: acompanhamento desligado.",
  game_mismatch: "O identificador oficial do jogo na fonte não confere com o mercado vinculado: acompanhamento desligado.",
  teams_mismatch: "Os times do evento na fonte não conferem com esta partida (troca ou ambiguidade): acompanhamento desligado.",
  format_mismatch: "O formato da série na fonte não confere com esta partida: acompanhamento desligado.",
  malformed: "A fonte respondeu em um formato inesperado; nada foi mostrado.",
  malformed_score: "A fonte publicou um placar em formato desconhecido; nada foi interpretado.",
  no_score: "A fonte ainda não publicou placar desta série.",
  orientation_unproven: "A ordem dos times na mensagem em tempo real não pôde ser confirmada; ela foi ignorada.",
};
const iso = (ms: number) => new Date(ms).toISOString();

export function MatchLiveStatus({ quote, team1, team2, tz, deps, preMatchA, withLog = false }: {
  quote: QuoteResult | undefined | null; team1: string; team2: string; tz: string; deps?: SportsLiveDeps;
  /** Opening market chance of team 1 (series), the starting strength of "chance pelo placar". */
  preMatchA?: number | null | undefined;
  /** Owner 2026-11-25: the full Live Log panel (match page and Fixers analysis); the short list otherwise. */
  withLog?: boolean;
}) {
  const identity = liveIdentityFromQuote(quote);
  const live = useSportsLive(identity, { t1: team1, t2: team2 }, identity !== null, deps);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const s = live.state.snapshot;
  return (
    <>
      <LiveStatusCard linked={identity !== null} view={live} now={now} team1={team1} team2={team2} tz={tz} sourceUrl={quote?.marketUrl ?? null} showLog={!(withLog && identity && quote)} />
      {s && !s.ended && <ScoreVsPrice snapshot={s} askA={quote?.team1?.ask ?? null} askB={quote?.team2?.ask ?? null} preA={preMatchA ?? null} team1={team1} team2={team2} />}
      {/* Owner 2026-11-25: the detailed Live Log (rounds, odds, money, wallets, with milliseconds). */}
      {withLog && identity && quote && <Suspense fallback={null}><LiveLogPanel entries={live.state.entries} quote={quote} matchId={quote.matchId} team1={team1} team2={team2} tz={tz} /></Suspense>}
    </>
  );
}

const DIV_TONE = { alinhado: "border-emerald-500/40 text-emerald-300", leve: "border-amber-500/50 text-amber-300", forte: "border-red-500/60 text-red-300" } as const;

/**
 * "Placar diz × preço diz" (owner 2026-11-24, in test): the series chance from the official score alone, starting from
 * the opening price, against the live market price. A price far from the score means the money knows something the
 * score does not show yet. Display only (R52): never a pick, a result or a settlement input.
 */
export function ScoreVsPrice({ snapshot, askA, askB, preA, team1, team2 }: {
  snapshot: { maps: { t1: number; t2: number }; rounds: { t1: number; t2: number } | null; bestOf: 1 | 3 | 5 };
  askA: number | null; askB: number | null; preA: number | null; team1: string; team2: string;
}) {
  const score = scoreWinProb(snapshot, preA);
  const market = marketChance(askA, askB);
  // Without the opening price the score starts at 50%: any favourite would look "against the score", so no alarm.
  const d = preA == null ? null : divergence(score, market);
  const pct = (x: number) => Math.round(x * 100) + "%";
  const lead = score >= 0.5 ? team1 : team2;
  const against = d && d.level !== "alinhado" ? (d.points < 0 ? team1 : team2) : null;
  return (
    <Card className="overflow-hidden" aria-label="Placar diz e preço diz" data-score-vs-price="">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/10 px-3 py-2">
        <h2 className="text-xs font-semibold">Placar × preço</h2>
        <Badge variant="muted" className="text-[10px]">em teste</Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 px-3 py-2.5 text-center">
        <div><p className="text-[10px] uppercase tracking-wider text-muted-foreground">Placar diz</p>
          <p className="font-mono text-2xl font-black">{pct(score >= 0.5 ? score : 1 - score)}</p><p className="truncate text-[11px]">{lead}</p></div>
        <div><p className="text-[10px] uppercase tracking-wider text-muted-foreground">Preço diz</p>
          <p className="font-mono text-2xl font-black">{market === null ? "—" : pct(score >= 0.5 ? market : 1 - market)}</p><p className="truncate text-[11px]">{lead}</p></div>
      </div>
      <p className={"mx-3 mb-2.5 rounded-md border px-2 py-1 text-[11px] " + (d ? DIV_TONE[d.level] : "border-border text-muted-foreground")}>
        {preA == null ? "Sem o preço de abertura nesta tela: a comparação com divergência fica no card do Fixers."
          : !d ? "Sem preço ao vivo agora para comparar."
          : d.level === "alinhado" ? "Preço alinhado com o placar."
          : `Preço ${Math.abs(d.points)} pontos abaixo do placar para ${against}: o dinheiro está apostando contra o que o placar mostra${d.level === "forte" ? " (divergência forte)" : ""}.`}
      </p>
      <p className="px-3 pb-2.5 text-[10px] text-muted-foreground">Chance calculada só pelo placar oficial (mapas e rounds), partindo da força antes do jogo{preA == null ? " (sem preço de abertura: começa em 50%)" : ""}. Indício para investigar, não palpite.</p>
    </Card>
  );
}

/** Presentational (pure render of one view of the live state); tested at 360 px. */
export function LiveStatusCard({ linked, view: live, now, team1, team2, tz, sourceUrl, showLog = true }: {
  linked: boolean; view: SportsLiveView; now: number; team1: string; team2: string; tz: string; sourceUrl: string | null;
  /** The short score list; hidden when the full Live Log panel is shown below. */
  showLog?: boolean;
}) {
  const s = live.state.snapshot;
  const fresh = liveFreshness({ restReadAt: live.rest.readAt, restFailing: live.rest.failing,
    wsMessageAt: live.ws.messageAt, wsOpen: live.ws.status === "open" }, now, SPORTS_POLL_MS);
  const chip = !linked ? { text: "Sem fonte", variant: "muted" as const }
    : s?.ended ? { text: "Encerrada na fonte", variant: "muted" as const }
    : fresh === "realtime" || live.ws.status === "open" ? { text: "Tempo real", variant: "success" as const }
    : fresh === "periodic" ? { text: "Conectando ao tempo real", variant: "info" as const }
    : fresh === "stale" ? { text: "Atrasado", variant: "warning" as const }
    : { text: "Aguardando a fonte", variant: "muted" as const };

  return (
    <Card className="overflow-hidden" aria-labelledby="live-status-title" data-live-status="">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/10 px-3 py-2">
        <h2 id="live-status-title" className="flex items-center gap-1.5 text-xs font-semibold">
          <Radio className="size-3.5 text-primary" aria-hidden="true" />Acompanhamento ao vivo
        </h2>
        <Badge variant={chip.variant} className="text-[10px]">{chip.text}</Badge>
      </div>
      <div className="space-y-2 px-3 py-2.5 text-xs">
        {!linked ? (
          <p role="status" className="text-muted-foreground">
            Sem mercado da Polymarket vinculado a esta partida: não há fonte autorizada para o acompanhamento.
          </p>
        ) : live.problem && !s ? (
          <p role="status" className="text-muted-foreground">{PROBLEM[live.problem]}</p>
        ) : !s ? (
          <p role="status" className="text-muted-foreground">
            {live.rest.failing ? "Não foi possível ler a fonte agora; nova tentativa em instantes."
              : live.waiting ? PROBLEM.no_score : "Lendo o placar na fonte…"}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-semibold">{s.map ? "Mapa " + s.map + " de " + s.bestOf : "Série melhor de " + s.bestOf}</span>
              <span className="text-muted-foreground">Mapas <strong className="tabular-nums text-foreground">{s.maps.t1}–{s.maps.t2}</strong></span>
            </div>
            {/* The scoreline is the one polite announcement (it changes at most once a round). */}
            <p aria-live="polite" data-scoreline="" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-sm" title={"Placar da fonte: " + s.raw}>
              <span className="min-w-0 break-words text-right font-semibold text-team-a [overflow-wrap:anywhere]">{team1}</span>
              <span className="whitespace-nowrap text-base font-bold tabular-nums">
                {s.rounds ? s.rounds.t1 + " – " + s.rounds.t2 : "–"}
              </span>
              <span className="min-w-0 break-words font-semibold text-team-b [overflow-wrap:anywhere]">{team2}</span>
            </p>
            {!s.rounds && <p className="text-muted-foreground">Rounds: a fonte não traz o placar de rounds agora (fim de mapa ou série sem cobertura de rounds).</p>}
            {live.problem && <p role="status" className="text-warning">{PROBLEM[live.problem]}</p>}
            <p className="text-[11px] text-muted-foreground">
              {s.ended ? "Encerrada na fonte" : s.live === false ? "Fonte sem jogo em andamento agora" : "Em andamento"}
              {" · "}{s.versionKnown ? "atualizado na fonte às " + formatClockSeconds(iso(s.version), tz) : "recebido às " + formatClockSeconds(iso(s.receivedAt), tz)}
              {live.rest.readAt !== null && " · conferido às " + formatClockSeconds(iso(live.rest.readAt), tz)}
            </p>
          </>
        )}
        {linked && showLog && <LiveLog entries={live.state.entries} dropped={live.state.dropped} tz={tz} />}
        <p className="text-[10px] leading-4 text-muted-foreground">
          {linked && <>Fonte: placar esportivo público da Polymarket ({fresh === "realtime" || live.ws.status === "open" ? "canal em tempo real" : "conectando ao canal em tempo real"}).{" "}</>}
          Abates, bomba e eventos dentro do round: sem fonte autorizada gratuita, nada é estimado. Só exibição: não muda palpite nem resultado.
          {linked && sourceUrl && <>{" "}<a className="inline-flex items-center gap-0.5 underline underline-offset-2" href={sourceUrl}
            target="_blank" rel="noopener noreferrer">Abrir na fonte<ExternalLink className="size-3" aria-hidden="true" /></a></>}
        </p>
      </div>
    </Card>
  );
}

/** The observed changes, newest last. Follows the end while the reader is there; when they scroll
 * up it stays put and counts the new lines (a button jumps back). Not announced line by line. */
function LiveLog({ entries, dropped, tz }: { entries: { id: number; at: number; text: string }[]; dropped: number; tz: string }) {
  const box = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const seen = useRef(0);
  const [unseen, setUnseen] = useState(0);
  const last = entries.length ? entries[entries.length - 1]!.id : 0;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fresh = entries.filter((e) => e.id > seen.current).length;
    seen.current = last;
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    else if (fresh) setUnseen((n) => n + fresh);
  }, [last]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!entries.length) return null;
  const toEnd = () => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; atEnd.current = true; setUnseen(0); };
  return (
    <div className="relative">
      <h3 className="mb-1 text-[11px] font-semibold text-muted-foreground">Atualizações observadas</h3>
      <ol ref={box} role="log" aria-live="off" aria-label="Atualizações observadas do placar" tabIndex={0}
        onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; if (atEnd.current) setUnseen(0); }}
        className="max-h-44 space-y-1 overflow-y-auto rounded border bg-muted/5 p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {dropped > 0 && <li className="text-[10px] text-muted-foreground">{dropped} atualização(ões) mais antiga(s) fora da lista</li>}
        {entries.map((e) => (
          <li key={e.id} className="flex gap-2 text-[11px] leading-4">
            <time className="shrink-0 tabular-nums text-muted-foreground" dateTime={iso(e.at)}>{formatClockSeconds(iso(e.at), tz)}</time>
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{e.text}</span>
          </li>
        ))}
      </ol>
      {unseen > 0 && (
        <Button type="button" size="sm" variant="secondary" onClick={toEnd}
          className="absolute bottom-2 right-2 h-11 px-3 text-[11px] shadow sm:h-7">
          <ArrowDown className="mr-1 size-3" aria-hidden="true" />{unseen === 1 ? "1 nova" : unseen + " novas"}
        </Button>
      )}
    </div>
  );
}
