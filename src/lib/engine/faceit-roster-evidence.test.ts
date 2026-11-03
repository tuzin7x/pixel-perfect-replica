import {describe,expect,it} from "vitest";
import {deriveFaceitRosterEvidence,type SourcedRosterMember,
  type FaceitPlayerObservation} from "./faceit-roster-evidence";
const start="2026-11-02T10:00:00.000Z";
const later="2026-11-02T12:00:00.000Z";
const roster=(n:number,at=start):SourcedRosterMember[]=>Array.from({
  length:n,
},(_,i)=>({teamId:"team-a",playerId:"player-"+i,sourceId:"pandascore",
  observedAt:at,leftAt:null}));
const stats=(n:number,at=start):FaceitPlayerObservation[]=>Array.from({
  length:n,
},(_,i)=>({playerId:"player-"+i,observedAt:at,
  metrics:[{name:"Matches",value:"100"},{name:"Win Rate %",value:"60"}]}));
const now=Date.parse("2026-11-03T14:00:00Z");
describe("auditable as-of FACEIT professional roster strength",()=>{
  it("requires five independently identified players and statistical coverage",()=>{
    expect(deriveFaceitRosterEvidence(roster(4),stats(4),now)).toEqual([]);
    const report=deriveFaceitRosterEvidence(roster(5),stats(5),now);
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({
      teamId:"team-a",matchesPlayed:100,winRate:.6,
      observedAt:start,sourceKind:"player_roster_average",
    });
  });
  it("never backdates a roster that was observed after FACEIT statistics",()=>{
    const report=deriveFaceitRosterEvidence(roster(5,later),stats(5),now);
    expect(report).toHaveLength(1);
    expect(report[0]?.observedAt).toBe(later);
  });
  it("requires source records to be fresh and real, not invented from a nickname",()=>{
    const oldRoster=roster(5,"2026-08-01T00:00:00Z");
    expect(deriveFaceitRosterEvidence(oldRoster,stats(5),now)).toEqual([]);
    expect(deriveFaceitRosterEvidence(roster(5),stats(4),now)).toEqual([]);
    expect(deriveFaceitRosterEvidence(roster(5),stats(5).map(x=>({
      ...x,metrics:[{name:"Matches",value:"5"},
        {name:"Win Rate %",value:"60"}],
    })),now)).toEqual([]);
  });
  it("uses neither future profiles nor the wrong organization's players",()=>{
    const other=roster(5).map(x=>({...x,teamId:"team-b"}));
    const report=deriveFaceitRosterEvidence([...roster(5),...other],
      stats(5),Date.parse("2026-11-01T00:00:00Z"));
    expect(report).toEqual([]);
  });
  it("never uses an unlabeled or departed roster entry",()=>{
    const bad=roster(5).map((x,i)=>i===4?{...x,leftAt:"2026-11-01"}:x);
    expect(deriveFaceitRosterEvidence(bad,stats(5),now)).toEqual([]);
  });
});
