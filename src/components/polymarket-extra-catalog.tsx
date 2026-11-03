import {useMemo,useState} from "react";
import {CalendarDays,ExternalLink,Eye} from "lucide-react";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {SectionTitle} from "@/components/status";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from "@/components/ui/dialog";
import type {PolymarketCatalogGame} from "@/lib/polymarket/market-catalog";
import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";
import type {QuoteResult} from "@/lib/polymarket/market-data";
import {getCatalogPrimaryPick} from "@/lib/polymarket/catalog-primary-pick";
import {dayKey,formatDateTime} from "@/lib/format";
import {KickoffCountdown} from "@/components/kickoff-countdown";

export function CatalogMatchCard({game,report,loading,researchError,tz}:{
  game:PolymarketCatalogGame;
  report:CatalogGameAnalysis|undefined;
  loading:boolean;researchError:boolean;tz:string;
}){
  const pick=getCatalogPrimaryPick(report);
  const chosen=pick?(pick.team==="team1"?game.team1:game.team2):null;
  const assessment=report?.assessment;
  const speculative=assessment?.botViews.find(v=>v.mode==="ai")?.basis==="hypothesis";
  const date=game.startedBySchedule?"Início previsto já passou":formatDateTime(game.gameStartTime,tz);
  return <Dialog>
    <div className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-border/70 bg-surface p-3 transition-colors hover:border-primary/35">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-[10px] text-muted-foreground" title={game.tournament}>
          {game.tournament}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <Badge variant="warning" title="Jogo listado só no catálogo Gamma da Polymarket, sem fixture confirmado pela fonte oficial">SÓ POLYMARKET</Badge>
          <Badge variant="muted">{game.format}</Badge>
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-xs font-bold">
        <span className="min-w-0 truncate text-team-a" title={game.team1}>{game.team1}</span>
        <span className="text-[10px] font-normal text-muted-foreground">vs</span>
        <span className="min-w-0 truncate text-right text-team-b" title={game.team2}>{game.team2}</span>
      </div>
      <div className="flex min-h-12 items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2">
        <div className="min-w-0">
          <p className="text-[9px] font-bold uppercase tracking-wider text-primary">
            {pick?"Palpite · "+pick.label:
              loading&&!report?"Analisando":"Sem análise disponível"}
          </p>
          <p className="truncate text-sm font-bold text-foreground" title={chosen??undefined}>
            {chosen??(researchError?"Análise indisponível":
              loading&&!report?"Buscando histórico…":"Sem vantagem validada")}
          </p>
        </div>
        {pick?.percent!==null&&pick?.percent!==undefined&&
          <div className="shrink-0 text-right">
            <p className="font-mono text-base font-bold tabular-nums text-primary">
              {pick.percent.toFixed(1)}%
            </p>
            <p className="text-[9px] text-muted-foreground">
              {pick.exploratory?"Exploratório":"Modelo registrado"}
            </p>
          </div>}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
        <span className="inline-flex min-w-0 items-center gap-1 truncate text-[10px] text-muted-foreground"
          title={date}><CalendarDays className="size-3 shrink-0"/>{date}</span>
        <KickoffCountdown kickoff={game.gameStartTime} unconfirmedSource/>
        <DialogTrigger asChild>
          <button type="button" className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            aria-label={"Ver jogo e análise de "+game.team1+" contra "+game.team2}>
            <Eye className="size-3.5"/> Ver jogo
          </button>
        </DialogTrigger>
      </div>
    </div>
    <DialogContent className="max-h-[85vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto p-4 sm:p-6">
      <DialogHeader>
        <DialogTitle className="pr-6 text-left text-base">
          {game.team1} vs {game.team2}
        </DialogTitle>
        <DialogDescription className="text-left text-xs">
          {game.tournament} · {game.format} · {date}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-primary">
            {pick?"PALPITE · "+pick.label:
              "Pesquisa ainda indisponível"}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="text-base font-bold">{chosen??"Sem vantagem demonstrada"}</p>
            {pick?.percent!==null&&pick?.percent!==undefined&&
              <span className="font-mono text-lg font-bold tabular-nums text-primary">
                {pick.percent.toFixed(1)}%
              </span>}
          </div>
          {pick&&<p className="mt-1 text-[11px] text-muted-foreground">
            {speculative
              ?"Escolha recreativa por desempate nominal, sem evidência de superioridade e sem stake. Não registrar como probabilidade."
              :pick.exploratory
                ?"Preferência exploratória, sem probabilidade calibrada ou garantia."
                :"Probabilidade histórica registrada. Não garante vitória."}
          </p>}
        </div>
        {report&&<div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-md border p-3">
              <p className="truncate font-semibold" title={game.team1}>{game.team1}</p>
              <p className="mt-1 text-muted-foreground">
                {report.team1Wins} vitórias / {report.team1Matches} séries
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="truncate font-semibold" title={game.team2}>{game.team2}</p>
              <p className="mt-1 text-muted-foreground">
                {report.team2Wins} vitórias / {report.team2Matches} séries
              </p>
            </div>
          </div>
          {assessment&&assessment.kind!=="neutral"&&
            <p className="text-xs font-semibold">
              Índice histórico: {game.team1} {(assessment.probability1*100).toFixed(1)}% /
              {" "}{game.team2} {(assessment.probability2*100).toFixed(1)}%
            </p>}
          <div className="space-y-2">
            <p className="text-xs font-bold">Opinião do CS2 Intelligence AI</p>
            {assessment?.botViews.filter(bot=>bot.mode==="ai").map(bot=><div key={bot.mode}
              className="space-y-1 rounded-md border p-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <strong>{bot.label}</strong>
                <span className={bot.side?"font-semibold text-primary":"text-muted-foreground"}>
                  {bot.side==="team1"?game.team1:
                    bot.side==="team2"?game.team2:"Sem seleção"}
                </span>
              </div>
              {bot.basis==="hypothesis"&&<p className="text-[10px] font-semibold text-warning">
                SEM HISTÓRICO · opinião ilustrativa, 0u de stake
              </p>}
              {bot.evidence.map((e,i)=><p key={i} className="text-[11px] leading-4 text-muted-foreground">
                {e}
              </p>)}
            </div>)}
            {!assessment&&<p className="text-xs text-muted-foreground">
              Sem informações suficientes para avaliar o confronto.
            </p>}
          </div>
          <div className="rounded-md border p-3 text-xs">
            <p className="mb-1 font-semibold">Análise completa</p>
            <p className="leading-5 text-muted-foreground">{report.explanation}</p>
            {report.h2h.total>0&&<p className="mt-2 leading-5 text-muted-foreground">
              Confrontos diretos registrados: {report.h2h.team1Wins} a
              {" "}{report.h2h.team2Wins} em {report.h2h.total} séries.
            </p>}
          </div>
        </div>}
        {!report&&<p className="text-xs text-muted-foreground">
          {researchError?"A pesquisa histórica não está disponível agora.":
            loading?"Consultando partidas históricas reais…":
            "Aguardando vinculação das equipes ao histórico."}
        </p>}
        <p className="text-[11px] leading-5 text-muted-foreground">
          Fonte: histórico real PandaScore e catálogo da Polymarket.
          A leitura exploratória não é aposta registrada no Bot WinRate e
          não inclui odds executáveis até a verificação do mercado.
        </p>
        <a href={game.marketUrl} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
          Ver mercado na Polymarket <ExternalLink className="size-3.5"/>
        </a>
      </div>
    </DialogContent>
  </Dialog>;
}

