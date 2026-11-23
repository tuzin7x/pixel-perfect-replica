import { describe, expect, it } from "vitest";
import { radarBand, terminalCompositeScore } from "./terminal-composite-score";
const now = Date.parse("2026-11-21T12:00:00Z");
const at = (mins: number) => new Date(now - mins * 60_000).toISOString();
const trades = [5, ...Array.from({ length: 8 }, (_, i) => 16 + i * 15)].map((mins, i) => ({
  timestamp: at(mins),
  value_usd: i ? 100 : 200,
  wallet_id: "observed-1",
}));
const opening = { observedAt: at(65), mid1: 0.5, mid2: 0.5 };
const latest = { observedAt: at(1), mid1: 0.6, mid2: 0.4 };
const timing = {
  from: at(20),
  through: at(0),
  largeTradeUsd: 150,
  events: [{ occurredAt: at(1), sourceUrl: "https://example.test/event" }],
};
describe("terminal composite score", () => {
  it("weights all four evidence components when complete", () => {
    const score = terminalCompositeScore({ asOf: now, trades, opening, latest, timing });
    expect(score.score).toBe(100);
    expect(score.components.volume).toBe(100);
    expect(score.components.timing).toBe(100);
    expect(score.band).toBe("Crítica");
  });
  it("recuses incomplete baseline, unknown wallet identities, stale prices and missing events coverage", () => {
    expect(
      terminalCompositeScore({ asOf: now, trades: trades.slice(0, 4), opening, latest }).score,
    ).toBeNull();
    const incomplete = terminalCompositeScore({
      asOf: now,
      trades: [{ ...trades[0]!, wallet_id: null }, ...trades.slice(1)],
      opening,
      latest: { ...latest, observedAt: at(16) },
      timing: { ...timing, through: at(1) },
    });
    expect(incomplete.components).toMatchObject({
      volume: 100,
      concentration: null,
      odds: null,
      timing: null,
    });
    expect(incomplete.band).toBeNull();
  });
  it("ignores future events and uses only the top three wallets", () => {
    const rows = Array.from({ length: 4 }, (_, i) => ({
      timestamp: at(3),
      value_usd: 50,
      wallet_id: `w${i}`,
    }));
    const result = terminalCompositeScore({
      asOf: now,
      trades: rows,
      timing: {
        ...timing,
        largeTradeUsd: 50,
        events: [{ occurredAt: at(-1), sourceUrl: "https://example.test/event" }],
      },
    });
    expect(result.components).toMatchObject({ timing: 0, concentration: 75 });
    expect([49, 50, 69, 70, 84, 85].map(radarBand)).toEqual([
      "Normal",
      "Atenção",
      "Atenção",
      "Relevante",
      "Relevante",
      "Crítica",
    ]);
  });
});
