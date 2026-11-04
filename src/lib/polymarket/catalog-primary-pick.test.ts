import {describe,expect,it} from "vitest";
import {getCatalogPrimaryPick} from "./catalog-primary-pick";
import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";

function report(overrides:Partial<CatalogGameAnalysis>={}):CatalogGameAnalysis {
  return {
    marketId:"m1",status:"analyzed",team1Matches:10,team1Wins:7,
    team2Matches:10,team2Wins:3,team1Id:"a",team2Id:"b",
    h2h:{total:0,team1Wins:0,team2Wins:0},source:"PandaScore historical series",
    explanation:"Resultados históricos.",
    assessment:{
      probability1:.536,probability2:.464,
      kind:"exploratory_form",evidenceCount:2,confidence:"baixa",summary:"",
      botViews:[{mode:"ai",label:"7x Intelligence AI",side:"team1",evidence:[],basis:"form"}],
    },...overrides,
  };
}
describe("Gamma-only catalog recommendation",()=>{
  it("does not advertise exploratory form as a bot pick",()=>{
    expect(getCatalogPrimaryPick(report())).toBeNull();
  });
  it("never accepts limited/unlinked/started research, even if cached assessment contains a side",()=>{
    const a=report();
    expect(getCatalogPrimaryPick(report({status:"limited"}))).toBeNull();
    expect(getCatalogPrimaryPick(report({status:"unlinked"}))).toBeNull();
    expect(getCatalogPrimaryPick(report({status:"started"}))).toBeNull();
    expect(getCatalogPrimaryPick(report({assessment:null}))).toBeNull();
    expect(getCatalogPrimaryPick(undefined)).toBeNull();
    expect(a.assessment?.botViews[0]?.side).toBe("team1");
  });
  it("does not recommend preliminary 1-2 match sample",()=>{
    const a=report();a.assessment!.kind="preliminary";
    expect(getCatalogPrimaryPick(a)).toBeNull();
  });
  it("keeps support for a genuinely verified model if ever linked and eligible",()=>{
    const a=report();
    a.assessment!.kind="recorded_model";
    a.assessment!.probability1=.7;a.assessment!.probability2=.3;
    a.assessment!.evidenceGrade={level:2,label:"Média evidência",reasons:[]};
    a.assessment!.validatedModel=true;
    a.assessment!.botViews[0]!.basis="model";
    expect(getCatalogPrimaryPick(a)).toMatchObject({
      team:"team1",mode:"ai",percent:70,exploratory:false,
    });
  });
  it("does not recommend a cached 70% model without temporal holdout",()=>{
    const a=report();
    a.assessment!.kind="recorded_model";
    a.assessment!.probability1=.7;a.assessment!.probability2=.3;
    a.assessment!.evidenceGrade={level:2,label:"Média evidência",reasons:[]};
    a.assessment!.botViews[0]!.basis="model";
    expect(getCatalogPrimaryPick(a)).toBeNull();
  });
  it("blocks a nominal 70% model when evidence is still low",()=>{
    const a=report();
    a.assessment!.kind="recorded_model";
    a.assessment!.probability1=.7;a.assessment!.probability2=.3;
    a.assessment!.evidenceGrade={level:1,label:"Baixa evidência",reasons:[]};
    a.assessment!.botViews[0]!.basis="model";
    expect(getCatalogPrimaryPick(a)).toBeNull();
  });
});
