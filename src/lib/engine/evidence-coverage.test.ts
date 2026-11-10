import {describe,expect,it} from "vitest";
import {buildCoverageMatrix,teamProfile,type CoverageResult} from "./evidence-coverage";
const D=86400_000,K=Date.parse("2026-11-03T18:00:00Z");
const g=(id:string,days:number,a:string,b:string,sa:number,sb:number,format="BO3"):CoverageResult=>
  ({id,scheduledAt:new Date(K-days*D).toISOString(),format,team1Id:a,team2Id:b,team1Score:sa,team2Score:sb});
const rank:Record<string,number>={X:5,Y:10,Z:200,W:220};
const base={team1Id:"A",team2Id:"B",team1Name:"Alfa",team2Name:"Beta",format:"BO3",kickoff:K,
  rankOf:(id:string)=>rank[id]??null,rank1:20,rank2:80,rankingDate:"2026-11-02",
  h2h:{total:0,team1Wins:0,team2Wins:0},rosterPlayers1:5,rosterPlayers2:5,rosterObservedAt1:null,rosterObservedAt2:null,
  restHours1:48,restHours2:30,recordedModel:false,mapResults1:null,mapResults2:null,mapsObservedAt:null,playerStatRows:0,
  venue:null as "offline"|"online"|"hybrid"|null,venueSource:null as string|null};
describe("motor v2 coverage matrix",()=>{
  const hist=[g("1",2,"A","X",2,1),g("2",5,"A","Y",2,0),g("3",8,"Z","A",2,1),
    g("4",3,"B","Z",2,0),g("5",6,"W","B",0,2),g("6",9,"B","W",2,1)];
  it("never counts results at or after kickoff (no future leakage)",()=>{
    const p=teamProfile("A",[...hist,g("late",-1,"A","X",0,2)],K,()=>null);
    expect(p.last20.played).toBe(3);
  });
  it("computes 5/10/20 windows and strength of schedule from dated ranks",()=>{
    const p=teamProfile("A",hist,K,id=>rank[id]??null);
    expect(p.last5).toEqual({played:3,wins:2});
    expect(p.avgOpponentRank).toBe(72);
    expect(p.winsVsTop30).toBe(2);
    expect(p.gamesVsTop30).toBe(2);
  });
  it("credits the side that beat stronger opponents, not raw win count",()=>{
    const m=buildCoverageMatrix({...base,history:hist});
    // B is 3-0 but vs rank 200+; A beat two top-10 teams.
    expect(m.arguments.some(a=>a.factor==="sos"&&a.side==="team1")).toBe(true);
    expect(m.arguments.some(a=>a.factor==="form"&&a.side==="team2")).toBe(true);
    expect(m.conflicts.length).toBe(1);
  });
  it("reports unconnected sources as missing, never filled",()=>{
    const m=buildCoverageMatrix({...base,history:hist});
    expect(m.factors.find(f=>f.id==="maps")?.status).toBe("missing");
    expect(m.factors.find(f=>f.id==="players")?.status).toBe("missing");
    expect(m.factors.find(f=>f.id==="model")?.status).toBe("missing");
    expect(m.coveragePct).toBeGreaterThan(0);
    expect(m.coveragePct).toBeLessThan(100);
  });
  it("empty history gives no arguments",()=>{
    const m=buildCoverageMatrix({...base,history:[],rank1:null,rank2:null});
    expect(m.arguments).toEqual([]);
    expect(m.factors.find(f=>f.id==="form")?.status).toBe("missing");
  });
  it("reports maps, roster observation and LAN per fixture, with 'não encontrado'",()=>{
    const m=buildCoverageMatrix({...base,history:hist,mapResults1:12,mapResults2:null,mapsObservedAt:"2026-11-02T10:00:00Z",
      rosterObservedAt1:"2026-11-01T00:00:00Z",rosterObservedAt2:"2026-10-30T00:00:00Z",venue:"offline",venueSource:"Liquipedia"});
    const f=(id:string)=>m.factors.find(x=>x.id===id)!;
    expect(f("maps").status).toBe("partial");
    expect(f("maps").detail).toBe("Alfa 12 mapas · Beta mapas não encontrados; veto real não encontrado; tendência por frequência");
    expect(f("maps").source).toContain("Liquipedia");
    expect(f("roster").status).toBe("available");
    expect(f("roster").observedAt).toBe("2026-10-30T00:00:00Z");
    expect(f("lan")).toMatchObject({status:"available",detail:"LAN",source:"Liquipedia"});
    const none=buildCoverageMatrix({...base,history:hist,rosterObservedAt1:"2026-11-01T00:00:00Z"});
    expect(none.factors.find(x=>x.id==="lan")?.detail).toBe("não encontrado");
    expect(none.factors.find(x=>x.id==="maps")?.detail).toBe("Mapas não encontrados");
    expect(none.factors.find(x=>x.id==="roster")?.status).toBe("partial");
    expect(none.factors.find(x=>x.id==="roster")?.detail).toContain("só de Alfa");
  });
  it("dates the model (version + recording time), LAN/online read and shows the 48h load (Analista Esportivo v1)",()=>{
    const m=buildCoverageMatrix({...base,history:hist,recordedModel:true,modelVersion:"elo-series-v1/k24",
      modelRecordedAt:"2026-11-02T18:00:00Z",venue:"online",venueSource:"PandaScore",venueObservedAt:"2026-11-03T09:00:00Z",
      load48h1:2,load48h2:0});
    const f=(id:string)=>m.factors.find(x=>x.id===id)!;
    expect(f("model")).toMatchObject({status:"available",source:"7x Intelligence · elo-series-v1/k24",observedAt:"2026-11-02T18:00:00Z"});
    expect(f("lan")).toMatchObject({detail:"Online",source:"PandaScore",observedAt:"2026-11-03T09:00:00Z"});
    expect(f("rest").detail).toContain("carga 48 h: 2 séries vs 0 séries");
    // No model: no version and no recording date are invented.
    const none=buildCoverageMatrix({...base,history:hist,modelVersion:"x",modelRecordedAt:"2026-11-02T18:00:00Z"});
    expect(none.factors.find(x=>x.id==="model")).toMatchObject({source:"7x Intelligence",observedAt:null});
  });
});
