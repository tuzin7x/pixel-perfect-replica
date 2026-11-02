import {describe,expect,it} from "vitest";
import {parseCitoRanking} from "./cito-rankings";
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
      region:"Europe",teamId:"cs2-team-100",
    });
    expect(parsed?.source).toBe("CitoAPI");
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
    const body=make() as ReturnType<typeof make> & {data:Array<Record<string,unknown>>};
    delete body.data[0]!.change;
    expect(parseCitoRanking(body,"world","2026-11-02T12:00:00Z")?.teams[0]?.change).toBeNull();
  });
  it("refuses provider errors and unavailable editions",()=>{
    const failed=make();failed.success=false;
    expect(parseCitoRanking(failed,"world","2026-11-02T12:00:00Z")).toBeNull();
    const wrong=make();wrong.meta.availability="unavailable";
    expect(parseCitoRanking(wrong,"world","2026-11-02T12:00:00Z")).toBeNull();
  });
});
