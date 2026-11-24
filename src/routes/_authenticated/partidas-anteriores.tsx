import {useState} from "react";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {AppShell,PageHeader} from "@/components/app-shell";
import {Card} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Badge} from "@/components/ui/badge";
import {supabase} from "@/integrations/supabase/client";
import {formatDateTime} from "@/lib/format";
import { friendlyErrorMessage } from "@/lib/friendly-error";
import { matchesQuery } from "@/lib/queries";
import { usePolymarketEnded } from "@/lib/use-polymarket-ended";

const PAGE_SIZE=50;
const FROM="2026-01-01T00:00:00.000Z";
const TO="2027-01-01T00:00:00.000Z";

export const Route=createFileRoute("/_authenticated/partidas-anteriores")({
  head:()=>({meta:[{title:"Todas as partidas anteriores de CS2 em 2026 | 7x Intelligence"},
      { "name": "description", "content": "Arquivo de partidas CS2 com resultados registrados e pesquisa por equipe." },
      { "property": "og:title", "content": "Todas as partidas anteriores de CS2 em 2026 | 7x Intelligence" },
      { "property": "og:description", "content": "Arquivo de partidas CS2 com resultados registrados e pesquisa por equipe." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ]}),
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
      "id,scheduled_at,format,team1_id,team2_id,team1_score,team2_score,team1:teams!matches_team1_id_fkey(id,name,logo_url),team2:teams!matches_team2_id_fkey(id,name,logo_url),tournament:tournaments(id,name,tier)",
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
  // Bot's registered pre-game pick for each match on this page (signed-in readable ledger).
  const ids=(data??[]).map((m:any)=>m.id);
  const picks=new Map<string,{picked:string|null;outcome:string;basis:string|null}>();
  if(ids.length){
    const {data:ops}=await supabase.from("pregame_opinions").select("match_id,picked_team_id,outcome,basis").in("match_id",ids);
    for(const o of ops??[])picks.set(o.match_id,{picked:o.picked_team_id,outcome:o.outcome,basis:o.basis});
  }
  return {rows:(data??[]).map((m:any)=>({...m,bot:picks.get(m.id)??null})),count:count??0};
}

/**
 * Games that just ended (owner 2026-11-24: they leave the live screens and come here): the Polymarket or its live
 * channel already ended the series, the official source has not closed it yet. Click opens the match and its report.
 */
function JustEnded(){
  const {data}=useQuery(matchesQuery);
  const ended=usePolymarketEnded(true);
  const rows=(data??[]).filter(m=>m.status==="live"&&ended[m.id]&&!ended[m.id]!.stale);
  if(!rows.length)return null;
  return <Card className="mb-5 p-4" aria-label="Acabaram agora">
    <h2 className="text-sm font-black">Acabaram agora</h2>
    <p className="text-xs text-muted-foreground">A Polymarket já encerrou a série; o resultado oficial chega em seguida. Clique para ver o relatório.</p>
    <ul className="mt-2 divide-y divide-border/50">
      {rows.map(m=>{const e=ended[m.id]!;return <li key={m.id}>
        <Link to="/partidas/$matchId" params={{matchId:m.id}} className="flex min-h-12 items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-accent/60">
          <span className="min-w-0"><span className="block truncate font-semibold">{m.team1?.name??"A definir"} x {m.team2?.name??"A definir"}</span>
            <span className="block truncate text-xs text-muted-foreground">{m.tournament?.name??"Torneio"}</span></span>
          <span className="shrink-0 rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-black text-emerald-300">acabou{e.leader?` · ${e.leader}`:""}</span>
        </Link></li>;})}
    </ul>
  </Card>;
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
    <PageHeader eyebrow="Partidas encerradas" title="Resultados de 2026"
      description="Resultados oficiais de Counter-Strike disponíveis na PandaScore. Todas as equipes e campeonatos da fonte, sem corte por ranking ou tier."/>
    {page===0&&!term&&<JustEnded/>}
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
      Não foi possível consultar o histórico: {friendlyErrorMessage(error)}
    </Card>}
    {isPending&&!isError&&<Card className="p-6 text-sm text-muted-foreground">
      Consultando resultados de 2026…
    </Card>}
    {!isPending&&!isError&&data&&<>
      <BotPageSummary rows={data.rows as any[]}/>
      {data.rows.length===0&&<Card className="p-8 text-center text-sm text-muted-foreground">Nenhuma partida encontrada com esses filtros.</Card>}
      <div className="space-y-5">
        {groupByDay(data.rows as any[]).map(([day,rows])=><section key={day}>
          <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <span className="h-px w-6 bg-primary/60"/>{day}<span className="text-[10px] font-normal normal-case">· {rows.length} jogos</span></h2>
          <div className="grid gap-2">
            {rows.map(m=><PastMatchRow key={m.id} m={m}/>)}
          </div>
        </section>)}
      </div>
      <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/80 p-3">
        <span className="text-xs text-muted-foreground">Página {page+1}{total?" · "+total.toLocaleString("pt-BR")+" resultados":""}</span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page===0||isFetching} onClick={()=>setPage(p=>Math.max(0,p-1))}>Anterior</Button>
          <Button size="sm" variant="outline" disabled={!hasNext||isFetching} onClick={()=>setPage(p=>p+1)}>Próxima</Button>
        </div>
      </div>
    </>}
  </AppShell>;
}

