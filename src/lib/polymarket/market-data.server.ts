import {
  linkFixturesToMarkets,buildQuoteResult,isSeriesWinnerMarket,marketKind,buildLabelAliases,
  type CLOBBook,type GammaEvent,type LabelAliases,type LocalFixture,type QuoteResult,
} from "./market-data";
import {cs2CatalogFromEvents,type PolymarketCatalogGame} from "./market-catalog";

const GAMMA="https://gamma-api.polymarket.com";
const CLOB="https://clob.polymarket.com";
const GAMMA_CACHE_MS=90_000;
const BOOK_CACHE_MS=40_000;
/** Gamma keeps old, never-closed CS2 events "open"; ~300 exist. Paginate. */
const GAMMA_PAGE=100;
const GAMMA_MAX_PAGES=6;
const BOOKS_BATCH=50;
let marketCache:{at:number;data:GammaEvent[]}|null=null;
let marketPromise:Promise<GammaEvent[]>|null=null;
const bookCache=new Map<string,{at:number;value:CLOBBook|null}>();
const MAX_OPEN_MARKETS=120;

async function getPublicJson(url:string,deadline=12000,init?:RequestInit):Promise<unknown>{
  const response=await fetch(url,{
    ...init,
    headers:{Accept:"application/json","User-Agent":"CS2-Intelligence-ReadOnly/1.0",
      ...(init?.body?{"Content-Type":"application/json"}:{})},
    cache:"no-store",signal:AbortSignal.timeout(deadline),
  });
  if(response.status===429)throw new Error("Polymarket atingiu o limite temporário de consultas.");
  if(!response.ok)throw new Error("Polymarket indisponível (HTTP "+response.status+").");
  const text=await response.text();
  if(text.length>8_000_000)throw new Error("Resposta Polymarket excedeu o limite.");
  try{return JSON.parse(text);}catch{throw new Error("Polymarket retornou dados inválidos.");}
}
/** Series 10310 is CS2 in the official /sports metadata; other games never enter. */
export async function loadMarkets():Promise<GammaEvent[]>{
  if(marketCache&&Date.now()-marketCache.at<GAMMA_CACHE_MS)return marketCache.data;
  if(marketPromise)return marketPromise;
  marketPromise=(async()=>{
    const seen=new Set<string>();const events:GammaEvent[]=[];
    for(let page=0;page<GAMMA_MAX_PAGES;page++){
      const result=await getPublicJson(GAMMA+"/events?series_id=10310&active=true&closed=false"+
        "&order=startDate&ascending=false&limit="+GAMMA_PAGE+"&offset="+page*GAMMA_PAGE,18000);
      if(!Array.isArray(result))break;
      for(const entry of result){
        if(!entry||typeof entry!=="object")continue;
        const event=entry as GammaEvent;
        if(!event.id||seen.has(event.id))continue;
        seen.add(event.id);events.push(event);
      }
      if(result.length<GAMMA_PAGE)break;
    }
    if(!events.length)throw new Error("Não há mercados CS2 retornados pela Polymarket.");
    marketCache={at:Date.now(),data:events};
    return events;
  })().finally(()=>{marketPromise=null;});
  return marketPromise;
}
/** Recently CLOSED CS2 events (newest first), only for the alias co-match history.
 * Small pages: a closed page of 100 events is ~8 MB, over the response cap. */
export async function loadClosedEvents(pages=3,limit=40):Promise<GammaEvent[]>{
  const seen=new Set<string>();const events:GammaEvent[]=[];
  for(let page=0;page<pages;page++){
    const result=await getPublicJson(GAMMA+"/events?series_id=10310&closed=true"+
      "&order=startDate&ascending=false&limit="+limit+"&offset="+page*limit,18000);
    if(!Array.isArray(result))break;
    for(const entry of result){
      const event=entry as GammaEvent;
      if(!event||typeof event!=="object"||!event.id||seen.has(event.id))continue;
      seen.add(event.id);events.push(event);
    }
    if(result.length<limit)break;
  }
  return events;
}

/** Polymarket label aliases (team_aliases, source polymarket), 10-min cache. Identity
 * data, identical for every viewer; read with the service role. Any failure = no
 * aliases (plain normalized labels, the previous behaviour: fails closed). */
const ALIAS_CACHE_MS=10*60_000;
let aliasCache:{at:number;data:LabelAliases}|null=null;
export async function loadPolymarketAliases():Promise<LabelAliases>{
  if(aliasCache&&Date.now()-aliasCache.at<ALIAS_CACHE_MS)return aliasCache.data;
  let data:LabelAliases=new Map();
  try{
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:rows,error}=await (supabaseAdmin as any).from("team_aliases")
      .select("alias,team:teams(name)").eq("source","polymarket").limit(5000);
    if(!error)data=buildLabelAliases((rows??[]).map((r:any)=>({alias:r.alias,teamName:r.team?.name})));
  }catch{/* no aliases */}
  aliasCache={at:Date.now(),data};
  return data;
}

/**
 * Batch POST /books (public, read-only). Tokens absent from the reply have no
 * order book ("no_book"); a failed batch caches null briefly — no stale price
 * is ever reused as if it were new.
 */
