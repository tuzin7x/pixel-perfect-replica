import { describe, it, expect } from "vitest";
import { botPickVisual } from "./bot-pick-presentation";
import type { PregameInsight } from "./engine/pregame";
import type { TransparentAssessment } from "./engine/transparent-assessment";

const a = (additional:Partial<TransparentAssessment>={}):TransparentAssessment=>({
  kind:"recorded_model",probability1:.68,probability2:.32,evidenceCount:2,
  confidence:"baixa",summary:"",botViews:[{mode:"ai",side:null,label:"AI",evidence:[],basis:"hypothesis"}],
  evidenceGrade:{level:1,label:"Baixa evidência",reasons:[]},
  validatedModel:false,researchSide:"team1",researchBasis:"recorded_elo",...additional,
});
const insight=(assessment:TransparentAssessment):PregameInsight=>
  ({assessment} as PregameInsight);
describe("bot presentation, live and compact",()=>{
  it("passes the unrounded recorded probability without changing the moderate side",()=>{
    const x=insight(a({probability1:.3504,probability2:.6496,
      botViews:[{mode:"ai",side:"team2",label:"7x",basis:"moderate",evidence:[]}]}));
    const v=botPickVisual({insight:x,team1:"A",team2:"B",live:false,eligible:true});
    expect(v).toMatchObject({name:"B",kind:"moderate",percent:65});
    expect(v?.recordedProbability).toBeCloseTo(.6496);
    expect(x.assessment?.botViews[0]!.side).toBe("team2");
  });
  it("shows only the already frozen validated model during live",()=>{
    const good=insight(a({validatedModel:true,confidence:"moderada",
      evidenceGrade:{level:2,label:"Média evidência",reasons:[]},
      botViews:[{mode:"ai",side:"team1",label:"7x",basis:"model",evidence:[]}],
    }));
    good.recordedPregameModel=true;
    good.frozenBotPick={side:"team2",percent:null,source:"form",
      validated:false,recordedAt:"2026-11-03T10:00:00Z"};
    const v=botPickVisual({insight:good,team1:"FURIA",team2:"NAVI",
      live:true,eligible:true});
    expect(v).toMatchObject({name:"FURIA",percent:68,kind:"validated"});
    good.recordedPregameModel=false;
    expect(botPickVisual({insight:good,team1:"FURIA",team2:"NAVI",
      live:true,eligible:true})).toBeNull();
  });
  it("does not promote unverified frozen opinion during live",()=>{
    const x=insight(a());
    x.frozenBotPick={side:"team2",percent:52.3,source:"model",
      validated:false,recordedAt:"2026-11-03T10:00:00Z"};
    const v=botPickVisual({insight:x,team1:"megoshort",team2:"Honvéd",live:true,eligible:false});
    expect(v).toBeNull();
  });
  it("skips stored form opinions without validated evidence",()=>{
    const x=insight(a());
    x.frozenBotPick={side:"team1",percent:null,source:"form",validated:false,recordedAt:"2026-11-03T10:00:00Z"};
    expect(botPickVisual({insight:x,team1:"FURIA",team2:"TheMongolz",live:true,eligible:false}))
      .toBeNull();
  });
  it("never recomputes a pick after live kickoff with no saved opinion",()=>{
    expect(botPickVisual({insight:insight(a()),team1:"A",team2:"B",live:true,eligible:true})).toBeNull();
  });
  it("skips experimental pregame Elo with low evidence",()=>{
    expect(botPickVisual({insight:insight(a()),team1:"A",team2:"B",live:false,eligible:true}))
      .toBeNull();
  });
  it("rejects missing analysis, ineligible fixture and neutral prediction",()=>{
    expect(botPickVisual({insight:undefined,team1:"A",team2:"B",live:false,eligible:true})).toBeNull();
    expect(botPickVisual({insight:insight(a()),team1:"A",team2:"B",live:false,eligible:false})).toBeNull();
    expect(botPickVisual({insight:insight(a({researchSide:null})),team1:"A",team2:"B",live:false,eligible:true})).toBeNull();
  });
});

describe("recorded ledger pick survives kickoff", () => {
  const frozen = (basis: "model" | "consensus" | "moderate" | "ml", side: "team1" | "team2", percent: number | null) =>
    ({ side, percent, source: "model" as const, validated: false as const, recordedAt: "2026-11-05T09:45:00Z", basis });
  it("shows the recorded pick while live even when the re-analysis abstains", () => {
    const x = insight(a());
    x.recordedPregameModel = false;
    x.frozenBotPick = frozen("model", "team1", 62.1);
    expect(botPickVisual({ insight: x, team1: "FURIA", team2: "BetBoom", live: true, eligible: true }))
      .toMatchObject({ name: "FURIA", percent: 62.1, kind: "validated" });
  });
  it("keeps the recorded side and tier over a re-analysis that disagrees", () => {
    const x = insight(a({ botViews: [{ mode: "ai", side: "team1", label: "7x", basis: "moderate", evidence: [] }] }));
    x.frozenBotPick = frozen("ml", "team2", 64);
    expect(botPickVisual({ insight: x, team1: "A", team2: "B", live: false, eligible: true }))
      .toMatchObject({ name: "B", percent: 64, kind: "ml" });
  });
  it("still hides it for an ineligible fixture", () => {
    const x = insight(a());
    x.frozenBotPick = frozen("consensus", "team1", 70);
    expect(botPickVisual({ insight: x, team1: "A", team2: "B", live: true, eligible: false })).toBeNull();
  });
});

import { unifiedPickVisual } from "./bot-pick-presentation";
describe("ensemble fallback pick", () => {
  it("is used only when bot and ML both abstain", () => {
    const ens = { name: "B", side: "team2" as const, percent: 68, p1: 0.32 };
    expect(unifiedPickVisual(null, null, ens)).toMatchObject({ name: "B", percent: 68, kind: "ensemble" });
    expect(unifiedPickVisual(null, { name: "A", percent: 61, strong: false, version: "lgbm-x" }, ens)).toMatchObject({ name: "A", kind: "ml" });
    expect(unifiedPickVisual(null, null, null)).toBeNull();
  });
  it("renders a recorded ensemble pick as recorded", () => {
    const x = insight(a());
    x.frozenBotPick = { side: "team2", percent: 68, source: "form", validated: false, recordedAt: "2026-11-06T10:00:00Z", basis: "ensemble" };
    expect(botPickVisual({ insight: x, team1: "A", team2: "B", live: true, eligible: true })).toMatchObject({ name: "B", kind: "ensemble" });
  });
});
