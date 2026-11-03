import type {QuoteResult} from "./market-data";

/**
 * A market is a publication gate, NEVER a model feature.
 * Only a fresh, uniquely matched CS2 series-winner CLOB quote with real
 * two-sided liquidity can qualify a fixture for public recommendations.
 * This fails closed on a provider outage, stale books or a suspended market.
 */
export function verifiedPolymarketMarket(
  quote:QuoteResult|null|undefined,
  fixtureId:string,
  now:number,
  status:"upcoming"|"live"="upcoming",
):boolean{
  if(!quote||quote.matchId!==fixtureId||
    quote.source!=="Polymarket CLOB"||
    quote.fixtureStatus!==status||
    quote.verifying===true||
    quote.status!=="open"||quote.tradeable!==true||
    quote.simulationOnly!==true||
    !/^https:\/\/polymarket\.com\/event\/cs2-[a-z0-9-]+$/.test(quote.marketUrl)||
    !/^\d{30,95}$/.test(quote.token1)||!/^\d{30,95}$/.test(quote.token2)||
    quote.token1===quote.token2||
    !quote.team1||!quote.team2||
    !Number.isFinite(now))return false;
  const observed=Date.parse(quote.capturedAt);
  const kickoff=Date.parse(quote.gameStartTime);
  if(!Number.isFinite(observed)||observed>now+120_000||
    now-observed>5*60_000||
    !Number.isFinite(kickoff)||
    (status==="upcoming"&&now>=kickoff-60_000))return false;
  return [quote.team1,quote.team2].every(side=>
    Number.isFinite(side.ask)&&side.ask>=.02&&side.ask<=.98&&
    Number.isFinite(side.askSize)&&side.askSize>=5&&
    Number.isFinite(side.decimalOdds)&&side.decimalOdds>1);
}
