import {useMemo,useState} from "react";
import {createFileRoute} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {
  Activity,ArrowUpRight,Bug,CalendarDays,CheckCircle2,Clock3,
  GitCommitHorizontal,History,Layers3,RefreshCw,ScrollText,
  Search,ShieldCheck,Sparkles,TrendingUp,Zap,
} from "lucide-react";
import {AppShell} from "@/components/app-shell";
import {Card} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {cn} from "@/lib/utils";
import {
  INITIAL_UPDATES_FEED,UPDATE_FEED_REFRESH_MS,
  filterUpdates,groupUpdateDays,parseUpdatesFeed,
  updateCategoryName,updateCategoryPlural,
  updateClock,updateDateAndTime,
  type UpdateCategory,type UpdateItem,
} from "@/lib/updates-feed";

export const Route=createFileRoute("/_authenticated/updates")({
  head:()=>({
    meta:[{title:"Updates e notas de versão | CS2 Intelligence"},
      {name:"description",content:"Histórico de versões, novidades, correções e melhorias do CS2 Intelligence, com datas e horários reais."}],
  }),
  component:UpdatesPage,
});

const CATEGORIES=["all","feature","fix","improvement","integration"] as const;
const CATEGORY_STYLE={
  feature:{icon:Sparkles,chip:"border-primary/30 bg-primary/10 text-primary",ring:"border-primary/40 bg-primary/10 text-primary"},
  fix:{icon:Bug,chip:"border-warning/30 bg-warning/10 text-warning",ring:"border-warning/40 bg-warning/10 text-warning"},
  improvement:{icon:TrendingUp,chip:"border-info/30 bg-info/10 text-info",ring:"border-info/40 bg-info/10 text-info"},
  integration:{icon:Layers3,chip:"border-success/30 bg-success/10 text-success",ring:"border-success/40 bg-success/10 text-success"},
} as const;

function ReleaseCard({item,index}:{
  item:UpdateItem;index:number;
}){
  const variant=CATEGORY_STYLE[item.kind];
  const Icon=variant.icon;
  return <div className="relative pl-7 sm:pl-10">
    <div className={cn(
      "absolute -left-[13px] top-5 flex size-[26px] items-center justify-center rounded-full border-2 border-background ring-1 sm:-left-[15px] sm:size-[30px]",
      variant.ring,
    )}>
      <Icon className="size-3.5"/>
    </div>
    <Card className={cn(
      "group overflow-hidden border transition-colors hover:border-primary/25",
      index===0&&"border-primary/35 bg-gradient-to-br from-primary/5 via-card to-card",
    )}>
      <div className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="muted" className="font-mono text-[11px] tracking-wide">{item.version}</Badge>
          <span className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold",
            variant.chip,
          )}>
            <Icon className="size-3"/>{updateCategoryName[item.kind]}
          </span>
          {index===0&&<Badge variant="signal">Última atualização</Badge>}
          {item.featured&&index!==0&&<Badge variant="outline" className="text-[10px]">Destaque</Badge>}
          <span className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
            <Clock3 className="size-3"/>
            {updateClock(item.publishedAt)} BRT
          </span>
        </div>
        <div className="space-y-2">
          <h3 className={cn(
            "font-bold leading-snug tracking-tight text-foreground",
            index===0?"text-xl sm:text-2xl":"text-lg sm:text-xl",
          )}>{item.title}</h3>
          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
            {item.summary}
          </p>
        </div>
        {item.details.length>0&&
          <details className="rounded-lg border border-border/70 bg-background/40 px-3.5 py-3" open={index<2}>
            <summary className="flex cursor-pointer select-none items-center gap-2 text-xs font-semibold text-foreground marker:content-none">
              <CheckCircle2 className="size-4 shrink-0 text-primary"/>
              O que mudou nesta versão
              <ArrowUpRight className="ml-auto size-3.5 rotate-45 text-muted-foreground transition-transform group-open:rotate-0"/>
            </summary>
            <ul className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
              {item.details.map((detail,i)=><li key={i}
                className="flex gap-2.5 text-xs leading-5 text-muted-foreground">
                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary/80"/>
                <span>{detail}</span>
              </li>)}
            </ul>
          </details>
        }
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CalendarDays className="size-3.5"/>
            {updateDateAndTime(item.publishedAt)} (Brasília)
          </span>
          <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground/80">
            <GitCommitHorizontal className="size-3"/>
            Alteração integrada ao projeto
          </span>
        </div>
      </div>
    </Card>
  </div>;
}

