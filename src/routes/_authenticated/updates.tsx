import {useState} from "react";
import {createFileRoute} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {Bug,ChevronDown,Layers3,Sparkles,TrendingUp} from "lucide-react";
import {AppShell} from "@/components/app-shell";
import {Badge} from "@/components/ui/badge";
import {cn} from "@/lib/utils";
import {
  CURATED_RELEASES,filterReleases,parseReleaseFeed,releaseDate,releaseKindName,
  releaseStats,releaseStatus,releaseStatusLabel,
  type Release,type ReleaseFeed,type ReleaseKind,
} from "@/lib/release-notes";

export const Route=createFileRoute("/_authenticated/updates")({
  head:()=>({meta:[
    {title:"Novidades e versões | 7x Intelligence"},
    {name:"description",content:"Notas de versão do 7x Intelligence em português: só o que mudou de verdade para quem usa."},
    {property:"og:title",content:"Novidades e versões | 7x Intelligence"},
    {property:"og:description",content:"O que mudou no 7x Intelligence, versão por versão."},
    {property:"og:type",content:"website"},{name:"twitter:card",content:"summary"},
  ]}),
  component:UpdatesPage,
});

const KIND_STYLE:Record<ReleaseKind,{icon:typeof Sparkles;cls:string}>={
  feature:{icon:Sparkles,cls:"text-primary"},
  improvement:{icon:TrendingUp,cls:"text-info"},
  fix:{icon:Bug,cls:"text-warning"},
  integration:{icon:Layers3,cls:"text-success"},
};
const FILTERS:[("all"|ReleaseKind),string][]=[["all","Tudo"],["feature","Novidades"],["improvement","Melhorias"],["fix","Correções"],["integration","Integrações"]];

function StatusBadge({r,feed}:{r:Release;feed:ReleaseFeed}){
  const s=releaseStatus(r,feed);
  return <Badge variant={s==="published"?"success":"warning"} className="text-[10px]">{releaseStatusLabel[s]}</Badge>;
}
function Items({r}:{r:Release}){
  return <ul className="space-y-3">{r.items.map((i,n)=>{
    const S=KIND_STYLE[i.kind];const Icon=S.icon;
    return <li key={n} className="flex gap-3">
      <Icon className={cn("mt-0.5 size-4 shrink-0",S.cls)} aria-hidden/>
      <div><p className="text-sm font-semibold">{i.title} <span className={cn("ml-1 text-[10px] font-semibold uppercase tracking-wider",S.cls)}>{releaseKindName[i.kind]}</span></p>
        <p className="text-sm text-muted-foreground">{i.summary}</p></div>
    </li>;})}</ul>;
}

function UpdatesPage(){
  const [kind,setKind]=useState<"all"|ReleaseKind>("all");
  const [showOld,setShowOld]=useState(false);
  const q=useQuery({
    queryKey:["cs2_release_notes_v2"],
    queryFn:async()=>{
      const r=await fetch("/updates-feed.json",{cache:"no-cache"});
      if(!r.ok)throw new Error("feed");
      return parseReleaseFeed(await r.json());
    },
    staleTime:5*60_000,retry:0,
  });
  // A malformed or old-format public feed falls back to the bundled curated notes.
  const feed=q.data??CURATED_RELEASES;
  const list=filterReleases(feed,kind);
  const [latest,...older]=list;
  const stats=releaseStats(feed);
  return <AppShell>
    <header className="mb-6">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">Notas de versão</p>
      <h1 className="font-display text-3xl font-bold">Novidades</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {stats.published} versões publicadas{stats.pending>0&&" · "+stats.pending+" aguardando publicação"} · horários de Brasília
      </p>
    </header>
    <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
      {FILTERS.map(([id,label])=><button key={id} type="button" aria-pressed={kind===id} onClick={()=>setKind(id)}
        className={cn("min-h-11 rounded-full border px-3 py-1 text-xs font-semibold sm:min-h-0",
          kind===id?"border-primary/60 bg-primary/15 text-primary":"border-border text-muted-foreground hover:text-foreground")}>{label}</button>)}
    </div>
    {/* The curated notes still show; the user is told the published feed did not load (designer v1). */}
    {q.isError&&<p role="status" className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      Não foi possível carregar o feed publicado; mostrando as notas incluídas no site.
      <button type="button" onClick={()=>void q.refetch()} className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2 sm:min-h-0">Tentar de novo</button></p>}
    {!latest&&<p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Nenhuma nota deste tipo.</p>}
    {latest&&<section className="rounded-2xl border border-primary/30 bg-card/80 p-5 sm:p-7" aria-label="Última versão">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge variant="muted" className="font-mono">{latest.version}</Badge>
        <StatusBadge r={latest} feed={feed}/>
        <span className="text-xs text-muted-foreground">{releaseDate(latest.releasedAt)}</span>
      </div>
      <h2 className="font-display text-xl font-bold sm:text-2xl">{latest.title}</h2>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{latest.summary}</p>
      <Items r={latest}/>
    </section>}
    {older.length>0&&<div className="mt-6">
      <button type="button" onClick={()=>setShowOld(v=>!v)} aria-expanded={showOld}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground sm:min-h-0">
        <ChevronDown className={cn("size-4 transition-transform",showOld&&"rotate-180")}/>
        {showOld?"Ocultar versões anteriores":"Ver versões anteriores ("+older.length+")"}
      </button>
      {showOld&&<div className="mt-4 space-y-3">{older.map(r=><details key={r.version} className="group rounded-xl border border-border/70 bg-card/60">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 p-4 [&::-webkit-details-marker]:hidden">
          <Badge variant="muted" className="font-mono">{r.version}</Badge>
          <span className="flex-1 text-sm font-semibold">{r.title}</span>
          <span className="text-[11px] text-muted-foreground">{releaseDate(r.releasedAt)}</span>
          <StatusBadge r={r} feed={feed}/>
        </summary>
        <div className="border-t border-border/70 p-4"><p className="mb-4 text-sm text-muted-foreground">{r.summary}</p><Items r={r}/></div>
      </details>)}</div>}
    </div>}
    <p className="mt-8 text-[11px] text-muted-foreground">
      "Publicado" só aparece quando o site no ar foi conferido com essa versão. O histórico técnico completo continua no GitHub.
    </p>
  </AppShell>;
}
