import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Activity, KeyRound, Radio, RefreshCw, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { fetchCitoLive, fetchCitoDetails, getCitoStatus } from "@/lib/cito.functions";

const DETAILS = [
  { value: "state", label: "Estado do jogo" },
  { value: "scoreboard", label: "Placar e economia" },
  { value: "player-stats", label: "Jogadores" },
  { value: "veto", label: "Vetos" },
] as const;

export function CitoTestPanel() {
  const statusFn = useServerFn(getCitoStatus);
  const listFn = useServerFn(fetchCitoLive);
  const detailsFn = useServerFn(fetchCitoDetails);
  const status = useQuery({queryKey:["cito_api_status"],queryFn:()=>statusFn(),staleTime:60_000});
  const list = useMutation({mutationFn:()=>listFn(),onError:(error:Error)=>toast.error(error.message)});
  const detail = useMutation({
    mutationFn:(request:{matchId:string,kind:"state"|"scoreboard"|"player-stats"|"veto"})=>detailsFn({data:request}),
    onError:(error:Error)=>toast.error(error.message),
  });
  const [selectedMatch,setSelectedMatch] = useState<string|null>(null);
  const match = list.data?.matches.find(m=>m.id===selectedMatch);

  return <Card className="space-y-4 p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="font-semibold">CitoAPI · testes privados</h3>
        <p className="mt-1 text-xs text-muted-foreground">Live score, estado da rodada, jogadores e vetos. Sem sincronização automática ou publicação dos dados.</p>
      </div>
      <Badge variant={status.data?.configured?"success":"warning"}>
        <KeyRound className="mr-1 size-3"/>
        {status.isLoading?"Verificando chave…":status.data?.configured?"Chave presente":"CITO_API_KEY ausente"}
      </Badge>
    </div>
    <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-muted-foreground">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning"/>
      <span>Esta área só funciona para administradores. A CitoAPI informou restrições de uso comercial; não habilitei redistribuição pública. Cada botão pode gastar uma requisição da sua cota. Resultados consultados são apresentados com sua fonte e atraso.</span>
    </div>
    <Button type="button" variant="outline"
      disabled={!status.data?.configured || list.isPending}
      onClick={()=>{setSelectedMatch(null);detail.reset();list.mutate();}}>
      <RefreshCw className={list.isPending?"size-4 animate-spin":"size-4"}/>
      {list.isPending?"Consultando…":"Consultar partidas ao vivo"}
    </Button>
    {list.data&& <div className="space-y-3 border-t pt-4">
      <p className="text-xs text-muted-foreground">
        {list.data.matches.length} jogos identificados · Consulta: {formatDateTime(list.data.fetchedAt)}
        {list.data.delaySeconds!==null?" · Delay informado: "+list.data.delaySeconds+"s":""}
        {list.data.cached?" · Resposta em cache":""}
      </p>
      {!list.data.matches.length&&<p className="text-sm text-muted-foreground">A fonte não informou jogos ao vivo nesta consulta.</p>}
      <div className="grid gap-2 lg:grid-cols-2">
        {list.data.matches.map(m=><button type="button" key={m.id}
          onClick={()=>{setSelectedMatch(m.id);detail.reset();}}
          className={"rounded-lg border p-3 text-left transition-colors hover:border-primary/60 "+
            (selectedMatch===m.id?"border-primary/60 bg-primary/5":"")}>
          <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate">{m.event??"Torneio não informado"}</span>
            <Badge variant="danger"><Radio className="mr-1 size-3"/>AO VIVO</Badge>
          </div>
          <p className="text-sm font-semibold">{m.team1} <span className="text-muted-foreground">
            {m.score1!==null&&m.score2!==null?m.score1+"–"+m.score2:"vs"}
          </span> {m.team2}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {m.map??"Mapa não informado"} · {m.mapScore1!==null&&m.mapScore2!==null?m.mapScore1+"–"+m.mapScore2:"Placar pendente"}
            {m.round!==null?" · Round "+m.round:""}
          </p>
        </button>)}
      </div>
    </div>}
    {selectedMatch&&<div className="space-y-3 border-t pt-4">
      <h4 className="font-semibold">{match?match.team1+" vs "+match.team2:selectedMatch}</h4>
      <div className="flex flex-wrap gap-2">
        {DETAILS.map(item=><Button type="button" variant="outline" size="sm" key={item.value}
          disabled={detail.isPending}
          onClick={()=>detail.mutate({matchId:selectedMatch,kind:item.value})}>
          {detail.isPending&&detail.variables?.kind===item.value?
            <RefreshCw className="mr-1 size-3 animate-spin"/>:<Activity className="mr-1 size-3"/>}
          {item.label}
        </Button>)}
      </div>
      {detail.data&&detail.data.matchId===selectedMatch&&<div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="info">CitoAPI · {detail.data.kind}</Badge>
          <span>{formatDateTime(detail.data.fetchedAt)}</span>
          {detail.data.delaySeconds!==null&&<span>Delay: {detail.data.delaySeconds}s</span>}
          {detail.data.cached&&<span>Em cache</span>}
        </div>
        <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background/70 p-3 text-xs leading-5">
          {JSON.stringify(detail.data.data,null,2)}
        </pre>
        <p className="text-xs text-muted-foreground">Visualização técnica temporária para validar os campos reais da CitoAPI. Não há dados inventados ou sincronização no banco.</p>
      </div>}
    </div>}
  </Card>;
}
