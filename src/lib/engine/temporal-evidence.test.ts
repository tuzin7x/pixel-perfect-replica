import {describe,it,expect} from "vitest";
import {asOfTeamFeatures,externalDiff,type HistoricalObservation} from "./temporal-evidence";
const kickoff="2026-11-10T12:00:00Z";
const record:HistoricalObservation={
  teamId:"a",source:"faceit",metric:"win_rate",value:.65,
  observedAt:"2026-11-07T12:00:00Z",availableAt:"2026-11-08T00:00:00Z",
  verifiedAt:"2026-11-08T00:00:00Z",sampleSize:40,
};
describe("temporal external evidence - no future leakage",()=>{
  it("accepts only verified dated facts before 24 hour embargo",()=>{
    expect(asOfTeamFeatures([record],"a",kickoff).faceitWinRate).toBe(.65);
    expect(asOfTeamFeatures([record],"b",kickoff).observations).toBe(0);
  });
  it("rejects FACEIT facts captured after kickoff and retrospectively uploaded Awpy",()=>{
    expect(asOfTeamFeatures([{...record,availableAt:"2026-11-10T15:00:00Z"}],"a",kickoff).observations).toBe(0);
    expect(asOfTeamFeatures([{...record,verifiedAt:null}],"a",kickoff).observations).toBe(0);
    expect(asOfTeamFeatures([{...record,source:"awpy",metric:"adr",value:80,
      availableAt:"2026-11-11T00:00:00Z",observedAt:"2026-11-08T00:00:00Z"}],"a",kickoff).awpyAdr).toBeNull();
  });
  it("refuses dubious sample sizes and future event dates",()=>{
    expect(asOfTeamFeatures([{...record,sampleSize:1}],"a",kickoff).observations).toBe(0);
    expect(asOfTeamFeatures([{...record,observedAt:"2026-11-09T00:00:00Z"}],"a",kickoff).observations).toBe(0);
  });
  it("does not fabricate an external advantage if only one team is mapped",()=>{
    const a=asOfTeamFeatures([record],"a",kickoff);
    const b=asOfTeamFeatures([record],"b",kickoff);
    expect(externalDiff(a,b)).toEqual({faceit:0,awpy:0,bothVerified:false});
  });
});
