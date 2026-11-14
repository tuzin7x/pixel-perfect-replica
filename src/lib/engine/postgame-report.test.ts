import {describe,expect,it} from "vitest";
import {forecastMetrics,postgameReport,resolvedForecastRows,reviewOpinion,targetVerdict,wilson,type ReviewInput} from "./postgame-report";

describe("Wilson interval and 65% target verdict",()=>{
  it("gives a wide interval for 1/1 and no interval for 0 trials",()=>{
    const ci=wilson(1,1)!;
    expect(ci.high).toBe(1);
    expect(ci.low).toBeLessThan(0.25);
    expect(wilson(0,0)).toBeNull();
  });
  it("never claims the 65% target below 30 resolved picks",()=>{
    expect(targetVerdict(10,10)).toBe("insufficient");
    expect(targetVerdict(29,29)).toBe("insufficient");
  });
  it("is above only when the lower bound clears 65%, below when the upper bound misses it",()=>{
    expect(targetVerdict(90,100)).toBe("above");
    expect(targetVerdict(40,100)).toBe("below");
    expect(targetVerdict(65,100)).toBe("inconclusive");
  });
});

describe("postgame report by format",()=>{
  it("splits BO1/BO3/BO5, keeps abstentions and voids out of the winrate",()=>{
    const r=postgameReport([
      {outcome:"won",format:"BO3",kind:"preliminary"},
      {outcome:"lost",format:"BO3",kind:"preliminary"},
      {outcome:"void",format:"BO3",kind:"preliminary"},
      {outcome:"abstained",format:"BO1",kind:"neutral"},
      {outcome:"pending",format:"BO5",kind:"recorded_model"},
    ],[]);
    const bo3=r.formats.find(f=>f.format==="BO3")!;
    expect(bo3.resolved).toBe(2);
    expect(bo3.winrate).toBe(0.5);
    expect(bo3.voids).toBe(1);
    const bo1=r.formats.find(f=>f.format==="BO1")!;
    expect(bo1.winrate).toBeNull();
    expect(bo1.abstained).toBe(1);
    expect(r.all.pending).toBe(1);
    expect(r.all.forecasts.n).toBe(0);
    expect(r.all.forecasts.brier).toBeNull();
  });
  it("computes Brier/log loss only from valid probabilities",()=>{
    const m=forecastMetrics([{p:0.7,outcome:1,format:"BO3"},{p:0.6,outcome:0,format:"BO3"},{p:Number.NaN,outcome:1,format:"BO3"}]);
    expect(m.n).toBe(2);
    expect(m.brier).toBeCloseTo((0.09+0.36)/2,10);
    expect(m.logLoss).toBeCloseTo(-(Math.log(0.7)+Math.log(0.4))/2,10);
    expect(m.calibration.reduce((s,b)=>s+b.count,0)).toBe(2);
  });
});

const base:ReviewInput={outcome:"lost",pickedTeamId:"A",team1Id:"A",team2Id:"B",team1Name:"TYLOO",team2Name:"9z",
  kind:"preliminary",evidenceLevel:1,evidence:["TYLOO: 2 vitórias em 9 séries registradas."],
  inputs:{probability1:null},recordedAt:"2026-11-03T03:00:00Z",scheduledAt:"2026-11-03T05:00:00Z",
  team1Score:0,team2Score:2};