const TIER_STYLE:Record<string,string>={s:"bg-amber-400/15 text-amber-300 ring-amber-400/40",a:"bg-orange-500/15 text-orange-300 ring-orange-400/40",
  b:"bg-primary/15 text-primary-glow ring-primary/40",c:"bg-sky-500/10 text-sky-300 ring-sky-400/30",d:"bg-muted text-muted-foreground ring-border"};

function groupByDay(rows:any[]):[string,any[]][]{
  const out=new Map<string,any[]>();
  for(const r of rows){const k=formatDateTime(r.scheduled_at).split(",")[0]!;out.set(k,[...(out.get(k)??[]),r]);}
  return [...out];
}

function Logo({url,name}:{url?:string|null;name:string}){
  return url&&/^https:\/\//.test(url)?<img src={url} alt="" loading="lazy" className="size-7 shrink-0 object-contain"/>:
    <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-[9px] font-extrabold text-primary-glow ring-1 ring-primary/30">
      {name.replace(/[^A-Za-z0-9]/g,"").slice(0,3).toUpperCase()||"?"}</span>;
}

function BotPageSummary({rows}:{rows:any[]}){
  const picks=rows.filter(r=>r.bot&&(r.bot.outcome==="won"||r.bot.outcome==="lost"));
  const won=picks.filter(r=>r.bot.outcome==="won").length;
  if(!rows.length)return null;
  // Bot pausado (p14): o acerto histórico do bot fica no 7x Predict › WinRate, não nos resultados.
  void won;
  return <div className="mb-4 grid grid-cols-2 gap-2">
    {[["Jogos nesta página",String(rows.length)],
      ["Tier S/A",String(rows.filter(r=>["s","a"].includes((r.tournament?.tier??"").toLowerCase())).length)]].map(([l,v])=>
      <div key={l} className="rounded-xl border border-border/70 bg-card/85 p-3"><p className="text-[11px] text-muted-foreground">{l}</p>
        <p className="font-display text-xl font-extrabold tabular-nums">{v}</p></div>)}
  </div>;
}

function PastMatchRow({m}:{m:any}){
  const s1=m.team1_score,s2=m.team2_score,known=s1!==null&&s2!==null;
  const w1=known&&s1>s2,w2=known&&s2>s1;
  const tier=(m.tournament?.tier??"").toLowerCase();
  const bot=m.bot as {picked:string|null;outcome:string;basis:string|null}|null;
  const pickedName=bot?.picked===m.team1_id?m.team1?.name:bot?.picked===m.team2_id?m.team2?.name:null;
  return <Link to="/partidas/$matchId" params={{matchId:m.id}}
    className="group grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border/60 bg-card/80 px-3 py-2.5 transition hover:border-primary/50 hover:bg-card md:grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,14rem)_9rem]">
    <span className="text-xs tabular-nums text-muted-foreground">{(formatDateTime(m.scheduled_at).split(",").pop()??"").trim()}</span>
    <span className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
      <span className={"flex min-w-0 items-center justify-end gap-2 text-right "+(w1?"font-bold text-foreground":"text-muted-foreground")}>
        <span className="truncate text-sm">{m.team1?.name??"A definir"}</span><Logo url={m.team1?.logo_url} name={m.team1?.name??"?"}/></span>
      <span className="rounded-md bg-background/70 px-2 py-0.5 font-mono text-sm font-bold tabular-nums ring-1 ring-border">
        <span className={w1?"text-success":""}>{known?s1:"-"}</span><span className="mx-1 text-muted-foreground">:</span><span className={w2?"text-success":""}>{known?s2:"-"}</span></span>
      <span className={"flex min-w-0 items-center gap-2 "+(w2?"font-bold text-foreground":"text-muted-foreground")}>
        <Logo url={m.team2?.logo_url} name={m.team2?.name??"?"}/><span className="truncate text-sm">{m.team2?.name??"A definir"}</span></span>
    </span>
    <span className="hidden min-w-0 items-center gap-2 md:flex">
      {tier&&<span className={"rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ring-1 "+(TIER_STYLE[tier]??TIER_STYLE.d)}>{tier}</span>}
      <span className="truncate text-[11px] text-muted-foreground" title={m.tournament?.name??""}>{m.tournament?.name??"—"}</span>
      <span className="shrink-0 text-[10px] text-muted-foreground">{m.format??""}</span>
    </span>
    <span className="col-span-3 flex justify-end md:col-span-1">
      {bot&&pickedName&&(bot.outcome==="won"||bot.outcome==="lost")?
        <span className={"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold "+(bot.outcome==="won"?"bg-success/15 text-success":"bg-destructive/15 text-destructive")}>
          {bot.outcome==="won"?"✓":"✗"} Bot: {pickedName}</span>:
        bot&&bot.outcome==="void"?<span className="text-[11px] text-muted-foreground">Bot: anulado</span>:
        <span className="text-[11px] text-muted-foreground">sem palpite</span>}
    </span>
  </Link>;
}
