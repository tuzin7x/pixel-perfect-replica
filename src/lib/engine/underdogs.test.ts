import { describe, expect, it } from "vitest";
import { analyzeUnderdogCandidates } from "./underdogs";
const now=Date.parse("2026-11-02T12:00:00Z");
const fixture={id:"match-1",status:"upcoming",scheduledAt:"2026-11-03T12:00:00Z",
  team1Id:"l",team2Id:"m",team1Name:"Legacy",team2Name:"The MongolZ"};
const ranking={publishedOn:"2026-10-05",sourceUrl:"https://example.test/official",
  teams:[{name:"Legacy",position:5,points:1900},{name:"The MongolZ",position:40,points:1300}]};
const estimate={matchId:"match-1",probability1:.39,sufficientData:true,team1Games:12,team2Games:16};
describe("real underdog detector",()=>{
  it("identifies a lower VRS team favored by model even against a popular favorite",()=>{
    const r=analyzeUnderdogCandidates({fixtures:[fixture],predictions:[estimate],ranking,now});
    expect(r).toHaveLength(1);
    expect(r[0]?.teamName).toBe("The MongolZ");
    expect(r[0]?.probability).toBeCloseTo(.61);
    expect(r[0]?.kind).toBe("model_contradicts_valve");
  });
  it("shows plausible lower-ranked underdogs with model probability below 50%",()=>{
    const r=analyzeUnderdogCandidates({fixtures:[fixture],
      predictions:[{...estimate,probability1:.64}],ranking,now});
    expect(r[0]?.kind).toBe("competitive_underdog");
    expect(r[0]?.probability).toBeCloseTo(.36);
  });
  it("rejects stale rankings, unfinished training, unknown teams or old matches",()=>{
    expect(analyzeUnderdogCandidates({fixtures:[fixture],predictions:[estimate],
      ranking:{...ranking,publishedOn:"2026-06-01"},now})).toHaveLength(0);
    expect(analyzeUnderdogCandidates({fixtures:[fixture],predictions:[{...estimate,sufficientData:false}],
      ranking,now})).toHaveLength(0);
    expect(analyzeUnderdogCandidates({fixtures:[{...fixture,status:"live"}],
      predictions:[estimate],ranking,now})).toHaveLength(0);
  });
});
