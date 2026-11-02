import {describe,it,expect} from "vitest";
import {
  normalizedTeam,matchGammaEvent,executableBookSide,buildQuoteResult,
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
  it("rejects stale, mismatched, crossed and insufficient-depth books",()=>{
    expect(executableBookSide({...book1,timestamp:String(NOW-15*60_000)},aToken,NOW)).toBeNull();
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
