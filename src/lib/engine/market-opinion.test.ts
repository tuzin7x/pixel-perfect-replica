import {describe,it,expect} from "vitest";
import {marketOpinion} from "./market-opinion";
import type {QuoteResult} from "@/lib/polymarket/market-data";
import type {TransparentAssessment} from "./transparent-assessment";

const now=Date.parse("2026-11-02T19:00:00Z");
const odds:QuoteResult={
  matchId:"series1",fixtureStatus:"upcoming",eventId:"event1",marketId:"clob1",
  marketUrl:"https://polymarket.com/event/cs2-sinqu-prestige",
  team1Label:"SINQU",team2Label:"Prestige",marketTitle:"Match Winner",
  gameStartTime:"2026-11-03T15:00:00Z",
  capturedAt:new Date(now-1500).toISOString(),
  token1:"1",token2:"2",source:"Polymarket CLOB",status:"open",
  team1:{ask:1/4.35,bid:.21,askSize:50,decimalOdds:4.35},
  team2:{ask:1/1.23,bid:.80,askSize:50,decimalOdds:1.23},
  bookUpdatedAt:null,feed:"rest",liquidity:"tradeable",tournament:null,format:null,verifying:false,
  spread1:.02,spread2:.02,tradeable:true,simulationOnly:true,
};
const historical:TransparentAssessment={
  probability1:.51,probability2:.49,kind:"recorded_model",evidenceCount:3,
  confidence:"moderada",summary:"",botViews:[],
};
describe("live and pregame market disagreement",()=>{
  it("shows a 22/78 market, not fake 50/50 consensus when historical Elo says 51/49",()=>{
    const r=marketOpinion(odds,"series1","upcoming",historical,now)!;
    expect(r.implied1).toBeCloseTo(.2205,2);
    expect(r.implied2).toBeCloseTo(.7795,2);
    expect(r.historical1).toBe(.51);
    expect(r.gapPercentagePoints).toBeGreaterThan(25);
    expect(r.headline).toContain("Mercado indica favoritismo");
    expect(r.bots).toHaveLength(1);
    expect(r.bots[0]?.mode).toBe("ai");
    expect(r.bots[0]?.pick).toBeNull();
  });
  it("uses live CLOB odds as context and preserves historical baseline",()=>{
    const live={...odds,fixtureStatus:"live" as const};
    const r=marketOpinion(live,"series1","live",historical,now)!;
    expect(r.status).toBe("live");
    expect(r.historical1).toBe(.51);
    expect(r.reason).toContain("DURANTE");
  });
  it("rejects suspended, mismatched and stale quote",()=>{
    expect(marketOpinion({...odds,tradeable:false},"series1","upcoming",historical,now)).toBeNull();
    expect(marketOpinion(odds,"unrelated","upcoming",historical,now)).toBeNull();
    expect(marketOpinion({...odds,status:"suspended"},"series1","upcoming",historical,now)).toBeNull();
    expect(marketOpinion({...odds,capturedAt:new Date(now-300_000).toISOString()},
      "series1","upcoming",historical,now)).toBeNull();
    expect(marketOpinion(odds,"series1","live",historical,now)).toBeNull();
  });
  it("does not call an old, unvalidated Elo divergence a bot-market conflict",()=>{
    const legacy={...historical,probability1:.72,probability2:.28,
      botViews:[{mode:"ai" as const,label:"7x Intelligence AI",side:"team1" as const,evidence:["Elo"]}]};
    const r=marketOpinion(odds,"series1","upcoming",legacy,now)!;
    expect(r.bots[0]?.pick).toBeNull();
    expect(r.relationship).toBe("unknown");
    expect(r.historical1).toBe(.72);
  });
  it("does not fabricate a live winner if there is no independent evidence",()=>{
    const r=marketOpinion(odds,"series1","upcoming",undefined,now)!;
    expect(r.historical1).toBeNull();
    expect(r.bots.every(x=>x.pick===null)).toBe(true);
  });
  it("flags real model-market conflict rather than following favorite odds",()=>{
    const model={...historical,probability1:.72,probability2:.28,
      validatedModel:true,evidenceGrade:{level:2 as const,label:"Média evidência" as const,reasons:[]},
      botViews:[{mode:"ai" as const,label:"7x Intelligence AI",side:"team1" as const,basis:"model" as const,evidence:["pré-jogo"]}]};
    const r=marketOpinion(odds,"series1","upcoming",model,now)!;
    expect(r.relationship).toBe("conflict");
    expect(r.bots).toHaveLength(1);
    expect(r.bots[0]?.pick).toBe("team1");
  });
});
