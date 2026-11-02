/**
 * Conservative CS2 Polymarket matching and pricing.
 * Display-only data is NOT an input to the independent prediction model.
 */
export type LocalFixture={
  id:string;team1Name:string;team2Name:string;
  scheduledAt:string|null;format:string|null;status:string;
};
export type GammaMarket={
  id?:string;question?:string;outcomes?:unknown;clobTokenIds?:unknown;
  groupItemTitle?:string;gameStartTime?:string;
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
};
export type MarketSide={
  ask:number;bid:number|null;askSize:number;decimalOdds:number;
};
export type QuoteResult={
  matchId:string;fixtureStatus:"upcoming"|"live";eventId:string;marketId:string;marketUrl:string;
  team1Label:string;team2Label:string;
  marketTitle:string;gameStartTime:string;capturedAt:string;
  /** Public Polymarket outcome tokens for authenticated read-only WS subscriptions. */
  token1:string;token2:string;
  source:"Polymarket CLOB";
  status:"open"|"suspended";
  team1:MarketSide|null;team2:MarketSide|null;
  spread1:number|null;spread2:number|null;
  /** True only when both order books offer meaningful depth. */
  tradeable:boolean;
  /** Raw prices are informational, gross of fees/slippage. */
  simulationOnly:true;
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
function parsePair(raw:unknown):string[]|null {
  let data:unknown=raw;
  if(typeof raw==="string"){
    try{data=JSON.parse(raw);}catch{return null;}
  }
  if(!Array.isArray(data)||data.length!==2||
    data.some(v=>typeof v!=="string"||v.length<1||v.length>140))return null;
  return data as string[];
}
const eligibleTitle=(title:string)=>
  /^Counter-Strike:\s*.+?\s+vs\s+.+?\s+\(BO[135]\)\s+-\s+/i.test(title);
const formatFromTitle=(title:string)=>/\(BO([135])\)/i.exec(title)?.[1]??null;

/**
 * Only outcome labels, not event title similarity, identify sides.
 * Date and format guards prevent identical teams playing another fixture.
 * If multiple events qualify, fail closed rather than attribute wrong prices.
 */
export function matchGammaEvent(events:GammaEvent[],fixture:LocalFixture,now:number):MarketMatch|null {
  const when=fixture.scheduledAt?Date.parse(fixture.scheduledAt):NaN;
  if(!Number.isFinite(when)||when<now-8*3600_000||
    when>now+4*86400_000||!["upcoming","live"].includes(fixture.status)||
    !fixture.team1Name||!fixture.team2Name||
    normalizedTeam(fixture.team1Name)===normalizedTeam(fixture.team2Name))return null;
  const candidates:MarketMatch[]=[];
  for(const event of events){
    if(!event.slug||!/^cs2-[a-z0-9-]+$/.test(event.slug)||
      !event.id||!event.title||!eligibleTitle(event.title))continue;
    if(event.closed===true)continue;
    if(fixture.format!=="BO"+formatFromTitle(event.title))continue;
    // Grouped markets also include Map 1/2/3 Winner. Only the SERIES winner.
    for(const m of event.markets??[]){
      if(m.groupItemTitle!=="Match Winner"||!m.id||!m.question||
        !eligibleTitle(m.question)||m.closed===true||
        m.acceptingOrders!==true)continue;
      const labels=parsePair(m.outcomes),tokens=parsePair(m.clobTokenIds);
      if(!labels||!tokens||tokens.some(t=>!/^\d{30,95}$/.test(t)))continue;
      const [a,b]=labels.map(normalizedTeam);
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
      });
    }
  }
  return candidates.length===1?candidates[0]!:null;
}

function validNumber(value:unknown):number|null{
  const n=typeof value==="string"||typeof value==="number"?Number(value):NaN;
  return Number.isFinite(n)?n:null;
}
/**
 * Polymarket asks are often returned in descending order (0.99..0.55).
 * Choose the MINIMUM valid ASK, not asks[0], and reject thin orderbooks.
 */
export function executableBookSide(book:CLOBBook|null,expectedToken:string,now:number):
  {side:MarketSide;spread:number|null}|null{
  if(!book||book.asset_id!==expectedToken)return null;
  const stamp=validNumber(book.timestamp);
  // CLOB timestamp is normally Unix milliseconds.
  if(stamp===null||stamp>now+120_000||stamp<now-10*60_000)return null;
  const minSize=Math.max(5,validNumber(book.min_order_size)??5);
  const asks=(book.asks??[]).map(v=>({price:validNumber(v.price),size:validNumber(v.size)}))
    .filter((v):v is {price:number;size:number}=>v.price!==null&&v.size!==null&&
      v.price>0&&v.price<1&&v.size>=minSize)
    .sort((a,b)=>a.price-b.price);
  if(!asks.length)return null;
  const ask=asks[0]!;
  const bids=(book.bids??[]).map(v=>({price:validNumber(v.price),size:validNumber(v.size)}))
    .filter((v):v is {price:number;size:number}=>v.price!==null&&v.size!==null&&
      v.price>0&&v.price<1&&v.size>0)
    .sort((a,b)=>b.price-a.price);
  const bid=bids[0]?.price??null;
  if(bid!==null&&bid>ask.price)return null;
  const spread=bid===null?null:ask.price-bid;
  return {
    side:{
      ask:ask.price,bid,askSize:ask.size,
      decimalOdds:Math.round(10000/ask.price)/10000,
    },spread,
  };
}
export function buildQuoteResult(match:MarketMatch,
  book1:CLOBBook|null,book2:CLOBBook|null,
  capturedAt:string,now:number):QuoteResult {
  const a=executableBookSide(book1,match.token1,now);
  const b=executableBookSide(book2,match.token2,now);
  const tradeable=Boolean(a&&b&&
    a.side.ask>=.02&&a.side.ask<=.98&&
    b.side.ask>=.02&&b.side.ask<=.98&&
    a.spread!==null&&a.spread<=.12&&
    b.spread!==null&&b.spread<=.12);
  // capturedAt is when our server actually observed the complete orderbook,
  // not the market's last modification timestamp.
  return {
    matchId:match.fixtureId,fixtureStatus:match.fixtureStatus,
    eventId:match.eventId,marketId:match.marketId,
    marketUrl:"https://polymarket.com/event/"+match.slug,
    team1Label:match.outcome1,team2Label:match.outcome2,
    marketTitle:match.title,gameStartTime:match.gameStartTime,
    token1:match.token1,token2:match.token2,
    capturedAt,source:"Polymarket CLOB",
    status:a&&b?"open":"suspended",
    team1:a?.side??null,team2:b?.side??null,
    spread1:a?.spread??null,spread2:b?.spread??null,
    tradeable,simulationOnly:true,
  };
}
