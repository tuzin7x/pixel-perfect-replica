import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, Map as MapIcon, RefreshCw, Shield, Swords, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchCitoDetails, fetchCitoTeamPortraits } from "@/lib/cito.functions";
import {
  citoMaps, citoPlayers, citoScoreboard, citoSummary, citoVeto,
  display, pct, readableMap, obj, str, num, citoOfficialStream, type CitoPlayer,
} from "@/lib/cito-view";
import { formatDateTime } from "@/lib/format";
import type { CitoResult, CitoDetailKind } from "@/lib/cito.server";
import { confirmedLineupsFromScoreboard, enrichConfirmedLineups, type ConfirmedLiveLineups } from "@/lib/live-lineup";

type Detail = CitoResult & { kind: CitoDetailKind; matchId: string };
type DataMap = Partial<Record<CitoDetailKind,Detail>>;

function Empty({message}:{message:string}) {
  return <p className="rounded-lg border border-dashed p-5 text-center text-xs leading-5 text-muted-foreground">{message}</p>;
}
function DetailTime({result}:{result:Detail|undefined}) {
  if (!result) return null;
  return <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
    <Badge variant="muted">CitoAPI · {result.kind}</Badge>
    <span>Leitura: {formatDateTime(result.fetchedAt)}</span>
    {result.delaySeconds!==null&&<span>Delay informado: {result.delaySeconds}s</span>}
    {result.cached&&<span>cache 2 min</span>}
  </div>;
}
function Field({title,value}:{title:string;value:string|number|null}) {
  return <div className="min-w-0 rounded-md bg-muted/25 px-3 py-2">
    <p className="text-[11px] text-muted-foreground">{title}</p>
    <p className="mt-1 truncate text-sm font-semibold tabular-nums">{value??"—"}</p>
  </div>;
}
function TeamPlayers({title,players,compact=false}:{title:string;players:CitoPlayer[];compact?:boolean}) {
  return <div className="min-w-0 space-y-1.5">
    <h4 className="text-xs font-semibold">{title}</h4>
    {!players.length?<Empty message="Sem estatísticas de jogadores nesta partida."/>:
      <div tabIndex={0} role="region" aria-label="Tabela de dados ao vivo" className="min-w-0 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring rounded-md border">
        <table className={compact?"w-full text-[11px]":"w-full min-w-[530px] text-xs"}>
          <thead className="border-b bg-muted/20 text-muted-foreground">
            <tr><th className="px-2 py-1.5 text-left">Jogador</th><th>K</th><th>D</th><th>A</th>
              {!compact&&<><th>ADR</th><th>KAST</th></>}<th>Rating</th>{!compact&&<th>$</th>}</tr>
          </thead>
          <tbody>{players.map((p,i)=><tr key={p.id??i} className="border-b last:border-0">
            <td className="max-w-28 truncate px-2 py-1.5 font-medium">{p.nick} {p.alive===true?<span className="text-emerald-400">●</span>:p.alive===false?<span className="text-red-400">●</span>:null}</td>
            <td className="px-1 py-1.5 text-center tabular-nums">{display(p.kills)}</td>
            <td className="px-1 py-1.5 text-center tabular-nums">{display(p.deaths)}</td>
            <td className="px-1 py-1.5 text-center tabular-nums">{display(p.assists)}</td>
            {!compact&&<><td className="px-1 py-1.5 text-center tabular-nums">{p.adr!==null?p.adr.toFixed(1):"—"}</td>
              <td className="px-1 py-1.5 text-center tabular-nums">{pct(p.kast)}</td></>}
            <td className="px-1 py-1.5 text-center tabular-nums">{p.rating!==null?p.rating.toFixed(2):"—"}</td>
            {!compact&&<td className="px-1 py-1.5 text-center tabular-nums">{display(p.money)}</td>}
          </tr>)}</tbody>
        </table>
      </div>}
  </div>;
}

