import {useState} from "react";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {AppShell,PageHeader} from "@/components/app-shell";
import {Card} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Badge} from "@/components/ui/badge";
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from "@/components/ui/table";
import {supabase} from "@/integrations/supabase/client";
import {formatDateTime} from "@/lib/format";

const PAGE_SIZE=50;
const FROM="2026-01-01T00:00:00.000Z";
const TO="2027-01-01T00:00:00.000Z";

export const Route=createFileRoute("/_authenticated/partidas-anteriores")({
  head:()=>({meta:[{title:"Todas as partidas anteriores de CS2 em 2026 | 7x Intelligence"}]}),
  // Optional team search from the global search bar (?q=...).
  validateSearch:(s:Record<string,unknown>):{q?:string}=>
    typeof s.q==="string"&&s.q.trim()?{q:s.q.trim().slice(0,60)}:{},
  component:PastMatches2026,
});

async function read2026Archive(page:number,team:string){
  let teamIds:string[]|null=null;
  if(team){
    // Resolve team name to all matching PandaScore-linked IDs. The filter is
    // applied server-side to both sides of the match, not to a sampled page.
    const safe=team.replace(/[\\%_]/g, "\\$&");
    const {data:teams,error}=await supabase.from("teams").select("id")
      .ilike("name","%"+safe+"%").limit(501);
    if(error)throw error;
    if((teams?.length??0)>500)throw new Error("Pesquisa ampla demais. Digite mais letras da equipe.");
    teamIds=(teams??[]).map(t=>t.id);
    if(!teamIds.length)return {rows:[],count:0};
  }
  let query=supabase.from("matches")
    .select(
      "id,scheduled_at,format,team1_score,team2_score,team1:teams!matches_team1_id_fkey(id,name),team2:teams!matches_team2_id_fkey(id,name),tournament:tournaments(id,name)",
      {count:"exact"},
    )
    .eq("status","finished")
    .gte("scheduled_at",FROM).lt("scheduled_at",TO)
    .order("scheduled_at",{ascending:false})
    .range(page*PAGE_SIZE,page*PAGE_SIZE+PAGE_SIZE-1);
  if(teamIds) {
    // Values originate from Supabase team IDs (UUIDs), not from user input.
    const ids=teamIds.join(",");
    query=query.or("team1_id.in.("+ids+"),team2_id.in.("+ids+")");
  }
  const {data,error,count}=await query;
  if(error)throw error;
  return {rows:data??[],count:count??0};
}

function PastMatches2026(){
  const {q}=Route.useSearch();
  const [draft,setDraft]=useState(q??"");
  const [term,setTerm]=useState(q??"");
  const [page,setPage]=useState(0);
  const {data,isPending,isFetching,isError,error,refetch}=useQuery({
    queryKey:["archive_2026",page,term],
    queryFn:()=>read2026Archive(page,term),
    staleTime:60_000,refetchOnWindowFocus:false,retry:0,
  });
  const total=data?.count??0;
  const hasNext=(page+1)*PAGE_SIZE<total;
  return <AppShell>
    <PageHeader eyebrow="Resultados históricos" title="Partidas anteriores de 2026"
      description="Resultados oficiais de Counter-Strike disponíveis na PandaScore. Todas as equipes e campeonatos da fonte, sem corte por ranking ou tier."/>
    <Card className="mb-5 space-y-3 p-4">
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={e=>{
        e.preventDefault();setPage(0);setTerm(draft.trim());
      }}>
        <Input aria-label="Nome da equipe" value={draft} maxLength={70}
          onChange={e=>setDraft(e.target.value)}
          placeholder="Buscar equipe (opcional)"/>
        <Button type="submit">Buscar</Button>
        <Button type="button" variant="outline" onClick={()=>{
          setDraft("");setTerm("");setPage(0);
        }}>Mostrar todas</Button>
      </form>
      <p className="text-xs leading-5 text-muted-foreground">
        A importação percorre todas as páginas de 2026 e é retomada automaticamente
        até atingir janeiro. Os registros aparecem aqui à medida que chegam ao banco.
        A cobertura depende das partidas disponíveis na PandaScore; jogos que não
        constem da fonte não são inventados.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="info">Ano: 2026</Badge>
        <Badge variant="muted">{isPending?"Consultando…":total.toLocaleString("pt-BR")+" partidas encontradas"}</Badge>
        {term&&<Badge variant="muted">Equipe: {term}</Badge>}
        <Button size="sm" variant="outline" disabled={isFetching} onClick={()=>void refetch()}>
          Atualizar resultados
        </Button>
      </div>
    </Card>
    {isError&&<Card className="p-5 text-sm text-destructive">
      Não foi possível consultar o histórico: {error instanceof Error?error.message:"Erro desconhecido."}
    </Card>}
    {isPending&&!isError&&<Card className="p-6 text-sm text-muted-foreground">
      Consultando resultados de 2026…
    </Card>}
    {!isPending&&!isError&&data&&<Card className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>
          <TableHead>Data</TableHead>
          <TableHead>Partida</TableHead>
          <TableHead>Campeonato</TableHead>
          <TableHead>Formato</TableHead>
          <TableHead className="text-right">Detalhes</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {data.rows.map(match=><TableRow key={match.id}>
            <TableCell className="whitespace-nowrap text-xs">
              {formatDateTime(match.scheduled_at)}
            </TableCell>
            <TableCell>
              <span className="text-xs font-semibold">{match.team1?.name??"A definir"}</span>
              <span className="mx-2 whitespace-nowrap font-semibold tabular-nums">
                {match.team1_score===null||match.team2_score===null
                  ?"VS":match.team1_score+" : "+match.team2_score}
              </span>
              <span className="text-xs font-semibold">{match.team2?.name??"A definir"}</span>
            </TableCell>
            <TableCell className="max-w-52 truncate text-xs" title={match.tournament?.name??""}>
              {match.tournament?.name??"Não informado"}
            </TableCell>
            <TableCell className="text-xs">{match.format??"—"}</TableCell>
            <TableCell className="text-right">
              <Link to="/partidas/$matchId" params={{matchId:match.id}}
                className="whitespace-nowrap text-xs font-medium text-primary hover:underline">
                Ver jogo
              </Link>
            </TableCell>
          </TableRow>)}
          {data.rows.length===0&&<TableRow><TableCell colSpan={5}
            className="py-9 text-center text-xs text-muted-foreground">
              Nenhuma partida encontrada com esses filtros.
            </TableCell></TableRow>}
        </TableBody>
      </Table>
      <div className="flex items-center justify-between gap-3 border-t p-3">
        <span className="text-xs text-muted-foreground">
          Página {page+1}{total?" · "+total.toLocaleString("pt-BR")+" resultados":""}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page===0||isFetching}
            onClick={()=>setPage(p=>Math.max(0,p-1))}>Anterior</Button>
          <Button size="sm" variant="outline" disabled={!hasNext||isFetching}
            onClick={()=>setPage(p=>p+1)}>Próxima</Button>
        </div>
      </div>
    </Card>}
  </AppShell>;
}
