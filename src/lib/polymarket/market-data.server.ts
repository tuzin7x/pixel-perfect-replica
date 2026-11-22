import {
  linkFixturesToMarkets,buildQuoteResult,isSeriesWinnerMarket,marketKind,buildLabelAliases,
  MAX_CLOSED_MARKET_CONDITIONS,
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

/** Explicit historical lookup from a locally recorded numeric Gamma ID. */
export function loadPolymarketMarketById(marketId: string): Promise<unknown> {
  if (!/^[1-9]\d{0,17}$/.test(marketId)) throw new Error("Identificador de mercado inválido.");
  return getPublicJson(GAMMA + "/markets/" + marketId, 5000);
}

/** A bounded lookup of explicitly selected historical on-chain conditions. */
export async function loadClosedMarketsByCondition(
  conditions: readonly string[],
): Promise<unknown[]> {
  if (
    !conditions.length ||
    conditions.length > MAX_CLOSED_MARKET_CONDITIONS ||
    conditions.some((id) => !/^0x[0-9a-f]{64}$/.test(id))
  )
    throw new Error("Condições inválidas para consultar mercados encerrados.");
  const limit = 2 * MAX_CLOSED_MARKET_CONDITIONS + 1;
  const params = new URLSearchParams({ closed: "true", limit: String(limit) });
  for (const id of conditions) params.append("condition_ids", id);
  const rows = await getPublicJson(GAMMA + "/markets?" + params, 5000);
  if (!Array.isArray(rows) || rows.length >= limit)
    throw new Error("Não foi possível verificar a resposta completa dos mercados encerrados.");
  return rows;
}

export async function loadClosedCs2EventsById(ids: readonly string[]): Promise<unknown[]> {
  if (
    !ids.length ||
    ids.length > MAX_CLOSED_MARKET_CONDITIONS ||
    ids.some((id) => !/^[1-9]\d{0,17}$/.test(id))
  )
    throw new Error("Eventos inválidos para consultar mercados de mapa.");
  const limit = 2 * MAX_CLOSED_MARKET_CONDITIONS + 1;
  const params = new URLSearchParams({ series_id: "10310", closed: "true", limit: String(limit) });
  for (const id of ids) params.append("id", id);
  const rows = await getPublicJson(GAMMA + "/events?" + params, 5000);
  if (!Array.isArray(rows) || rows.length >= limit)
    throw new Error("Não foi possível verificar os eventos encerrados.");
  return rows;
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
 * aliases (plain normalized labels, the previous behaviour: fails closed). A failed read is
 * reported (`ok:false`) and NOT cached (review of audit Z1, 2026-11-14): with the empty map a
 * fixture whose label only matches through an alias would read as "market absent" and freeze a
 * "sem odd" abstention from T-1h. */
const ALIAS_CACHE_MS=10*60_000;
let aliasCache:{at:number;data:LabelAliases}|null=null;
export async function loadPolymarketAliasesRead():Promise<{data:LabelAliases;ok:boolean}>{
  if(aliasCache&&Date.now()-aliasCache.at<ALIAS_CACHE_MS)return {data:aliasCache.data,ok:true};
  try{
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const {data:rows,error}=await (supabaseAdmin as any).from("team_aliases")
      .select("alias,team:teams(name)").eq("source","polymarket").limit(5000);
    if(error)return {data:new Map(),ok:false};
    const data=buildLabelAliases((rows??[]).map((r:any)=>({alias:r.alias,teamName:r.team?.name})));
    aliasCache={at:Date.now(),data};
    return {data,ok:true};
  }catch{return {data:new Map(),ok:false};}
}
export async function loadPolymarketAliases():Promise<LabelAliases>{
  return (await loadPolymarketAliasesRead()).data;
}

/** Outcome of reading one CLOB book (audit Z1, 2026-11-14). `read_failed` (HTTP 4xx/5xx, 429,
 * timeout, network) and `invalid_payload` are FAILURES, never "no book": they are not cached and
 * the recorder waits and tries again before kickoff instead of freezing a "sem odd" abstention. */
export type BookRead={at:number;value:CLOBBook|null;failure?:"read_failed"|"invalid_payload"};
/** One quick retry of a failed /books batch inside the same call (counted in diagnostics). */
const BOOKS_RETRY_DELAY_MS=400;
/** Only a FAST failure is retried (HTTP 5xx, refused connection, bad payload): a timeout already
 * spent the 12 s deadline and a second one would push the managed sync past its ~30 s `waitUntil`
 * (review of audit Z1, 2026-11-14), and a 429 retried 400 ms later lands in the same rate window. */
const BOOKS_RETRY_FAST_MS=3000;

async function fetchBooksChunk(chunk:string[]):Promise<{byToken:Map<string,CLOBBook>;failure?:"read_failed"|"invalid_payload";retryable?:boolean}>{
  let result:unknown;
  const t0=Date.now();
  try{
    result=await getPublicJson(CLOB+"/books",12000,{method:"POST",
      body:JSON.stringify(chunk.map(token_id=>({token_id})))});
  }catch(e){
    const err=e as {name?:unknown;message?:unknown}|null;
    const msg=String(err?.message??"");
    const slow=err?.name==="TimeoutError"||err?.name==="AbortError"||Date.now()-t0>=BOOKS_RETRY_FAST_MS;
    return {byToken:new Map(),failure:/dados inválidos|excedeu o limite/.test(msg)?"invalid_payload":"read_failed",
      retryable:!slow&&!/limite temporário/.test(msg)};
  }
  // Same "fast failures only" rule as the catch above: a bad payload that took the whole deadline is
  // not retried either (review 2026-11-14: 11 s + 0.4 s + 12 s would pass the ~30 s waitUntil).
  if(!Array.isArray(result))return {byToken:new Map(),failure:"invalid_payload",retryable:Date.now()-t0<BOOKS_RETRY_FAST_MS};
  // A reply with ANY malformed element proves nothing about the tokens it should cover: dropping the
  // element made its token "absent from a successful reply" = no book (cached) = a terminal abstention
  // at T-1h (performance mission, 2026-11-14). The whole batch is a payload failure: retried, never cached.
  if(!result.every(wellFormedBook))return {byToken:new Map(),failure:"invalid_payload",retryable:Date.now()-t0<BOOKS_RETRY_FAST_MS};
  return {byToken:new Map((result as CLOBBook[]).map(b=>[b.asset_id!,b]))};
}
/** One CLOB book as the public API sends it: a token id and, when present, arrays of levels. */
export function wellFormedBook(b:unknown):b is CLOBBook{
  if(!b||typeof b!=="object"||Array.isArray(b))return false;
  const x=b as Record<string,unknown>;
  return typeof x.asset_id==="string"&&/^\d{30,95}$/.test(x.asset_id)&&
    (x.asks===undefined||Array.isArray(x.asks))&&(x.bids===undefined||Array.isArray(x.bids));
}

/**
 * Batch POST /books (public, read-only). A token absent from a SUCCESSFUL reply has no order book
 * (`value: null`, cached briefly). A failed batch is retried once; if it still fails its tokens carry
 * `failure` and are NOT cached, so a failure is never reused as "no book" and no stale price is ever
 * reused as if it were new.
 */
async function loadBooks(tokens:string[],stats:{retries:number;failedChunks:number}={retries:0,failedChunks:0}):Promise<Map<string,BookRead>>{
  const out=new Map<string,BookRead>();
  const todo:string[]=[];
  for(const t of new Set(tokens)){
    const c=bookCache.get(t);
    if(c&&Date.now()-c.at<BOOK_CACHE_MS)out.set(t,c);else todo.push(t);
  }
  for(let i=0;i<todo.length;i+=BOOKS_BATCH){
    const chunk=todo.slice(i,i+BOOKS_BATCH);
    let at=Date.now();
    let read=await fetchBooksChunk(chunk);
    if(read.failure&&read.retryable){
      stats.retries++;
      await new Promise(r=>setTimeout(r,BOOKS_RETRY_DELAY_MS));
      at=Date.now();
      read=await fetchBooksChunk(chunk);
    }
    if(read.failure)stats.failedChunks++;
    for(const t of chunk){
      if(read.failure){out.set(t,{at,value:null,failure:read.failure});continue;}
      const entry={at,value:read.byToken.get(t)??null};
      bookCache.set(t,entry);out.set(t,entry);
    }
  }
  while(bookCache.size>600){
    const first=bookCache.keys().next().value;
    if(!first)break;bookCache.delete(first);
  }
  return out;
}
/** Test hook: empty the in-memory caches (module state survives between tests). */
export function __resetPolymarketCachesForTests():void{bookCache.clear();marketCache=null;marketPromise=null;aliasCache=null;}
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
/** Per-fixture result of the price acquisition (audit Z1). Only `ok` carries a verified quote;
 * `market_absent`/`no_book`/`invalid_quote` come from a SUCCESSFUL read (the market or a usable quote
 * really is not there); `read_failed`/`invalid_payload` are failures and must never be treated as an
 * absence (the caller retries before kickoff). */
export type QuoteAcquisition="ok"|"market_absent"|"no_book"|"invalid_quote"|"read_failed"|"invalid_payload";
export const ACQUISITION_FAILURES:ReadonlySet<QuoteAcquisition>=new Set<QuoteAcquisition>(["read_failed","invalid_payload"]);
export type PolymarketFetchStats={
  quotes:Record<string,QuoteResult>;
  /** Every requested fixture's acquisition state (absent key = not requested / not eligible). */
  acquisition:Record<string,QuoteAcquisition>;
  /** Transient CLOB failures retried / chunks still failed after the retry. */
  bookReads:{retries:number;failedChunks:number};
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
  const empty={quotes:{},acquisition:{},bookReads:{retries:0,failedChunks:0},coverage:{requested:0,matched:0,withBooks:0},unlinked:[],
    diagnostics:null,checkedAt,source:"Polymarket Gamma + CLOB" as const};
  if(!rows.length&&!opts.withUnlinked)return empty;
  const [markets,aliasRead]=await Promise.all([loadMarkets(),loadPolymarketAliasesRead()]);
  const aliases=aliasRead.data;
  const report=linkFixturesToMarkets(markets,rows,now,aliases);
  const matches=report.links.slice(0,MAX_OPEN_MARKETS);
  const bookReads={retries:0,failedChunks:0};
  const books=await loadBooks(matches.flatMap(m=>[m.token1,m.token2]),bookReads);
  const quotes:Record<string,QuoteResult>={};
  const acquisition:Record<string,QuoteAcquisition>={};
  // A successful Gamma read: fixtures without a linked (or with an ambiguous) market really have none,
  // unless the alias table could not be read (a label matching only through an alias would be missed).
  for(const r of rows)acquisition[r.id]=aliasRead.ok?"market_absent":"read_failed";
  // Links past the per-call cap were NOT read this time: not an absence.
  for(const link of report.links.slice(MAX_OPEN_MARKETS))acquisition[link.fixtureId]="read_failed";
  let withBooks=0,tradeable=0,noBook=0;
  for(const match of matches){
    const b1=books.get(match.token1),b2=books.get(match.token2);
    const failure=b1?.failure??b2?.failure??(!b1||!b2?"read_failed":undefined);
    if(failure){
      // Link kept, prices unknown: an explicit read failure, never a "no book" observation.
      const q=buildQuoteResult(match,null,null,new Date(now).toISOString(),Date.now());
      quotes[q.matchId]={...q,tradeable:false,readFailed:true};
      acquisition[match.fixtureId]=failure;
      continue;
    }
    // Honor the time the OLDEST of the two snapshots was observed.
    const observedAt=Math.min(b1!.at,b2!.at);
    const q=buildQuoteResult(match,b1!.value,b2!.value,
      new Date(observedAt).toISOString(),Date.now());
    quotes[q.matchId]=q;
    acquisition[match.fixtureId]=q.tradeable?"ok":q.liquidity==="no_book"?"no_book":"invalid_quote";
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
  return {quotes,acquisition,bookReads,coverage:{requested:rows.length,matched:matches.length,withBooks},
    unlinked,diagnostics,checkedAt,source:"Polymarket Gamma + CLOB"};
}
