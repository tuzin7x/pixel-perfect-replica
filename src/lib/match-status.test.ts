import {describe,expect,it} from "vitest";
import {displayMatchStatus,LIVE_STATUS_FRESH_MS,visibleOnMatchBoard,seriesHasWinner,matchSeriesScore} from "./match-status";
const now=Date.parse("2026-11-02T12:00:00Z");
describe("confirmed live status",()=>{
  it("only shows AO VIVO for recently verified running games",()=>{
    expect(displayMatchStatus({status:"live",live_updated_at:new Date(now-5*60_000).toISOString()},now)).toBe("live");
    expect(displayMatchStatus({status:"live",live_updated_at:new Date(now-LIVE_STATUS_FRESH_MS-1).toISOString()},now)).toBe("unconfirmed");
    expect(displayMatchStatus({status:"live",live_updated_at:null},now)).toBe("unconfirmed");
  });
  it("removes finished and unconfirmed games from the dashboard completely",()=>{
    expect(visibleOnMatchBoard({status:"finished",live_updated_at:null,scheduled_at:null},now)).toBe(false);
    expect(visibleOnMatchBoard({status:"live",live_updated_at:new Date(now-LIVE_STATUS_FRESH_MS-1).toISOString(),scheduled_at:null},now)).toBe(false);
    expect(visibleOnMatchBoard({status:"live",live_updated_at:new Date(now-5*60_000).toISOString(),scheduled_at:new Date(now-10*60_000).toISOString()},now)).toBe(true);
    expect(visibleOnMatchBoard({status:"live",live_updated_at:new Date(now-60_000).toISOString(),scheduled_at:new Date(now-13*60*60_000).toISOString()},now)).toBe(false);
  });
  it("hides overdue upcoming games without falsely writing a final result",()=>{
    expect(visibleOnMatchBoard({status:"upcoming",live_updated_at:null,scheduled_at:new Date(now-8*60*60_000).toISOString()},now)).toBe(false);
    expect(visibleOnMatchBoard({status:"upcoming",live_updated_at:null,scheduled_at:new Date(now-20*60_000).toISOString()},now)).toBe(true);
  });
  it("hides BO1, BO3 and BO5 when a team has enough map victories",()=>{
    expect(seriesHasWinner({format:"BO3",team1_score:2,team2_score:1})).toBe(true);
    expect(seriesHasWinner({format:"BO5",team1_score:2,team2_score:2})).toBe(false);
    expect(seriesHasWinner({format:"BO5",team1_score:3,team2_score:2})).toBe(true);
    expect(seriesHasWinner({format:"BO1",team1_score:0,team2_score:1})).toBe(true);
    expect(seriesHasWinner({format:"BO3",team1_score:1,team2_score:1})).toBe(false);
    expect(seriesHasWinner({format:"BO3",team1_score:null,team2_score:null})).toBe(false);
    expect(displayMatchStatus({status:"live",live_updated_at:new Date(now-60_000).toISOString(),format:"BO3",team1_score:2,team2_score:0},now)).toBe("finished");
    expect(visibleOnMatchBoard({
      status:"live",live_updated_at:new Date(now-60_000).toISOString(),
      scheduled_at:new Date(now-60*60_000).toISOString(),
      format:"BO3",team1_score:2,team2_score:0,
    },now)).toBe(false);
  });
  it("shows VS instead of placeholder scores until a verified series begins",()=>{
    const zero={team1_score:0,team2_score:0,live_updated_at:null};
    expect(matchSeriesScore({...zero,status:"upcoming"},now)).toBe("VS");
    expect(matchSeriesScore({...zero,status:"postponed"},now)).toBe("VS");
    expect(matchSeriesScore({...zero,status:"cancelled"},now)).toBe("VS");
    expect(matchSeriesScore({...zero,status:"live"},now)).toBe("VS");
    expect(matchSeriesScore({...zero,status:"live",live_updated_at:new Date(now-1000).toISOString()},now)).toBe("0 : 0");
    expect(matchSeriesScore({...zero,status:"finished"},now)).toBe("0 : 0");
    expect(matchSeriesScore({...zero,status:"live",live_updated_at:new Date(now-1000).toISOString(),
      team2_score:null},now)).toBe("VS");
  });
  it("does not hide live matches or claim completion from impossible scores",()=>{
    for (const [a,b] of [[2,null],[2,-1],[2,2],[3,1]] as const) {
      const match={status:"live",live_updated_at:new Date(now-1000).toISOString(),
        scheduled_at:new Date(now-60_000).toISOString(),format:"BO3",
        team1_score:a,team2_score:b};
      expect(seriesHasWinner(match)).toBe(false);
      expect(displayMatchStatus(match,now)).toBe("live");
      expect(visibleOnMatchBoard(match,now)).toBe(true);
    }
  });
  it("keeps postponed fixtures with no time on the board",()=>{
    expect(visibleOnMatchBoard({status:"postponed",scheduled_at:null,live_updated_at:null,
      team1_score:0,team2_score:0},now)).toBe(true);
  });
  it("never guesses a finished game from its age",()=>{
    expect(displayMatchStatus({status:"finished",live_updated_at:null},now)).toBe("finished");
    expect(displayMatchStatus({status:"upcoming",live_updated_at:null},now)).toBe("upcoming");
    expect(displayMatchStatus({status:"live",live_updated_at:"garbage"},now)).toBe("unconfirmed");
  });
});
