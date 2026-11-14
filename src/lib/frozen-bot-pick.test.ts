import { describe, expect, it } from "vitest";
import { frozenBotPickFromOpinion, type FrozenBotOpinion } from "./frozen-bot-pick";

const match={id:"match-1",team1_id:"a",team2_id:"b"};
const now=Date.parse("2026-11-04T14:00:00Z");
const base:FrozenBotOpinion={
 match_id:"match-1",team1_id:"a",team2_id:"b",picked_team_id:"b",
 scheduled_at:"2026-11-04T12:00:00Z",recorded_at:"2026-11-03T13:00:00Z",
 kind:"recorded_model",basis:"model",outcome:"pending",inputs:{probability1:.477},
};
describe("live pregame opinion reuse",()=>{
 it("keeps official pregame team and its frozen model percent through live",()=>{
   const f=frozenBotPickFromOpinion(base,match,now);
   expect(f?.probability).toBeCloseTo(.523,9);
   expect({...f,probability:undefined}).toEqual({probability:undefined,
     side:"team2",percent:52.3,source:"model",validated:false,recordedAt:base.recorded_at,basis:"model",elite:false,
   });
 });
 it("shows form-based legacy selections but never fabricates a percentage",()=>{
   const o={...base,kind:"preliminary",basis:"form",inputs:{probability1:.7}};
   expect(frozenBotPickFromOpinion(o,match,now)).toMatchObject({
     side:"team2",percent:null,source:"form",validated:false,
   });
 });
 it("preserves picked team ID across provider side swaps",()=>{
   const swapped={...match,team1_id:"b",team2_id:"a"};
   expect(frozenBotPickFromOpinion(base,swapped,now)?.side).toBe("team1");
   expect(frozenBotPickFromOpinion(base,swapped,now)?.percent).toBe(52.3);
 });
 it("rejects retroactive, future and mismatched team data",()=>{
   expect(frozenBotPickFromOpinion({...base,recorded_at:base.scheduled_at},match,now)).toBeNull();
   expect(frozenBotPickFromOpinion({...base,recorded_at:"2026-11-05T00:00:00Z"},match,now)).toBeNull();
   expect(frozenBotPickFromOpinion({...base,team2_id:"alien"},match,now)).toBeNull();
   expect(frozenBotPickFromOpinion({...base,picked_team_id:"alien"},match,now)).toBeNull();
   expect(frozenBotPickFromOpinion({...base,match_id:"other"},match,now)).toBeNull();
 });
 it("does not resurrect a saved abstention or void",()=>{
   expect(frozenBotPickFromOpinion({...base,picked_team_id:null,outcome:"abstained"},match,now)).toBeNull();
   expect(frozenBotPickFromOpinion({...base,outcome:"void"},match,now)).toBeNull();
 });
 it("never treats invalid model probabilities as percent",()=>{
   for(const raw of [null,"",1,0,-.1,2,"hello"]){
     const o={...base,inputs:{probability1:raw}};
     expect(frozenBotPickFromOpinion(o,match,now)?.percent).toBeNull();
   }
 });
});

import { frozenBotPickFromOpinion as fromOpinion } from "./frozen-bot-pick";
describe("ledger basis and elite", () => {
  it("carries the ledger basis and the consensus elite band", () => {
    const o = { match_id: "m", team1_id: "a", team2_id: "b", picked_team_id: "a", scheduled_at: "2026-11-06T09:00:00Z",
      recorded_at: "2026-11-05T09:00:00Z", kind: "recorded_model", basis: "consensus", outcome: "pending",
      inputs: { probability1: 0.78, consensusP1: 0.86 } };
    const f = fromOpinion(o, { id: "m", team1_id: "a", team2_id: "b" }, Date.parse("2026-11-06T12:00:00Z"));
    expect(f).toMatchObject({ side: "team1", percent: 78, basis: "consensus", elite: true });
    const legacy = fromOpinion({ ...o, kind: "neutral", basis: "form" }, { id: "m", team1_id: "a", team2_id: "b" }, Date.parse("2026-11-06T12:00:00Z"));
    expect(legacy?.basis).toBeNull();
  });
});

describe("fin-v1 verdict travels with the frozen pick", () => {
  it("a record made under fin-v1 carries its frozen financial verdict; others carry none", () => {
    const fin = { version: "fin-v1", eligible: false, reasons: ["odd_below_min"], params: "b3-d15-l10", odd: 1.35, grid: {} };
    const f = frozenBotPickFromOpinion({ ...base, inputs: { ...(base.inputs as object), financial: fin } }, match, now);
    expect(f?.financial).toMatchObject({ version: "fin-v1", eligible: false, reasons: ["odd_below_min"] });
    expect(frozenBotPickFromOpinion(base, match, now)).not.toHaveProperty("financial");
    expect(frozenBotPickFromOpinion({ ...base, inputs: { ...(base.inputs as object), financial: { version: "x" } } }, match, now)).not.toHaveProperty("financial");
  });
});
