import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, Medal, RefreshCw, Search } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getValveRanking } from "@/lib/valve-ranking.functions";
import { teamsQuery } from "@/lib/queries";
import { useMatchFavorites } from "@/lib/use-favorites";

export const Route = createFileRoute("/_authenticated/ranking")({
  head:()=>({meta:[{title:"Ranking Valve VRS — CS2 Intelligence"}]}),
  loader:({context})=>context.queryClient.ensureQueryData(teamsQuery),
  component:Ranking,
});

const normalized=(s:string)=>s.toLocaleLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .replace(/\b(the|team|esports|gaming)\b/g,"")
  .replace(/[^a-z0-9]/g,"");
const ALIASES:Record<string,string>={
  "navi":"natusvincere","natusvincere":"natusvincere",
  "g2":"g2","g2esports":"g2",
  "theMongolZ":"mongolz",
  "betboomteam":"betboom",
};
const nameKey=(s:string)=>ALIASES[normalized(s)]??normalized(s);
function Ranking(){
  const fn=useServerFn(getValveRanking);
  const {data: ranking,isPending,isError,error,refetch,isFetching}=useQuery({
    queryKey:["valve_vrs_global_official"],
    queryFn:()=>fn(),
    staleTime:6*60*60_000,
    retry:1,
    refetchOnWindowFocus:false,
  });
  const {data:teams}=useSuspenseQuery(teamsQuery);
  const favorites=useMatchFavorites();
  const [search,setSearch]=useState("");
  const byName=useMemo(()=>new Map(teams.map(team=>[nameKey(team.name),team])),[teams]);
  const entries=useMemo(()=>ranking?.teams.filter(team=>
    !search.trim() ||
    (team.name+" "+team.roster.join(" ")).toLocaleLowerCase().includes(search.toLocaleLowerCase().trim())
  )??[],[ranking,search]);
  const date=ranking?.publishedOn?new Intl.DateTimeFormat("pt-BR",{
    day:"2-digit",month:"long",year:"numeric",timeZone:"UTC",
  }).format(new Date(ranking.publishedOn+"T12:00:00Z")):"";

  return <AppShell>
    <PageHeader eyebrow="Classificação oficial" title="Ranking Valve VRS"
      description="Posições e pontos publicados pela Valve. Não usamos o ranking Elo interno nesta classificação."/>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Badge variant="info">Fonte oficial: ValveSoftware</Badge>
      {date&&<Badge variant="muted">Atualizado pela Valve: {date}</Badge>}
      <a href="https://www.hltv.org/ranking/teams" target="_blank" rel="noopener noreferrer"
        className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
        Consultar ranking HLTV <ExternalLink className="size-3"/>
      </a>
    </div>
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Medal className="size-4 text-primary"/>
        <h2 className="text-sm font-semibold">Classificação mundial · VRS</h2>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative w-36 sm:w-56">
            <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"/>
            <Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar equipe"
              aria-label="Buscar no ranking Valve" className="h-8 pl-7 text-xs"/>
          </div>
          <Button size="sm" variant="outline" title="Verificar nova classificação Valve"
            disabled={isFetching} onClick={()=>void refetch()}>
            <RefreshCw className={isFetching?"size-3.5 animate-spin":"size-3.5"}/>
          </Button>
        </div>
      </div>
      {isPending&&<p className="p-6 text-sm text-muted-foreground">Carregando ranking oficial da Valve…</p>}
      {isError&&<div className="space-y-2 p-6">
        <p className="text-sm text-destructive">Não foi possível consultar o ranking oficial agora.</p>
        <p className="text-xs text-muted-foreground">{error instanceof Error?error.message:"Falha na fonte."}</p>
        <Button variant="outline" size="sm" onClick={()=>void refetch()}>Tentar novamente</Button>
      </div>}
      {!isPending&&!isError&&entries.length===0&&
        <p className="p-6 text-sm text-muted-foreground">Nenhuma equipe encontrada nesta classificação.</p>}
      <div className="divide-y">
        {entries.map(team=>{
          const local=byName.get(nameKey(team.name));
          return <div key={team.position} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 p-3 sm:grid-cols-[3rem_minmax(0,1fr)_5rem_6.5rem] sm:gap-4">
            <span className="text-sm font-bold tabular-nums text-muted-foreground">#{team.position}</span>
            <div className="flex min-w-0 items-center gap-2.5">
              {local?.logo_url && /^https:\/\//i.test(local.logo_url)
                ?<img className="size-9 shrink-0 object-contain" loading="lazy" src={local.logo_url} alt=""/>
                :<span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                  {team.name.slice(0,2).toUpperCase()}
                </span>}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{team.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">{team.roster.join(", ")||"Elenco não informado"}</p>
              </div>
            </div>
            <span className="text-right text-sm font-bold tabular-nums">{team.points.toLocaleString("pt-BR")} <span className="text-[10px] font-normal text-muted-foreground">pts</span></span>
            {local?<Button className="col-start-2 h-7 justify-self-start text-[11px] sm:col-start-auto sm:justify-self-end"
              variant="outline" size="sm" disabled={favorites.isPending} onClick={()=>favorites.toggleTeam(local.id)}>
              {favorites.settings.favoriteTeamIds.includes(local.id)?"★ Seguindo":"☆ Seguir"}
            </Button>:<span className="hidden text-right text-[10px] text-muted-foreground sm:block">Valve</span>}
          </div>;
        })}
      </div>
    </Card>
    <p className="mt-4 text-xs leading-5 text-muted-foreground">
      Os dados são snapshots oficiais periódicos da Valve, e não um placar atualizado a cada minuto.
      O ranking HLTV utiliza outra metodologia e pode ter posições diferentes.
      {ranking&&<> <a href={ranking.sourceUrl} target="_blank" rel="noopener noreferrer"
        className="font-medium text-primary underline-offset-2 hover:underline">Ver arquivo original publicado pela Valve</a>.</>}
    </p>
  </AppShell>;
}
