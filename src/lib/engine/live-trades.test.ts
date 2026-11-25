import { describe, expect, it } from "vitest";
import { aggregateFills, type RawFill } from "./live-trades";

const f = (o: Partial<RawFill>): RawFill => ({ tx: "0x1", wallet: "0xa", side: "BUY", token: "t1", condition: "c", outcome: "Revise", size: 10, usd: 5, ts: 1000, matchId: "m", ...o });

describe("live trade feed", () => {
  it("joins the fills of one order into one line and ignores movements under US$ 100", () => {
    const out = aggregateFills([f({ usd: 60, size: 120 }), f({ usd: 65, size: 130, ts: 1001 }), f({ tx: "0x2", usd: 99 })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ usd: 125, size: 250, ts: 1001 });
    expect(out[0]!.price).toBeCloseTo(0.5);
  });
  it("shows the position before and after each movement, small earlier buys included", () => {
    const out = aggregateFills([
      f({ tx: "0x1", usd: 50, ts: 1 }), f({ tx: "0x2", usd: 400, ts: 2 }), f({ tx: "0x3", usd: 125, ts: 3 }),
      f({ tx: "0x4", usd: 200, ts: 4, side: "SELL" }), f({ tx: "0x5", usd: 300, ts: 5, token: "t2", outcome: "Other" }),
    ]);
    const by = Object.fromEntries(out.map((t) => [t.tx, t]));
    expect(by["0x1"]).toBeUndefined();
    expect(by["0x2"]).toMatchObject({ prevUsd: 50, totalUsd: 450 });
    expect(by["0x3"]).toMatchObject({ prevUsd: 450, totalUsd: 575 });
    expect(by["0x4"]).toMatchObject({ side: "SELL", prevUsd: 575, totalUsd: 375 });
    // Another outcome of the same market is a separate position.
    expect(by["0x5"]).toMatchObject({ prevUsd: 0, totalUsd: 300 });
  });
  it("uses the wallet's older history when it is passed apart from the shown window", () => {
    const recent = [f({ tx: "0x9", usd: 125, ts: 10 })];
    const out = aggregateFills(recent, undefined, 80, [f({ tx: "0x8", usd: 450, ts: 5 }), ...recent]);
    expect(out[0]).toMatchObject({ prevUsd: 450, totalUsd: 575 });
  });
});
