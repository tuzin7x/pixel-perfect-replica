import {describe,expect,it} from "vitest";
import {summarizeByFormat,ledgerCoverage,normalizeFormat} from "./ledger-summary";
import {officialWinner,pickSettlementDecision} from "./settlement";

describe("Bot WinRate per format",()=>{
  it("winrate ignores void, pending and abstained rows",()=>{
    const {formats}=summarizeByFormat([
      {outcome:"won",format:"BO3"},{outcome:"lost",format:"bo3"},{outcome:"won",format:"BO3"},
      {outcome:"void",format:"BO3"},{outcome:"pending",format:"BO3"},{outcome:"abstained",format:"BO3"},
    ]);
    const bo3=formats.find(f=>f.format==="BO3")!;
    expect(bo3.resolved).toBe(3);
    expect(bo3.winrate).toBeCloseTo(2/3);
    expect(bo3.voids).toBe(1);expect(bo3.pending).toBe(1);expect(bo3.abstained).toBe(1);
  });
  it("no resolved picks gives null winrate, never 0%",()=>{
    const {formats}=summarizeByFormat([{outcome:"pending",format:"BO1"}]);
    for(const f of formats)expect(f.winrate).toBeNull();
    expect(formats.map(f=>f.format)).toEqual(["BO1","BO3","BO5"]);
  });
  it("units and ROI only from picks with a real stake",()=>{
    const {formats}=summarizeByFormat([
      {outcome:"won",format:"BO1",stake:1,profit:0.8},
      {outcome:"lost",format:"BO1",stake:0,profit:0},
      {outcome:"won",format:"BO1",stake:null,profit:null},
    ]);
    const bo1=formats.find(f=>f.format==="BO1")!;
    expect(bo1.winrate).toBeCloseTo(2/3);
    expect(bo1.priced).toBe(1);expect(bo1.units).toBeCloseTo(0.8);expect(bo1.roi).toBeCloseTo(0.8);
    const bo5=formats.find(f=>f.format==="BO5")!;
    expect(bo5.units).toBeNull();expect(bo5.roi).toBeNull();
  });
  it("unknown formats are reported separately",()=>{
    expect(normalizeFormat("bo7")).toBe("unknown");
    const {formats}=summarizeByFormat([{outcome:"won",format:null}]);
    expect(formats.at(-1)?.format).toBe("unknown");
  });
  it("coverage counts only eligible finished fixtures that had a pick",()=>{
    expect(ledgerCoverage(["a","b","c","c"],["a","x"])).toEqual({eligible:3,withPick:1,withoutPick:2,pct:1/3});
    expect(ledgerCoverage([],["a"]).pct).toBeNull();
  });
});

describe("official result requires a valid format",()=>{
  const base={status:"finished",scheduled_at:"2026-11-03T04:30:00Z",team1_id:"A",team2_id:"B"};
  it("BO1 1-0, BO3 2-0 / 2-1, BO5 3-x settle",()=>{
    expect(officialWinner({...base,format:"BO1",team1_score:1,team2_score:0})).toBe("A");
    expect(officialWinner({...base,format:"BO3",team1_score:0,team2_score:2})).toBe("B");
    expect(officialWinner({...base,format:"BO3",team1_score:2,team2_score:1})).toBe("A");
    expect(officialWinner({...base,format:"BO5",team1_score:1,team2_score:3})).toBe("B");
  });
  it("missing/invalid format or partial score never settles",()=>{
    expect(officialWinner({...base,format:null,team1_score:1,team2_score:0})).toBeNull();
    expect(officialWinner({...base,format:"BO7",team1_score:4,team2_score:0})).toBeNull();
    expect(officialWinner({...base,format:"BO3",team1_score:1,team2_score:0})).toBeNull();
    expect(officialWinner({...base,format:"BO5",team1_score:2,team2_score:2})).toBeNull();
  });
  const pick={predicted_team_id:"A",scheduled_at:"2026-11-03T04:30:00Z",
    created_at:"2026-11-03T03:14:24Z",team1_id:"A",team2_id:"B"};
  it("late official result: pick recorded before kickoff with real start drift settles",()=>{
    const d=pickSettlementDecision(pick,{...base,scheduled_at:"2026-11-03T04:34:05Z",format:"BO3",team1_score:2,team2_score:0});
    expect(d).toEqual({action:"settle",winnerTeamId:"A"});
  });
  it("cancelled voids, live waits, invalid format waits",()=>{
    expect(pickSettlementDecision(pick,{...base,status:"cancelled",format:"BO3",team1_score:null,team2_score:null}).action).toBe("void");
    expect(pickSettlementDecision(pick,{...base,status:"live",format:"BO3",team1_score:1,team2_score:0}).action).toBe("wait");
    expect(pickSettlementDecision(pick,{...base,format:null,team1_score:1,team2_score:0}).action).toBe("wait");
  });
  it("forfeit with 0-0 or swapped opponent never counts as a win",()=>{
    expect(pickSettlementDecision(pick,{...base,format:"BO3",team1_score:0,team2_score:0}).action).toBe("wait");
    expect(pickSettlementDecision(pick,{...base,team2_id:"C",format:"BO3",team1_score:2,team2_score:0}).action).toBe("void");
  });
});
