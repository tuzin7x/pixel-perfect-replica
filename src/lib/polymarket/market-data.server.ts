import {
  matchGammaEvent,buildQuoteResult,
  type CLOBBook,type GammaEvent,type LocalFixture,type QuoteResult,
} from "./market-data";
import {cs2CatalogFromEvents,type PolymarketCatalogGame} from "./market-catalog";

const GAMMA="https://gamma-api.polymarket.com";
const CLOB="https://clob.polymarket.com";
const GAMMA_CACHE_MS=90_000;
const BOOK_CACHE_MS=40_000;
let marketCache:{at:number;data:GammaEvent[]}|null=null;
let marketPromise:Promise<GammaEvent[]>|null=null;
const bookCache=new Map<string,{at:number;value:CLOBBook|null}>();
const bookInflight=new Map<string,Promise<CLOBBook|null>>();
const MAX_OPEN_MARKETS=80;

async function getPublicJson(url:string,deadline=12000):Promise<unknown>{
  const response=await fetch(url,{
    headers:{Accept:"application/json","User-Agent":"CS2-Intelligence-ReadOnly/1.0"},
    cache:"no-store",signal:AbortSignal.timeout(deadline),
  });
  if(response.status===429)throw new Error("Polymarket atingiu o limite temporário de consultas.");
  if(!response.ok)throw new Error("Polymarket indisponível (HTTP "+response.status+").");
  const text=await response.text();
  if(text.length>8_000_000)throw new Error("Resposta Polymarket excedeu o limite.");
  try{return JSON.parse(text);}catch{throw new Error("Polymarket retornou dados inválidos.");}
}
async function loadMarkets():Promise<GammaEvent[]>{
  if(marketCache&&Date.now()-marketCache.at<GAMMA_CACHE_MS)return marketCache.data;
  if(marketPromise)return marketPromise;
  marketPromise=(async()=>{
    // Series 10310 is CS2 in the official /sports metadata. Two orderings:
    // latest-created for future fixtures, highest volume for in-play matches.
    const urls=[
      GAMMA+"/events?series_id=10310&active=true&closed=false&order=startDate&ascending=false&limit=100",
      GAMMA+"/events?series_id=10310&active=true&closed=false&order=volume24hr&ascending=false&limit=100",
    ];
    const results=await Promise.all(urls.map(u=>getPublicJson(u,18000)));
    const seen=new Set<string>();const events:GammaEvent[]=[];
    for(const result of results){
      if(!Array.isArray(result))continue;
      for(const entry of result){
        if(!entry||typeof entry!=="object")continue;
        const event=entry as GammaEvent;
        if(!event.id||seen.has(event.id))continue;
        seen.add(event.id);events.push(event);
      }
    }
    if(!events.length)throw new Error("Não há mercados CS2 retornados pela Polymarket.");
    marketCache={at:Date.now(),data:events};
    return events;
  })().finally(()=>{marketPromise=null;});
  return marketPromise;
}
async function loadBook(token:string):Promise<CLOBBook|null>{
  const previous=bookCache.get(token);
  if(previous&&Date.now()-previous.at<BOOK_CACHE_MS)return previous.value;
  const inflight=bookInflight.get(token);
  if(inflight)return inflight;
  const promise=(async()=>{
    try{
      const result=await getPublicJson(CLOB+"/book?token_id="+encodeURIComponent(token),9000);
      const book=result&&typeof result==="object"&&!Array.isArray(result)?
        result as CLOBBook:null;
      bookCache.set(token,{at:Date.now(),value:book});
      if(bookCache.size>240){
        const first=bookCache.keys().next().value;
        if(first)bookCache.delete(first);
      }
      return book;
    }catch{
      // No quote is safer than a stale mid-price advertised as tradeable.
      bookCache.set(token,{at:Date.now(),value:null});
      return null;
    }
  })().finally(()=>bookInflight.delete(token));
  bookInflight.set(token,promise);
  return promise;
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

export type PolymarketFetchStats={
  quotes:Record<string,QuoteResult>;
  coverage:{requested:number;matched:number;withBooks:number};
  checkedAt:string;source:"Polymarket Gamma + CLOB";
};
/** Runs only on the server, readonly, no wallet keys and no trades. */
export async function getPolymarketQuotesForFixtures(fixtures:LocalFixture[]):
  Promise<PolymarketFetchStats>{
  const checkedAt=new Date().toISOString();
  const now=Date.now();
  const unique=new Map(fixtures.map(m=>[m.id,m]));
  const rows=[...unique.values()].filter(m=>m.team1Name&&m.team2Name&&m.scheduledAt&&
    ["upcoming","live"].includes(m.status));
  if(!rows.length)return {quotes:{},coverage:{requested:0,matched:0,withBooks:0},
    checkedAt,source:"Polymarket Gamma + CLOB"};
  const markets=await loadMarkets();
  const matches=rows.map(f=>matchGammaEvent(markets,f,now))
    .filter((v):v is NonNullable<typeof v>=>v!==null)
    .slice(0,MAX_OPEN_MARKETS);
  const quotes:Record<string,QuoteResult>={};
  let withBooks=0;
  // Bounded to 80 matched fixtures, with eight markets in parallel and TTL caches.
  for(let i=0;i<matches.length;i+=8){
    const batch=await Promise.all(matches.slice(i,i+8).map(async match=>{
      const [book1,book2]=await Promise.all([loadBook(match.token1),loadBook(match.token2)]);
      // Honor the actual time the oldest of the two cached CLOB snapshots
      // was fetched. Reusing an in-memory book never makes it look newer.
      const observedAt=Math.min(
        bookCache.get(match.token1)?.at??Date.now(),
        bookCache.get(match.token2)?.at??Date.now(),
      );
      return buildQuoteResult(match,book1,book2,
        new Date(observedAt).toISOString(),Date.now());
    }));
    for(const q of batch){
      quotes[q.matchId]=q;
      if(q.status==="open")withBooks++;
    }
  }
  return {quotes,coverage:{requested:rows.length,matched:matches.length,withBooks},
    checkedAt,source:"Polymarket Gamma + CLOB"};
}
