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
describe("single evidence-led AI pregame assessment",()=>{
 it("never fabricates a pick when there are no historical facts",()=>{
    const r=assessPregame(insight(),"A","B");
    expect(r.kind).toBe("neutral");
    expect(r.botViews).toHaveLength(1);
    expect(r.botViews[0]?.mode).toBe("ai");
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.confidence).toBe("indeterminada");
    expect(r.summary).toContain("sem vantagem comprovada");
 });
 it("ranking alone gives only a minimal 1-bar lean, never a %",()=>{
    const x=insight();x.rank1={position:1,points:2500};
    x.rank2={position:300,points:200};
    const r=assessPregame(x,"A","B");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.botViews[0]?.basis).toBe("ranking");
    expect(r.kind).toBe("preliminary");
    expect(r.confidence).toBe("baixa");
 });
 it("identical real data on both sides still abstains",()=>{
    const r=assessPregame(insight(5,3,5,3),"A","B");
    expect(r.botViews[0]?.side).toBeNull();
    expect(r.kind).toBe("neutral");
 });
 it("uses real form as an exploratory directional index",()=>{
    const r=assessPregame(insight(10,10,10,0),"A","B");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.kind).toBe("exploratory_form");
    expect(r.probability1).toBeLessThanOrEqual(.56);
 });
 it("near-even recorded model follows its direction with low confidence",()=>{
    const x=insight(10,5,10,5);x.probability1=.51;
    const r=assessPregame(x,"A","B");
    expect(r.kind).toBe("recorded_model");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.confidence).toBe("baixa");
 });
 it("model 46% picks team2 as a minimal lean",()=>{
    const x=insight(12,7,12,5);x.probability1=.46;
    const r=assessPregame(x,"A","B");
    expect(r.botViews[0]?.side).toBe("team2");
  });
 it("uses a registered pregame model when strong enough",()=>{
    const x=insight(12,9,12,3);x.probability1=.72;
    const r=assessPregame(x,"A","B");
    expect(r.botViews[0]?.side).toBe("team1");
    expect(r.probability1).toBe(.72);
 });
});
