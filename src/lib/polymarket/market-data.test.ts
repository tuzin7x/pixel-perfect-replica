import {describe,it,expect} from "vitest";
import {
  normalizedTeam,matchGammaEvent,executableBookSide,buildQuoteResult,
  linkFixturesToMarkets,matchGammaEventDetailed,quoteAgeMs,
  type GammaEvent,type LocalFixture,type CLOBBook,
} from "./market-data";
const NOW=Date.parse("2026-11-02T16:00:00.000Z");
const aToken="62724510943005574015541457988451629132565631942443944533334305291885089584823";
const bToken="54767785566023983265881248396901668895558331358489423288673554913491980334998";
const fixture:LocalFixture={
  id:"local-match",team1Name:"FURIA",team2Name:"NAVI",
  scheduledAt:"2026-11-03T09:30:00.000Z",format:"BO3",status:"upcoming",
};
const event:GammaEvent={
  id:"1301256",slug:"cs2-furia-navi-2026-11-03",
  title:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing Group A",
  active:true,closed:false,
  markets:[
    {
      id:"map1",question:"Counter-Strike: FURIA vs Natus Vincere - Map 1 Winner",
      groupItemTitle:"Map 1 Winner",closed:false,acceptingOrders:true,
      outcomes:'["FURIA","Natus Vincere"]',clobTokenIds:'["'+aToken+'","'+bToken+'"]',
      gameStartTime:"2026-11-03 09:30:00+00",
    },
    {
      id:"6578146",question:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing Group A",
      groupItemTitle:"Match Winner",closed:false,acceptingOrders:true,
      outcomes:'["FURIA","Natus Vincere"]',clobTokenIds:'["'+aToken+'","'+bToken+'"]',
      gameStartTime:"2026-11-03 09:30:00+00",
    },
  ],
};
const book1:CLOBBook={
  asset_id:aToken,timestamp:String(NOW),min_order_size:"5",
  // A real CLOB response can return asks in descending, NOT ascending, order.
  asks:[{price:"0.99",size:"20"},{price:"0.73",size:"100"},
    {price:"0.55",size:"25000"},{price:"0.52",size:"1"}],
  bids:[{price:"0.01",size:"100"},{price:"0.53",size:"20000"}],
};
const book2:CLOBBook={
  asset_id:bToken,timestamp:String(NOW),min_order_size:"5",
  asks:[{price:"0.55",size:"100"},{price:"0.46",size:"14000"}],
  bids:[{price:"0.44",size:"25000"}],
};
describe("Polymarket CS2 strict market matching",()=>{
  it("matches exact teams including known official aliases, only series market",()=>{
    expect(normalizedTeam("Natus Vincere")).toBe(normalizedTeam("NAVI"));
    const matched=matchGammaEvent([event],fixture,NOW);
    expect(matched?.marketId).toBe("6578146");
    expect(matched?.token1).toBe(aToken);
    expect(matched?.token2).toBe(bToken);
  });
  it("carries the SERIES market's official sports game id (never a map market's), only when it is a plain integer",()=>{
    const withIds:GammaEvent={...event,markets:[{...event.markets![0]!,gameId:"236653"},{...event.markets![1]!,gameId:"1762448"}]};
    const m=matchGammaEvent([withIds],fixture,NOW)!;
    expect(m.gameId).toBe("1762448");
    expect(buildQuoteResult(m,book1,book2,new Date(NOW).toISOString(),NOW).gameId).toBe("1762448");
    const numeric:GammaEvent={...event,markets:[event.markets![0]!,{...event.markets![1]!,gameId:1762448}]};
    expect(matchGammaEvent([numeric],fixture,NOW)!.gameId).toBe("1762448");
    for(const bad of ["abc","0","-5","1762448; drop",null,1.5]){
      const e:GammaEvent={...event,markets:[event.markets![0]!,{...event.markets![1]!,gameId:bad as never}]};
      expect(matchGammaEvent([e],fixture,NOW)!.gameId,String(bad)).toBeUndefined();
    }
    expect(buildQuoteResult(matchGammaEvent([event],fixture,NOW)!,book1,book2,new Date(NOW).toISOString(),NOW).gameId).toBeNull();
  });
  it("maps provider outcomes regardless of listing order",()=>{
    const reversed:GammaEvent={...event,markets:[{
      ...event.markets![1]!,
      outcomes:'["Natus Vincere","FURIA"]',
      clobTokenIds:'["'+bToken+'","'+aToken+'"]',
    }]};
    const m=matchGammaEvent([reversed],fixture,NOW);
    expect(m?.token1).toBe(aToken);
    expect(m?.token2).toBe(bToken);
  });
  it("refuses mixed-up teams, markets, dates, formats and suspended books",()=>{
    expect(matchGammaEvent([event],{...fixture,team1Name:"Falcons"},NOW)).toBeNull();
    expect(matchGammaEvent([event],{...fixture,format:"BO1"},NOW)).toBeNull();
    expect(matchGammaEvent([event],{...fixture,scheduledAt:"2026-11-04T09:30:00Z"},NOW)).toBeNull();
    expect(matchGammaEvent([event],{...fixture,status:"finished"},NOW)).toBeNull();
    expect(matchGammaEvent([event,event],fixture,NOW)).toBeNull();
    expect(matchGammaEvent([{...event,markets:[{...event.markets![1]!,acceptingOrders:false}]}],fixture,NOW)).toBeNull();
    expect(matchGammaEvent([{...event,markets:[event.markets![0]!]}],fixture,NOW)).toBeNull();
  });
  it("requires reliable series title and correct event market",()=>{
    expect(matchGammaEvent([{...event,title:"IEM Beijing 2026: Winner"}],fixture,NOW)).toBeNull();
    expect(matchGammaEvent([{...event,slug:"esports-other"}],fixture,NOW)).toBeNull();
    expect(matchGammaEvent([{...event,markets:[{...event.markets![1]!,outcomes:'["Yes","No"]'}]}],fixture,NOW)).toBeNull();
  });
});
describe("CLOB quote verification",()=>{
  it("takes lowest usable ask and best bid, not the first ask or a tiny quote",()=>{
    const q=executableBookSide(book1,aToken,NOW);
    expect(q?.side.ask).toBe(.55);
    expect(q?.side.bid).toBe(.53);
    expect(q?.spread).toBeCloseTo(.02);
    expect(q?.side.askSize).toBe(25000);
    expect(q?.side.decimalOdds).toBeCloseTo(1/.55,3);
  });
  it("produces a source-attributed market-linked quote for both teams",()=>{
    const match=matchGammaEvent([event],fixture,NOW)!;
    const q=buildQuoteResult(match,book1,book2,new Date(NOW).toISOString(),NOW);
    expect(q.matchId).toBe(fixture.id);
    expect(q.team1?.ask).toBe(.55);
    expect(q.team2?.ask).toBe(.46);
    expect(q.tradeable).toBe(true);
    expect(q.marketUrl).toBe("https://polymarket.com/event/cs2-furia-navi-2026-11-03");
    expect(q.simulationOnly).toBe(true);
  });
  it("rejects future-stamped, mismatched, crossed and insufficient-depth books",()=>{
    // An OLD last-change stamp is a quiet book, not a stale one (live CLOB:
    // books unchanged for 16+ minutes were wrongly hidden before).
    expect(executableBookSide({...book1,timestamp:String(NOW-15*60_000)},aToken,NOW)?.side.ask).toBe(.55);
    expect(executableBookSide({...book1,timestamp:String(NOW+10*60_000)},aToken,NOW)).toBeNull();
    expect(executableBookSide({...book1,asset_id:bToken},aToken,NOW)).toBeNull();
    expect(executableBookSide({...book1,asks:[{price:"0.53",size:"1"}]},aToken,NOW)).toBeNull();
    expect(executableBookSide({...book1,bids:[{price:".56",size:"100"}]},aToken,NOW)).toBeNull();
  });
  it("never invents an available side from a suspended orderbook",()=>{
    const match=matchGammaEvent([event],fixture,NOW)!;
    const q=buildQuoteResult(match,book1,null,new Date(NOW).toISOString(),NOW);
    expect(q.status).toBe("suspended");
    expect(q.tradeable).toBe(false);
    expect(q.team2).toBeNull();
  });
});

