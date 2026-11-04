import {afterEach,describe,expect,it,vi} from "vitest";
import {parseOfficialPandaPlayer,searchOfficialPandaPlayers,
  getOfficialPandaPlayer} from "./pandascore-player-lookup.server";

afterEach(()=>vi.unstubAllGlobals());

describe("official PandaScore CS player search (separate from FACEIT identity)",()=>{
  it("parses canonical nickname, legal name, country and provider ID",()=>{
    expect(parseOfficialPandaPlayer({
      id:123,name:"donk",first_name:"Danil",last_name:"Kryshkovets",
      nationality:"RU",current_team:{id:333,name:"Spirit"},
    })).toEqual({
      externalId:"123",nickname:"donk",realName:"Danil Kryshkovets",
      country:"RU",teamName:"Spirit",
      sourceUrl:"https://api.pandascore.co/players/123",
    });
  });
  it("rejects missing provider identity and does not fabricate profile data",()=>{
    expect(parseOfficialPandaPlayer({id:"fake",name:"donk"})).toBeNull();
    expect(parseOfficialPandaPlayer({id:1,name:"x"})?.realName).toBeNull();
    expect(parseOfficialPandaPlayer({id:1})).toBeNull();
  });
  it("queries the documented /csgo/players search[name] server-side",async()=>{
    const previousKey=process.env.PANDASCORE_API_KEY;
    const previousLicense=process.env.PANDASCORE_BETTING_LICENSE_APPROVED;
    process.env.PANDASCORE_API_KEY="unit-test-private-key";
    process.env.PANDASCORE_BETTING_LICENSE_APPROVED="true";
    try{
      const player={
        id:123,name:"donk",first_name:"Danil",last_name:"Kryshkovets",
        nationality:"RU",current_team:{name:"Spirit"},
      };
      const fetchMock=vi.fn(async(url:URL|string,opts:RequestInit)=>({
        ok:true,status:200,
        json:async()=>String(url).includes("/players/123")?player:[player],
      }));
      vi.stubGlobal("fetch",fetchMock);
      const result=await searchOfficialPandaPlayers("donk");
      const url=new URL(String(fetchMock.mock.calls[0]![0]));
      expect(url.origin).toBe("https://api.pandascore.co");
      expect(url.pathname).toBe("/csgo/players");
      expect(url.searchParams.get("search[name]")).toBe("donk");
      expect(result[0]?.nickname).toBe("donk");
      expect(fetchMock.mock.calls[0]![1].headers).toMatchObject({
        Authorization:"Bearer unit-test-private-key",
      });
      // A manual import re-fetches the exact selected record.
      await expect(getOfficialPandaPlayer("123")).resolves.toMatchObject({
        externalId:"123",nickname:"donk",
      });
      await expect(getOfficialPandaPlayer("../123")).rejects.toThrow();
    } finally {
      if(previousKey===undefined)delete process.env.PANDASCORE_API_KEY;
      else process.env.PANDASCORE_API_KEY=previousKey;
      if(previousLicense===undefined)delete process.env.PANDASCORE_BETTING_LICENSE_APPROVED;
      else process.env.PANDASCORE_BETTING_LICENSE_APPROVED=previousLicense;
    }
  });
  it("rejects mistaken ID substitution from the upstream API",async()=>{
    const previousKey=process.env.PANDASCORE_API_KEY;
    const previousLicense=process.env.PANDASCORE_BETTING_LICENSE_APPROVED;
    process.env.PANDASCORE_API_KEY="unit-test";
    process.env.PANDASCORE_BETTING_LICENSE_APPROVED="true";
    vi.stubGlobal("fetch",vi.fn(async()=>
      ({ok:true,status:200,json:async()=>({id:2,name:"someone-else"})})));
    try{
      await expect(getOfficialPandaPlayer("1")).rejects.toThrow(/não confirmou/);
    }finally{
      if(previousKey===undefined)delete process.env.PANDASCORE_API_KEY;
      else process.env.PANDASCORE_API_KEY=previousKey;
      if(previousLicense===undefined)delete process.env.PANDASCORE_BETTING_LICENSE_APPROVED;
      else process.env.PANDASCORE_BETTING_LICENSE_APPROVED=previousLicense;
    }
  });
});
