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
  it("never invents a probability while producing three explicitly speculative opinions",()=>{
    const r=assessPregame(insight(),"A","B");
    expect(r.kind).toBe("neutral");
    expect(r.probability1).toBe(.5);
    expect(r.probability2).toBe(.5);
    expect(r.botViews).toHaveLength(3);
    expect(r.botViews.every(v=>v.side!==null)).toBe(true);
    expect(r.botViews.every(v=>v.basis==="hypothesis")).toBe(true);
    expect(r.summary).toMatch(/Nenhuma vantagem verificável/);
    expect(r.confidence).toBe("indeterminada");
  });
  it("labels ranking-only preferences separately from model probabilities",()=>{
    const x=insight();
    x.rank1={position:1,points:2500};
    x.rank2={position:300,points:200};
    x.type="ranking";x.pickTeamName="A";
    const r=assessPregame(x,"A","B");
    expect(r.kind).toBe("neutral");
    expect(r.botViews.every(v=>v.side!==null)).toBe(true);
    expect(r.botViews[1]?.basis).toBe("ranking");
  });
  it("uses real historical form, shrinks the difference and labels it exploratory",()=>{
    const x=insight(10,10,10,0);
    const r=assessPregame(x,"A","B");
    expect(r.probability1).toBeGreaterThan(.5);
    expect(r.probability1).toBeLessThanOrEqual(.56);
    expect(r.kind).toBe("exploratory_form");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.botViews[0]?.evidence[0]).toMatch(/provisóri/i);
    expect(r.botViews[1]?.side).toBe("team1");
  });
  it("makes Sniper a provisional opinion when a high-confidence signal is absent",()=>{
    const x=insight(3,3,3,0);
    const r=assessPregame(x,"A","B");
    expect(r.botViews[0]?.side).toBe("team1");
  });
  it("makes a low-conviction model choice without calling it high confidence",()=>{
    const x=insight(10,5,10,5);
    x.type="model";x.probability1=.51;
    const r=assessPregame(x,"A","B");
    expect(r.kind).toBe("recorded_model");
    expect(r.botViews[1]?.side).toBe("team1");
    expect(r.summary).toContain("Modelo pré-jogo indica");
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
