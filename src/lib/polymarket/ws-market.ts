import {
  buildQuoteResult,type CLOBBook,type MarketMatch,type QuoteResult,
} from "./market-data";

/**
 * Pure, deterministic interpretation of Polymarket's public market channel.
 * Only actual CLOB book/depth events can update displayed quotes; a trade
 * print by itself is not an executable ASK.
 */
type Frame=Record<string,unknown>;
type PriceLevel={price:string|number;size:string|number};
const tokenRegex=/^\d{30,95}$/;
/** A book frame's timestamp is the book's LAST MODIFICATION (a quiet
 * market may not have changed for hours). Only future stamps are rejected;
 * freshness is the time we received the frame. */
const ms=(value:unknown,now:number):number|null=>{
  const n=typeof value==="string"||typeof value==="number"?Number(value):NaN;
  return Number.isFinite(n)&&n>0&&n<=now+120_000?n:null;
};
const level=(value:unknown):PriceLevel|null=>{
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  const p=Number(v.price),n=Number(v.size);
  if(!Number.isFinite(p)||p<=0||p>=1||!Number.isFinite(n)||n<0)return null;
  return {price:String(p),size:String(n)};
};
const levels=(raw:unknown):PriceLevel[]=>{
  if(!Array.isArray(raw)||raw.length>3000)return [];
  return raw.map(level).filter((x):x is PriceLevel=>x!==null).slice(0,500);
};
export function parseMarketFrames(raw:unknown):Frame[]{
  let value:unknown=raw;
  if(typeof raw==="string"){
    if(raw.length>1_000_000||raw==="PONG"||raw==="PING")return [];
    try{value=JSON.parse(raw);}catch{return [];}
  }
  const items=Array.isArray(value)?value:[value];
  if(items.length>80)return [];
  return items.filter((x):x is Frame=>x!==null&&
    typeof x==="object"&&!Array.isArray(x));
}
export function applyMarketFrame(
  books:Map<string,CLOBBook>,
  frame:Frame,
  allowedTokens:ReadonlySet<string>,
  now:number,
):string[]{
  if(frame.event_type==="book"){
    const asset=frame.asset_id;
    if(typeof asset!=="string"||!tokenRegex.test(asset)||
      !allowedTokens.has(asset))return [];
    const stamp=ms(frame.timestamp,now);
    if(stamp===null||!Array.isArray(frame.asks)||
      !Array.isArray(frame.bids))return [];
    books.set(asset,{
      asset_id:asset,timestamp:String(stamp),
      min_order_size:frame.min_order_size===undefined?
        (books.get(asset)?.min_order_size??"5"):String(frame.min_order_size),
      asks:levels(frame.asks),bids:levels(frame.bids),
    });
    return [asset];
  }
  if(frame.event_type==="price_change"){
    if(!Array.isArray(frame.price_changes)||frame.price_changes.length>250)return [];
    const updated=new Set<string>();
    for(const raw of frame.price_changes){
      if(!raw||typeof raw!=="object")continue;
      const v=raw as Record<string,unknown>;
      const id=v.asset_id;
      if(typeof id!=="string"||!allowedTokens.has(id))continue;
      const book=books.get(id);
      if(!book)continue; // never create a book from a partial delta
      const change=level({price:v.price,size:v.size});
      // A zero size deletes the book level, not adds a zero-size ask.
      const price=Number(v.price),size=Number(v.size);
      if(!Number.isFinite(price)||price<=0||price>=1||
        !Number.isFinite(size)||size<0)continue;
      const side=v.side==="SELL"?"asks":v.side==="BUY"?"bids":null;
      if(!side)continue;
      const before=book[side]??[];
      const next=before.filter(x=>Number(x.price)!==price);
      if(size>0&&change)next.push(change);
      books.set(id,{...book,[side]:next,timestamp:String(now)});
      updated.add(id);
    }
    return [...updated];
  }
  return [];
}
export function realtimeQuoteFromBooks(
  current:QuoteResult,books:Map<string,CLOBBook>,now:number,
):QuoteResult|null {
  const first=books.get(current.token1),second=books.get(current.token2);
  if(!first||!second)return null;
  const slug=current.marketUrl.slice("https://polymarket.com/event/".length);
  const meta:MarketMatch={
    fixtureId:current.matchId,fixtureStatus:current.fixtureStatus,
    eventId:current.eventId,marketId:current.marketId,slug,
    title:current.marketTitle,gameStartTime:current.gameStartTime,
    token1:current.token1,token2:current.token2,
    outcome1:current.team1Label,outcome2:current.team2Label,
    tournament:current.tournament??undefined,format:current.format??undefined,
    verifying:current.verifying,gameId:current.gameId??undefined,
  };
  return buildQuoteResult(meta,first,second,new Date(now).toISOString(),now,"ws");
}
