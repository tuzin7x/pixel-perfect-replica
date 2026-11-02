import {describe,expect,it} from "vitest";
import {parseCitoRanking,adaptOfficialValveRanking} from "./cito-rankings";
const make=(kind:"world"|"vrs"="world",length=20)=>{
  const data=Array.from({length},(_,i)=>({
    teamId:"cs2-team-"+(i+100),teamName:"Team "+(i+1),rank:i+1,
    points:1800-i*5,change:i%2?0:2,region:"Europe",
    rankingDate:"2026-11-02T00:00:00.000Z",
  }));
  return {success:true,data,meta:{
    ranking:kind,rankingDate:"2026-11-02",availability:"available",total:300,
  }};
};
describe("Cito ranked team data from two independent endpoints",()=>{
  it("validates rank, points, edition and movement without inferring values",()=>{
    const parsed=parseCitoRanking(make(),"world","2026-11-02T12:00:00Z");
    expect(parsed?.teams).toHaveLength(20);
    expect(parsed?.rankingDate).toBe("2026-11-02");
    expect(parsed?.teams[0]).toEqual({
      name:"Team 1",position:1,points:1800,change:2,
      region:"Europe",teamId:"cs2-team-100",alsoRankedAt:null,
    });
    expect(parsed?.source).toBe("CitoAPI");
  });
  it("allows legitimate duplicate team names in Valve VRS with distinct positions",()=>{
    const ranking=make("vrs",26);
    ranking.data[25]!.teamName=ranking.data[0]!.teamName;
    ranking.data[25]!.teamId=ranking.data[0]!.teamId;
    const withRosters=ranking as typeof ranking & {data:Array<(typeof ranking.data)[number]&{alsoRankedAt?:number|null}>};
    withRosters.data[25]!.alsoRankedAt=1;
    const parsed=parseCitoRanking(withRosters,"vrs","2026-11-02T12:00:00Z");
    expect(parsed?.teams).toHaveLength(26);
    expect(parsed?.teams[0]?.name).toBe("Team 1");
    expect(parsed?.teams[25]).toMatchObject({
      name:"Team 1",position:26,alsoRankedAt:1,points:1675,
    });
    expect(parseCitoRanking({...withRosters,meta:{...ranking.meta,ranking:"world"}},
      "world","2026-11-02T12:00:00Z")).toBeNull();
  });
  it("still rejects duplicate VRS positions even for separate roster entries",()=>{
    const ranking=make("vrs",26);
    ranking.data[25]!.teamName=ranking.data[0]!.teamName;
    ranking.data[25]!.rank=1;
    expect(parseCitoRanking(ranking,"vrs","2026-11-02T12:00:00Z")).toBeNull();
  });
  it("does not accept a VRS response as world ranking",()=>{
    expect(parseCitoRanking(make("vrs"),"world","2026-11-02T12:00:00Z")).toBeNull();
  });
  it("rejects missing rows, invalid scores, duplicate positions and scrambled results",()=>{
    expect(parseCitoRanking(make("world",4),"world","2026-11-02T12:00:00Z")).toBeNull();
    const bad=make();bad.data[1]!.rank=1;
    expect(parseCitoRanking(bad,"world","2026-11-02T12:00:00Z")).toBeNull();
    const badScore=make();badScore.data[3]!.points=-2;
    expect(parseCitoRanking(badScore,"world","2026-11-02T12:00:00Z")).toBeNull();
    const shuffled=make();shuffled.data[2]!.rank=22;
    expect(parseCitoRanking(shuffled,"world","2026-11-02T12:00:00Z")).toBeNull();
  });
  it("accepts missing movement but never invents it",()=>{
    const body=make();
    const first=body.data[0] as {change?:number};
    delete first.change;
    expect(parseCitoRanking(body,"world","2026-11-02T12:00:00Z")?.teams[0]?.change).toBeNull();
  });
  it("adapts the dated official Valve VRS while preserving repeated roster organisations",()=>{
    const teams=Array.from({length:30},(_,i)=>({
      position:i+1,points:2100-i*10,name:i===25?"Spirit":"Team "+i,
      roster:["p1","p2","p3","p4","p5"],
    }));
    teams[0]!.name="Spirit";
    const official={
      source:"ValveSoftware",ranking:"VRS Global",
      publishedOn:"2026-10-05",
      sourceUrl:"https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/invitation/2026/standings_global_2026_10_05.md",
      teams,
    };
    const converted=adaptOfficialValveRanking(official,"2026-11-02T14:00:00Z");
    expect(converted?.source).toBe("ValveSoftware");
    expect(converted?.kind).toBe("vrs");
    expect(converted?.teams).toHaveLength(30);
    expect(converted?.teams[25]?.name).toBe("Spirit");
    expect(converted?.rankingDate).toBe("2026-10-05");
    expect(converted?.teams[0]?.change).toBeNull();
    expect(adaptOfficialValveRanking({...official,sourceUrl:"https://example.com/fake.md"},
      "2026-11-02T14:00:00Z")).toBeNull();
  });
  it("refuses provider errors and unavailable editions",()=>{
    const failed=make();failed.success=false;
    expect(parseCitoRanking(failed,"world","2026-11-02T12:00:00Z")).toBeNull();
    const wrong=make();wrong.meta.availability="unavailable";
    expect(parseCitoRanking(wrong,"world","2026-11-02T12:00:00Z")).toBeNull();
  });
});
