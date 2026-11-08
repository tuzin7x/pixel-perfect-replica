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

describe("provider records the real start a few minutes later",()=>{
  const drift={createdAt:"2026-11-02T18:44:20Z",scheduledAt:"2026-11-02T19:42:28Z",
    team1Id:"a",team2Id:"b",snapshot:{team1Id:"a",team2Id:"b",fixtureScheduledAt:"2026-11-02T19:30:00+00:00"}};
  it("accepts a short forward drift for a record made before the planned start",()=>{
    expect(verifyForecastIntegrity(drift)).toEqual({ok:true});
  });
  it("accepts a same-day slip either way when recorded before both starts",()=>{
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-02T19:00:00Z"})).toEqual({ok:true});
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-02T22:31:00Z"})).toEqual({ok:true});
  });
  it("rejects a move above 6h, a record after the planned start, or after the earlier real start",()=>{
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-03T01:31:00Z"}).ok).toBe(false);
    expect(verifyForecastIntegrity({...drift,scheduledAt:"2026-11-02T13:29:00Z"}).ok).toBe(false);
    expect(verifyForecastIntegrity({...drift,createdAt:"2026-11-02T19:35:00Z"}).ok).toBe(false);
    expect(verifyForecastIntegrity({...drift,createdAt:"2026-11-02T18:50:00Z",scheduledAt:"2026-11-02T18:45:00Z"}).ok).toBe(false);
  });
});
