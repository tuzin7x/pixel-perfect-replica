import {describe,it,expect} from "vitest";
import {assessPregame} from "./transparent-assessment";
import type {PregameInsight} from "./pregame";
const form=(played:number,wins:number)=>({
  played,wins,losses:played-wins,lastFive:[] as ("W"|"L")[],
  last30Days:{played,wins},last90Days:{played,wins},
  trend:"stable" as const,
});
function insight(a=0,aw=0,b=0,bw=0):PregameInsight {
  return {
    type:"insufficient",pickTeamId:null,pickTeamName:null,
    title:"",reason:"",probability1:null,confidenceLabel:"",evidence:[],strengths:[],risks:[],
    form1:form(a,aw),form2:form(b,bw),
    h2h:{total:0,team1Wins:0,team2Wins:0},rank1:null,rank2:null,
    rankingDate:null,rankingSource:null,
  };
}
describe("public three-lens pregame assessment",()=>{
  it("shows exactly 50/50 with no actual matches",()=>{
    const r=assessPregame(insight(),"A","B");
    expect(r.kind).toBe("neutral");
    expect(r.probability1).toBe(.5);
    expect(r.probability2).toBe(.5);
    expect(r.botViews).toHaveLength(3);
    expect(r.botViews.every(v=>v.side===null)).toBe(true);
    expect(r.summary).toMatch(/Não foi possível estimar a chance de vitória/);
    expect(r.confidence).toBe("indeterminada");
  });
  it("does not treat a brand or Valve ranking as an independent reason to pick",()=>{
    const x=insight();
    x.rank1={position:1,points:2500};
    x.rank2={position:300,points:200};
    x.type="ranking";x.pickTeamName="A";
    const r=assessPregame(x,"A","B");
    expect(r.kind).toBe("neutral");
    expect(r.botViews.every(v=>v.side===null)).toBe(true);
  });
  it("uses real historical form, shrinks the difference and labels it exploratory",()=>{
    const x=insight(10,10,10,0);
    const r=assessPregame(x,"A","B");
    expect(r.probability1).toBeGreaterThan(.5);
    expect(r.probability1).toBeLessThanOrEqual(.56);
    expect(r.kind).toBe("exploratory_form");
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.botViews[1]?.side).toBe("team1");
  });
  it("does not call a 3-game unvalidated streak a Sniper high-confidence prediction",()=>{
    const x=insight(3,3,3,0);
    const r=assessPregame(x,"A","B");
    expect(r.botViews[0]?.side).toBeNull();
  });
  it("labels a real near-even model without implying certain 50/50 odds",()=>{
    const x=insight(10,5,10,5);
    x.type="model";x.probability1=.51;
    const r=assessPregame(x,"A","B");
    expect(r.kind).toBe("recorded_model");
    expect(r.botViews[1]?.side).toBeNull();
    expect(r.summary).toContain("não encontrou vantagem significativa");
  });
  it("uses an actual earlier model snapshot when present",()=>{
    const x=insight(12,9,12,3);
    x.type="model";x.probability1=.72;
    const r=assessPregame(x,"A","B");
    expect(r.kind).toBe("recorded_model");
    expect(r.probability1).toBe(.72);
    expect(r.botViews[0]?.side).toBe("team1");
  });
});