function UpdatesPage(){
  const [category,setCategory]=useState<"all"|UpdateCategory>("all");
  const [search,setSearch]=useState("");
  const [showAll,setShowAll]=useState(false);
  const feedQuery=useQuery({
    queryKey:["cs2_public_updates_feed_v1"],
    queryFn:async()=>{
      const r=await fetch("/updates-feed.json?at="+Date.now(),{
        method:"GET",cache:"no-store",headers:{Accept:"application/json"},
      });
      if(!r.ok)throw new Error("Não foi possível verificar as novas versões.");
      return parseUpdatesFeed(await r.json());
    },
    initialData:INITIAL_UPDATES_FEED,
    staleTime:0,refetchInterval:UPDATE_FEED_REFRESH_MS,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:1,
  });
  const feed=feedQuery.data??INITIAL_UPDATES_FEED;
  const latest=feed.entries[0];
  const filtered=useMemo(()=>filterUpdates(feed,category,search),[feed,category,search]);
  const visible=showAll?filtered:filtered.slice(0,10);
  const grouped=useMemo(()=>groupUpdateDays(visible),[visible]);
  const counts=useMemo(()=>{
    const result:Record<UpdateCategory,number>={
      feature:0,fix:0,improvement:0,integration:0,
    };
    for(const item of feed.entries)result[item.kind]++;
    return result;
  },[feed]);
  return <AppShell>
    <section className="relative mb-7 overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/10 via-card to-card px-5 py-6 sm:px-8 sm:py-9">
      <div className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-primary/10 blur-3xl"/>
      <div className="relative">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.18em] text-primary">
            <Zap className="size-3"/> Diário de evolução
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-success/25 bg-success/10 px-2.5 py-1 text-[10px] font-semibold text-success">
            <Activity className="size-3"/> Atualização automática ativa
          </span>
        </div>
        <h1 className="font-display text-3xl font-black tracking-tight text-foreground sm:text-4xl">
          Updates<span className="text-primary">.</span>
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
          Cada evolução merece seu próprio capítulo. Acompanhe as novidades,
          correções, integrações e melhorias que estão construindo o CS2 Intelligence.
          Tudo com histórico real, versões e horário de cada mudança.
        </p>
        <div className="mt-7 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.18em] text-muted-foreground">Versão atual do código</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-4xl font-black tracking-tight text-foreground sm:text-5xl">{feed.version}</span>
              <Badge variant="signal">BETA</Badge>
            </div>
            {latest&&<p className="mt-2 text-xs text-muted-foreground">
              Última alteração: {updateDateAndTime(latest.publishedAt)} (Brasília)
            </p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={feedQuery.isFetching}
              onClick={()=>void feedQuery.refetch()} className="gap-2">
              <RefreshCw className={cn("size-3.5",feedQuery.isFetching&&"animate-spin")}/>
              Conferir agora
            </Button>
          </div>
        </div>
      </div>
    </section>

    <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card className="p-4">
        <ScrollText className="mb-2 size-4 text-primary"/>
        <p className="font-mono text-2xl font-bold tabular-nums">{feed.entries.length}</p>
        <p className="text-[11px] text-muted-foreground">Notas registradas</p>
      </Card>
      <Card className="p-4">
        <Sparkles className="mb-2 size-4 text-primary"/>
        <p className="font-mono text-2xl font-bold tabular-nums">{counts.feature}</p>
        <p className="text-[11px] text-muted-foreground">Novidades</p>
      </Card>
      <Card className="p-4">
        <Bug className="mb-2 size-4 text-warning"/>
        <p className="font-mono text-2xl font-bold tabular-nums">{counts.fix}</p>
        <p className="text-[11px] text-muted-foreground">Correções</p>
      </Card>
      <Card className="p-4">
        <ShieldCheck className="mb-2 size-4 text-success"/>
        <p className="font-mono text-2xl font-bold tabular-nums">{counts.integration+counts.improvement}</p>
        <p className="text-[11px] text-muted-foreground">Melhorias e integrações</p>
      </Card>
    </div>

    <section aria-label="Histórico de atualizações" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="label-caps text-primary">Notas de versão</p>
          <h2 className="text-xl font-bold sm:text-2xl">Histórico de atualizações</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Do lançamento à última melhoria. Atualizações verificadas a cada minuto.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
          <Input value={search} onChange={e=>{setSearch(e.target.value);setShowAll(false);}}
            className="pl-9" placeholder="Buscar uma atualização…"
            aria-label="Buscar no histórico de atualizações"/>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map(c=><Button key={c} variant={category===c?"default":"outline"}
          size="sm" onClick={()=>{setCategory(c);setShowAll(false);}}
          className="gap-2 text-xs">
          {c==="all"?"Todas":updateCategoryPlural[c]}
          <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
            category===c?"bg-primary-foreground/15":"bg-muted/70")}>
            {c==="all"?feed.entries.length:counts[c]}
          </span>
        </Button>)}
      </div>
      {feedQuery.isError&&<Card className="flex items-center gap-2 border-warning/30 bg-warning/5 p-3 text-xs text-warning">
        <History className="size-4 shrink-0"/>
        Não foi possível consultar novas atualizações nesta tentativa.
        Exibindo as últimas notas já disponíveis.
      </Card>}
      {grouped.length===0&&<Card className="p-12 text-center">
        <Search className="mx-auto mb-3 size-6 text-muted-foreground"/>
        <p className="font-semibold">Nenhuma atualização encontrada</p>
        <p className="mt-1 text-xs text-muted-foreground">Tente outro termo ou categoria.</p>
      </Card>}
      {grouped.map(group=><div key={group.day} className="space-y-4">
        <div className="flex items-center gap-3 pt-1">
          <CalendarDays className="size-4 text-primary"/>
          <h3 className="text-xs font-bold uppercase tracking-[.08em] text-foreground">
            {group.label}
          </h3>
          <span className="h-px min-w-4 flex-1 bg-border"/>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {group.items.length} {group.items.length===1?"nota":"notas"}
          </span>
        </div>
        <div className="ml-[13px] space-y-4 border-l-2 border-border/70 pb-2 sm:ml-[15px]">
          {group.items.map((item,i)=><ReleaseCard key={item.id}
            item={item} index={feed.entries[0]?.id===item.id?0:i+1}/>)}
        </div>
      </div>)}
      {!showAll&&filtered.length>visible.length&&
        <Button variant="outline" className="w-full"
          onClick={()=>setShowAll(true)}>
          <History className="size-4"/>
          Ver todo o histórico ({filtered.length-visible.length} notas anteriores)
        </Button>}
      {showAll&&filtered.length>10&&
        <Button variant="ghost" className="w-full"
          onClick={()=>setShowAll(false)}>Mostrar apenas as últimas 10</Button>}
    </section>

    <footer className="mt-10 rounded-xl border border-border/70 bg-card/50 px-4 py-4 text-xs leading-6 text-muted-foreground">
      <p className="flex items-center gap-2 font-semibold text-foreground">
        <Activity className="size-4 text-success"/>
        Transparência em cada atualização.
      </p>
      <p className="mt-1">
        As notas são registradas automaticamente a partir de alterações integradas
        à branch principal do projeto. A página verifica novidades a cada 60 segundos
        enquanto estiver aberta. O horário é exibido no fuso de Brasília (UTC−3).
        Uma alteração integrada ao código pode depender de um novo deploy para aparecer
        nas outras telas do site.
      </p>
    </footer>
  </AppShell>;
}
