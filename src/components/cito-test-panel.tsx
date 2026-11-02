import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { KeyRound, Radio, RefreshCw, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { fetchCitoLive, getCitoStatus } from "@/lib/cito.functions";
import { CitoLiveDetails } from "@/components/cito-live-details";
import { sameMatchTeams, readableMap, display } from "@/lib/cito-view";
import type { ConfirmedLiveLineups } from "@/lib/live-lineup";

export function CitoTestPanel({ suggestedTeams, compact = false, onOfficialStream, onConfirmedLineups, onEventName }: {
  suggestedTeams?: [string, string]; compact?: boolean;
  onOfficialStream?:(url:string)=>void;
  onConfirmedLineups?:((lineups:ConfirmedLiveLineups)=>void)|undefined;
  onEventName?:((name:string)=>void)|undefined;
}) {
  const statusFn = useServerFn(getCitoStatus);
  const listFn = useServerFn(fetchCitoLive);
  const status = useQuery({queryKey:["cito_api_status"],queryFn:()=>statusFn(),staleTime:60_000});
  const automatic=Boolean(suggestedTeams);
  const autoList=useQuery({
    queryKey:["cito_private_live_list"],
    queryFn:()=>listFn({data:{automatic:true}}),
    enabled:automatic&&status.data?.automaticAllowed===true,
    staleTime:5*60_000,
    refetchInterval:15*60_000,
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:false,
    retry:false,
  });
  const list = useMutation({
    mutationFn:()=>listFn({data:{automatic:false}}),
    onError:(error:Error)=>toast.error(error.message),
  });
  const matchList = list.data ?? autoList.data;
  const [selectedMatch,setSelectedMatch]=useState<string|null>(null);

  const matches=useMemo(()=>{
    const values=matchList?.matches ?? [];
    if (!suggestedTeams) return values;
    return [...values].sort((a,b)=>
      Number(sameMatchTeams(b.team1,b.team2,...suggestedTeams))-
      Number(sameMatchTeams(a.team1,a.team2,...suggestedTeams)));
  },[matchList,suggestedTeams?.[0],suggestedTeams?.[1]]);
  // Only auto-select when precisely one live fixture has both matching team names.
  // Multiple matches or no match require human inspection.
  const matched=suggestedTeams
    ?matches.filter(m=>sameMatchTeams(m.team1,m.team2,...suggestedTeams)):[];
  const autoId=automatic&&matched.length===1?matched[0]?.id:null;
  const activeId=selectedMatch??autoId;
  const selected=matches.find(m=>m.id===activeId);
  const goodMatch = selected && suggestedTeams &&
    sameMatchTeams(selected.team1,selected.team2,...suggestedTeams);
  useEffect(()=>{
    if(goodMatch && selected?.event) onEventName?.(selected.event);
  },[goodMatch, selected?.event, onEventName]);

  if (compact) {
    return <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/10 px-3 py-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide">Estatísticas ao vivo</h3>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground">CitoAPI · ~60s</span>
          {selected&&<Badge variant="danger">LIVE</Badge>}
        </div>
      </div>
      <div className="space-y-2 p-2.5">
        {!status.data?.configured && !status.isPending &&
          <p className="text-xs text-muted-foreground">CitoAPI indisponível. Verifique a chave.</p>}
        {autoList.isFetching&&!matchList&&
          <p className="animate-pulse text-xs text-muted-foreground">Localizando o jogo ao vivo…</p>}
        {autoList.isError&&<p role="status" className="text-xs text-destructive">
          {autoList.error instanceof Error?autoList.error.message:"Erro na consulta ao vivo."}
        </p>}
        {status.data?.configured && !status.data.automaticAllowed &&
          <p className="text-xs text-warning">Atualização automática pausada para preservar a cota.</p>}
        {selected ? <>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold">{selected.team1} <span className="text-muted-foreground">vs</span> {selected.team2}</span>
            <span className="shrink-0 tabular-nums font-semibold text-primary">{display(selected.mapScore1)}:{display(selected.mapScore2)}</span>
          </div>
          <CitoLiveDetails key={selected.id} matchId={selected.id}
            automatic={automatic && activeId === autoId} compact onOfficialStream={onOfficialStream}
            onConfirmedLineups={goodMatch ? onConfirmedLineups : undefined}/>
        </> : matches.length ? <>
          <p className="text-[11px] text-muted-foreground">
            {matched.length===0?"Partida não localizada automaticamente. Selecione o confronto correto.":
              "Há partidas semelhantes. Escolha a correta:"}
          </p>
          <div className="space-y-1.5">
            {matches.slice(0,6).map(m=><button type="button" key={m.id}
              className="flex w-full items-center justify-between gap-2 rounded border px-2 py-2 text-left text-xs hover:border-primary/60"
              onClick={()=>setSelectedMatch(m.id)}>
              <span className="min-w-0 truncate">{m.team1} vs {m.team2}</span>
              <span className="shrink-0 tabular-nums">{display(m.score1)}:{display(m.score2)}</span>
            </button>)}
          </div>
        </> : status.data?.configured && !autoList.isFetching &&
          <p className="text-xs text-muted-foreground">Sem jogo correspondente ao vivo na CitoAPI.</p>}
        {matchList&&<div className="flex items-center justify-between border-t pt-2 text-[10px] text-muted-foreground">
          <span>Fonte: CitoAPI · {matchList.delaySeconds??"~60"}s atraso</span>
          <span>{formatDateTime(matchList.fetchedAt)}</span>
        </div>}
      </div>
    </div>;
  }

  return <Card className={"space-y-4 p-5 "+(compact?"border-primary/15":"")}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="font-semibold">CitoAPI · central de rounds e estatísticas</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Dados de mapa, rounds, economia, jogadores e vetos. Acesso para usuários conectados.
        </p>
      </div>
      <Badge variant={status.data?.configured?"success":"warning"}>
        <KeyRound className="mr-1 size-3"/>
        {status.isLoading?"Verificando chave…":status.data?.configured?"Chave presente":"CITO_API_KEY ausente"}
      </Badge>
    </div>
    {!compact&&<div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-muted-foreground">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning"/>
      <span>
        A CitoAPI é exibida apenas para usuários conectados, sem acesso público anônimo.
        Cada consulta pode consumir uma chamada da sua cota. Não há atualização automática.
      </span>
    </div>}
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline"
        disabled={!status.data?.configured || list.isPending}
        onClick={()=>{setSelectedMatch(null);list.mutate();}}>
        <RefreshCw className={list.isPending?"size-4 animate-spin":"size-4"}/>
        {list.isPending?"Consultando…":"Consultar partidas ao vivo"}
      </Button>
      {matchList&&<span className="text-xs text-muted-foreground">
        {matchList.matches.length} partidas · {formatDateTime(matchList.fetchedAt)}
        {matchList.delaySeconds!==null?" · delay "+matchList.delaySeconds+"s":""}
        {matchList.cached?" · cache":""}
      </span>}
    </div>
    {automatic&&status.data?.configured&&<p className="text-xs text-muted-foreground">
      {status.data.automaticAllowed
        ? "Ativado: partida identificada automaticamente; dados atualizados enquanto você acompanha o jogo."
        : "Automação pausada pela cota CitoAPI; preserve 100 consultas para testes manuais."}
      {status.data.remaining!==null?" · Restantes: "+status.data.remaining+" / "+(status.data.limit??"?"):""}
      {status.data.quotaError?" · "+status.data.quotaError:""}
    </p>}
    {autoList.isFetching&&!matchList&&automatic&&<p className="text-xs text-muted-foreground">Localizando partida na CitoAPI…</p>}
    {autoList.isError&&!matchList&&<p role="status" className="text-xs text-destructive">
      {autoList.error instanceof Error?autoList.error.message:"Não foi possível consultar a CitoAPI."}
    </p>}
    {matchList&&<div className="space-y-3">
      {!matches.length&&<p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        A CitoAPI não informou partidas ao vivo neste momento.
      </p>}
      <div className="grid gap-2 lg:grid-cols-2">
        {matches.map(match=>{
          const suggested=!!suggestedTeams&&sameMatchTeams(match.team1,match.team2,...suggestedTeams);
          return <button key={match.id} type="button" onClick={()=>setSelectedMatch(match.id)}
            className={"rounded-lg border p-3 text-left transition-colors hover:border-primary/60 "+
              (selectedMatch===match.id?"border-primary bg-primary/5":"")}>
            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate">{match.event??"Torneio não informado"}</span>
              <Badge variant={suggested?"success":"danger"}>{suggested?"Possível correspondência":"AO VIVO"}</Badge>
            </div>
            <p className="text-sm font-semibold">
              {match.team1} <span className="text-muted-foreground">
                {match.score1!==null&&match.score2!==null?match.score1+" : "+match.score2:"vs"}
              </span> {match.team2}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {readableMap(match.map)} · {display(match.mapScore1)} : {display(match.mapScore2)}
              {match.round!==null?" · Round "+match.round:""}
            </p>
          </button>;
        })}
      </div>
    </div>}
    {selected&&<div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">{selected.team1} vs {selected.team2}</h4>
        {goodMatch&&<Badge variant="success">Nomes correspondem</Badge>}
      </div>
      {suggestedTeams&&!goodMatch&&<p className="text-xs text-warning">
        Atenção: os nomes não correspondem aos da partida PandaScore aberta.
        Confirme manualmente a partida antes de usar essas estatísticas.
      </p>}
      <CitoLiveDetails key={selected.id} matchId={selected.id} automatic={automatic&&activeId===autoId}/>
    </div>}
  </Card>;
}
