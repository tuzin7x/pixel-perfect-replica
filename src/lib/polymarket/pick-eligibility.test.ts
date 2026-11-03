import {describe,it,expect} from "vitest";
import {verifiedPolymarketMarket} from "./pick-eligibility";
import type {QuoteResult} from "./market-data";

const now=Date.parse("2026-11-02T16:00:00Z");
const a="62724510943005574015541457988451629132565631942443944533334305291885089584823";
const b="54767785566023983265881248396901668895558331358489423288673554913491980334998";
const valid:QuoteResult={
  matchId:"game-a",fixtureStatus:"upcoming",eventId:"123",
  marketId:"456",marketUrl:"https://polymarket.com/event/cs2-furia-navi-2026",
  team1Label:"FURIA",team2Label:"NAVI",marketTitle:"CS2 winner",
  gameStartTime:"2026-11-03T19:00:00Z",
  capturedAt:new Date(now).toISOString(),token1:a,token2:b,
  source:"Polymarket CLOB",status:"open",
  team1:{ask:.55,bid:.53,askSize:500,decimalOdds:1.8182},
  team2:{ask:.46,bid:.44,askSize:500,decimalOdds:2.1739},
  bookUpdatedAt:null,feed:"rest",liquidity:"tradeable",tournament:null,format:null,verifying:false,
  spread1:.02,spread2:.02,tradeable:true,simulationOnly:true,
};

describe("Polymarket-only publication gate",()=>{
  it("accepts only an exact fresh two-sided CS2 series quote",()=>{
    expect(verifiedPolymarketMarket(valid,"game-a",now)).toBe(true);
    expect(verifiedPolymarketMarket(null,"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket(valid,"game-b",now)).toBe(false);
  });
  it("rejects suspended, stale, one-sided, fake or thin markets",()=>{
    expect(verifiedPolymarketMarket({...valid,tradeable:false},"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket({...valid,status:"suspended"},"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket({...valid,team1:null},"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket({...valid,capturedAt:new Date(now-3600_000).toISOString()},"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket({...valid,marketUrl:"https://polymarket.com/event/other"},"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket({...valid,team1:{...valid.team1!,askSize:0}},"game-a",now)).toBe(false);
  });
  it("rejects after kickoff and never treats a live market as pregame",()=>{
    expect(verifiedPolymarketMarket(valid,"game-a",Date.parse(valid.gameStartTime))).toBe(false);
    expect(verifiedPolymarketMarket({...valid,fixtureStatus:"live"},"game-a",now)).toBe(false);
    expect(verifiedPolymarketMarket({...valid,fixtureStatus:"live"},"game-a",now,"live")).toBe(true);
  });
});