export function PolymarketExtraCatalog({games,quotes,analyses,loading,researchError,tz,team,date,format,tournament}:{
  games:PolymarketCatalogGame[];quotes:Record<string,QuoteResult>;
  analyses:Record<string,CatalogGameAnalysis>;
  loading:boolean;researchError:boolean;
  tz:string;team:string;date:string;format:string;tournament:string;
}){
  const [showAll,setShowAll]=useState(false);
  const [includeStarted,setIncludeStarted]=useState(false);
  const known=useMemo(()=>new Set(Object.values(quotes).map(x=>x.marketId)),[quotes]);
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
  }),[games,known,tz,team,date,format,tournament]);
  const now=Date.now();
  const isStarted=(g:PolymarketCatalogGame)=>
    g.startedBySchedule||Date.parse(g.gameStartTime)<=now;
  const started=remaining.filter(isStarted);
  const selectable=includeStarted?remaining:remaining.filter(g=>!isStarted(g));
  const visible=showAll?selectable:selectable.slice(0,16);
  return <section className="space-y-3">
    <SectionTitle eyebrow="Descoberta direta da Polymarket" title="Outros mercados de CS2"
      right={<span className="text-xs tabular-nums text-muted-foreground">{selectable.length}</span>}/>
    {started.length>0&&<label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
      <input type="checkbox" checked={includeStarted}
        onChange={e=>{setIncludeStarted(e.target.checked);setShowAll(false);}}
        className="accent-primary"/>
      Mostrar {started.length} mercados com início previsto já ultrapassado
    </label>}
    {!selectable.length?<Card className="p-3 text-xs text-muted-foreground">
      Nenhum mercado adicional para os filtros selecionados.
    </Card>:<>
      <div className="grid gap-3 sm:grid-cols-2">
        {visible.map(g=><CatalogMatchCard key={g.marketId} game={g}
          report={analyses[g.marketId]} loading={loading}
          researchError={researchError} tz={tz}/>)}
      </div>
      {selectable.length>16&&<button type="button" onClick={()=>setShowAll(v=>!v)}
        className="rounded-md border px-3 py-2 text-xs font-semibold hover:bg-accent">
        {showAll?"Mostrar menos":"Mostrar todos os "+selectable.length+" mercados adicionais"}
      </button>}
    </>}
  </section>;
}
