import {describe,expect,it} from "vitest";
import {verifiedRosterPairAt} from "./verified-roster-evidence";
const at=Date.parse("2026-11-04T19:00:00Z");
const roster=(team_id:string,observed_at:string,player_ids:unknown)=>({team_id,observed_at,player_ids});
const before=new Date(at-3600_000).toISOString();
const team1=roster("team-a",before,["a1","a2","a3","a4","a5"]);
const team2=roster("team-b",before,["b1","b2","b3","b4","b5"]);
describe("PandaScore roster evidence uses only pre-forecast snapshots",()=>{
 it("accepts 5 distinct IDs per team observed before forecast",()=>{
  expect(verifiedRosterPairAt([team1,team2],"team-a","team-b",at))
   .toBe(true);
 });
 it("rejects observations after the forecast and stale/partial rosters",()=>{
  expect(verifiedRosterPairAt([team1,{...team2,
   observed_at:new Date(at+1).toISOString()}],"team-a","team-b",at))
   .toBe(false);
  expect(verifiedRosterPairAt([team1,{...team2,
   observed_at:new Date(at-15*86400_000).toISOString()}],"team-a","team-b",at))
   .toBe(false);
  expect(verifiedRosterPairAt([team1,{...team2,
   player_ids:["b1","b2","b3","b4"]}],"team-a","team-b",at))
   .toBe(false);
 });
 it("rejects duplicated players and impossible double-roster membership",()=>{
  expect(verifiedRosterPairAt([team1,roster("team-b",before,
   ["b1","b2","b3","b4","a1"])],"team-a","team-b",at)).toBe(false);
  expect(verifiedRosterPairAt([team1,roster("team-b",before,
   ["b1","b1","b3","b4","b5"])],"team-a","team-b",at)).toBe(false);
 });
 it("rejects missing and non-finite dates",()=>{
  expect(verifiedRosterPairAt([team1], "team-a","team-b",at)).toBe(false);
  expect(verifiedRosterPairAt([team1,team2],"team-a","team-a",at))
   .toBe(false);
  expect(verifiedRosterPairAt([team1,team2],"team-a","team-b",NaN))
   .toBe(false);
 });
});
