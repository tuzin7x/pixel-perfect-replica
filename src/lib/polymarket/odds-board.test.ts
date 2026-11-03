import {describe,it,expect} from "vitest";
import type {QuoteResult} from "./market-data";
import {fixturePhase,grossGap,matchesFilter,priceState,showsOdds,sortQuotes} from "./odds-board";
import {verifiedPolymarketMarket} from "./pick-eligibility";

const NOW=Date.parse("2026-11-03T08:00:00Z");
const q=(over:Partial<QuoteResult>={}):QuoteResult=>({
  matchId:"m1",fixtureStatus:"upcoming",eventId:"e",marketId:"k",
  marketUrl:"https://polymarket.com/event/cs2-a-b",team1Label:"A",team2Label:"B",
  marketTitle:"t",gameStartTime:"2026-11-03T12:00:00Z",capturedAt:new Date(NOW-10_000).toISOString(),
  bookUpdatedAt:null,token1:"1".repeat(40),token2:"2".repeat(40),source:"Polymarket CLOB",feed:"rest",
  status:"open",liquidity:"tradeable",tournament:"T",format:"BO3",verifying:false,
  team1:{ask:.45,bid:.44,askSize:50,decimalOdds:2.22},team2:{ask:.56,bid:.55,askSize:50,decimalOdds:1.79},
  spread1:.01,spread2:.01,tradeable:true,simulationOnly:true,...over,
});

describe("Odds CS2 display rules",()=>{
  it("a price older than 2 minutes is stale and shows no odd",()=>{
    const old=q({capturedAt:new Date(NOW-180_000).toISOString()});
    expect(priceState(old,NOW,null)).toBe("stale");
    expect(showsOdds(priceState(old,NOW,null))).toBe(false);
  });
  it("a connected WS feed keeps a quiet ws book current; a dropped feed does not",()=>{
    const ws=q({feed:"ws",capturedAt:new Date(NOW-600_000).toISOString()});
    expect(priceState(ws,NOW,NOW-3000)).toBe("tradeable");
    expect(priceState(ws,NOW,null)).toBe("stale");
  });
  it("resolved market, missing book, one side and wide spread never show odds",()=>{
    expect(priceState(q({resolved:true,tradeable:false,status:"suspended",team1:null,team2:null}),NOW,null)).toBe("resolved");
    expect(priceState(q({liquidity:"no_book"}),NOW,null)).toBe("no_book");
    expect(priceState(q({liquidity:"one_sided"}),NOW,null)).toBe("one_sided");
    expect(priceState(q({liquidity:"wide_spread"}),NOW,null)).toBe("wide_spread");
    for(const s of ["resolved","no_book","one_sided","wide_spread","stale"] as const)expect(showsOdds(s)).toBe(false);
  });
  it("live only from the official fixture status; verifying is its own phase",()=>{
    expect(fixturePhase(q())).toBe("upcoming");
    expect(fixturePhase(q({fixtureStatus:"live"}))).toBe("live");
    expect(fixturePhase(q({verifying:true}))).toBe("verifying");
    expect(matchesFilter(q({verifying:true}),"upcoming",NOW,null)).toBe(false);
    expect(matchesFilter(q({verifying:true}),"verifying",NOW,null)).toBe(true);
    expect(matchesFilter(q({liquidity:"wide_spread"}),"tradeable",NOW,null)).toBe(false);
  });
  it("a fixture in verification never qualifies a quote for picks or stakes",()=>{
    const now=Date.parse("2026-11-03T07:59:00Z");
    const base=q({capturedAt:new Date(now).toISOString()});
    expect(verifiedPolymarketMarket(base,"m1",now)).toBe(true);
    expect(verifiedPolymarketMarket({...base,verifying:true},"m1",now)).toBe(false);
  });
  it("gross gap only with a calibrated probability and a tradeable price",()=>{
    expect(grossGap(.6,.5,"tradeable")).toBe(.1);
    expect(grossGap(null,.5,"tradeable")).toBeNull();
    expect(grossGap(.6,.5,"wide_spread")).toBeNull();
    expect(grossGap(.6,null,"tradeable")).toBeNull();
    expect(grossGap(1,.5,"tradeable")).toBeNull();
  });
  it("live games first, then by kickoff",()=>{
    const r=sortQuotes([q({matchId:"late",gameStartTime:"2026-11-04T00:00:00Z"}),
      q({matchId:"soon",gameStartTime:"2026-11-03T09:00:00Z"}),q({matchId:"live",fixtureStatus:"live",gameStartTime:"2026-11-03T07:00:00Z"})]);
    expect(r.map(x=>x.matchId)).toEqual(["live","soon","late"]);
  });
});
