import { Link } from "@tanstack/react-router";
import { CirclePlay, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import type { MatchRow } from "@/lib/queries";
import { displayMatchStatus, matchSeriesScore } from "@/lib/match-status";
import type { PregameInsight } from "@/lib/engine/pregame";
import type { QuoteResult } from "@/lib/polymarket/market-data";
import {marketOpinion} from "@/lib/engine/market-opinion";

function Logo({ url, name }: { url: string | null | undefined; name: string }) {
  return url && /^https:\/\//i.test(url) ? (
    <img src={url} alt={name} loading="lazy" className="size-8 shrink-0 object-contain" />
  ) : <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
    {name === "A definir" ? "?" : name.slice(0, 2).toUpperCase()}
  </span>;
}

export function MatchCard({ match, tz, insight, quote }: { match: MatchRow; tz: string; insight?: PregameInsight | undefined; quote?: QuoteResult | undefined }) {
  const t1 = match.team1?.name ?? "A definir";
  const t2 = match.team2?.name ?? "A definir";
  const effectiveStatus = displayMatchStatus(match);
  const awaitingLive = match.status === "upcoming" && !!match.scheduled_at && new Date(match.scheduled_at).getTime() <= Date.now();
  const score = matchSeriesScore(match);
  const liveOrUpcoming=match.status==="live"?"live":"upcoming";
  const market=marketOpinion(quote,match.id,liveOrUpcoming,insight?.assessment,Date.now());
  const marketFavorite=market?.marketFavorite==="team1"?t1:
    market?.marketFavorite==="team2"?t2:null;
  const postponed = effectiveStatus === "postponed";
  const newSchedule = postponed && match.scheduled_at ? formatDateTime(match.scheduled_at, tz) : null;
  return (
    <Link
      to="/partidas/$matchId"
      params={{ matchId: match.id }}
      className="group block rounded-lg border bg-surface p-4 transition-all hover:border-primary/50 hover:bg-surface-raised"
    >
      <div className="mb-4 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{match.tournament?.name ?? "Torneio não informado"}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {effectiveStatus === "live" && <Badge variant="danger"><Radio className="mr-1 size-3" />AO VIVO</Badge>}
          {effectiveStatus === "unconfirmed" && <Badge variant="warning">STATUS A CONFIRMAR</Badge>}
          {postponed && <Badge variant="warning">ADIADA</Badge>}
          {awaitingLive && <Badge variant="warning">INÍCIO A CONFIRMAR</Badge>}
          {match.format && <Badge variant="muted">{match.format}</Badge>}
        </div>
      </div>
      {postponed && (
        <div role="status" className="mb-3 rounded-md border border-warning/30 bg-warning/5 px-2.5 py-2 text-[11px] font-medium text-warning">
          {newSchedule ? "ADIADA · Novo horário: " + newSchedule
            : "ADIADA · Horário ainda não disponível"}
        </div>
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
      {(effectiveStatus==="upcoming"||effectiveStatus==="live")&&
        (insight?.assessment||market)&&
        <div className="mt-3 space-y-2 rounded-md border border-primary/25 bg-primary/5 px-2.5 py-2">
          {market?<div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[11px] font-semibold">
              {market.marketFavorite?"Mercado favorece "+marketFavorite:"Mercado sem favorito claro"}
            </span>
            <span className="font-mono text-[11px] font-bold tabular-nums text-primary">
              {(100*market.implied1).toFixed(0)}% / {(100*market.implied2).toFixed(0)}%
            </span>
          </div>:<div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[11px] font-semibold">{insight?.title}</span>
            <span className="font-mono text-[11px] font-bold tabular-nums">
              {insight?.assessment?.kind==="neutral"?"Sem percentual confiável":
                (100*(insight?.assessment?.probability1??.5)).toFixed(0)+"% / "+
                (100*(insight?.assessment?.probability2??.5)).toFixed(0)+"%"}
            </span>
          </div>}
          {insight?.assessment&&insight.assessment.kind!=="neutral"&&
            <p className="text-[10px] text-muted-foreground">
            Modelo/forma histórica: {(insight.assessment.probability1*100).toFixed(0)}% /
            {" "}{(insight.assessment.probability2*100).toFixed(0)}%
            {market?.gapPercentagePoints!==null&&market?.gapPercentagePoints!==undefined&&
              market.gapPercentagePoints>=15?
              " · Divergência de "+market.gapPercentagePoints.toFixed(1)+" p.p.":""}
          </p>}
          {insight?.assessment?.kind==="neutral"&&
            <p className="text-[10px] text-muted-foreground">
              Sem dados históricos suficientes, não é uma estimativa de 50/50.
              {market?" Os percentuais acima representam somente o mercado.":""}
            </p>}
          {match.status==="live"&&<p className="text-[10px] font-semibold text-primary">
            LEITURA AO VIVO · mercado em tempo real, histórico pré-jogo congelado
          </p>}
          <div className="grid grid-cols-3 gap-1 border-t border-primary/10 pt-2">
            {(market?.bots??insight?.assessment?.botViews??[]).map(bot=>
              <span key={bot.mode} className="truncate text-[9px] text-muted-foreground"
                title={"reason" in bot?bot.reason:bot.evidence.join(" ")}>
                <strong className="text-foreground">
                  {bot.mode==="sniper"?"Sniper":bot.mode==="analyst"?"Analista":"Caçador"}:
                </strong>
                {" "}{("side" in bot?bot.side:bot.pick)==="team1"?t1:
                  ("side" in bot?bot.side:bot.pick)==="team2"?t2:"Sem evidência"}
              </span>)}
          </div>
          {insight?.assessment?.botViews.some(bot=>bot.basis==="hypothesis")&&
            <p className="text-[10px] text-warning">
              Palpites sem dados são hipóteses recreativas, não sinais de aposta.
            </p>}
        </div>}
      {quote?.tradeable&&Date.now()-Date.parse(quote.capturedAt)<120_000&&
        <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2">
          <span className="min-w-0 text-[10px] font-semibold text-muted-foreground">
            Polymarket · Vencedor da série
          </span>
          <div className="flex shrink-0 gap-3 font-mono text-xs font-bold tabular-nums text-primary">
            <span>{quote.team1?.decimalOdds.toFixed(2)??"—"}</span>
            <span className="text-muted-foreground">/</span>
            <span>{quote.team2?.decimalOdds.toFixed(2)??"—"}</span>
          </div>
        </div>}
      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
        <span className="tabular">
          {postponed ? (newSchedule ? "Novo horário: " + newSchedule : "Horário ainda não disponível")
            : formatDateTime(match.scheduled_at, tz)}
        </span>
        <span className="flex items-center gap-1 text-primary">
          <CirclePlay className="size-3.5" /> Ver partida
        </span>
      </div>
    </Link>
  );
}
