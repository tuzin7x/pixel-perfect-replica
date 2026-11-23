import { describe, expect, it } from "vitest";
import { aggregateFills, type RawFill } from "./live-trades";

const f = (o: Partial<RawFill>): RawFill => ({ tx: "0x1", wallet: "0xa", side: "BUY", token: "t1", condition: "c", outcome: "Revise", size: 10, usd: 5, ts: 1000, matchId: "m", ...o });

describe("live trade feed", () => {
  it("joins the fills of one order into one line and drops trades under US$ 20", () => {
    const out = aggregateFills([f({ usd: 12, size: 15 }), f({ usd: 13, size: 15, ts: 1001 }), f({ tx: "0x2", usd: 19 })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ usd: 25, size: 30, ts: 1001 });
    expect(out[0]!.price).toBeCloseTo(25 / 30);
  });
  it("flags a wallet that bought US$ 150+ in two transactions of the same match", () => {
    const out = aggregateFills([f({ tx: "0x1", usd: 160, size: 320 }), f({ tx: "0x2", usd: 200, size: 400, ts: 2000 }), f({ wallet: "0xb", tx: "0x3", usd: 500, size: 1000 })]);
    expect(out.filter((t) => t.wallet === "0xa").every((t) => t.repeatBig)).toBe(true);
    expect(out.find((t) => t.wallet === "0xb")!.repeatBig).toBe(false);
    expect(out[0]!.ts).toBe(2000);
  });
  it("never flags buys at 97¢+ (settlement after the result)", () => {
    const out = aggregateFills([f({ tx: "0x1", usd: 300, size: 301 }), f({ tx: "0x2", usd: 300, size: 301 })]);
    expect(out.every((t) => !t.repeatBig)).toBe(true);
  });
});
