import {useMemo,useState} from "react";
import {createFileRoute,Link} from "@tanstack/react-router";
import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Activity,ArrowRight,BarChart2,Clock3,ExternalLink,Radio,RefreshCw,
  Search,ShieldAlert} from "lucide-react";
import {AppShell} from "@/components/app-shell";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {PolymarketQuoteCard} from "@/components/polymarket-odds";
import {getPolymarketCs2Odds} from "@/lib/polymarket.functions";

export const Route=createFileRoute("/_authenticated/odds-cs2")({
  head:()=>({
    meta:[{title:"Odds CS2 ao vivo | CS2 Intelligence"},
      {name:"description",content:"Cotações indicativas do Polymarket para partidas CS2 verificadas, com fonte, horário, liquidez e mercado."}],
  }),
  component:OddsPage,
});
type Filter="all"|"available"|"live";
function OddsPage(){
  const [term,setTerm]=useState("");
  const [filter,setFilter]=useState<Filter>("all");
  const load=useServerFn(getPolymarketCs2Odds);
  const query=useQuery({
    queryKey:["polymarket_cs2_all"],
    queryFn:()=>load({data:{matchIds:[]}}),
    staleTime:30_000,refetchInterval:60_000,
    refetchIntervalInBackground:false,refetchOnWindowFocus:true,retry:0,
  });
  const rows=useMemo(()=>Object.values(query.data?.quotes??{})
    .filter(q=>!term||q.marketTitle.toLocaleLowerCase().includes(term.toLocaleLowerCase()))
    .filter(q=>filter!=="available"||q.tradeable)
    .filter(q=>filter!=="live"||Date.parse(q.gameStartTime)<=Date.now())
    .sort((a,b)=>Date.parse(a.gameStartTime)-Date.parse(b.gameStartTime)),
    [query.data,term,filter]);
  const time=(iso:string)=>new Intl.DateTimeFormat("pt-BR",{
    timeZone:"America/Sao_Paulo",
    weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",
  }).format(new Date(iso));
  return <AppShell>
    <section className="mb-6 overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-card to-card p-5 sm:p-8">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge variant="signal"><Activity className="mr-1 size-3"/> POLYMARKET</Badge>
        <Badge variant="info">API pública · Sem chave</Badge>
        <Badge variant="outline">Somente leitura</Badge>
      </div>
      <h1 className="font-display text-3xl font-black tracking-tight sm:text-4xl">
        Odds <span className="text-primary">CS2</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        Acompanhe as cotações públicas de vencedor da série, verificadas
        diretamente no livro de ofertas da Polymarket. O mercado pode mudar
        durante a partida, ser suspenso ou não existir para alguns confrontos.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock3 className="size-3.5"/>
          Verificações a cada 60 segundos enquanto esta página estiver aberta
        </span>
        <Button size="sm" variant="outline" className="ml-auto gap-1"
          disabled={query.isFetching} onClick={()=>void query.refetch()}>
          <RefreshCw className={query.isFetching?"size-3.5 animate-spin":"size-3.5"}/>
          Atualizar agora
        </Button>
      </div>
    </section>

    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Card className="p-4">
        <BarChart2 className="mb-2 size-4 text-primary"/>
        <p className="font-mono text-2xl font-bold tabular-nums">{query.data?.coverage.matched??"—"}</p>
        <p className="text-xs text-muted-foreground">Confrontos associados</p>
      </Card>
      <Card className="p-4">
        <Radio className="mb-2 size-4 text-success"/>
        <p className="font-mono text-2xl font-bold tabular-nums">
          {Object.values(query.data?.quotes??{}).filter(q=>q.tradeable).length}
        </p>
        <p className="text-xs text-muted-foreground">Mercados com oferta verificável</p>
      </Card>
      <Card className="col-span-2 p-4 sm:col-span-1">
        <ShieldAlert className="mb-2 size-4 text-warning"/>
        <p className="font-mono text-2xl font-bold tabular-nums">
          {query.data?.coverage.requested??"—"}
        </p>
        <p className="text-xs text-muted-foreground">Partidas avaliadas</p>
      </Card>
    </div>

    <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div className="flex flex-wrap gap-2">
        {([
          ["all","Todos"],["available","Com ofertas"],["live","Já iniciados"],
        ] as const).map(([id,label])=><Button key={id} size="sm"
          variant={filter===id?"default":"outline"} onClick={()=>setFilter(id)}>{label}</Button>)}
      </div>
      <div className="relative w-full sm:w-64">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
        <Input aria-label="Buscar equipes ou campeonato" placeholder="Buscar equipe ou evento…"
          className="pl-9" value={term} onChange={e=>setTerm(e.target.value)}/>
      </div>
    </div>

    {query.isPending&&<Card className="p-6 text-sm text-muted-foreground">
      Consultando mercados de CS2 e livros de ofertas públicos…
    </Card>}
    {query.isError&&<Card className="border-warning/30 bg-warning/5 p-5">
      <p className="font-semibold text-warning">Polymarket temporariamente indisponível</p>
      <p className="mt-2 text-xs text-muted-foreground">
        Nenhuma odd será inventada. Você pode conferir os mercados oficiais
        e tentar atualizar depois.
      </p>
      <a className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary"
        href="https://polymarket.com/sports/cs2/games/week/1" target="_blank" rel="noopener noreferrer">
        Polymarket CS2 <ExternalLink className="size-3"/>
      </a>
    </Card>}
    {query.isSuccess&&rows.length===0&&<Card className="p-8 text-center">
      <ShieldAlert className="mx-auto mb-3 size-6 text-muted-foreground"/>
      <p className="font-semibold">Nenhuma cotação correspondente neste filtro</p>
      <p className="mx-auto mt-2 max-w-xl text-xs leading-5 text-muted-foreground">
        Somente mercados de vencedor da série identificados com as duas
        equipes, formato e horário corretos aparecem aqui. Isso evita
        confundir equipes, mapas ou partidas diferentes.
      </p>
    </Card>}
    {rows.length>0&&<div className="grid gap-3 lg:grid-cols-2">
      {rows.map(q=><div key={q.matchId} className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-muted-foreground">
            <Clock3 className="mr-1 inline size-3"/>{time(q.gameStartTime)} (Brasília)
          </span>
          <Link to="/partidas/$matchId" params={{matchId:q.matchId}}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            Analisar partida <ArrowRight className="size-3"/>
          </Link>
        </div>
        <PolymarketQuoteCard quote={q} team1={q.team1Label} team2={q.team2Label}/>
      </div>)}
    </div>}
    <Card className="mt-6 border-warning/20 p-4 text-xs leading-5 text-muted-foreground">
      <p className="mb-1 font-semibold text-foreground">Sobre estes preços</p>
      Os valores equivalem a 1 ÷ preço ASK de contrato. São cotações
      indicativas, brutas de taxas, slippage e restrições de negociação.
      Não são odds de uma casa de apostas. A API pública da Polymarket
      pode exigir novas condições de uso para redistribuição comercial.
      Não há execução de ordens ou operações com dinheiro real.
      Os palpites do Bot WinRate continuam independentes destes preços.
    </Card>
  </AppShell>;
}
