import {isSeriesWinnerMarket,type GammaEvent} from "./market-data";

/** Public CS2 series-winner inventory. This is a DISCOVERY list, not
 * verified executable CLOB odds and not a registered model pick.
 * The site may show a market even without a PandaScore fixture.
 */
export type PolymarketCatalogGame={
  eventId:string;marketId:string;eventTitle:string;
  tournament:string;team1:string;team2:string;
  gameStartTime:string;format:"BO1"|"BO3"|"BO5";marketUrl:string;
  startedBySchedule:boolean;
};
const parseArray=(raw:unknown):string[]|null=>{
  let x:unknown=raw;
  if(typeof x==="string"){try{x=JSON.parse(x);}catch{return null;}}
  return Array.isArray(x)&&x.length===2&&x.every(v=>typeof v==="string"&&v.length>0&&v.length<=140)
    ?x as string[]:null;
};
const TITLE=/^Counter-Strike:\s*.+?\s+vs\s+.+?\s+\(BO([135])\)\s+-\s+(.+)$/i;
export function cs2CatalogFromEvents(events:GammaEvent[],now:number,horizonDays=14):
  PolymarketCatalogGame[]{
  if(!Number.isFinite(now)||!Number.isInteger(horizonDays)||horizonDays<1||horizonDays>30)return [];
  const games=new Map<string,PolymarketCatalogGame>();
  for(const event of events){
    if(!event.id||!event.slug||!/^cs2-[a-z0-9-]+$/.test(event.slug)||
      !event.title||event.closed===true)continue;
    const title=TITLE.exec(event.title);
    if(!title)continue;
    const format=("BO"+title[1]) as PolymarketCatalogGame["format"];
    const tournament=title[2]!.trim().slice(0,160);
    for(const market of event.markets??[]){
      if(!isSeriesWinnerMarket(market)||!market.id||
        market.closed===true||market.acceptingOrders!==true||market.active===false||
        !market.question||!TITLE.test(market.question))continue;
      const names=parseArray(market.outcomes);
      const start=market.gameStartTime?Date.parse(market.gameStartTime):NaN;
      if(!names||names[0]!.toLowerCase()===names[1]!.toLowerCase()||
        !Number.isFinite(start)||start<now-8*3600_000||
        start>now+horizonDays*86400_000)continue;
      if(games.has(market.id))continue;
      games.set(market.id,{
        eventId:event.id,marketId:market.id,eventTitle:event.title,
        tournament,team1:names[0]!,team2:names[1]!,
        gameStartTime:new Date(start).toISOString(),format,
        marketUrl:"https://polymarket.com/event/"+event.slug,
        startedBySchedule:start<=now,
      });
    }
  }
  return [...games.values()].sort((a,b)=>a.gameStartTime.localeCompare(b.gameStartTime));
}
