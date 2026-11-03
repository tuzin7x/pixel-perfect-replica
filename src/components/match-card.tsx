import { Link } from "@tanstack/react-router";
import { CirclePlay, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { MatchRow } from "@/lib/queries";
import { displayMatchStatus, matchSeriesScore } from "@/lib/match-status";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import { marketOpinion } from "@/lib/engine/market-opinion";
import { effectiveFixtureStatus, scheduleState } from "@/lib/schedule-board";
import { quoteFlags } from "@/lib/polymarket/quote-flags";
import { KickoffCountdown } from "@/components/kickoff-countdown";

function Logo({ url, name }: { url: string | null | undefined; name: string }) {
  return url && /^https:\/\//i.test(url) ? (
    <img src={url} alt={name} loading="lazy" className="size-8 shrink-0 object-contain" />
  ) : <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
    {name === "A definir" ? "?" : name.slice(0, 2).toUpperCase()}
  </span>;
}

/**
 * Order on the card is deliberate: (1) independent CS2 Intelligence pick,
 * computed without odds; (2) only then the Polymarket price as a comparison.
 */
export function MatchCard({ match, tz, insight, quote }: { match: MatchRow; tz: string; insight?: PregameInsight | undefined; quote?: QuoteResult | undefined }) {
  const now = Date.now();
  const t1 = match.team1?.name ?? "A definir";
  const t2 = match.team2?.name ?? "A definir";
  const effectiveStatus = displayMatchStatus(match, now);
  const schedule = scheduleState(match, now);
  const fixtureStatus = effectiveFixtureStatus(match, now);
  const score = matchSeriesScore(match, now);
  const isLive = effectiveStatus === "live";
  const phase = isLive ? "live" : "upcoming";
  const market = fixtureStatus ? marketOpinion(quote, match.id, phase, insight?.assessment, now) : null;
  const flags = quoteFlags(quote, match.id, phase, now);
  const when = match.scheduled_at ? formatDateTime(match.scheduled_at, tz) : null;

  const assessment = insight?.assessment;
  const ai = assessment?.botViews.find((b) => b.mode === "ai");
  const pickSide = ai && ai.basis !== "hypothesis" ? ai.side : null;
  const pickName = pickSide === "team1" ? t1 : pickSide === "team2" ? t2 : null;
  const calibrated = assessment?.kind === "recorded_model" && pickSide
    ? 100 * (pickSide === "team1" ? assessment.probability1 : assessment.probability2) : null;
  const showAnalysis = fixtureStatus !== null;

  return (
    <Link
      to="/partidas/$matchId"
      params={{ matchId: match.id }}
      className="group block rounded-lg border bg-surface p-3 transition-all hover:border-primary/50 hover:bg-surface-raised sm:p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{match.tournament?.name ?? "Torneio não informado"}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {isLive && <Badge variant="danger"><Radio className="mr-1 size-3" />AO VIVO</Badge>}
          {effectiveStatus === "unconfirmed" && <Badge variant="warning">STATUS A CONFIRMAR</Badge>}
          {schedule === "rescheduled" && <Badge variant="info">REAGENDADA</Badge>}
          {schedule === "verifying" && <Badge variant="warning">STATUS EM VERIFICAÇÃO</Badge>}
          {schedule === "tbd" && <Badge variant="warning">HORÁRIO A CONFIRMAR</Badge>}
          {match.format && <Badge variant="muted">{match.format}</Badge>}
        </div>
      </div>
      {schedule === "rescheduled" && (
        <p role="status" className="mb-3 rounded-md border border-info/30 bg-info/5 px-2.5 py-1.5 text-[11px] text-info">
          Novo horário confirmado pela PandaScore: {when}
        </p>
      )}
      {schedule === "verifying" && (
        <p role="status" className="mb-3 rounded-md border border-warning/30 bg-warning/5 px-2.5 py-1.5 text-[11px] text-warning">
          Adiamento informado pela fonte. Último horário conhecido ({when}) aguarda nova confirmação; início não confirmado.
        </p>
      )}
      {schedule === "tbd" && (
        <p role="status" className="mb-3 rounded-md border border-warning/30 bg-warning/5 px-2.5 py-1.5 text-[11px] text-warning">
          Partida adiada · novo horário ainda não publicado pela fonte.
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Logo url={match.team1?.logo_url} name={t1} />
          <span className="min-w-0 truncate text-sm font-semibold text-team-a">{t1}</span>
        </div>
        <span className="text-center text-xs font-semibold tabular-nums text-muted-foreground">{score}</span>
        <div className="flex min-w-0 flex-row-reverse items-center gap-2">
          <Logo url={match.team2?.logo_url} name={t2} />
          <span className="min-w-0 truncate text-right text-sm font-semibold text-team-b">{t2}</span>
        </div>
      </div>

      {showAnalysis && (
        <div className="mt-3 space-y-1.5 rounded-md border border-primary/25 bg-primary/5 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-wider text-primary">
                Palpite CS2 Intelligence{isLive ? " · pré-jogo congelado" : ""}
              </p>
              <p className="truncate text-sm font-bold">
                {!insight ? "Análise indisponível" : pickName ?? "Sem vantagem validada"}
              </p>
            </div>
            <div className="shrink-0 text-right">
              {calibrated !== null && Number.isFinite(calibrated) ? (
                <p className="font-mono text-sm font-bold tabular-nums text-primary">{calibrated.toFixed(0)}%</p>
              ) : null}
              <p className="text-[9px] text-muted-foreground">
                {!assessment ? "Sem dados suficientes" :
                  assessment.kind === "recorded_model" ? "Modelo registrado" :
                  assessment.kind === "exploratory_form" ? "Exploratório · baixa confiança" : "Sem estimativa confiável"}
                {assessment ? " · " + assessment.evidenceCount + " evidências" : ""}
              </p>
            </div>
          </div>
          {flags.state !== "missing" && !flags.scopeMismatch && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-primary/10 pt-1.5 text-[10px]">
              <span className="text-muted-foreground">Polymarket · vencedor da série (comparação)</span>
              {market && flags.state === "fresh" ? (
                <span className="font-mono font-bold tabular-nums text-primary">
                  {quote?.team1?.decimalOdds.toFixed(2) ?? "—"} / {quote?.team2?.decimalOdds.toFixed(2) ?? "—"}
                  <span className="ml-1 font-normal text-muted-foreground">
                    ({(100 * market.implied1).toFixed(0)}% / {(100 * market.implied2).toFixed(0)}%)
                  </span>
                </span>
              ) : (
                <span className="font-semibold text-warning">
                  {flags.state === "stale" ? "Preço desatualizado" : "Mercado suspenso / sem liquidez"}
                </span>
              )}
              {flags.wideSpread && <span className="w-full text-warning">Spread largo: preço pouco confiável.</span>}
              {market?.gapPercentagePoints != null && market.gapPercentagePoints >= 15 && (
                <span className="w-full text-warning">Divergência modelo × mercado de {market.gapPercentagePoints.toFixed(1)} p.p.</span>
              )}
            </div>
          )}
          {assessment?.kind === "exploratory_form" && pickName && (
            <p className="text-[10px] text-muted-foreground">Leitura de forma recente, não probabilidade calibrada nem aposta validada.</p>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground">
        <span className="tabular">{schedule === "tbd" ? "Horário a confirmar" : formatDateTime(match.scheduled_at, tz)}</span>
        {fixtureStatus === "upcoming" ? (
          <KickoffCountdown kickoff={match.scheduled_at} />
        ) : (
          <span className="flex items-center gap-1 text-primary">
            <CirclePlay className="size-3.5" /> Ver partida
          </span>
        )}
      </div>
    </Link>
  );
}
