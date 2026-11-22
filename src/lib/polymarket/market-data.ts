/**
 * Conservative CS2 Polymarket matching and pricing.
 * Display-only data is NOT an input to the independent prediction model.
 */
export const MAX_CLOSED_MARKET_CONDITIONS = 12;

export type LocalFixture={
  id:string;team1Name:string;team2Name:string;
  scheduledAt:string|null;format:string|null;status:string;
  /** Postponed without a fresh confirmed reschedule ("em verificação"). */
  verifying?:boolean;
};
export type GammaMarket={
  id?:string;question?:string;outcomes?:unknown;clobTokenIds?:unknown;
  groupItemTitle?:string;gameStartTime?:string;sportsMarketType?:string;
  /** Official sports game id of the market (Gamma; the series market's equals its event's). */
  gameId?:string|number|null;
  active?:boolean;closed?:boolean;acceptingOrders?:boolean;
  liquidityNum?:number;
};
export type GammaEvent={
  id?:string;title?:string;slug?:string;markets?:GammaMarket[];
  active?:boolean;closed?:boolean;
};
export type MarketMatch={
  fixtureId:string;fixtureStatus:"upcoming"|"live";eventId:string;slug:string;marketId:string;
  title:string;gameStartTime:string;token1:string;token2:string;
  outcome1:string;outcome2:string;
  tournament?:string|undefined;format?:"BO1"|"BO3"|"BO5"|undefined;verifying?:boolean|undefined;
  /** Official Polymarket sports game id of the linked SERIES market (cross id for the live
   * sports state, display only); absent when Gamma does not give a numeric one. */
  gameId?:string|undefined;
};
export type MarketSide={
  ask:number;bid:number|null;askSize:number;decimalOdds:number;
  /** Shares offered at prices <= ask + 1 c / + 2 c (all ask levels, best one included). */
  depth1c?:number;depth2c?:number;
};
/** Pure: cumulative shares offered up to `ask + cents` (price levels with size > 0). */
export function askDepth(levels:readonly {price:number;size:number}[],ask:number,cents:number):number{
  const cap=ask+cents/100+1e-9;
  return Math.round(levels.reduce((n,l)=>l.price<=cap&&l.size>0?n+l.size:n,0)*100)/100;
}
/**
 * tradeable  – both books two-sided, spread <= 12¢, asks within 2–98¢
 * wide_spread – real asks exist on both sides but spread/price fails the gate
 * one_sided  – at least one side has no ask with the minimum order size
 * no_book    – CLOB returned no order book for at least one token
 */
export type LiquidityState="tradeable"|"wide_spread"|"one_sided"|"no_book";
export type QuoteResult={
  matchId:string;fixtureStatus:"upcoming"|"live";eventId:string;marketId:string;marketUrl:string;
  team1Label:string;team2Label:string;
  marketTitle:string;gameStartTime:string;
  /** When OUR server/browser actually observed the complete book. */
  capturedAt:string;
  /** Latest book modification reported by the CLOB (may be much older). */
  bookUpdatedAt:string|null;
  /** Public Polymarket outcome tokens for authenticated read-only WS subscriptions. */
  token1:string;token2:string;
  source:"Polymarket CLOB";
  feed:"rest"|"ws";
  status:"open"|"suspended";
  liquidity:LiquidityState;
  team1:MarketSide|null;team2:MarketSide|null;
  spread1:number|null;spread2:number|null;
  tournament:string|null;format:"BO1"|"BO3"|"BO5"|null;
  /** Official sports game id of the linked series market (live sports state only; never odds). */
  gameId?:string|null;
  /** Fixture is postponed without a confirmed new time. Never a stake gate. */
  verifying:boolean;
  /** True only when both order books offer meaningful depth. */
  tradeable:boolean;
  /** Set only by a CLOB market_resolved event: never shown as a price again. */
  resolved?:true;
  /** Raw prices are informational, gross of fees/slippage. */
  simulationOnly:true;
  /** Audit Z1: the CLOB read FAILED (HTTP/timeout/invalid payload); prices unknown, not absent. */
  readFailed?:boolean;
};
export type CLOBBook={
  asset_id?:string;timestamp?:string|number;min_order_size?:string|number;
  asks?:Array<{price:string|number;size:string|number}>;
  bids?:Array<{price:string|number;size:string|number}>;
};