describe("Etapa 5 — linking, market types and liquidity states",()=>{
  it("refuses map, total and handicap markets even when titled like a series",()=>{
    const mapOnly:GammaEvent={...event,markets:[{...event.markets![1]!,sportsMarketType:"child_moneyline"}]};
    expect(matchGammaEvent([mapOnly],fixture,NOW)).toBeNull();
    expect(matchGammaEvent([{...event,markets:[{...event.markets![1]!,sportsMarketType:"moneyline"}]}],fixture,NOW)?.marketId).toBe("6578146");
  });
  it("one market claimed by two official fixtures (duplicate rows) links neither",()=>{
    const dup={...fixture,id:"duplicate-row"};
    const r=linkFixturesToMarkets([event],[fixture,dup],NOW);
    expect(r.links).toEqual([]);
    expect(r.ambiguousFixtureIds.sort()).toEqual(["duplicate-row","local-match"]);
  });
  it("two distinct markets for one fixture are ambiguous, not the first one",()=>{
    const other:GammaEvent={...event,id:"999",slug:"cs2-furia-navi-dup",markets:[{...event.markets![1]!,id:"other-market"}]};
    const r=matchGammaEventDetailed([event,other],fixture,NOW);
    expect(r.match).toBeNull();
    expect(r.reason).toBe("ambiguous");
  });
  it("opponent change: same team, different rival, never links",()=>{
    const r=matchGammaEventDetailed([event],{...fixture,team2Name:"Vitality"},NOW);
    expect(r).toEqual({match:null,reason:"no_market"});
  });
  it("cancelled or finished fixtures are not eligible for a live price",()=>{
    expect(matchGammaEventDetailed([event],{...fixture,status:"cancelled"},NOW).reason).toBe("ineligible_fixture");
    expect(matchGammaEventDetailed([event],{...fixture,status:"finished"},NOW).reason).toBe("ineligible_fixture");
  });
  it("carries tournament, format and verification flag into the quote",()=>{
    const m=matchGammaEvent([event],{...fixture,verifying:true},NOW)!;
    const q=buildQuoteResult(m,book1,book2,new Date(NOW).toISOString(),NOW);
    expect(q.tournament).toBe("IEM Beijing Group A");
    expect(q.format).toBe("BO3");
    expect(q.verifying).toBe(true);
    expect(q.feed).toBe("rest");
  });
  it("classifies no book, one-sided and wide-spread books without inventing odds",()=>{
    const m=matchGammaEvent([event],fixture,NOW)!;
    const at=new Date(NOW).toISOString();
    expect(buildQuoteResult(m,null,book2,at,NOW).liquidity).toBe("no_book");
    expect(buildQuoteResult(m,{...book1,asks:[]},book2,at,NOW).liquidity).toBe("one_sided");
    const wide=buildQuoteResult(m,{...book1,bids:[{price:"0.05",size:"100"}]},
      {...book2,bids:[{price:"0.05",size:"100"}]},at,NOW);
    expect(wide.liquidity).toBe("wide_spread");
    expect(wide.tradeable).toBe(false);
    expect(buildQuoteResult(m,book1,book2,at,NOW).liquidity).toBe("tradeable");
  });
  it("quote age uses observation time, re-confirmed only by a connected WS feed",()=>{
    const q={capturedAt:new Date(NOW-300_000).toISOString(),feed:"ws" as const};
    expect(quoteAgeMs(q,NOW,null)).toBe(300_000);
    expect(quoteAgeMs(q,NOW,NOW-2000)).toBe(2000);
    expect(quoteAgeMs({...q,feed:"rest"},NOW,NOW-2000)).toBe(300_000);
  });
});
