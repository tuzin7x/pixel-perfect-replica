import {describe,expect,it} from "vitest";
import {
  applyMarketFrame,parseMarketFrames,realtimeQuoteFromBooks,
} from "./ws-market";
import {buildQuoteResult,type CLOBBook,type MarketMatch} from "./market-data";
const NOW=Date.parse("2026-11-02T17:30:00Z");
const A="62724510943005574015541457988451629132565631942443944533334305291885089584823";
const B="54767785566023983265881248396901668895558331358489423288673554913491980334998";
const allowed=new Set([A,B]);
const meta:MarketMatch={
  fixtureId:"match-1",fixtureStatus:"live",
  eventId:"1301256",marketId:"6578146",
  slug:"cs2-furia-navi-2026-11-03",
  title:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing",
  gameStartTime:"2026-11-03T09:30:00Z",
  token1:A,token2:B,outcome1:"FURIA",outcome2:"Natus Vincere",
};
const book=(asset_id:string,ask:number,bid:number):CLOBBook=>({
  asset_id,timestamp:String(NOW),min_order_size:"5",
  asks:[{price:String(ask),size:"2000"}],
  bids:[{price:String(bid),size:"1800"}],
});
describe("live Polymarket WebSocket frames",()=>{
  it("decodes array/object frames but ignores heartbeat and malformed payload",()=>{
    expect(parseMarketFrames("PING")).toEqual([]);
    expect(parseMarketFrames("PONG")).toEqual([]);
    expect(parseMarketFrames('{"event_type":"book"}')).toHaveLength(1);
    expect(parseMarketFrames('[{"event_type":"book"},{"event_type":"price_change"}]')).toHaveLength(2);
    expect(parseMarketFrames("not json")).toEqual([]);
  });
  it("initial book updates must come from known tokens and valid timestamp",()=>{
    const books=new Map<string,CLOBBook>();
    expect(applyMarketFrame(books,{event_type:"book",
      ...book(A,.55,.52)},allowed,NOW)).toEqual([A]);
    expect(applyMarketFrame(books,{event_type:"book",
      ...book(B,.46,.44)},allowed,NOW)).toEqual([B]);
    expect(books.size).toBe(2);
    const unknown="1234567890123456789012345678901234567890";
    expect(applyMarketFrame(books,{event_type:"book",
      ...book(unknown,.4,.3)},allowed,NOW)).toEqual([]);
    // Future modification stamps are corrupt and refused.
    expect(applyMarketFrame(books,{event_type:"book",
      ...book(A,.1,.08),timestamp:String(NOW+10*60_000)},allowed,NOW)).toEqual([]);
  });
  it("accepts a quiet book whose last change is old (real CLOB snapshot)",()=>{
    // Observed live: 22 of 134 snapshot frames carried a last-change stamp
    // older than 10 minutes. They are the current book, not stale data.
    const books=new Map<string,CLOBBook>();
    expect(applyMarketFrame(books,{event_type:"book",
      ...book(A,.55,.52),timestamp:String(NOW-25*60_000)},allowed,NOW)).toEqual([A]);
    expect(applyMarketFrame(books,{event_type:"book",
      ...book(B,.46,.44),timestamp:String(NOW-3*3600_000)},allowed,NOW)).toEqual([B]);
    const q=buildQuoteResult(meta,books.get(A)!,books.get(B)!,new Date(NOW).toISOString(),NOW,"ws");
    expect(q.tradeable).toBe(true);
    expect(q.feed).toBe("ws");
    expect(q.capturedAt).toBe(new Date(NOW).toISOString());
    expect(q.bookUpdatedAt).toBe(new Date(NOW-25*60_000).toISOString());
  });
  it("price_change replaces ASK levels and can update quote without REST polling",()=>{
    const books=new Map<string,CLOBBook>([[A,book(A,.55,.52)],[B,book(B,.46,.44)]]);
    const current=buildQuoteResult(meta,books.get(A)!,books.get(B)!,
      new Date(NOW-1000).toISOString(),NOW);
    expect(current.tradeable).toBe(true);
    const assets=applyMarketFrame(books,{
      event_type:"price_change",
      price_changes:[
        {asset_id:A,side:"SELL",price:"0.51",size:"1500"},
        {asset_id:A,side:"BUY",price:"0.52",size:"0"},
        {asset_id:A,side:"BUY",price:"0.50",size:"500"},
        {asset_id:B,side:"SELL",price:"0.43",size:"1600"},
        {asset_id:B,side:"BUY",price:"0.44",size:"0"},
        {asset_id:B,side:"BUY",price:"0.42",size:"1500"},
      ],
    },allowed,NOW+500);
    expect(assets.sort()).toEqual([A,B].sort());
    const updated=realtimeQuoteFromBooks(current,books,NOW+500);
    expect(updated?.team1?.ask).toBe(.51);
    expect(updated?.team2?.ask).toBe(.43);
    expect(updated?.team1?.decimalOdds).toBeCloseTo(1/.51,3);
    expect(updated?.capturedAt).toBe(new Date(NOW+500).toISOString());
    // The official sports game id of the link survives every WS rebuild of the quote (live state panel).
    expect(realtimeQuoteFromBooks({...current,gameId:"1762448"},books,NOW+500)?.gameId).toBe("1762448");
    expect(updated?.marketUrl).toBe(current.marketUrl);
  });
  it("deleting a price level with size=0 removes the old ASK",()=>{
    const books=new Map<string,CLOBBook>([[A,book(A,.55,.52)]]);
    expect(applyMarketFrame(books,{
      event_type:"price_change",
      price_changes:[{asset_id:A,side:"SELL",price:".55",size:"0"}],
    },allowed,NOW)).toEqual([A]);
    expect(books.get(A)?.asks).toEqual([]);
  });
  it("cannot create a book from a partial delta or derive ASK from last trade",()=>{
    const books=new Map<string,CLOBBook>();
    expect(applyMarketFrame(books,{
      event_type:"price_change",
      price_changes:[{asset_id:A,side:"SELL",price:".59",size:"1000"}],
    },allowed,NOW)).toEqual([]);
    expect(applyMarketFrame(books,{
      event_type:"last_trade_price",asset_id:A,price:".50",size:"1000",
    },allowed,NOW)).toEqual([]);
    expect(books.size).toBe(0);
    const old=buildQuoteResult(meta,book(A,.55,.53),book(B,.46,.44),
      new Date(NOW).toISOString(),NOW);
    expect(realtimeQuoteFromBooks(old,books,NOW+500)).toBeNull();
  });
  it("respects market liquidity after a delta",()=>{
    const books=new Map<string,CLOBBook>([[A,book(A,.55,.52)],[B,book(B,.46,.44)]]);
    const old=buildQuoteResult(meta,books.get(A)!,books.get(B)!,
      new Date(NOW).toISOString(),NOW);
    applyMarketFrame(books,{event_type:"price_change",price_changes:[
      {asset_id:A,side:"SELL",price:".55",size:"0"},
    ]},allowed,NOW+1000);
    const fresh=realtimeQuoteFromBooks(old,books,NOW+1000);
    expect(fresh?.tradeable).toBe(false);
    expect(fresh?.team1).toBeNull();
  });
});