const knownAliases:Record<string,string>={
  "navi":"natusvincere","natusvincere":"natusvincere",
  "g2esports":"g2","g2":"g2",
  "teamfalcons":"falcons","falcons":"falcons",
  "fazeclan":"faze","faze":"faze",
  "themongolz":"mongolz","mongolz":"mongolz",
  "teamliquid":"liquid","liquid":"liquid",
  "teamspirit":"spirit","spirit":"spirit",
  "mousesports":"mouz","mouz":"mouz",
  "auroragaming":"aurora","aurora":"aurora",
  "ninjasinpyjamas":"nip","nip":"nip",
  "heroic":"heroic","b8":"b8",
};
export function normalizedTeam(value:string):string {
  const key=value.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g,"")
    .replace(/[^a-z0-9]/g,"");
  return knownAliases[key]??key;
}
/**
 * Polymarket outcome label -> our team, from `team_aliases` (source polymarket,
 * co_match rule of engine/team-identity.ts). Keyed by normalizedTeam(label),
 * value normalizedTeam(our team name). Consulted BEFORE the plain normalized
 * label, so "RoundsGG" can pair with our "ROUNDS"; without an alias the label
 * is compared as before. Ambiguous keys are dropped when the map is built.
 */
export type LabelAliases=ReadonlyMap<string,string>;
export function labelKey(label:string,aliases?:LabelAliases):string{
  const key=normalizedTeam(label);
  return aliases?.get(key)??key;
}
/** Pure: alias rows -> LabelAliases; a label key pointing at two teams links neither. */
export function buildLabelAliases(rows:readonly {alias:string;teamName:string|null|undefined}[]):Map<string,string>{
  const seen=new Map<string,Set<string>>();
  for(const r of rows){
    if(!r.alias||!r.teamName)continue;
    const k=normalizedTeam(r.alias),v=normalizedTeam(r.teamName);
    if(!k||!v)continue;
    seen.set(k,(seen.get(k)??new Set()).add(v));
  }
  const out=new Map<string,string>();
  for(const [k,v] of seen)if(v.size===1)out.set(k,[...v][0]!);
  return out;
}
export function parsePair(raw:unknown):string[]|null {
  let data:unknown=raw;
  if(typeof raw==="string"){
    try{data=JSON.parse(raw);}catch{return null;}
  }
  if(!Array.isArray(data)||data.length!==2||
    data.some(v=>typeof v!=="string"||v.length<1||v.length>140))return null;
  return data as string[];
}
/** The official sports game id as a string, only when it is a plain positive integer. */
export function officialGameId(raw:unknown):string|undefined{
  const v=typeof raw==="number"&&Number.isSafeInteger(raw)&&raw>0?String(raw):typeof raw==="string"?raw.trim():"";
  return /^[1-9]\d{0,14}$/.test(v)?v:undefined;
}
const SERIES_TITLE=/^Counter-Strike:\s*.+?\s+vs\s+.+?\s+\(BO([135])\)\s+-\s+(.+)$/i;
const eligibleTitle=(title:string)=>SERIES_TITLE.test(title);
export const formatFromTitle=(title:string)=>SERIES_TITLE.exec(title)?.[1]??null;
const tournamentFromTitle=(title:string)=>SERIES_TITLE.exec(title)?.[2]?.trim().slice(0,160)??null;

/** Series-winner market of a CS2 event: never a map, total or handicap. */
export function isSeriesWinnerMarket(m:GammaMarket):boolean{
  return m.groupItemTitle==="Match Winner"&&
    (m.sportsMarketType===undefined||m.sportsMarketType==="moneyline");
}
/** Gamma market family, for diagnostics only. */
export function marketKind(m:GammaMarket):"series"|"map"|"total"|"handicap"|"other"{
  if(isSeriesWinnerMarket(m))return "series";
  const g=(m.groupItemTitle??"").toLowerCase();
  if(/handicap/.test(g))return "handicap";
  if(/over\/under|o\/u|total/.test(g))return "total";
  if(/^map \d+ winner$/.test(g))return "map";
  return "other";
}

export type MatchAttempt={match:MarketMatch|null;
  reason:"linked"|"ineligible_fixture"|"no_market"|"ambiguous"};
/**
 * Only outcome labels, not event title similarity, identify sides.
 * Date and format guards prevent identical teams playing another fixture.
 * If multiple events qualify, fail closed rather than attribute wrong prices.
 */
