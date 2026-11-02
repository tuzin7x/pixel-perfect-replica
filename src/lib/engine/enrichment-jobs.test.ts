import {describe,expect,it} from "vitest";
import {parseFaceitTeamMetrics} from "./enrichment-jobs.server";
describe("FACEIT team metrics",()=>{
  it("retains only verifiable percentages and match counts",()=>{
    expect(parseFaceitTeamMetrics([
      {name:"Matches",value:"231"},{name:"Win Rate %",value:"62"},
    ])).toEqual({matchesPlayed:231,winRate:.62});
  });
  it("does not fabricate stats from missing payload",()=>{
    expect(parseFaceitTeamMetrics([])).toEqual({matchesPlayed:null,winRate:null});
  });
  it("rejects impossible source metrics",()=>{
    expect(parseFaceitTeamMetrics([
      {name:"Matches",value:"NaN"},{name:"Win Rate %",value:"150"},
    ])).toEqual({matchesPlayed:null,winRate:null});
  });
});
