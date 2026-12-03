import { describe, expect, it } from "vitest";
import { contractProbability, exitValue, modelMapPrior, siblingMarket } from "./sevenx-markets";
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
  it("can lock profit or cut a loss and rejects thin or inferior sale offers", () => {
    const row={odds:2,bid:.7,depth:100,probability:.45,stakeCents:2000};
    expect(exitValue(row)!.gain).toBeGreaterThan(0);
    expect(exitValue({...row,bid:.36,probability:.15})!.gain).toBeLessThan(0);
    expect(exitValue({...row,depth:4})).toBeNull();
    expect(exitValue({...row,probability:.8})).toBeNull();
  });
});