export function matchGammaEventDetailed(events:GammaEvent[],fixture:LocalFixture,now:number,aliases?:LabelAliases):MatchAttempt {
  const when=fixture.scheduledAt?Date.parse(fixture.scheduledAt):NaN;
  if(!Number.isFinite(when)||when<now-8*3600_000||
    when>now+4*86400_000||!["upcoming","live"].includes(fixture.status)||
    !fixture.team1Name||!fixture.team2Name||
    normalizedTeam(fixture.team1Name)===normalizedTeam(fixture.team2Name))
    return {match:null,reason:"ineligible_fixture"};
  const candidates:MarketMatch[]=[];
  for(const event of events){
    if(!event.slug||!/^cs2-[a-z0-9-]+$/.test(event.slug)||
      !event.id||!event.title||!eligibleTitle(event.title))continue;
    if(event.closed===true)continue;
    if(fixture.format!=="BO"+formatFromTitle(event.title))continue;
    // Grouped markets also include Map 1/2/3 Winner. Only the SERIES winner.
    for(const m of event.markets??[]){
      if(!isSeriesWinnerMarket(m)||!m.id||!m.question||
        !eligibleTitle(m.question)||m.closed===true||
        m.acceptingOrders!==true)continue;
      const labels=parsePair(m.outcomes),tokens=parsePair(m.clobTokenIds);
      if(!labels||!tokens||tokens.some(t=>!/^\d{30,95}$/.test(t))||tokens[0]===tokens[1])continue;
      const [a,b]=labels.map(l=>labelKey(l,aliases));
      const t1=normalizedTeam(fixture.team1Name);
      const t2=normalizedTeam(fixture.team2Name);
      if(!((a===t1&&b===t2)||(a===t2&&b===t1)))continue;
      const gameTime=m.gameStartTime?Date.parse(m.gameStartTime):NaN;
      if(!Number.isFinite(gameTime)||Math.abs(when-gameTime)>150*60_000)continue;
      const first=a===t1?0:1;
      candidates.push({
        fixtureId:fixture.id,fixtureStatus:fixture.status as "upcoming"|"live",
        eventId:event.id,slug:event.slug,marketId:m.id,
        title:event.title,gameStartTime:new Date(gameTime).toISOString(),
        token1:tokens[first]!,token2:tokens[1-first]!,
        outcome1:labels[first]!,outcome2:labels[1-first]!,
        tournament:tournamentFromTitle(event.title)??undefined,
        format:("BO"+formatFromTitle(event.title)) as "BO1"|"BO3"|"BO5",
        verifying:fixture.verifying===true,
        gameId:officialGameId(m.gameId),
      });
    }
  }
  const unique=new Map(candidates.map(c=>[c.marketId,c]));
  if(unique.size===1&&candidates.length===1)return {match:candidates[0]!,reason:"linked"};
  return {match:null,reason:candidates.length?"ambiguous":"no_market"};
}
export function matchGammaEvent(events:GammaEvent[],fixture:LocalFixture,now:number):MarketMatch|null {
  return matchGammaEventDetailed(events,fixture,now).match;
}

export type LinkReport={
  links:MarketMatch[];
  /** Fixture ids refused because >1 market fits or 1 market fits >1 fixture. */
  ambiguousFixtureIds:string[];
  noMarketFixtureIds:string[];
};
/**
 * Links every fixture independently, then refuses any market claimed by two
 * fixtures (duplicate PandaScore rows, swapped opponents). Fail closed.
 */
export function linkFixturesToMarkets(events:GammaEvent[],fixtures:LocalFixture[],now:number,aliases?:LabelAliases):LinkReport{
  const attempts=new Map<string,MatchAttempt>();
  for(const f of new Map(fixtures.map(f=>[f.id,f])).values())
    attempts.set(f.id,matchGammaEventDetailed(events,f,now,aliases));
  const claims=new Map<string,string[]>();
  for(const [id,a] of attempts)if(a.match)
    claims.set(a.match.marketId,[...(claims.get(a.match.marketId)??[]),id]);
  const links:MarketMatch[]=[];const ambiguous:string[]=[];const none:string[]=[];
  for(const [id,a] of attempts){
    if(a.match){
      if((claims.get(a.match.marketId)?.length??0)>1)ambiguous.push(id);
      else links.push(a.match);
    }else if(a.reason==="ambiguous")ambiguous.push(id);
    else if(a.reason==="no_market")none.push(id);
  }
  return {links,ambiguousFixtureIds:ambiguous,noMarketFixtureIds:none};
}

function validNumber(value:unknown):number|null{
  const n=typeof value==="string"||typeof value==="number"?Number(value):NaN;
  return Number.isFinite(n)?n:null;
}
/**
 * Polymarket asks are often returned in descending order (0.99..0.55).
 * Choose the MINIMUM valid ASK, not asks[0], and reject thin orderbooks.
 *
 * `now` is the moment the complete book was OBSERVED. The book's own
 * `timestamp` is its last modification: a quiet book unchanged for an hour is
 * still the current book, so age of last change is NOT a staleness signal.
 * Freshness is judged from capturedAt by the callers.
 */
