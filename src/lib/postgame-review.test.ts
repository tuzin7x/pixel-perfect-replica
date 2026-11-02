import {describe,expect,it} from "vitest";
import {explainSettledPick} from "./postgame-review.server";
import type {EloFixture} from "./engine/elo";
const m:EloFixture={id:"m1",team1Id:"a",team2Id:"b",
  team1Score:0,team2Score:2,scheduledAt:"2026-11-09T20:00:00Z",status:"finished",format:"BO3"};
describe("postgame review never invents player performance",()=>{
  it("explains real result and confirmed maps without fake tactical causes",()=>{
    const r=explainSettledPick({fixture:m,
      history:[{...m,id:"past",scheduledAt:"2026-11-08T18:00:00Z"}],
      pickedTeamId:"a",team1Name:"Team A",team2Name:"Team B",probability:.63,
      selectedMode:"analyst",outcome:"lost",
      maps:[{map_id:"Inferno",confirmed:true,team1_score:8,team2_score:13},
        {map_id:"Nuke",confirmed:false,team1_score:0,team2_score:13}],
    });
    expect(r.summary).toContain("não se confirmou");
    expect(r.observed.actualWinnerTeamId).toBe("b");
    expect((r.observed.confirmedMaps as unknown[]).length).toBe(1);
    expect(r.missingEvidence.some(x=>x.includes("jogador"))).toBe(true);
    expect(r.summary.toLowerCase()).not.toContain("cansou");
  });
  it("recognizes wins without rewriting the original probability",()=>{
    const r=explainSettledPick({fixture:m,history:[],pickedTeamId:"b",
      team1Name:"Team A",team2Name:"Team B",probability:.57,
      selectedMode:"sniper",outcome:"won",maps:[]});
    expect(r.summary).toContain("acertou");
    expect(r.observed.predictedProbability).toBe(.57);
  });
});
