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
  it("returns a clear abstention for missing or neutral assessments",()=>{
    expect(pickDisplay(undefined)).toMatchObject({side:null,level:0,tier:"none"});
    expect(pickDisplay(assessment("neutral",null,0)).label).toContain("evidência insuficiente");
  });
});
