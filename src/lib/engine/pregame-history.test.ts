import {describe,expect,it} from "vitest";
import {verifiedPregameResults,teamIdChunks} from "./pregame-history";
import {buildPregameInsight,type HistoricResult,type PregameMatch} from "./pregame";

const now=Date.parse("2026-11-02T18:00:00.000Z");
const fixture:PregameMatch={
  id:"future",status:"upcoming",scheduledAt:"2026-11-03T19:00:00Z",
  team1Id:"alpha",team2Id:"beta",team1Name:"Alpha",
  team2Name:"Beta",format:"BO3",
};
const row=(id:string,when:string,team:string,won:boolean):HistoricResult=>({
  id,status:"finished",scheduledAt:when,team1Id:team,
  team2Id:"opponent-"+id,team1Score:won?2:0,team2Score:won?0:2,
});

describe("CS2 pregame: archived and just-finished results",()=>{
  it("uses January history AND a just finished match, deduplicated by provider link",()=>{
    const raw=[
      row("old","2026-01-02T19:00:00Z","alpha",true),
      row("fresh","2026-11-02T17:55:00Z","alpha",true),
      row("fresh","2026-11-02T17:55:00Z","alpha",true),
      row("too-old","2025-12-31T23:50:00Z","alpha",false),
      row("future","2026-11-02T18:10:00Z","alpha",false),
      {...row("pending","2026-11-02T15:00:00Z","alpha",false),status:"live"},
    ];
    const history=verifiedPregameResults(raw,now);
    expect(history.map(g=>g.id)).toEqual(["fresh","old"]);
    const dossier=buildPregameInsight({match:fixture,history,now});
    expect(dossier.form1.played).toBe(2);
    expect(dossier.form1.wins).toBe(2);
    expect(dossier.evidence.join(" ")).toContain("2V/0D");
    expect(dossier.probability1).toBeNull();
  });
  it("a newly confirmed result changes the qualitative form when evidence is adequate",()=>{
    const older=[
      ...Array.from({length:5},(_,i)=>row("a"+i,
        new Date(now-(12+i)*86400_000).toISOString(),"alpha",false)),
      ...Array.from({length:5},(_,i)=>row("b"+i,
        new Date(now-(12+i)*86400_000).toISOString(),"beta",true)),
    ];
    const first=buildPregameInsight({match:fixture,history:verifiedPregameResults(older,now),now});
    expect(first.type).toBe("form");
    expect(first.pickTeamName).toBe("Beta");
    const newer=[
      ...Array.from({length:10},(_,i)=>row("win"+i,
        new Date(now-(10+i)*60_000).toISOString(),"alpha",true)),
      ...Array.from({length:10},(_,i)=>row("loss"+i,
        new Date(now-(10+i)*60_000).toISOString(),"beta",false)),
      ...older,
    ];
    const second=buildPregameInsight({match:fixture,history:verifiedPregameResults(newer,now),now});
    expect(second.form1.played).toBe(10);
    expect(second.form1.wins).toBe(10);
    expect(second.pickTeamName).toBe("Alpha");
    expect(second.probability1).toBeNull();
  });
  it("does not force a pick from only very old 2026 form",()=>{
    const january=[
      ...Array.from({length:6},(_,i)=>row("ja"+i,
        new Date(Date.parse("2026-01-12T11:00:00Z")+i*86400_000).toISOString(),
        "alpha",true)),
      ...Array.from({length:6},(_,i)=>row("jb"+i,
        new Date(Date.parse("2026-01-12T11:00:00Z")+i*86400_000).toISOString(),
        "beta",false)),
    ];
    const dossier=buildPregameInsight({match:fixture,history:verifiedPregameResults(january,now),now});
    expect(dossier.type).toBe("balanced");
    expect(dossier.pickTeamName).toBeNull();
    expect(dossier.form1.played).toBe(6);
    expect(dossier.evidence.join(" ")).toContain("histórico antigo");
  });
  it("does not learn from canceled games, fabricated ties or incomplete outcomes",()=>{
    const cases:HistoricResult[]=[
      {...row("cancel","2026-10-05T12:00:00Z","alpha",true),status:"cancelled"},
      {...row("tie","2026-10-06T12:00:00Z","beta",true),team1Score:1,team2Score:1},
      {...row("null","2026-10-06T12:00:00Z","beta",true),team2Score:null},
    ];
    expect(verifiedPregameResults(cases,now)).toHaveLength(0);
  });
  it("chunks unique relevant teams without losing unknown or underdog sides",()=>{
    expect(teamIdChunks(["b","a","c","d","c","e"],2))
      .toEqual([["a","b"],["c","d"],["e"]]);
  });
  it("does not use a finished flag to turn a partial series into pregame evidence",()=>{
    const valid={...row("valid","2026-10-05T12:00:00Z","alpha",true),format:"BO3"};
    const partial={...valid,id:"partial",team1Score:1};
    const impossible={...valid,id:"impossible",team1Score:3};
    expect(verifiedPregameResults([partial,valid,impossible],now)).toEqual([valid]);
  });
});