export function executableBookSide(book:CLOBBook|null,expectedToken:string,now:number):
  {side:MarketSide;spread:number|null}|null{
  if(!book||book.asset_id!==expectedToken)return null;
  const stamp=validNumber(book.timestamp);
  // A modification time in the future means a broken clock or a bad payload.
  if(stamp===null||stamp>now+120_000)return null;
  const minSize=Math.max(5,validNumber(book.min_order_size)??5);
  const allAsks=(book.asks??[]).map(v=>({price:validNumber(v.price),size:validNumber(v.size)}))
    .filter((v):v is {price:number;size:number}=>v.price!==null&&v.size!==null&&v.price>0&&v.price<1&&v.size>0);
  const asks=allAsks.filter(v=>v.size>=minSize).sort((a,b)=>a.price-b.price);
  if(!asks.length)return null;
  const ask=asks[0]!;
  const bids=(book.bids??[]).map(v=>({price:validNumber(v.price),size:validNumber(v.size)}))
    .filter((v):v is {price:number;size:number}=>v.price!==null&&v.size!==null&&
      v.price>0&&v.price<1&&v.size>0)
    .sort((a,b)=>b.price-a.price);
  const bid=bids[0]?.price??null;
  if(bid!==null&&bid>ask.price)return null;
  const spread=bid===null?null:Math.round((ask.price-bid)*10000)/10000;
  return {
    side:{
      ask:ask.price,bid,askSize:ask.size,
      decimalOdds:Math.round(10000/ask.price)/10000,
      depth1c:askDepth(allAsks,ask.price,1),depth2c:askDepth(allAsks,ask.price,2),
    },spread,
  };
}
const bookStamp=(b:CLOBBook|null)=>{const n=validNumber(b?.timestamp);return n!==null&&n>0?n:null;};
export function buildQuoteResult(match:MarketMatch,
  book1:CLOBBook|null,book2:CLOBBook|null,
  capturedAt:string,now:number,feed:"rest"|"ws"="rest"):QuoteResult {
  const a=executableBookSide(book1,match.token1,now);
  const b=executableBookSide(book2,match.token2,now);
  const tradeable=Boolean(a&&b&&
    a.side.ask>=.02&&a.side.ask<=.98&&
    b.side.ask>=.02&&b.side.ask<=.98&&
    a.spread!==null&&a.spread<=.12&&
    b.spread!==null&&b.spread<=.12);
  const liquidity:LiquidityState=tradeable?"tradeable":
    !book1||!book2?"no_book":!a||!b?"one_sided":"wide_spread";
  const s1=bookStamp(book1),s2=bookStamp(book2);
  const updated=s1!==null&&s2!==null?Math.max(s1,s2):s1??s2;
  // capturedAt is when we actually observed the complete orderbook,
  // not the market's last modification timestamp.
  return {
    matchId:match.fixtureId,fixtureStatus:match.fixtureStatus,
    eventId:match.eventId,marketId:match.marketId,
    marketUrl:"https://polymarket.com/event/"+match.slug,
    team1Label:match.outcome1,team2Label:match.outcome2,
    marketTitle:match.title,gameStartTime:match.gameStartTime,
    token1:match.token1,token2:match.token2,
    capturedAt,bookUpdatedAt:updated!==null&&updated<=now+120_000?new Date(updated).toISOString():null,
    source:"Polymarket CLOB",feed,
    status:a&&b?"open":"suspended",liquidity,
    team1:a?.side??null,team2:b?.side??null,
    spread1:a?.spread??null,spread2:b?.spread??null,
    tournament:match.tournament??tournamentFromTitle(match.title),
    format:match.format??null,verifying:match.verifying===true,gameId:match.gameId??null,
    tradeable,simulationOnly:true,
  };
}

/** Quote age in ms: a connected WS feed re-confirms ws books every frame. */
export function quoteAgeMs(q:Pick<QuoteResult,"capturedAt"|"feed">,now:number,
  wsConfirmedAt:number|null):number|null{
  const at=Date.parse(q.capturedAt);
  if(!Number.isFinite(at))return null;
  const confirmed=q.feed==="ws"&&wsConfirmedAt!==null?Math.max(at,wsConfirmedAt):at;
  return Math.max(0,now-confirmed);
}
export const QUOTE_STALE_MS=120_000;

export type LabelSeries={marketId:string;at:number;a:string;b:string};
/** Pure: every CS2 series-winner market (open or closed) as (start, label A, label B),
 * one per market id; input for the Polymarket alias co-match. Never prices. */
export function seriesFromEvents(events:readonly GammaEvent[]):LabelSeries[]{
  const out=new Map<string,LabelSeries>();
  for(const event of events){
    if(!event.slug||!/^cs2-[a-z0-9-]+$/.test(event.slug)||!event.title||!eligibleTitle(event.title))continue;
    for(const m of event.markets??[]){
      if(!isSeriesWinnerMarket(m)||!m.id||out.has(m.id))continue;
      const labels=parsePair(m.outcomes);
      const at=m.gameStartTime?Date.parse(m.gameStartTime):NaN;
      if(!labels||!Number.isFinite(at)||normalizedTeam(labels[0]!)===normalizedTeam(labels[1]!))continue;
      out.set(m.id,{marketId:m.id,at,a:labels[0]!,b:labels[1]!});
    }
  }
  return [...out.values()];
}
