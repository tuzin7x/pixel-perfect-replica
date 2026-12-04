import { describe, expect, it } from "vitest";
import { contractProbability, deathByScore, exitValue, modelMapPrior, siblingMarket } from "./sevenx-markets";
import { parseEventMarkets } from "../polymarket/event-markets";

describe("7x position management", () => {
  it("aligns real market labels with their exact tokens and the handicap side", () => {
    const a="1".repeat(40),b="2".repeat(40);
    const [parsed]=parseEventMarkets({markets:[{
      conditionId:"0x"+"b".repeat(64),groupItemTitle:"Map Handicap: B (-1.5) vs A (+1.5)",
      question:"Counter-Strike (BO3) · Map Handicap", outcomes:'["B","A"]',clobTokenIds:[b,a],
    }]});
    const m=siblingMarket(parsed!,[["A"],["B"]]);
    expect(m?.contract).toEqual({kind:"handicap",line:1.5});
    expect(m?.tokens).toEqual([a,b]);
    expect(m?.picks).toEqual(["A +1.5","B -1.5"]);
  });
  it("projects total maps and uses the current map chance only in the current map", () => {
    const board={bestOf:3,score1:0,score2:0,map1:.5};
    expect(contractProbability({kind:"total",line:2.5},board)).toBeCloseTo(.5);
    expect(contractProbability({kind:"handicap",line:-1.5},board)).toBeCloseTo(.25);
    expect(contractProbability({kind:"map",slot:2},{...board,score1:1,currentMap1:.82})).toBeCloseTo(.82);
    expect(contractProbability({kind:"map",slot:1},{...board,score1:1,currentMap1:.82})).toBeNull();
    const map1=modelMapPrior(.7,5);
    expect(contractProbability({kind:"series"},{...board,bestOf:5,map1})).toBeCloseTo(.7,4);
  });
  it("only sells a position on the verge of death, never to lock profit", () => {
    const row={odds:2,bid:.09,depth:200,probability:.01,stakeCents:2000};
    expect(exitValue(row)!.gain).toBeLessThan(0);
    expect(exitValue({...row,bid:.7,probability:.45})).toBeNull();
    expect(exitValue({...row,bid:.15,probability:.01})).toBeNull();
    expect(exitValue({...row,probability:.08})).toBeNull();
    expect(exitValue({...row,depth:4})).toBeNull();
    const s={contract:{kind:"series"} as const,bestOf:3,slot:1 as const,series1:0,series2:1,round1:4,round2:12};
    expect(deathByScore(s)).toBe(true);
    expect(deathByScore({...s,round1:6})).toBe(false);
    expect(deathByScore({...s,round2:11,round1:2})).toBe(false);
    expect(deathByScore({...s,series2:0})).toBe(false);
    expect(deathByScore({...s,slot:2,round1:12,round2:4,series1:1,series2:0})).toBe(true);
    expect(deathByScore({...s,contract:{kind:"map",slot:2}})).toBe(true);
    expect(deathByScore({...s,contract:{kind:"map",slot:3}})).toBe(false);
    expect(deathByScore({...s,contract:{kind:"total",line:2.5}})).toBe(false);
  });
});
