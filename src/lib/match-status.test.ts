import {describe,expect,it} from "vitest";
import {displayMatchStatus,LIVE_STATUS_FRESH_MS} from "./match-status";
const now=Date.parse("2026-11-02T12:00:00Z");
describe("confirmed live status",()=>{
  it("only shows AO VIVO for recently verified running games",()=>{
    expect(displayMatchStatus({status:"live",live_updated_at:new Date(now-5*60_000).toISOString()},now)).toBe("live");
    expect(displayMatchStatus({status:"live",live_updated_at:new Date(now-LIVE_STATUS_FRESH_MS-1).toISOString()},now)).toBe("unconfirmed");
    expect(displayMatchStatus({status:"live",live_updated_at:null},now)).toBe("unconfirmed");
  });
  it("never guesses a finished game from its age",()=>{
    expect(displayMatchStatus({status:"finished",live_updated_at:null},now)).toBe("finished");
    expect(displayMatchStatus({status:"upcoming",live_updated_at:null},now)).toBe("upcoming");
    expect(displayMatchStatus({status:"live",live_updated_at:"garbage"},now)).toBe("unconfirmed");
  });
});