export function CitoLiveDetails({matchId,automatic=false,compact=false,onOfficialStream,onConfirmedLineups}:{matchId:string;automatic?:boolean;compact?:boolean;onOfficialStream?:((url:string)=>void)|undefined;onConfirmedLineups?:((lineups:ConfirmedLiveLineups)=>void)|undefined}) {
  const loadFn=useServerFn(fetchCitoDetails);
  const portraitFn=useServerFn(fetchCitoTeamPortraits);
  const [results,setResults]=useState<DataMap>({});
  const [tab,setTab]=useState<CitoDetailKind>("overview");
  const [autoPaused,setAutoPaused]=useState(false);
  const attempted=useRef(new Set<CitoDetailKind>());
  const tick=useRef(0);
  const fetcher=useMutation({
    mutationFn:async (request:{kind:CitoDetailKind;automatic:boolean})=>
      loadFn({data:{matchId,kind:request.kind,automatic:request.automatic}}),
    onSuccess:(data)=>setResults(prev=>({...prev,[data.kind]:data})),
    onError:(error:Error,request)=>{
      if(request.automatic && /cota|quota|pausada|chave|limite|429/i.test(error.message))
        setAutoPaused(true);
    },
    retry:false,
  });
  // Initially collect all five views sequentially, avoiding parallel bursts.
  useEffect(()=>{
    if(!automatic||autoPaused||fetcher.isPending||typeof document!=="undefined"&&document.hidden) return;
    const order:CitoDetailKind[]=["overview","scoreboard","player-stats","veto","state"];
    const next=order.find(kind=>!attempted.current.has(kind));
    if(!next) return;
    attempted.current.add(next);
    fetcher.mutate({kind:next,automatic:true});
  },[automatic,autoPaused,fetcher.isPending,fetcher.isSuccess,fetcher.isError,results]);

  // Once loaded, refresh one endpoint each 5 minutes while viewing the page.
  // Alternating overview/scoreboard yields current maps, rounds and players.
  useEffect(()=>{
    if(!automatic) return;
    const timer=window.setInterval(()=>{
      if(autoPaused||fetcher.isPending||document.hidden||!navigator.onLine||
        attempted.current.size<5) return;
      const kind:CitoDetailKind=tick.current++%2===0?"overview":"scoreboard";
      fetcher.mutate({kind,automatic:true});
    },5*60_000);
    return ()=>window.clearInterval(timer);
  },[automatic,autoPaused,fetcher.isPending]);
  const get=(kind:CitoDetailKind)=>results[kind];
  const request=(kind:CitoDetailKind,force=false)=>{
    setTab(kind);
    if((!results[kind]||force)&&!fetcher.isPending)fetcher.mutate({kind,automatic:false});
  };
  const overview=get("overview"), score=get("scoreboard"),
    player=get("player-stats"), state=get("state"), veto=get("veto");
  const overviewData=obj(overview?.data),summary=citoSummary(overview?.data);
  const maps=citoMaps(overview?.data);
  const officialStream=citoOfficialStream(overview?.data);
  useEffect(()=>{
    if(officialStream?.watchUrl) onOfficialStream?.(officialStream.watchUrl);
  },[officialStream?.watchUrl,onOfficialStream]);
  const scoreboard=citoScoreboard(score?.data);
  const confirmed = score ? confirmedLineupsFromScoreboard(scoreboard,score.fetchedAt) : null;
  const portraitIds = confirmed?.teams.map(t=>t.teamId) as [string,string]|undefined;
  const portraitsQuery=useQuery({
    queryKey:["cito_player_photos",...(portraitIds??[])],
    queryFn:()=>portraitFn({data:{teamIds:portraitIds!}}),
    enabled:Boolean(confirmed && confirmed.teams.some(t=>t.players.some(p=>!p.imageUrl))),
    staleTime:24*60*60_000,
    gcTime:24*60*60_000,
    refetchOnWindowFocus:false,
    retry:false,
  });
  useEffect(()=>{
    if (!confirmed || !onConfirmedLineups) return;
    onConfirmedLineups(enrichConfirmedLineups(confirmed,portraitsQuery.data?.portraits??[]));
  },[score?.fetchedAt,portraitsQuery.data,onConfirmedLineups,matchId]);
  const people=player && (!score || player.fetchedAt >= score.fetchedAt)
    ? citoPlayers(player.data) : scoreboard.players;
  const vetoInfo=citoVeto(veto?.data);
  const phase=obj(state?.data), bombPlanted=phase["bombPlanted"];
  const scoreState=obj(phase["score"]);
  const activeResult=get(tab);
  const tabs: {id:CitoDetailKind;name:string}[]=[
    {id:"overview",name:"Mapas e rounds"},
    {id:"scoreboard",name:"Scoreboard"},
    {id:"player-stats",name:"Jogadores"},
    {id:"veto",name:"Vetos"},
    {id:"state",name:"Estado"},
  ];

  return <div className={compact?"space-y-2":"space-y-4"}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      {!compact && <p className="text-xs text-muted-foreground">
        {automatic ? autoPaused?"Automação pausada para preservar a cota da CitoAPI":
          "CitoAPI privada · carregamento automático · 1 consulta a cada 5 min enquanto a aba estiver aberta"
          : "Painel CitoAPI privado · consulta manual"}
      </p>}
      <Button size="sm" variant="outline" disabled={fetcher.isPending}
        onClick={()=>request(tab,true)}>
        <RefreshCw className={fetcher.isPending?"mr-1 size-4 animate-spin":"mr-1 size-4"}/>
        {fetcher.isPending?"Consultando…":get(tab)?"Atualizar seção":"Carregar "+(tab==="overview"?"mapas e rounds":tab==="player-stats"?"jogadores":tab)}
      </Button>
    </div>

    {overview&&<div className={compact?"grid grid-cols-3 gap-1.5 rounded-md border bg-muted/10 p-2":"grid gap-2 rounded-xl border bg-muted/10 p-4 sm:grid-cols-3"}>
      <Field title="Série · BO" value={summary.bestOf!==null?"BO"+summary.bestOf:"—"}/>
      <Field title={summary.map?readableMap(summary.map):"Mapa atual"} value={summary.mapScore1!==null&&summary.mapScore2!==null?summary.mapScore1+" : "+summary.mapScore2:"—"}/>
      <Field title="Round atual" value={summary.round}/>
      <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <span className="text-sm font-semibold">{summary.team1} {display(summary.score1)} : {display(summary.score2)} {summary.team2}</span>
        <span className="text-[11px] text-muted-foreground">{summary.event??"Evento não informado"}</span>
        {officialStream&&<a href={officialStream.watchUrl} target="_blank" rel="noopener noreferrer"
          className="text-xs font-semibold text-primary hover:underline">
          Assistir transmissão oficial ({officialStream.platform})
        </a>}
      </div>
    </div>}

    <Tabs value={tab} onValueChange={next=>request(next as CitoDetailKind)}>
      <TabsList className="flex h-auto max-w-full flex-wrap justify-start gap-0.5 p-0.5 [&_button]:px-2 [&_button]:text-[11px]">
        {tabs.map(item=><TabsTrigger key={item.id} value={item.id}>{item.name}</TabsTrigger>)}
      </TabsList>

      <TabsContent value="overview" className="space-y-4">
        {overview? maps.length?<div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {maps.map(map=><Badge key={map.index} variant={map.status==="completed"?"success":"info"}>
              <MapIcon className="mr-1 size-3"/>{map.index}. {map.name} · {display(map.score1)}:{display(map.score2)}
            </Badge>)}
          </div>
          {maps.map(map=><div key={map.index} className="rounded-lg border p-3">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Mapa {map.index} · {map.name}</h4>
              <span className="text-xs text-muted-foreground">{map.status??"status não informado"} · {display(map.score1)} : {display(map.score2)}</span>
            </div>
            {map.rounds.length?
              <div className="flex flex-wrap gap-1.5">
                {map.rounds.map(round=>{
                  const winner1=round.winnerTeamId!==null&&round.winnerTeamId===summary.team1Id;
                  const winner2=round.winnerTeamId!==null&&round.winnerTeamId===summary.team2Id;
                  return <div key={round.round} title={[round.winnerTeam??"Vencedor não confirmado",round.reason??"",round.side??""].filter(Boolean).join(" · ")}
                    className={"flex min-w-9 flex-col items-center rounded-md border px-2 py-1.5 text-[11px] "+
                      (winner1?"border-orange-400/40 bg-orange-400/15 text-orange-300":
                       winner2?"border-sky-400/40 bg-sky-400/15 text-sky-300":"bg-muted/20 text-muted-foreground")}>
                    <strong>R{round.round}</strong><span>{round.side??"?"}</span>
                  </div>;
                })}
              </div>:<Empty message="A CitoAPI não devolveu histórico round a round para este mapa."/>}
            {map.complete===false&&<p className="mt-2 text-[11px] text-warning">
              Histórico parcial; nem todos os rounds foram confirmados pela fonte.
              {map.missing.length?" Faltam: "+map.missing.join(", "):""}
            </p>}
          </div>)}
        </div>:<Empty message="Nenhum mapa ou histórico de rounds disponível nesta resposta."/>:
        <Empty message="Selecione Mapas e rounds para consultar esta partida na CitoAPI."/>}
      </TabsContent>

      <TabsContent value="scoreboard" className="space-y-4">
        {score?<div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Field title="Mapa" value={readableMap(scoreboard.map)}/>
            <Field title="Round" value={scoreboard.round}/>
            <Field title="Lados CT : TR" value={scoreboard.ctScore!==null&&scoreboard.tScore!==null?scoreboard.ctScore+" : "+scoreboard.tScore:"—"}/>
            <Field title="Bomba" value={scoreboard.bombState}/>
          </div>
          {scoreboard.teams.map((t,i)=><div key={t.id??i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
            <strong>{t.name} <span className="text-muted-foreground">{t.side??"—"}</span></strong>
            <span>Mapa: {display(t.mapScore)} · Série: {display(t.seriesScore)} · Vivos: {display(t.alive)}</span>
            <span>Dinheiro: {display(t.money)} · Equip.: {display(t.equipment)}</span>
          </div>)}
          {scoreboard.players.length?<TeamPlayers title="Jogadores · placar deste mapa" players={scoreboard.players} compact={compact}/>:
            <Empty message="A CitoAPI não devolveu estatísticas no scoreboard desta partida."/>}
        </div>:<Empty message="Abra Scoreboard para consultar placar, economia e kills."/>}
      </TabsContent>

      <TabsContent value="player-stats" className="space-y-3">
        {player||score?<div className="space-y-3">
          <p className="text-xs text-muted-foreground">K/D/A, ADR, KAST, rating e equipamento somente quando a fonte fornece.</p>
          <TeamPlayers title="Estatísticas dos jogadores" players={people} compact={compact}/>
          {people.some(p=>p.headshots!==null)&&<div className="flex flex-wrap gap-2">
            {people.map(p=><span key={p.id??p.nick} className="rounded-md border bg-muted/10 px-2 py-1 text-xs">{p.nick}: {display(p.headshots)} HS · {display(p.entryKills)} entry kills</span>)}
          </div>}
        </div>:<Empty message="Clique em Jogadores para consultar as estatísticas individuais."/>}
      </TabsContent>

      <TabsContent value="veto" className="space-y-3">
        {veto?vetoInfo.steps.length?
          <div className="space-y-2">
            {vetoInfo.steps.map((step,i)=><div key={i} className="flex items-center gap-3 rounded-md border p-3 text-sm">
              <span className="w-5 text-xs text-muted-foreground">{step.order}.</span>
              <Badge variant={step.action==="ban"?"danger":step.action==="pick"?"success":"info"}>{step.action.toUpperCase()}</Badge>
              <strong>{step.map}</strong><span className="ml-auto text-xs text-muted-foreground">{step.team??"Decider"}</span>
            </div>)}
          </div>:<Empty message={"Vetos ainda não retornados pela CitoAPI. Estado: "+(vetoInfo.status??"não informado")}/>:
          <Empty message="Abra Vetos para consultar picks, bans e decider desta série."/>}
      </TabsContent>

      <TabsContent value="state" className="space-y-3">
        {state?<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Field title="Mapa" value={readableMap(str(phase["currentMap"]))}/>
          <Field title="Round" value={num(phase["currentRound"])}/>
          <Field title="Placar CT : TR" value={num(phase["currentScoreCt"])!==null&&num(phase["currentScoreT"])!==null?String(phase["currentScoreCt"])+":"+String(phase["currentScoreT"]):"—"}/>
          <Field title="CT" value={str(phase["ctTeam"])}/>
          <Field title="TR" value={str(phase["tTeam"])}/>
          <Field title="Bomba plantada" value={typeof bombPlanted==="boolean"?(bombPlanted?"Sim":"Não"):"—"}/>
        </div>:<Empty message="Abra Estado para consultar lados, bomba e fase do round."/>}
      </TabsContent>
    </Tabs>

    {activeResult&&<DetailTime result={activeResult}/>}
    {fetcher.isError&&<p role="alert" className="rounded-lg border border-destructive/25 p-3 text-xs text-destructive">
      {fetcher.error instanceof Error?fetcher.error.message:"Não foi possível consultar."}
    </p>}
    {!compact && <p className="text-[11px] leading-5 text-muted-foreground">
      A CitoAPI atualiza conforme a cobertura e o delay do seu plano. Esta área é privada.
      {automatic
        ? " Os detalhes são carregados sequencialmente. Depois, rounds e scoreboard alternam a atualização a cada 5 minutos. A automação reserva 100 chamadas do plano."
        : " Cada seção solicita dados separadamente para preservar sua cota."}
    </p>}
  </div>;
}
