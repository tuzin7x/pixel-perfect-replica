import {describe,it,expect} from "vitest";
import {verifyForecastIntegrity} from "./forecast-integrity";
const valid={
  createdAt:"2026-11-02T10:00:00Z",
  scheduledAt:"2026-11-03T19:00:00Z",
  team1Id:"team-alpha",team2Id:"team-beta",
  snapshot:{team1Id:"team-alpha",team2Id:"team-beta",
    fixtureScheduledAt:"2026-11-03T19:00:00Z"},
};
describe("immutable model input and official fixture reconciliation",()=>{
  it("settles a correctly linked pregame forecast",()=>{
    expect(verifyForecastIntegrity(valid)).toEqual({ok:true});
  });
  it("does not score swapped team slots as a successful forecast",()=>{
    expect(verifyForecastIntegrity({...valid,
      team1Id:"team-beta",team2Id:"team-alpha"}))
      .toEqual({ok:false,reason:"team_reassigned"});
  });
  it("does not grade a changed fixture kickoff against earlier features",()=>{
    expect(verifyForecastIntegrity({...valid,
      scheduledAt:"2026-11-04T19:00:00Z"}))
      .toEqual({ok:false,reason:"kickoff_changed"});
  });
  it("rejects predictions made after kickoff even when tagged pre-match",()=>{
    expect(verifyForecastIntegrity({...valid,
      createdAt:"2026-11-03T19:00:30Z"}))
      .toEqual({ok:false,reason:"recorded_after_kickoff"});
  });
  it("refuses scoring records without immutable team IDs",()=>{
    expect(verifyForecastIntegrity({...valid,snapshot:{}}))
      .toEqual({ok:false,reason:"missing_snapshot"});
    expect(verifyForecastIntegrity({...valid,snapshot:null}))
      .toEqual({ok:false,reason:"missing_snapshot"});
  });
  it("compares timestamps as instants instead of their written timezones",()=>{
    expect(verifyForecastIntegrity({...valid,
      scheduledAt:"2026-11-03T16:00:00-03:00"})).toEqual({ok:true});
  });
});
