import {describe,expect,it} from "vitest";
import {displayMatchStatus,LIVE_STATUS_FRESH_MS,visibleOnMatchBoard} from "./match-status";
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
  it("never guesses a finished game from its age",()=>{
    expect(displayMatchStatus({status:"finished",live_updated_at:null},now)).toBe("finished");
    expect(displayMatchStatus({status:"upcoming",live_updated_at:null},now)).toBe("upcoming");
    expect(displayMatchStatus({status:"live",live_updated_at:"garbage"},now)).toBe("unconfirmed");
  });
});
