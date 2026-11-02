import { describe,expect,it } from "vitest";
import {buildPregameInsight,rankingKey,type PregameMatch,type HistoricResult} from "./pregame";
const now=Date.parse("2026-11-02T12:00:00Z");
const match:PregameMatch={
  id:"match",status:"upcoming",scheduledAt:"2026-11-03T18:00:00Z",
  team1Id:"legacy",team2Id:"mongolz",team1Name:"Legacy",
  team2Name:"TheMongolZ",format:"BO3",
};
const ranking={publishedOn:"2026-10-05",
  sourceUrl:"https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/invitation/2026/standings_global_2026_10_05.md",
  teams:[{name:"Legacy",position:2,points:1931},{name:"The MongolZ",position:49,points:1318}]};
function result(id:string,a:string,b:string,scoreA:number,scoreB:number,day:number):HistoricResult{
  return {id,status:"finished",team1Id:a,team2Id:b,team1Score:scoreA,team2Score:scoreB,
    scheduledAt:new Date(now-(day+1)*86400_000).toISOString()};
}
describe("pregame dossier",()=>{
  it("maps common team spelling without treating all unknowns as aliases",()=>{
    expect(rankingKey("TheMongolZ")).toBe(rankingKey("The MongolZ"));
    expect(rankingKey("NAVI")).toBe(rankingKey("Natus Vincere"));
  });
  it("offers ranking-sourced lean without inventing a percentage",()=>{
    const p=buildPregameInsight({match,history:[],ranking,now});
    expect(p.type).toBe("ranking");
    expect(p.pickTeamName).toBe("Legacy");
    expect(p.probability1).toBeNull();
    expect(p.rank1?.position).toBe(2);
  });
  it("a real recorded forecast takes priority and percentages are source-based",()=>{
    const p=buildPregameInsight({match,history:[],ranking,
      model:{modelName:"Elo v1",team1Probability:.38,sufficientData:true,
      recordedAt:"2026-11-02T00:00:00Z"},now});
    expect(p.type).toBe("model");
    expect(p.pickTeamName).toBe("TheMongolZ");
    expect(p.probability1).toBeCloseTo(.38);
  });
  it("never suggests a pregame pick after the scheduled start",()=>{
    const p=buildPregameInsight({match:{...match,scheduledAt:"2026-11-02T08:00:00Z"},
      ranking,history:[],now});
    expect(p.pickTeamName).toBeNull();
    expect(p.type).toBe("insufficient");
  });
  it("refuses post-kickoff predictions and stale ranking",()=>{
    const p=buildPregameInsight({match,history:[],
      ranking:{...ranking,publishedOn:"2026-06-01"},
      model:{modelName:"Elo",team1Probability:.8,sufficientData:true,
      recordedAt:"2026-11-04T00:00:00Z"},now});
    expect(p.pickTeamName).toBeNull();
    expect(p.probability1).toBeNull();
  });
  it("does not force a pick when rankings and recent form contradict",()=>{
    const history=[
      ...Array.from({length:6},(_,i)=>result("l"+i,"legacy","rival",0,2,i)),
      ...Array.from({length:6},(_,i)=>result("m"+i,"mongolz","rival",2,1,i)),
    ];
    const p=buildPregameInsight({match,history,ranking,now});
    expect(p.type).toBe("balanced");
    expect(p.pickTeamName).toBeNull();
    expect(p.form1.losses).toBe(6);
    expect(p.form2.wins).toBe(6);
  });
  it("separates 5/10 recent form from 30/90-day windows and never uses future results",()=>{
    const history=[
      ...Array.from({length:5},(_,i)=>result("r"+i,"legacy","rival",2,0,i)),
      ...Array.from({length:5},(_,i)=>result("s"+i,"legacy","rival",0,2,i+15)),
      result("old","legacy","rival",2,0,100),
    ];
    const insight=buildPregameInsight({match,history,ranking,now});
    expect(insight.form1.played).toBe(10);
    expect(insight.form1.lastFive).toEqual(["W","W","W","W","W"]);
    expect(insight.form1.trend).toBe("up");
    expect(insight.form1.last30Days.played).toBe(10);
    expect(insight.form1.last90Days.played).toBe(10);
    expect(insight.strengths.length).toBeGreaterThan(0);
    expect(insight.risks.length).toBeGreaterThan(0);
  });
  it("never counts cancelled, drawn or future outcomes toward form",()=>{
    const future=result("future","legacy","rival",2,0,0);
    future.scheduledAt="2026-11-08T12:00:00Z";
    const history=[
      future,{...result("draw","legacy","rival",1,1,1)},
      {...result("cancel","legacy","rival",2,0,2),status:"cancelled"},
    ];
    const p=buildPregameInsight({match,history,now});
    expect(p.form1.played).toBe(0);
    expect(p.type).toBe("insufficient");
  });
});
