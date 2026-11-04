import { describe, expect, it } from "vitest";
import { pickDisplay } from "./pick-display";
import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import type { EvidenceLevel } from "@/lib/engine/evidence-level";

const grade=(level:EvidenceLevel)=>({
  level,
  label: level===0?"Sem evidência" as const:
    level===1?"Baixa evidência" as const:
    level===2?"Média evidência" as const:"Alta evidência" as const,
  reasons:[],
});
const assessment=(kind:TransparentAssessment["kind"],side:"team1"|"team2"|null,
  level:EvidenceLevel,p=.72,basis:"model"|"form"|"hypothesis"="model"
):TransparentAssessment=>({
  probability1:p,probability2:1-p,kind,evidenceCount:2,
  confidence:"baixa",summary:"",
  botViews:[{mode:"ai",side,label:"7x Intelligence AI",evidence:[],basis}],
  evidenceGrade:grade(level),validatedModel:true,
});
describe("public bot recommendation gate",()=>{
  it("only highlights a robust registered model with >=2 evidence bars",()=>{
    const a=assessment("recorded_model","team1",2,.72);
    expect(pickDisplay(a)).toMatchObject({
      side:"team1",tier:"model",label:"Modelo",level:2,
    });
    const b=assessment("recorded_model","team2",3,.3);
    expect(pickDisplay(b)).toMatchObject({side:"team2",level:3});
  });
  it("abstains from 1-bar high-odd-looking picks even at 80% claimed probability",()=>{
    expect(pickDisplay(assessment("recorded_model","team1",1,.8))).toMatchObject({
      side:null,tier:"none",level:0,
    });
    expect(pickDisplay(assessment("preliminary","team1",1,.5,"form")).side).toBeNull();
    expect(pickDisplay(assessment("exploratory_form","team1",2,.56,"form")).side).toBeNull();
  });
  it("fails closed for old cached assessments without temporal validation",()=>{
    const a=assessment("recorded_model","team1",3,.8);
    expect(pickDisplay({...a,validatedModel:false}).side).toBeNull();
    const {validatedModel: _missing, ...cached}=a;
    expect(pickDisplay(cached).side).toBeNull();
  });
  it("rejects an old cached pick without a grade and an unaudited hypothesis",()=>{
    const a=assessment("recorded_model","team1",2,.8);
    const {evidenceGrade: _omitted, ...withoutGrade}=a;
    expect(pickDisplay(withoutGrade).side).toBeNull();
    expect(pickDisplay({...a,botViews:[{...a.botViews[0]!,basis:"hypothesis"}]}).side).toBeNull();
  });
  it("never creates a green pick from nearly even model probabilities or mismatched sides",()=>{
    expect(pickDisplay(assessment("recorded_model","team1",3,.579)).side).toBeNull();
    expect(pickDisplay(assessment("recorded_model","team2",3,.8)).side).toBeNull();
    expect(pickDisplay(assessment("recorded_model","team2",2,.41)).side).toBe("team2");
  });
  it("provides a neutral experimental research lane without changing certified pick fields",()=>{
    const a=assessment("recorded_model",null,1,.63,"hypothesis");
    const d=pickDisplay({...a,validatedModel:false,researchSide:"team1",researchBasis:"recorded_elo"});
    expect(d).toMatchObject({
      side:null,tier:"none",level:0,researchSide:"team1",
      researchLabel:"Tendência Elo · não validada",
    });
    expect(pickDisplay({...a,validatedModel:false,researchSide:"team2",
      researchBasis:"recorded_elo"}).researchSide).toBe("team2");
    expect(pickDisplay({...a,validatedModel:false,researchSide:"team1",
      researchBasis:"recorded_elo",probability1:.53}).researchSide).toBeNull();
    expect(pickDisplay({...a,validatedModel:false,researchSide:"team1",
      researchBasis:"verified_form"}).researchSide).toBeNull();
    expect(pickDisplay({...a,validatedModel:false,researchSide:"team1",
      researchBasis:"recorded_elo",evidenceGrade:grade(0)}).researchSide).toBeNull();
  });
  it("can show exploratory verified form without inventing a calibrated percentage or official pick",()=>{
    const a=assessment("exploratory_form",null,1,.56,"hypothesis");
    const d=pickDisplay({...a,validatedModel:false,researchSide:"team2",researchBasis:"verified_form"});
    expect(d).toMatchObject({side:null,tier:"none",researchSide:"team2",
      researchLabel:"Tendência de forma · sem %"});
  });
  it("shows a 55% model lean as experimental but never as a certified bet",()=>{
    const a=assessment("recorded_model",null,1,.55,"hypothesis");
    const d=pickDisplay({...a,validatedModel:false,researchSide:"team1",researchBasis:"recorded_elo"});
    expect(d.researchSide).toBe("team1");
    expect(d.side).toBeNull();
  });
  it("returns a clear abstention for missing or neutral assessments",()=>{
    expect(pickDisplay(undefined)).toMatchObject({side:null,level:0,tier:"none"});
    expect(pickDisplay(assessment("neutral",null,0)).label).toContain("evidência insuficiente");
  });
});
