import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDownRight, ArrowUpRight, ExternalLink, History, Medal, RefreshCw, Search } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMonitoredRankings } from "@/lib/firecrawl-ranking.functions";
import { teamsQuery } from "@/lib/queries";
import { useMatchFavorites } from "@/lib/use-favorites";
import type { RankingKind } from "@/lib/firecrawl-ranking";

export const Route = createFileRoute("/_authenticated/ranking")({
  head:()=>({meta:[{title:"Rankings mundiais CS2 — HLTV e Valve VRS"}]}),
  loader:({context})=>context.queryClient.ensureQueryData(teamsQuery),
  component:Ranking,
});

const LABELS:Record<RankingKind,string>={
  hltv_world:"HLTV World Ranking",
  valve_vrs:"Valve VRS (HLTV)",
};
const normalized=(s:string)=>s.toLocaleLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g,"").replace(/\b(the|team|esports|gaming)\b/g,"")
  .replace(/[^a-z0-9]/g,"");
const ALIASES:Record<string,string>={
  navi:"natusvincere",natusvincere:"natusvincere",
  g2:"g2",g2esports:"g2",themongolz:"mongolz",betboomteam:"betboom",
};
const nameKey=(s:string)=>ALIASES[normalized(s)]??normalized(s);
const dateTime=(iso:string)=>new Date(iso).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
const diffLabel=(n:number|null):string=> n===null?"":n>0?"+"+n:String(n);
function Ranking(){
  const read=useServerFn(getMonitoredRankings);
  const {data:feed,isPending,isError,error,refetch,isFetching}=useQuery({
    queryKey:["firecrawl_rankings_monitor_v1"],
    queryFn:()=>read(),staleTime:60_000,refetchInterval:5*60_000,
    refetchIntervalInBackground:false,retry:1,
  });
  const {data:teams}=useSuspenseQuery(teamsQuery);
  const favorites=useMatchFavorites();
  const [category,setCategory]=useState<RankingKind>("hltv_world");
  const [search,setSearch]=useState("");
  const byName=useMemo(()=>new Map(teams.map(t=>[nameKey(t.name),t])),[teams]);
  const active=feed?.rankings.find(r=>r.snapshot.kind===category);
  const movements=useMemo(()=>new Map((active?.changes??[]).map(c=>[c.name.toLocaleLowerCase(),c])),[active]);
  const entries=useMemo(()=>active?.snapshot.teams.filter(t=>!search.trim() ||
    (t.name+" "+(t.roster??[]).join(" ")).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  )??[],[active,search]);
  return <AppShell>
    <PageHeader eyebrow="Classificação mundial" title="Rankings CS2"
      description="HLTV World e Valve VRS acompanhados pelo Firecrawl, com posições, pontos e histórico de verificações. Não utilizamos Elo interno nesta página."/>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Button size="sm" variant={category==="hltv_world"?"default":"outline"}
        onClick={()=>{setCategory("hltv_world");setSearch("");}}>HLTV World</Button>
      <Button size="sm" variant={category==="valve_vrs"?"default":"outline"}
        onClick={()=>{setCategory("valve_vrs");setSearch("");}}>Valve VRS</Button>
      <Button size="sm" variant="outline" className="ml-auto" onClick={()=>void refetch()}
        disabled={isFetching}><RefreshCw className={isFetching?"size-3.5 animate-spin":"size-3.5"}/> Atualizar leitura</Button>
    </div>
    <Card className="mb-4 p-4">
      <p className="text-xs leading-5 text-muted-foreground">
        Fonte: HLTV, via monitoramento Firecrawl. A aba Valve VRS apresenta o ranking dinâmico
        hospedado na HLTV, não um documento oficial publicado diretamente pela Valve.
        O último snapshot validado pode estar atrasado em relação aos resultados das partidas.
        Nenhum ranking antigo é usado como fallback.
      </p>
    </Card>
    {isPending&&<Card className="p-6 text-sm text-muted-foreground">Carregando rankings monitorados…</Card>}
    {isError&&<Card className="p-6">
      <p className="font-semibold text-destructive">Não foi possível carregar os rankings.</p>
      <p className="mt-2 text-xs text-muted-foreground">{error instanceof Error?error.message:"Erro na leitura."}</p>
    </Card>}
    {!isPending&&!isError&&!feed?.enabled&&<Card className="space-y-2 p-6">
      <p className="font-semibold">Importação de ranking ainda não autorizada</p>
      <p className="text-sm text-muted-foreground">
        É necessário confirmar a permissão de coleta e republicação dos dados da HLTV
        e habilitar a integração no servidor. Nenhuma posição fictícia será exibida.
      </p>
    </Card>}
    {!isPending&&!isError&&feed?.enabled&&!active&&<Card className="space-y-2 p-6">
      <p className="font-semibold">{LABELS[category]} ainda sem dados válidos</p>
      <p className="text-sm text-muted-foreground">
        Ainda não recebemos um snapshot completo e verificado desta categoria.
        Ative o webhook assinado do Firecrawl ou importe uma verificação existente na Administração.
      </p>
    </Card>}
    {active&&feed?.enabled&&<div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="info">Fonte: HLTV / Firecrawl</Badge>
        <Badge variant="muted">{active.snapshot.teams.length} equipes verificadas</Badge>
        <Badge variant="muted">Recebido: {dateTime(active.checkedAt)}</Badge>
        {active.snapshot.publicationDate&&
          <Badge variant="muted">Edição: {active.snapshot.publicationDate}</Badge>}
        <a href={active.snapshot.sourceUrl} target="_blank" rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          Abrir fonte <ExternalLink className="size-3"/>
        </a>
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <Medal className="size-4 text-primary"/>
          <h2 className="text-sm font-semibold">{LABELS[category]}</h2>
          <div className="relative ml-auto w-40 sm:w-60">
            <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)}
              placeholder="Equipe ou jogador" aria-label="Buscar no ranking" className="h-8 pl-7 text-xs"/>
          </div>
        </div>
        {!entries.length&&<p className="p-6 text-sm text-muted-foreground">Nenhuma equipe corresponde à busca.</p>}
        <div className="divide-y">
          {entries.map(t=>{
            const local=byName.get(nameKey(t.name));
            const movement=movements.get(t.name.toLocaleLowerCase());
            return <div key={t.name+"-"+t.position}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 p-3 sm:grid-cols-[3rem_minmax(0,1fr)_5rem_6.5rem]">
              <span className="text-sm font-bold tabular-nums text-muted-foreground">#{t.position}</span>
              <div className="flex min-w-0 items-center gap-2">
                {local?.logo_url && /^https:\/\//.test(local.logo_url)
                  ? <img className="size-9 shrink-0 object-contain" loading="lazy" src={local.logo_url} alt=""/>
                  : <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">{t.name.slice(0,2).toUpperCase()}</span>}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{t.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{t.roster?.join(", ")||"Elenco não confirmado nesta coleta"}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold tabular-nums">{t.points===null?"—":t.points.toLocaleString("pt-BR")} <span className="text-[10px] text-muted-foreground">pts</span></p>
                {movement?.newEntry?<p className="text-[10px] text-primary">Novo no snapshot</p>:
                  movement?.positionChange && movement.positionChange>0?
                    <span className="inline-flex items-center text-[11px] text-success"><ArrowUpRight className="size-3"/>{diffLabel(movement.positionChange)}</span>:
                  movement?.positionChange && movement.positionChange<0?
                    <span className="inline-flex items-center text-[11px] text-destructive"><ArrowDownRight className="size-3"/>{diffLabel(movement.positionChange)}</span>:
                  movement?.pointsChange?
                    <p className="text-[10px] text-muted-foreground">Pontos: {diffLabel(movement.pointsChange)}</p>:null}
              </div>
              {local?<Button className="col-start-2 h-7 justify-self-start text-[11px] sm:col-start-auto sm:justify-self-end"
                variant="outline" size="sm" disabled={favorites.isPending}
                onClick={()=>favorites.toggleTeam(local.id)}>
                {favorites.settings.favoriteTeamIds.includes(local.id)?"★ Seguindo":"☆ Seguir"}
              </Button>:<span className="hidden text-right text-[10px] text-muted-foreground sm:block">HLTV</span>}
            </div>;
          })}
        </div>
      </Card>
      <Card className="space-y-3 p-4">
        <div className="flex items-center gap-2"><History className="size-4 text-primary"/><h3 className="text-sm font-semibold">Histórico de verificações</h3></div>
        {active.history.length<2
          ?<p className="text-xs text-muted-foreground">Aguardando uma segunda coleta válida para comparar as mudanças com segurança.</p>
          :<>
            <p className="text-xs text-muted-foreground">
              {active.changes.length} equipes com mudanças confirmadas entre os dois últimos snapshots.
              O histórico se refere às coletas recebidas, não a todas as edições publicadas.
            </p>
            <div className="space-y-1">
              {active.history.slice(0,8).map(h=><p key={h.checkedAt} className="text-xs text-muted-foreground">
                {dateTime(h.checkedAt)} · {h.teamsCount} equipes {h.publicationDate?"· edição "+h.publicationDate:""}
              </p>)}
            </div>
          </>}
      </Card>
    </div>}
  </AppShell>;
}
