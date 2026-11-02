import {useMemo,useState} from "react";
import {ExternalLink,CalendarDays} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {SectionTitle} from "@/components/status";
import type {PolymarketCatalogGame} from "@/lib/polymarket/market-catalog";
import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";
import type {QuoteResult} from "@/lib/polymarket/market-data";
import {dayKey,formatDateTime} from "@/lib/format";

/**
 * These are real, individually identified Gamma CS2 SERIES markets, but they
 * have not been matched to a fully verified local PandaScore + CLOB fixture.
 * Showing the market does NOT assert a bot prediction or executable odds.
 */
export function PolymarketExtraCatalog({games,quotes,analyses,loading,researchError,tz,team,date,format,tournament}:{
  games:PolymarketCatalogGame[];quotes:Record<string,QuoteResult>;
  analyses:Record<string,CatalogGameAnalysis>;
  loading:boolean;researchError:boolean;
  tz:string;team:string;date:string;format:string;tournament:string;
}){
  const [showAll,setShowAll]=useState(false);
  const [includeStarted,setIncludeStarted]=useState(false);
  const known=new Set(Object.values(quotes).map(x=>x.marketId));
  const remaining=useMemo(()=>games.filter(g=>{
    if(known.has(g.marketId))return false;
    if(format!=="all"&&g.format!==format)return false;
    if(team&&!([g.team1,g.team2].join(" ").toLowerCase().includes(team.toLowerCase())))return false;
    if(date&&dayKey(g.gameStartTime,tz)!==date)return false;
    if(tournament!=="all"){
      const normalized=(value:string)=>value.normalize("NFKC").trim()
        .replace(/\s+/g," ").toLowerCase();
      if(normalized(g.tournament)!==tournament)return false;
    }
    return true;
  }),[games,quotes,tz,team,date,format,tournament]);
  const now=Date.now();
  const isStarted=(g:PolymarketCatalogGame)=>
    g.startedBySchedule||Date.parse(g.gameStartTime)<=now;
  const started=remaining.filter(isStarted);
  const selectable=includeStarted?remaining:remaining.filter(g=>!isStarted(g));
  const visible=showAll?selectable:selectable.slice(0,16);
  return <section className="space-y-3">
    <SectionTitle eyebrow="Descoberta direta da Polymarket"
      title="Outros mercados de CS2"
      right={<span className="text-xs tabular-nums text-muted-foreground">{selectable.length}</span>}/>
    <p className="text-xs leading-5 text-muted-foreground">
      Partidas encontradas na Polymarket com análise das equipes baseada em
      partidas anteriores registradas na PandaScore, quando seus IDs podem
      ser identificados com segurança. Sem vínculo com a ficha da partida,
      a avaliação é exploratória e não cria uma aposta oficial.
    </p>
    {started.length>0&&<label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
      <input type="checkbox" checked={includeStarted}
        onChange={e=>{setIncludeStarted(e.target.checked);setShowAll(false);}}
        className="accent-primary"/>
      Mostrar {started.length} mercados com início previsto já ultrapassado (status não confirmado)
    </label>}
    {!selectable.length?<Card className="p-3 text-xs text-muted-foreground">
      Nenhum mercado adicional para os filtros selecionados.
    </Card>:<>
      <div className="grid gap-3 sm:grid-cols-2">
        {visible.map(g=><div key={g.marketId}
          className="min-w-0 rounded-lg border bg-surface p-3 transition-colors hover:border-primary/50 hover:bg-surface-raised">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={g.tournament}>
              {g.tournament}
            </span>
            <Badge variant="muted">{g.format}</Badge>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs font-semibold">
            <span className="min-w-0 truncate text-team-a" title={g.team1}>{g.team1}</span>
            <span className="shrink-0 font-normal text-muted-foreground">vs</span>
            <span className="min-w-0 truncate text-team-b" title={g.team2}>{g.team2}</span>
          </div>
          {(()=>{
            const report=analyses[g.marketId];
            if(!report)return <p className="mt-2 text-[10px] text-muted-foreground">
              {researchError?"Análise histórica indisponível nesta consulta.":
                loading?"Buscando histórico real das equipes…":
                "Aguardando associação segura do histórico à partida."}
            </p>;
            const playable=report.status==="analyzed"||report.status==="limited";
            const estimate=report.assessment;
            return <div className="mt-3 space-y-2 rounded-md border border-primary/15 bg-primary/5 p-2.5">
              <p className="text-[11px] font-semibold">
                {playable?"Análise histórica das equipes":
                  report.status==="started"?"Status da partida não confirmado":
                    "Histórico ainda não vinculado"}
              </p>
              {playable&&<p className="text-[10px] text-muted-foreground">
                Últimos resultados: {g.team1} {report.team1Wins}V/{report.team1Matches} ·
                {" "}{g.team2} {report.team2Wins}V/{report.team2Matches}
              </p>}
              {playable&&estimate&&<p className="text-[11px] font-semibold">
                {estimate.kind==="exploratory_form"
                  ?g.team1+" "+(100*estimate.probability1).toFixed(1)+"% / "+
                   g.team2+" "+(100*estimate.probability2).toFixed(1)+"%"
                  :"Sem probabilidade estatística confiável"}
              </p>}
              {playable&&estimate&&<div className="grid grid-cols-3 gap-1 border-t border-primary/10 pt-2">
                {estimate.botViews.map(bot=><div key={bot.mode}
                  className="min-w-0 text-[10px]" title={bot.evidence.join(" ")}>
                  <p className="truncate font-semibold">{bot.label}</p>
                  <p className="break-words text-muted-foreground">
                    {bot.side==="team1"?g.team1:
                      bot.side==="team2"?g.team2:"Sem seleção"}
                  </p>
                </div>)}
              </div>}
              <p className="text-[10px] leading-4 text-muted-foreground">
                {report.explanation}
              </p>
              {playable&&<p className="text-[10px] text-muted-foreground">
                Pesquisa exploratória com resultados reais; não registra aposta no Bot WinRate.
              </p>}
            </div>;
          })()}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3"/>
              {g.startedBySchedule?"Horário marcado já passou · status não confirmado":
                formatDateTime(g.gameStartTime,tz)}
            </span>
            <a href={g.marketUrl} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
              aria-label={"Abrir mercado "+g.team1+" contra "+g.team2+" na Polymarket"}>
              Polymarket <ExternalLink className="size-3"/>
            </a>
          </div>
        </div>)}
      </div>
      {selectable.length>16&&<button type="button" onClick={()=>setShowAll(v=>!v)}
        className="rounded-md border px-3 py-2 text-xs font-semibold hover:bg-accent">
        {showAll?"Mostrar menos":"Mostrar todos os "+selectable.length+" mercados adicionais"}
      </button>}
    </>}
    <p className="text-[10px] leading-4 text-muted-foreground">
      Catálogo do vencedor da série, sem contar mercados de mapas, handicaps ou totais.
      Uma partida listada aqui não representa uma odd executável conferida nos dois lados.
    </p>
  </section>;
}
