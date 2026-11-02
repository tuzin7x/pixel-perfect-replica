import {describe,expect,it} from "vitest";
import {validateAwpySides} from "./awpy-attribution";
const players=Array.from({length:10},(_,i)=>({
  name:"P"+i,steamId:"765611980000000"+String(i).padStart(2,"0"),
  kills:10,deaths:10,assists:3,adr:60+i,kast:70+i,
}));
const ids=players.map(x=>x.steamId);
describe("Awpy admin player-to-team review",()=>{
  it("requires independent non-overlapping steamIDs in a real report",()=>{
    const v=validateAwpySides(players,ids.slice(0,5),ids.slice(5));
    expect(v.adr1).toBe(62);
    expect(v.adr2).toBe(67);
    expect(v.team1SteamIds).toHaveLength(5);
  });
  it("refuses a player appearing in both team sides",()=>{
    expect(()=>validateAwpySides(players,ids.slice(0,5),ids.slice(4,9))).toThrow(/duplicados/);
  });
  it("refuses unknown players and claims without three side members",()=>{
    expect(()=>validateAwpySides(players,ids.slice(0,2),ids.slice(5))).toThrow();
    expect(()=>validateAwpySides(players,ids.slice(0,5),
      ["76561198099999999",...ids.slice(6)])).toThrow(/não aparece/);
  });
});
