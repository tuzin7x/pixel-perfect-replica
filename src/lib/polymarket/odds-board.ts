import {QUOTE_STALE_MS,quoteAgeMs,type QuoteResult} from "./market-data";

/**
 * Pure display rules for the Odds CS2 page. Separates three things:
 * fixture state (official provider), quote state (CLOB observation) and the
 * registered pick (immutable ledger). None of them is inferred from another.
 */
export type OddsFilter="all"|"upcoming"|"live"|"verifying"|"tradeable"|"finished"|"unlinked";
export type FixturePhase="upcoming"|"live"|"verifying";
export type PriceState="tradeable"|"stale"|"wide_spread"|"one_sided"|"no_book"|"read_failed"|"resolved";

export function fixturePhase(q:Pick<QuoteResult,"fixtureStatus"|"verifying">):FixturePhase{
  if(q.verifying)return "verifying";
  return q.fixtureStatus==="live"?"live":"upcoming";
}

/** Price state at `now`. A stale or resolved book never shows an odd. */
export function priceState(q:QuoteResult,now:number,wsConfirmedAt:number|null):PriceState{
  if(q.resolved)return "resolved";
  // Audit Z1: a failed CLOB read is not an empty book.
  if(q.readFailed)return "read_failed";
  const age=quoteAgeMs(q,now,wsConfirmedAt);
  if(q.liquidity==="no_book")return "no_book";
  if(age===null||age>QUOTE_STALE_MS)return "stale";
  return q.liquidity;
}

export const PRICE_LABEL:Record<PriceState,string>={
  tradeable:"Preço negociável",
  stale:"Preço desatualizado",
  wide_spread:"Spread largo · sem odd",
  one_sided:"Oferta de um lado só",
  no_book:"Sem livro de ofertas",
  read_failed:"Falha temporária na leitura de odds",
  resolved:"Mercado encerrado",
};
export const PHASE_LABEL:Record<FixturePhase,string>={
  upcoming:"Futuro",live:"Ao vivo",verifying:"Em verificação",
};

/** Whether a decimal odd may be displayed for this quote right now. */
export function showsOdds(state:PriceState):boolean{return state==="tradeable";}

/**
 * Gross difference between the registered model probability for the picked
 * side and the current ASK of that side. Only with a recorded calibrated
 * probability and a tradeable fresh price. Never a net edge: fees and
 * slippage are not verified here.
 */
export function grossGap(probability:number|null,ask:number|null,state:PriceState):number|null{
  if(probability===null||ask===null||!showsOdds(state))return null;
  if(!Number.isFinite(probability)||probability<=0||probability>=1)return null;
  if(!Number.isFinite(ask)||ask<=0||ask>=1)return null;
  return Math.round((probability-ask)*1000)/1000;
}

export function matchesFilter(q:QuoteResult,filter:OddsFilter,now:number,wsAt:number|null):boolean{
  switch(filter){
    case "all":return true;
    case "upcoming":return fixturePhase(q)==="upcoming";
    case "live":return fixturePhase(q)==="live";
    case "verifying":return fixturePhase(q)==="verifying";
    case "tradeable":return priceState(q,now,wsAt)==="tradeable";
    default:return false;
  }
}

/** Live first, then by kickoff. */
export function sortQuotes(rows:QuoteResult[]):QuoteResult[]{
  const rank=(q:QuoteResult)=>fixturePhase(q)==="live"?0:1;
  return [...rows].sort((a,b)=>rank(a)-rank(b)||
    Date.parse(a.gameStartTime)-Date.parse(b.gameStartTime));
}

export function formatAge(ms:number|null):string{
  if(ms===null)return "—";
  const s=Math.round(ms/1000);
  if(s<5)return "agora";
  if(s<60)return "há "+s+" s";
  const m=Math.round(s/60);
  if(m<60)return "há "+m+" min";
  return "há "+Math.round(m/60)+" h";
}
