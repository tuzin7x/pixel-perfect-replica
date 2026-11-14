import {describe,it,expect,vi,beforeEach,afterEach} from "vitest";

const A="62724510943005574015541457988451629132565631942443944533334305291885089584823";
const B="54767785566023983265881248396901668895558331358489423288673554913491980334998";
const now=Date.now();
const kickoff=new Date(now+3*3600_000);
const pgTime=kickoff.toISOString().replace("T"," ").replace(/\.\d+Z$/,"+00");
const event=(id:string,over:Record<string,unknown>={})=>({
  id,slug:"cs2-furia-navi-"+id,title:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing",
  active:true,closed:false,markets:[
    {id:"map-"+id,groupItemTitle:"Map 1 Winner",sportsMarketType:"child_moneyline",question:"x",outcomes:"[]"},
    {id:"mw-"+id,groupItemTitle:"Match Winner",sportsMarketType:"moneyline",
      question:"Counter-Strike: FURIA vs Natus Vincere (BO3) - IEM Beijing",
      outcomes:'["FURIA","Natus Vincere"]',clobTokenIds:'["'+A+'","'+B+'"]',
      acceptingOrders:true,closed:false,gameStartTime:pgTime},
  ],...over,
});
const filler=(i:number)=>({id:"old"+i,slug:"cs2-old-"+i,title:"Counter-Strike: X"+i+" vs Y"+i+" (BO1) - Old",
  markets:[{id:"o"+i,groupItemTitle:"Match Winner",gameStartTime:"2025-01-01 00:00:00+00",
    outcomes:'["X'+i+'","Y'+i+'"]',clobTokenIds:"[]",acceptingOrders:true}]});
const book=(asset:string,ask:string,bid:string)=>({asset_id:asset,timestamp:String(now-3600_000),
  min_order_size:"5",asks:[{price:ask,size:"500"}],bids:[{price:bid,size:"500"}]});
const fixture={id:"11111111-1111-1111-1111-111111111111",team1Name:"FURIA",team2Name:"NAVI",
  scheduledAt:kickoff.toISOString(),format:"BO3",status:"upcoming"};

/** team_aliases read (service role), switchable per test. */
const aliasReply:{value:{data:unknown;error:unknown}}={value:{data:[],error:null}};
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:()=>({select:()=>({eq:()=>({
  limit:async()=>aliasReply.value})})})}}));

let fetchMock:ReturnType<typeof vi.fn>;
beforeEach(()=>{vi.resetModules();fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);aliasReply.value={data:[],error:null};});
afterEach(()=>{vi.unstubAllGlobals();});
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});