async function loadBooks(tokens:string[]):Promise<Map<string,{at:number;value:CLOBBook|null}>>{
  const out=new Map<string,{at:number;value:CLOBBook|null}>();
  const todo:string[]=[];
  for(const t of new Set(tokens)){
    const c=bookCache.get(t);
    if(c&&Date.now()-c.at<BOOK_CACHE_MS)out.set(t,c);else todo.push(t);
  }
  for(let i=0;i<todo.length;i+=BOOKS_BATCH){
    const chunk=todo.slice(i,i+BOOKS_BATCH);
    const at=Date.now();
    let byToken=new Map<string,CLOBBook>();
    try{
      const result=await getPublicJson(CLOB+"/books",12000,{method:"POST",
        body:JSON.stringify(chunk.map(token_id=>({token_id})))});
      if(Array.isArray(result))byToken=new Map(result
        .filter((b):b is CLOBBook=>!!b&&typeof b==="object"&&typeof (b as CLOBBook).asset_id==="string")
        .map(b=>[b.asset_id!,b]));
    }catch{/* every token in the chunk becomes unavailable */}
    for(const t of chunk){
      const entry={at,value:byToken.get(t)??null};
      bookCache.set(t,entry);out.set(t,entry);
    }
  }
  while(bookCache.size>600){
    const first=bookCache.keys().next().value;
    if(!first)break;bookCache.delete(first);
  }
  return out;
}
export type PolymarketCatalogResponse={
  games:PolymarketCatalogGame[];
  total:number;checkedAt:string;horizonDays:number;
  label:"Catálogo Gamma, não odds CLOB verificadas";
};
export async function getPolymarketCs2Catalog():Promise<PolymarketCatalogResponse>{
  const now=Date.now();
  const events=await loadMarkets();
  const games=cs2CatalogFromEvents(events,now,14);
  return {games,total:games.length,checkedAt:new Date(now).toISOString(),
    horizonDays:14,label:"Catálogo Gamma, não odds CLOB verificadas"};
}

export type OddsDiagnostics={
  gammaEvents:number;
  /** Open series-winner markets whose game starts in the window. */
  seriesMarketsInWindow:number;
  /** Open events whose start passed > 8h ago but Gamma still lists as open. */
  staleOpenEvents:number;
  ignoredMarketKinds:{map:number;total:number;handicap:number;other:number};
  linked:number;ambiguous:number;noMarket:number;
  withBooks:number;tradeable:number;noBook:number;
};
export type PolymarketFetchStats={
  quotes:Record<string,QuoteResult>;
  coverage:{requested:number;matched:number;withBooks:number};
  /** Gamma series markets in the window that no official fixture claims. */
  unlinked:PolymarketCatalogGame[];
  diagnostics:OddsDiagnostics|null;
  checkedAt:string;source:"Polymarket Gamma + CLOB";
};
/** Runs only on the server, readonly, no wallet keys and no trades. */
export async function getPolymarketQuotesForFixtures(fixtures:LocalFixture[],
  opts:{withUnlinked?:boolean}={}):Promise<PolymarketFetchStats>{
  const checkedAt=new Date().toISOString();
  const now=Date.now();
  const unique=new Map(fixtures.map(m=>[m.id,m]));
  const rows=[...unique.values()].filter(m=>m.team1Name&&m.team2Name&&m.scheduledAt&&
    ["upcoming","live"].includes(m.status));
  const empty={quotes:{},coverage:{requested:0,matched:0,withBooks:0},unlinked:[],
    diagnostics:null,checkedAt,source:"Polymarket Gamma + CLOB" as const};
  if(!rows.length&&!opts.withUnlinked)return empty;
  const [markets,aliases]=await Promise.all([loadMarkets(),loadPolymarketAliases()]);
  const report=linkFixturesToMarkets(markets,rows,now,aliases);
  const matches=report.links.slice(0,MAX_OPEN_MARKETS);
  const books=await loadBooks(matches.flatMap(m=>[m.token1,m.token2]));
  const quotes:Record<string,QuoteResult>={};
  let withBooks=0,tradeable=0,noBook=0;
  for(const match of matches){
    const b1=books.get(match.token1),b2=books.get(match.token2);
    // Honor the time the OLDEST of the two snapshots was observed.
    const observedAt=Math.min(b1?.at??now,b2?.at??now);
    const q=buildQuoteResult(match,b1?.value??null,b2?.value??null,
      new Date(observedAt).toISOString(),Date.now());
    quotes[q.matchId]=q;
    if(q.status==="open")withBooks++;
    if(q.tradeable)tradeable++;
    if(q.liquidity==="no_book")noBook++;
  }
  let unlinked:PolymarketCatalogGame[]=[];
  let diagnostics:OddsDiagnostics|null=null;
  if(opts.withUnlinked){
    const linkedIds=new Set(report.links.map(l=>l.marketId));
    unlinked=cs2CatalogFromEvents(markets,now,4).filter(g=>!linkedIds.has(g.marketId));
    const kinds={map:0,total:0,handicap:0,other:0};
    let inWindow=0,staleOpen=0;
    for(const e of markets){
      let start=NaN;
      for(const m of e.markets??[]){
        const k=marketKind(m);
        if(k!=="series"){kinds[k]++;continue;}
        if(isSeriesWinnerMarket(m))start=m.gameStartTime?Date.parse(m.gameStartTime):NaN;
      }
      if(Number.isFinite(start)){
        if(start<now-8*3600_000)staleOpen++;
        else if(start<=now+4*86400_000)inWindow++;
      }
    }
    diagnostics={gammaEvents:markets.length,seriesMarketsInWindow:inWindow,
      staleOpenEvents:staleOpen,ignoredMarketKinds:kinds,
      linked:matches.length,ambiguous:report.ambiguousFixtureIds.length,
      noMarket:report.noMarketFixtureIds.length,withBooks,tradeable,noBook};
  }
  return {quotes,coverage:{requested:rows.length,matched:matches.length,withBooks},
    unlinked,diagnostics,checkedAt,source:"Polymarket Gamma + CLOB"};
}
