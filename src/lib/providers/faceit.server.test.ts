import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {faceitProbePathAllowed,researchFaceit,probeFaceitConnection,lookupFaceitPlayerCandidate,lookupFaceitPlayerBySteam} from "./faceit.server";
describe("FACEIT server research security",()=>{
  const old=process.env.FACEIT_API_KEY;
  beforeEach(()=>{process.env.FACEIT_API_KEY="unit-test-key";vi.restoreAllMocks();});
  afterEach(()=>{if(old===undefined)delete process.env.FACEIT_API_KEY;
    else process.env.FACEIT_API_KEY=old;vi.unstubAllGlobals();});
  it("never calls arbitrary hosts or exposes the server key in the URL",async()=>{
    const calls:string[]=[];
    vi.stubGlobal("fetch",vi.fn(async(url:string,options:RequestInit)=>{
      calls.push(url);
      expect(options.headers).toEqual({
        Authorization:"Bearer unit-test-key",Accept:"application/json",
      });
      return new Response(JSON.stringify(url.includes("/stats/")?
        {lifetime:{"Matches":"52"}}:{
          player_id:"abcdef12-3456-7890-abcd-123456789012",nickname:"test-sample",
          games:{cs2:{faceit_elo:2010}},
        }),{status:200});
    }));
    const r=await researchFaceit("player","test-sample");
    expect(r?.statistics).toEqual([{name:"Matches",value:"52"}]);
    expect(calls).toHaveLength(2);
    expect(calls.every(s=>s.startsWith("https://open.faceit.com/data/v4/"))).toBe(true);
    expect(calls.every(s=>!s.includes("unit-test-key"))).toBe(true);
  });
  it("rejects request names that could become URL/path injections",async()=>{
    await expect(researchFaceit("player","https://example.org/x")).rejects.toThrow(/inválido/);
  });
  it("returns no team if FACEIT search is ambiguous",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({items:[
      {team_id:"aaaabbbb-1111",nickname:"Furia"},
      {team_id:"cccdddee-2222",nickname:"Furia"},
    ]}),{status:200})));
    expect(await researchFaceit("team","Furia")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("proves the configured key with a real authenticated game endpoint",async()=>{
    vi.stubGlobal("fetch",vi.fn(async(url:string,options:RequestInit)=>{
      expect(url).toBe("https://open.faceit.com/data/v4/games/cs2");
      expect((options.headers as Record<string,string>).Authorization)
        .toBe("Bearer unit-test-key");
      return new Response(JSON.stringify({game_id:"cs2",name:"Counter-Strike 2"}),{status:200});
    }));
    expect((await probeFaceitConnection()).authenticated).toBe(true);
  });
  it("does not claim authentication when FACEIT rejects the key",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>
      new Response("Unauthorized",{status:401})));
    await expect(probeFaceitConnection()).rejects.toThrow(/recusou/);
  });

  it("discovers a real CS2 candidate with only one metadata request",async()=>{
    let calls=0;
    vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
      calls++;
      expect(url).toContain("/players?nickname=ZywOo&game=cs2");
      return new Response(JSON.stringify({
        player_id:"12345678-abcd-1234-5678-123456789abc",
        nickname:"ZywOo",country:"FR",
        games:{cs2:{game_player_id:"76561198000000000",faceit_elo:2500}},
      }),{status:200});
    }));
    const c=await lookupFaceitPlayerCandidate("ZywOo");
    expect(c?.hasCs2).toBe(true);
    expect(c?.country).toBe("FR");
    expect(c?.gamePlayerId).toBe("76561198000000000");
    expect(calls).toBe(1);
  });
  it("resolves a different FACEIT nickname by exact CS2 SteamID64",async()=>{
    vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
      expect(url).toBe("https://open.faceit.com/data/v4/players?game=cs2&game_player_id=76561198000000000");
      return new Response(JSON.stringify({
        player_id:"12345678-abcd-1234-5678-123456789abc",
        nickname:"donk666",country:"RU",
        games:{cs2:{game_player_id:"76561198000000000"}},
      }),{status:200});
    }));
    expect(await lookupFaceitPlayerBySteam("76561198000000000"))
      .toMatchObject({nickname:"donk666",gamePlayerId:"76561198000000000"});
  });
  it("rejects impersonating FACEIT responses with different SteamID64",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({
      player_id:"12345678-abcd-1234-5678-123456789abc",
      nickname:"donk666",country:"RU",
      games:{cs2:{game_player_id:"76561198000000001"}},
    }),{status:200})));
    expect(await lookupFaceitPlayerBySteam("76561198000000000")).toBeNull();
    expect(await lookupFaceitPlayerBySteam("invalid-steam")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("never treats a FACEIT profile without CS2 as a verified CS2 candidate",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({
      player_id:"12345678-abcd-1234-5678-123456789abc",
      nickname:"ZywOo",country:"FR",games:{csgo:{}},
    }),{status:200})));
    expect((await lookupFaceitPlayerCandidate("ZywOo"))?.hasCs2).toBe(false);
  });

});

describe("faceitProbePathAllowed (admin research probe)",()=>{
  it("accepts only the fixed read-only path shapes",()=>{
    for(const ok of ["/organizers?name=ESEA","/matches/1-0a1b2c3d-aaaa-bbbb-cccc-000000000000",
      "/championships/0a1b2c3d-aaaa-bbbb-cccc-000000000000/matches?type=upcoming&offset=0&limit=20",
      "/players/0a1b2c3d-aaaa-bbbb-cccc-000000000000/history?game=cs2&offset=0&limit=5",
      "/organizers/0a1b2c3d-aaaa-bbbb-cccc-000000000000/championships?offset=0&limit=50"])
      expect(faceitProbePathAllowed(ok)).toBe(true);
    for(const bad of ["","/players?nickname=x","https://evil.example/x","/matches/../players","/matches/abc?x=1",
      "/championships/0a1b2c3d-aaaa/matches?type=upcoming&offset=0&limit=20&x=1","/organizers?name=ESEA&offset=1","/users/me"])
      expect(faceitProbePathAllowed(bad)).toBe(false);
  });
});