describe("Polymarket server fetch (Gamma pagination + CLOB /books)",()=>{
  it("paginates Gamma past the first 100 stale-open events and finds the series market",async()=>{
    const page1=Array.from({length:100},(_,i)=>filler(i));
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api")&&url.includes("offset=0"))return json(page1);
      if(url.includes("gamma-api")&&url.includes("offset=100"))return json([event("1")]);
      if(url.endsWith("/books"))return json([book(A,"0.55","0.53"),book(B,"0.46","0.44")]);
      return json([],404);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    const r=await getPolymarketQuotesForFixtures([fixture],{withUnlinked:true});
    const q=r.quotes[fixture.id]!;
    expect(q.marketId).toBe("mw-1");
    expect(q.tradeable).toBe(true);
    // Quiet book (last change 1h ago) is current: observed now.
    expect(Date.now()-Date.parse(q.capturedAt)).toBeLessThan(5000);
    expect(r.diagnostics?.gammaEvents).toBe(101);
    expect(r.diagnostics?.staleOpenEvents).toBe(100);
    expect(r.diagnostics?.ignoredMarketKinds.map).toBe(1);
    expect(fetchMock.mock.calls.filter(c=>String(c[0]).endsWith("/books"))).toHaveLength(1);
  });
  it("token without an order book becomes no_book, never a price",async()=>{
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([event("1")]);
      if(url.endsWith("/books"))return json([book(A,"0.55","0.53")]);
      return json([],404);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    const q=(await getPolymarketQuotesForFixtures([fixture])).quotes[fixture.id]!;
    expect(q.liquidity).toBe("no_book");
    expect(q.team2).toBeNull();
    expect(q.tradeable).toBe(false);
  });
  it("CLOB outage: link is kept, prices are unknown and the read is marked FAILED, not absent (audit Z1)",async()=>{
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([event("1")]);
      return json({error:"down"},503);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    const r=await getPolymarketQuotesForFixtures([fixture]);
    const q=r.quotes[fixture.id]!;
    expect(q.team1).toBeNull();
    expect(q.tradeable).toBe(false);
    expect(q.readFailed).toBe(true);
    expect(r.acquisition[fixture.id]).toBe("read_failed");
    expect(r.bookReads).toEqual({retries:1,failedChunks:1});
  });
  for(const [label,reply] of [
    ["429",()=>json({},429)],
    ["timeout",()=>{throw new DOMException("The operation was aborted due to timeout","TimeoutError");}],
    ["invalid payload",()=>json({not:"a list"})],
  ] as const){
    it(`CLOB ${label}: acquisition is a failure, never no_book (audit Z1)`,async()=>{
      fetchMock.mockImplementation(async(url:string)=>{
        if(url.includes("gamma-api"))return json([event("1")]);
        return (reply as any)();
      });
      const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
      const r=await getPolymarketQuotesForFixtures([fixture]);
      expect(["read_failed","invalid_payload"]).toContain(r.acquisition[fixture.id]);
      expect(r.acquisition[fixture.id]).toBe(label==="invalid payload"?"invalid_payload":"read_failed");
      expect(r.quotes[fixture.id]?.liquidity==="no_book"&&!r.quotes[fixture.id]?.readFailed).toBe(false);
    });
  }
  // Performance mission (2026-11-14): a malformed ELEMENT used to be dropped, so its token read as "absent
  // from a successful reply" = no_book (cached) = terminal abstention at T-1h.
  for(const [label,books] of [
    ["element without a token id",()=>[book(A,"0.55","0.53"),{timestamp:"1",asks:[],bids:[]}]],
    ["numeric token id",()=>[book(A,"0.55","0.53"),{...book(B,"0.47","0.45"),asset_id:Number(B.slice(0,15))}]],
    ["levels that are not lists",()=>[book(A,"0.55","0.53"),{...book(B,"0.47","0.45"),asks:"0.47"}]],
    ["a non-object element",()=>[book(A,"0.55","0.53"),"oops"]],
  ] as const){
    it(`CLOB reply with a malformed element (${label}): payload failure, retried, never no_book or a crash`,async()=>{
      fetchMock.mockImplementation(async(url:string)=>{
        if(url.includes("gamma-api"))return json([event("1")]);
        if(url.endsWith("/books"))return json((books as any)());
        return json([],404);
      });
      const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
      const r=await getPolymarketQuotesForFixtures([fixture]);
      expect(r.acquisition[fixture.id]).toBe("invalid_payload");
      expect(r.quotes[fixture.id]?.readFailed).toBe(true);
      expect(r.bookReads?.retries).toBe(1);                                  // a fast bad payload is retried once
      // not cached: a good reply on the next call is used at once
      fetchMock.mockImplementation(async(url:string)=>{
        if(url.includes("gamma-api"))return json([event("1")]);
        if(url.endsWith("/books"))return json([book(A,"0.55","0.53"),book(B,"0.47","0.45")]);
        return json([],404);
      });
      const again=await getPolymarketQuotesForFixtures([fixture]);
      expect(again.acquisition[fixture.id]).toBe("ok");
    });
  }
  it("a well-formed reply that simply lacks a token is still a real absence (no_book)",async()=>{
    const {wellFormedBook}=await import("./market-data.server");
    expect(wellFormedBook(book(A,"0.55","0.53"))).toBe(true);
    expect(wellFormedBook({asset_id:A})).toBe(true);                         // empty sides may be omitted
    for(const bad of [null,[],"x",{asset_id:"abc"},{asset_id:A,bids:{}}])expect(wellFormedBook(bad)).toBe(false);
  });
  it("a failed read is NOT cached as an absence: the next call reads the network again and recovers (audit Z1)",async()=>{
    let down=true;
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([event("1")]);
      if(url.endsWith("/books"))return down?json({},503):json([book(A,"0.55","0.53"),book(B,"0.46","0.44")]);
      return json([],404);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    expect((await getPolymarketQuotesForFixtures([fixture])).acquisition[fixture.id]).toBe("read_failed");
    down=false;
    const r=await getPolymarketQuotesForFixtures([fixture]);
    expect(r.acquisition[fixture.id]).toBe("ok");
    expect(r.quotes[fixture.id]!.tradeable).toBe(true);
  });
  it("one transient failure is retried once inside the call and then succeeds (audit Z1)",async()=>{
    let calls=0;
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([event("1")]);
      if(url.endsWith("/books"))return ++calls===1?json({},503):json([book(A,"0.55","0.53"),book(B,"0.46","0.44")]);
      return json([],404);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    const r=await getPolymarketQuotesForFixtures([fixture]);
    expect(r.acquisition[fixture.id]).toBe("ok");
    expect(r.bookReads).toEqual({retries:1,failedChunks:0});
  });
  it("a successful read with no linked market is a real absence (market_absent), with a valid book it is ok",async()=>{
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([event("1")]);
      if(url.endsWith("/books"))return json([book(A,"0.55","0.53"),book(B,"0.46","0.44")]);
      return json([],404);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    const other={...fixture,id:"22222222-2222-2222-2222-222222222222",team2Name:"Vitality"};
    const r=await getPolymarketQuotesForFixtures([fixture,other]);
    expect(r.acquisition).toEqual({[fixture.id]:"ok",[other.id]:"market_absent"});
  });
  it("a timeout or a 429 is NOT retried (one /books call); a fast 503 still is (review of audit Z1)",async()=>{
    for(const [reply,calls,retries] of [
      [()=>{throw new DOMException("The operation was aborted due to timeout","TimeoutError");},1,0],
      [()=>json({},429),1,0],
      [()=>json({},503),2,1],
    ] as const){
      vi.resetModules();
      fetchMock.mockReset();
      fetchMock.mockImplementation(async(url:string)=>{
        if(url.includes("gamma-api"))return json([event("1")]);
        return (reply as any)();
      });
      const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
      const r=await getPolymarketQuotesForFixtures([fixture]);
      expect(r.acquisition[fixture.id]).toBe("read_failed");
      expect(fetchMock.mock.calls.filter(c=>String(c[0]).endsWith("/books"))).toHaveLength(calls);
      expect(r.bookReads).toEqual({retries,failedChunks:1});
    }
  });
  it("a bad /books payload is retried only when it came back fast (review 2026-11-14)",async()=>{
    const realNow=Date.now.bind(Date);
    for(const [delayMs,calls,retries] of [[5000,1,0],[0,2,1]] as const){
      vi.resetModules();
      fetchMock.mockReset();
      let offset=0;
      const clock=vi.spyOn(Date,"now").mockImplementation(()=>realNow()+offset);
      fetchMock.mockImplementation(async(url:string)=>{
        if(url.includes("gamma-api"))return json([event("1")]);
        offset+=delayMs; // the CLOB answers 200 with an object body after `delayMs`
        return json({error:"x"});
      });
      try{
        const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
        const r=await getPolymarketQuotesForFixtures([fixture]);
        expect(r.acquisition[fixture.id]).toBe("invalid_payload");
        expect(fetchMock.mock.calls.filter(c=>String(c[0]).endsWith("/books"))).toHaveLength(calls);
        expect(r.bookReads).toEqual({retries,failedChunks:1});
      }finally{clock.mockRestore();}
    }
  });
  it("alias table unreadable: an unlinked fixture is read_failed (never market_absent) and the failure is not cached (review of audit Z1)",async()=>{
    const rounds=event("7",{title:"Counter-Strike: FURIA vs RoundsGG (BO3) - IEM Beijing",markets:[
      {id:"mw-7",groupItemTitle:"Match Winner",sportsMarketType:"moneyline",
        question:"Counter-Strike: FURIA vs RoundsGG (BO3) - IEM Beijing",
        outcomes:'["FURIA","RoundsGG"]',clobTokenIds:'["'+A+'","'+B+'"]',
        acceptingOrders:true,closed:false,gameStartTime:pgTime}]});
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([rounds]);
      if(url.endsWith("/books"))return json([book(A,"0.55","0.53"),book(B,"0.46","0.44")]);
      return json([],404);
    });
    const f={...fixture,team2Name:"ROUNDS"};
    aliasReply.value={data:null,error:{code:"57014",message:"canceling statement due to statement timeout"}};
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    expect((await getPolymarketQuotesForFixtures([f])).acquisition[f.id]).toBe("read_failed");
    aliasReply.value={data:[{alias:"RoundsGG",team:{name:"ROUNDS"}}],error:null};
    const r=await getPolymarketQuotesForFixtures([f]);
    expect(r.acquisition[f.id]).toBe("ok");
    expect(r.quotes[f.id]!.tradeable).toBe(true);
  });
  it("Gamma outage or rate limit surfaces an error instead of empty odds",async()=>{
    fetchMock.mockResolvedValue(json({},429));
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    await expect(getPolymarketQuotesForFixtures([fixture])).rejects.toThrow(/limite/);
  });
  it("unlinked Gamma series markets are listed separately, not forced onto a fixture",async()=>{
    fetchMock.mockImplementation(async(url:string)=>{
      if(url.includes("gamma-api"))return json([event("1")]);
      if(url.endsWith("/books"))return json([]);
      return json([],404);
    });
    const {getPolymarketQuotesForFixtures}=await import("./market-data.server");
    const r=await getPolymarketQuotesForFixtures([{...fixture,team2Name:"Vitality"}],{withUnlinked:true});
    expect(r.quotes).toEqual({});
    expect(r.unlinked.map(g=>g.marketId)).toEqual(["mw-1"]);
    expect(r.diagnostics?.noMarket).toBe(1);
  });
});
