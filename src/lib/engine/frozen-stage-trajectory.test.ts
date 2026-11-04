import { describe, expect, it } from "vitest";
import { freezeStageTrajectory } from "./frozen-stage-trajectory";
import type { EloFixture } from "./elo";

const H=3_600_000;
const NOW=Date.parse("2026-11-04T02:00:00Z");
const kickoff=new Date(NOW+5*H).toISOString();
function result(id:string,hoursAgo:number,team1:string,team2:string,winner:string,
  stage:string|null="Group A",tournamentId="event-1",status="finished"):EloFixture {
  return {
    id,tournamentId,stage,status,format:"BO3",
    team1Id:team1,team2Id:team2,scheduledAt:new Date(NOW-hoursAgo*H).toISOString(),
    team1Score:winner===team1?2:1,team2Score:winner===team2?2:1,
  };
}
const target=()=>({
  id:"current",tournamentId:"event-1",stage:"Playoffs",
  team1Id:"A",team2Id:"B",scheduledAt:kickoff,
});

describe("frozen same-tournament stage trends",()=>{
  it("counts only official settled games in the same tournament after the 24h embargo",()=>{
    const games=[
      result("g1",80,"A","C","A","Group A"),
      result("g2",60,"B","C","C","Group Stage"),
      result("p1",45,"A","B","B","Playoffs"),
      result("p2",34,"B","C","B","Playoffs"),
      result("fresh",5,"A","C","A","Group A"),
      result("future",-5,"B","C","B","Playoffs"),
      result("other-event",50,"A","C","A","Playoffs","event-2"),
      result("live",52,"A","B","A","Playoffs","event-1","live"),
      result("unknown",48,"B","C","B","Main Stage"),
      { ...result("partial",47,"A","C","A","Playoffs"),team1Score:1,team2Score:0 },
    ];
    const frozen=freezeStageTrajectory(games,target(),NOW)!;
    expect(frozen).toMatchObject({
      version:"stage-trajectory-v1",tournamentId:"event-1",
      stageAtRecording:"Playoffs",phaseAtRecording:"playoff",
      recordedAt:new Date(NOW).toISOString(),
      resultCutoffAt:new Date(NOW-24*H).toISOString(),
      team1:{group:{played:1,wins:1},playoff:{played:1,wins:0}},
      team2:{group:{played:1,wins:0},playoff:{played:2,wins:2}},
    });
  });
  it("deduplicates provider rows with the same match ID",()=>{
    const game=result("same",48,"A","C","A");
    const frozen=freezeStageTrajectory([game,game],target(),NOW)!;
    expect(frozen.team1.group).toEqual({played:1,wins:1});
  });
  it("uses the recording instant instead of the later scheduled kickoff",()=>{
    const game=result("twelve-hours",12,"A","C","A","Playoffs");
    const frozen=freezeStageTrajectory([game],{...target(),scheduledAt:new Date(NOW+72*H).toISOString()},NOW)!;
    expect(frozen.team1.playoff.played).toBe(0);
  });
  it("does not infer group phase or form when no provider stage exists",()=>{
    const frozen=freezeStageTrajectory([result("unknown",60,"A","C","A",null)],
      {...target(),stage:null},NOW)!;
    expect(frozen.stageAtRecording).toBe(null);
    expect(frozen.phaseAtRecording).toBe("unknown");
    expect(frozen.team1.group.played+frozen.team1.playoff.played).toBe(0);
  });
  it("rejects missing tournament IDs, equal teams and fixtures already started",()=>{
    expect(freezeStageTrajectory([], {...target(),tournamentId:null},NOW)).toBeNull();
    expect(freezeStageTrajectory([], {...target(),team2Id:"A"},NOW)).toBeNull();
    expect(freezeStageTrajectory([], target(),Date.parse(kickoff)+1)).toBeNull();
  });
});
