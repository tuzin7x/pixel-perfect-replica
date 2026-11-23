import {useMemo,useState} from "react";
import {createFileRoute} from "@tanstack/react-router";
import {useQuery,useSuspenseQuery} from "@tanstack/react-query";
import {teamKey} from "@/lib/team-key";
import {useServerFn} from "@tanstack/react-start";
import {ArrowDownRight,ArrowUpRight,ExternalLink,Medal,RefreshCw,Search} from "lucide-react";
import {AppShell,PageHeader} from "@/components/app-shell";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {getCitoRankings} from "@/lib/cito-rankings.functions";
import {teamsQuery} from "@/lib/queries";
import {useMatchFavorites} from "@/lib/use-favorites";
import type {CitoRankingKind} from "@/lib/cito-rankings";
import { friendlyErrorMessage } from "@/lib/friendly-error";

export const Route=createFileRoute("/_authenticated/ranking")({
  head:()=>({meta:[{title:"Ranking mundial CS2 e Valve VRS — 7x Intelligence"},
      { "name": "description", "content": "Classificações mundiais e Valve VRS de equipes CS2." },
      { "property": "og:title", "content": "Ranking mundial CS2 e Valve VRS — 7x Intelligence" },
      { "property": "og:description", "content": "Classificações mundiais e Valve VRS de equipes CS2." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ]}),
  loader:({context})=>context.queryClient.ensureQueryData(teamsQuery),
  component:RankingsPage,
});

const labels:Record<CitoRankingKind,string>={
  world:"Ranking Mundial",
  vrs:"Valve VRS",
};
const prettyDate=(s:string)=>new Date(s+"T12:00:00Z").toLocaleDateString("pt-BR",{timeZone:"UTC"});
function RankingsPage(){
  const fetchRankings=useServerFn(getCitoRankings);
  const {data,isPending,isError,error,isFetching,refetch}=useQuery({
    queryKey:["cito_rankings_world_vrs"],
    queryFn:()=>fetchRankings(),
    staleTime:30*60_000,
    refetchInterval:60*60_000,
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:false,
    retry:0,
  });
  const {data:localTeams}=useSuspenseQuery(teamsQuery);
  const favorites=useMatchFavorites();
  const [chosen,setTab]=useState<CitoRankingKind>("vrs");
  // The world ranking (CitoAPI, paid quota) is shown only when it has data;
  // otherwise the tab is hidden and comes back by itself when the quota renews.
  const worldAvailable=!!data?.world;
  const tab:CitoRankingKind=worldAvailable?chosen:"vrs";
  const [search,setSearch]=useState("");
  const localByName=useMemo(()=>new Map(localTeams.map(t=>[teamKey(t.name),t])),[localTeams]);
  const active=tab==="world"?data?.world:data?.vrs;
  const failure=tab==="world"?data?.worldError:data?.vrsError;
  const visible=useMemo(()=>active?.teams.filter(t=>
    !search.trim() || (t.name+" "+(t.region??"")).toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  )??[],[active,search]);
  const age=active?Math.floor((Date.now()-Date.parse(active.rankingDate+"T00:00:00Z"))/86400_000):null;
  return <AppShell>
    <PageHeader eyebrow="Classificações verificáveis" title="Rankings CS2"
      description="Ranking oficial das equipes de CS2, com posições e pontos reais."/>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Button variant={tab==="vrs"?"default":"outline"} size="sm"
        onClick={()=>{setTab("vrs");setSearch("");}}>Valve VRS</Button>
      {worldAvailable&&<Button variant={tab==="world"?"default":"outline"} size="sm"
        onClick={()=>{setTab("world");setSearch("");}}>Ranking Mundial</Button>}
      <Button className="ml-auto" variant="outline" size="sm" disabled={isFetching}
        onClick={()=>void refetch()} title="Consultar a cópia em cache ou verificar atualização">
        <RefreshCw className={isFetching?"size-3.5 animate-spin":"size-3.5"}/>
        Verificar atualização
      </Button>
    </div>
    <Card className="mb-4 space-y-2 p-4">
      <p className="text-xs leading-5 text-muted-foreground">
        {tab==="world"
          ?"Ranking Mundial: classificação das equipes por um agregador independente; não é uma cópia oficial da HLTV."
          :"Valve VRS: ranking oficial da Valve (Valve Regional Standings), publicado uma vez por mês e usado nos convites dos Majors. O VRS classifica elencos, não organizações: a mesma equipe pode aparecer com formações diferentes."}
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
        <a href={active?.source==="ValveSoftware"?active.sourceUrl:
          tab==="world"?"https://www.hltv.org/ranking/teams":
            "https://www.hltv.org/valve-ranking/teams"}
          target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 font-medium text-primary hover:underline sm:min-h-0">
          {active?.source==="ValveSoftware"?"Abrir edição oficial da Valve":"Comparar na HLTV"} <ExternalLink className="size-3"/>
        </a>
      </div>
    </Card>
    {isPending&&<Card className="p-6 text-sm text-muted-foreground">Consultando os rankings na CitoAPI…</Card>}
    {isError&&<Card className="space-y-2 p-6">
      <p className="font-semibold text-destructive">Falha na leitura dos rankings.</p>
      <p className="text-xs text-muted-foreground">{friendlyErrorMessage(error)}</p>
    </Card>}
    {!isPending&&!isError&&!active&&<Card className="space-y-2 p-6">
      <p className="font-semibold">{labels[tab]} indisponível</p>
      <p className="text-sm text-muted-foreground">{failure??"A fonte não forneceu dados válidos nesta consulta."}</p>
      <p className="text-xs text-muted-foreground">
        Nenhum ranking antigo, estimativa ou posição inventada será mostrado.
        Confira a chave CITO_API_KEY, a cota do plano e o acesso à rota de rankings na Administração.
      </p>
    </Card>}
    {active&&<div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="info">{active.source==="ValveSoftware"?"ValveSoftware · Oficial":"CitoAPI"} · {labels[tab]}</Badge>
        <Badge variant="muted">{active.teams.length} equipes exibidas</Badge>
        <Badge variant="muted">Edição: {prettyDate(active.rankingDate)}</Badge>
        {age!==null && age>=14&&<Badge variant="warning">Ranking com {age} dias</Badge>}
        {failure&&active.source!=="ValveSoftware"&&<Badge variant="warning">Último snapshot em cache</Badge>}
      </div>
      {failure&&active.source!=="ValveSoftware"&&<Card className="p-3 text-xs text-warning">
        {failure} Exibindo apenas o último ranking previamente validado.
      </Card>}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <Medal className="size-4 text-primary"/>
          <h2 className="text-sm font-semibold">{labels[tab]}</h2>
          <div className="relative ml-auto w-40 sm:w-60">
            <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"/>
            <Input className="h-11 pl-7 text-xs sm:h-8" value={search}
              onChange={e=>setSearch(e.target.value)} placeholder="Buscar equipe"
              aria-label="Buscar equipe no ranking"/>
          </div>
        </div>
        {visible.length===0&&<p className="p-6 text-sm text-muted-foreground">Nenhuma equipe encontrada.</p>}
        <div className="divide-y">
          {visible.map(team=>{
            const local=localByName.get(teamKey(team.name));
            return <div key={team.name+"-"+team.position}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 p-3 sm:grid-cols-[3rem_minmax(0,1fr)_6rem_6.5rem]">
              <span className="text-sm font-bold tabular-nums text-muted-foreground">#{team.position}</span>
              <div className="flex min-w-0 items-center gap-2.5">
                {local?.logo_url && /^https:\/\//i.test(local.logo_url)
                  ?<img src={local.logo_url} alt="" loading="lazy" className="size-9 shrink-0 object-contain"/>
                  :<span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                    {team.name.slice(0,2).toUpperCase()}
                  </span>}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{team.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {team.alsoRankedAt!==null
                      ?"Outro elenco · melhor posição #"+team.alsoRankedAt+
                        (team.region?" · "+team.region:"")
                      :team.region??"Região não informada"}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold tabular-nums">{team.points.toLocaleString("pt-BR")} <span className="text-[10px] font-normal text-muted-foreground">pts</span></p>
                {team.change!==null&&team.change!==0
                  ?<span className={"inline-flex items-center text-[11px] "+
                      (team.change>0?"text-success":"text-destructive")}>
                      {team.change>0?<ArrowUpRight className="size-3"/>:<ArrowDownRight className="size-3"/>}
                      {team.change>0?"+":""}{team.change}
                    </span>
                  :team.change===0?<p className="text-[10px] text-muted-foreground">Sem mudança</p>:null}
              </div>
              {local?<Button className="col-start-2 h-11 justify-self-start text-[11px] sm:col-start-auto sm:h-7 sm:justify-self-end"
                variant="outline" size="sm" disabled={favorites.isPending}
                onClick={()=>favorites.toggleTeam(local.id)}>
                {favorites.settings.favoriteTeamIds.includes(local.id)?"★ Seguindo":"☆ Seguir"}
              </Button>:<span className="hidden text-right text-[10px] text-muted-foreground sm:block">CitoAPI</span>}
            </div>;
          })}
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">
        {active.source==="ValveSoftware"
          ?"Edição oficial da Valve: movimentação entre rankings não informada neste documento."
          :"A movimentação vem da última edição comparativa informada pela CitoAPI."}
        Edição do ranking: {prettyDate(active.rankingDate)}.
        Consulta registrada: {new Date(active.checkedAt).toLocaleString("pt-BR")}.
        A listagem reúne todas as páginas disponíveis na API, com limite de segurança de 1.000 equipes por categoria.
      </p>
    </div>}
  </AppShell>;
}
