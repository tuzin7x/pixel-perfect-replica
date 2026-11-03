import {describe,expect,it} from "vitest";
import {historyBeforeKickoff,PREGAME_EMBARGO_MS} from "./engine/pregame-history";
import {quoteFlags,QUOTE_FRESH_MS} from "./polymarket/quote-flags";
import type {QuoteResult} from "./polymarket/market-data";
import type {HistoricResult} from "./engine/pregame";

const kickoff=Date.parse("2026-11-03T02:00:00Z");
const row=(id:string,at:number):HistoricResult=>({id,status:"finished",
  scheduledAt:new Date(at).toISOString(),team1Id:"a",team2Id:"b",team1Score:2,team2Score:0});

describe("pregame pick never sees future results",()=>{
  it("drops results inside the 24h embargo and after kickoff",()=>{
    const h=[row("old",kickoff-PREGAME_EMBARGO_MS-1),row("embargo",kickoff-3600_000),
      row("future",kickoff+3600_000)];
    expect(historyBeforeKickoff(h,kickoff,kickoff-60_000).map(r=>r.id)).toEqual(["old"]);
  });
  it("replaying an old fixture later cannot use what happened after it",()=>{
    const later=kickoff+30*86400_000;
    const h=[row("old",kickoff-2*86400_000),row("after",kickoff+86400_000)];
    expect(historyBeforeKickoff(h,kickoff,later).map(r=>r.id)).toEqual(["old"]);
  });
});

const now=Date.parse("2026-11-03T01:40:00Z");
const quote=(over:Partial<QuoteResult>={}):QuoteResult=>({
  matchId:"m1",fixtureStatus:"upcoming",eventId:"e",marketId:"k",
  marketUrl:"https://polymarket.com/event/cs2-aur-g2",team1Label:"Aurora",team2Label:"G2",
  marketTitle:"t",gameStartTime:"2026-11-03T02:00:00Z",capturedAt:new Date(now-10_000).toISOString(),
  token1:"1".repeat(40),token2:"2".repeat(40),source:"Polymarket CLOB",status:"open",
  team1:{ask:.45,bid:.44,askSize:50,decimalOdds:2.22},team2:{ask:.56,bid:.55,askSize:50,decimalOdds:1.79},
  bookUpdatedAt:null,feed:"rest",liquidity:"tradeable",tournament:null,format:null,verifying:false,
  spread1:.01,spread2:.01,tradeable:true,simulationOnly:true,...over,
});

describe("market comparison flags",()=>{
  it("reports missing odds instead of a price",()=>{
    expect(quoteFlags(undefined,"m1","upcoming",now).state).toBe("missing");
  });
  it("flags stale, suspended and wide spreads",()=>{
    expect(quoteFlags(quote(),"m1","upcoming",now).state).toBe("fresh");
    expect(quoteFlags(quote({capturedAt:new Date(now-QUOTE_FRESH_MS-1).toISOString()}),"m1","upcoming",now).state).toBe("stale");
    expect(quoteFlags(quote({tradeable:false}),"m1","upcoming",now).state).toBe("suspended");
    expect(quoteFlags(quote({spread2:.08}),"m1","upcoming",now).wideSpread).toBe(true);
  });
  it("flags a quote attached to another fixture or phase",()=>{
    expect(quoteFlags(quote(),"m2","upcoming",now).scopeMismatch).toBe(true);
    expect(quoteFlags(quote(),"m1","live",now).scopeMismatch).toBe(true);
  });
});
