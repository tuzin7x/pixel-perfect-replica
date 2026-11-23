import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { closePForTeam, closingFromTicks } from "./engine/market-close";
import { clvNet } from "./engine/value-ledger";
import { clv as oldGrossClv } from "./engine/clv";

/** Profitability review 2026-11-14: the owner's "CLV médio" tile used its own close (raw midpoint of the
 * picked side's last tick before kickoff, no 30-min window, no de-vig) and no fee. R47 / engine AGENTS:
 * one closing price everywhere (`closingFromTicks` via `loadMarketCloses`), and money numbers net of the fee. */
const tick = (at: string, a1: number, b1: number, a2: number, b2: number, tradeable = true) => ({
  match_id: "m1", observed_at: at, tradeable, team1_id: "A", team2_id: "B", team1_ask: a1, team1_bid: b1, team2_ask: a2, team2_bid: b2,
});

describe("one closing price and net CLV for the owner's tile", () => {
  it("R47 close (de-vigged, <= 30 min before the real start) and the fee change the reading", () => {
    const start = "2026-11-14T18:00:00Z";
    const ticks = [tick("2026-11-14T17:40:00Z", 0.62, 0.6, 0.42, 0.4), tick("2026-11-14T17:58:00Z", 0.7, 0.62, 0.4, 0.3, false)];
    const close = closingFromTicks(ticks, start)!;
    expect(close.observedAt).toBe("2026-11-14T17:40:00Z");                 // the untradeable last tick is not a price
    const fair = closePForTeam(close, "A")!;
    expect(fair).toBeCloseTo(0.61 / (0.61 + 0.41), 6);                      // de-vigged, not the raw 0,61
    const odd = 1 / 0.55;                                                    // recorded entry at ask 0,55
    expect(clvNet(1 / odd, fair)).toBeCloseTo(fair / (0.55 + 0.05 * 0.55 * 0.45) - 1, 6);
    expect(oldGrossClv(odd, 0.66)).not.toBeCloseTo(clvNet(1 / odd, fair)!, 2); // what the old reading could show
  });

  it("the endpoint reads the R47 close and the net CLV (no private close left)", () => {
    const src = readFileSync("src/lib/opinions/pregame-opinions.functions.ts", "utf8");
    expect(src).toContain("loadMarketCloses(");
    expect(src).toContain("clvNet(");
    expect(src).not.toContain("fairPrice(");
    expect(readFileSync("src/components/bot-winrate-summary.tsx", "utf8")).toContain("CLV líquido médio (fechamento oficial)");
    expect(readFileSync("src/components/model-quality-panel.tsx", "utf8")).not.toContain("CLV do movimento");
  });
});
