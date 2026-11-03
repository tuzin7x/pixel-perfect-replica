import type {QuoteResult} from "./market-data";

export const QUOTE_FRESH_MS=120_000;
export const WIDE_SPREAD=0.05;

/**
 * Warnings shown NEXT TO the independent pick, after it is computed.
 * Prices are informational CLOB asks (gross of fees); Gamma catalog
 * entries are never executable quotes and never reach this function.
 */
export type QuoteFlags={
  state:"missing"|"stale"|"suspended"|"fresh";
  wideSpread:boolean;
  scopeMismatch:boolean;
};
export function quoteFlags(quote:QuoteResult|null|undefined,matchId:string,
  status:"upcoming"|"live",now:number):QuoteFlags{
  if(!quote)return {state:"missing",wideSpread:false,scopeMismatch:false};
  const scopeMismatch=quote.matchId!==matchId||quote.fixtureStatus!==status;
  const at=Date.parse(quote.capturedAt);
  const state=quote.status!=="open"||!quote.tradeable?"suspended":
    !Number.isFinite(at)||now-at>QUOTE_FRESH_MS||at>now+QUOTE_FRESH_MS?"stale":"fresh";
  const wideSpread=[quote.spread1,quote.spread2].some(s=>
    typeof s==="number"&&Number.isFinite(s)&&s>WIDE_SPREAD);
  return {state,wideSpread,scopeMismatch};
}