describe("opinion review uses only frozen pre-game evidence",()=>{
  it("explains a miss without inventing causes or probabilities",()=>{
    const r=reviewOpinion(base)!;
    expect(r.verdict).toBe("miss");
    expect(r.headline).toContain("TYLOO 0–2 9z");
    expect(r.preGameEvidence).toEqual(["TYLOO: 2 vitórias em 9 séries registradas."]);
    expect(r.gaps.some(g=>g.includes("Brier"))).toBe(true);
  });
  it("reviews a hit",()=>{
    expect(reviewOpinion({...base,outcome:"won",team1Score:2,team2Score:1})!.verdict).toBe("hit");
  });
  it("void and abstention are never counted as hit or miss",()=>{
    expect(reviewOpinion({...base,outcome:"void"})!.verdict).toBe("void");
    expect(reviewOpinion({...base,outcome:"abstained",pickedTeamId:null})!.verdict).toBe("abstained");
  });
  it("returns nothing while pending or if the record postdates kickoff",()=>{
    expect(reviewOpinion({...base,outcome:"pending"})).toBeNull();
    expect(reviewOpinion({...base,recordedAt:"2026-11-03T06:00:00Z"})).toBeNull();
  });
  it("an abstention without official final score is awaiting, never a result",()=>{
    const r=reviewOpinion({...base,outcome:"abstained",pickedTeamId:null,team1Score:null,team2Score:null,matchStatus:"upcoming"})!;
    expect(r.awaitingResult).toBe(true);
    expect(r.headline).not.toContain("Placar oficial");
    expect(r.headline).not.toContain("Resultado");
    const live=reviewOpinion({...base,outcome:"abstained",pickedTeamId:null,team1Score:1,team2Score:0,matchStatus:"live"})!;
    expect(live.awaitingResult).toBe(true);
    expect(live.headline).not.toContain("1–0");
  });
  it("an abstention on a finished fixture is a resolved review with the official score",()=>{
    const r=reviewOpinion({...base,outcome:"abstained",pickedTeamId:null,matchStatus:"finished"})!;
    expect(r.awaitingResult).toBe(false);
    expect(r.headline).toContain("TYLOO 0–2 9z");
  });
  it("the abstention headline gives the recorded cause, never 'falta de dado' (review of audit Z4, R29)",()=>{
    const ab=(inputs:unknown)=>reviewOpinion({...base,outcome:"abstained",pickedTeamId:null,matchStatus:"finished",inputs})!.headline;
    expect(ab({marketGate:{reason:"no_polymarket_odd",side:"team1"}})).toContain("sem odd verificada na Polymarket");
    expect(ab({unavailable:["ml","elo"]})).toContain("modelo indisponível até 1 h antes (ML, Elo)");
    expect(ab({unavailable:[]})).toContain("nenhum lado passou os limites do palpite");      // p10: all models present
    expect(ab({})).toContain("não guarda o motivo da abstenção");                              // before p10: unknown
    expect(ab({})).not.toContain("nenhum lado passou");
    for(const h of [ab({marketGate:{reason:"no_polymarket_odd"}}),ab({unavailable:["ml"]}),ab({})])
      expect(h).not.toMatch(/por falta de dado/);
    expect(ab({marketGate:{reason:"no_polymarket_odd",side:"team1"}})).not.toMatch(/TYLOO \(|team1/); // never the audit side
    // An Elo missing for a short history IS a lack of team data: no claim either way (review 2026-11-14).
    expect(ab({unavailable:["elo"]})).not.toMatch(/falta de dados/);
  });
});

// The report used to read the outcome from the fixture's slot 1
// (`actual_winner_team_id === match.team1_id`), which inverts a forecast whose
// two teams the provider swapped after the record.
describe("resolvedForecastRows follows the snapshot's team 1",()=>{
  const row={created_at:"2026-11-07T16:52:10Z",team1_win_prob:"0.6311653026761107",
    actual_winner_team_id:"tlr",snapshot_team1_id:"tlr",snapshot_team2_id:"dnk",
    match:{format:"BO3",scheduled_at:"2026-11-07T17:58:29Z"}};
  it("scores by the frozen pair whatever the fixture's current slots are",()=>{
    const {forecasts,excluded}=resolvedForecastRows([row,{...row,actual_winner_team_id:"dnk"}]);
    expect(excluded).toBe(0);
    expect(forecasts).toEqual([{p:0.6311653026761107,outcome:1,format:"BO3"},
      {p:0.6311653026761107,outcome:0,format:"BO3"}]);
    expect(forecastMetrics(forecasts).brier).toBeCloseTo((0.13603903395000502+0.39836963930222646)/2,12);
  });
  it("excludes and counts what cannot be oriented or was not pre-game",()=>{
    const {forecasts,excluded}=resolvedForecastRows([
      {...row,actual_winner_team_id:"third"},
      {...row,snapshot_team1_id:null},
      {...row,snapshot_team2_id:undefined},
      {...row,created_at:"2026-11-07T18:00:00Z"},
      {...row,match:null},
      {...row,team1_win_prob:"x"},
    ]);
    expect(forecasts).toEqual([]);
    expect(excluded).toBe(6);
  });
});
