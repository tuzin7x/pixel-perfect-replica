import {describe,expect,it} from "vitest";
import {compareChronologicalElo} from "./elo-challenger";
import type {EloFixture} from "./elo";

const now=Date.parse("2028-01-01T00:00:00Z");
const fixtures=(n:number):EloFixture[]=>
  Array.from({length:n},(_,i)=>({
    id:"series-"+i,
    team1Id:"team-"+i%12,
    team2Id:"team-"+(i*7+3)%12,
    team1Score:i%7<4?(i%4===0?1:2):0,
    team2Score:i%7<4?0:(i%4===0?1:2),
    scheduledAt:new Date(Date.parse("2025-01-01T12:00:00Z")+i*86400_000).toISOString(),
    status:"finished",
    format:i%4===0?"BO1":"BO3",
  }));
describe("sealed pregame Elo challenger",()=>{
  it("holds out the last 20% and reports independently by BO1 and BO3",()=>{
    const r=compareChronologicalElo(fixtures(600),now);
    expect(r.trainFixtures).toBe(360);
    expect(r.validationCount).toBeGreaterThan(30);
    expect(r.testCount).toBeGreaterThan(60);
    expect([12,24,36]).toContain(r.chosenK);
    expect(r.testBrier).toBeGreaterThanOrEqual(0);
    expect(r.testBrier).toBeLessThanOrEqual(1);
    expect(r.byFormat.find(x=>x.format==="BO1")!.count).toBeGreaterThan(0);
    expect(r.byFormat.find(x=>x.format==="BO3")!.count).toBeGreaterThan(0);
    expect(r.byFormat.filter(x=>x.format!=="other").reduce((a,x)=>a+x.count,0))
      .toBe(r.testCount);
  });
  it("cannot choose K based on outcomes in sealed final test",()=>{
    const rows=fixtures(500);
    const first=compareChronologicalElo(rows,now);
    const altered=rows.map((x,i)=>i>=400?{
      ...x,team1Score:x.team2Score,team2Score:x.team1Score,
    }:x);
    const second=compareChronologicalElo(altered,now);
    expect(second.chosenK).toBe(first.chosenK);
    expect(second.validationBrier).toBe(first.validationBrier);
  });
  it("excludes future even if incorrectly labelled finished",()=>{
    const rows=fixtures(400);
    const initial=compareChronologicalElo(rows,now);
    const future: EloFixture={...rows[0]!,id:"fake-future",
      scheduledAt:"2031-01-01T12:00:00Z",team1Score:2,team2Score:0};
    expect(compareChronologicalElo([...rows,future],now)).toEqual(initial);
  });
  it("does not promote small, untested slices",()=>{
    const r=compareChronologicalElo(fixtures(80),now);
    expect(r.evidencePassed).toBe(false);
    expect(r.testCount).toBeLessThan(60);
    expect(r.reason.length).toBeGreaterThan(0);
  });
});
