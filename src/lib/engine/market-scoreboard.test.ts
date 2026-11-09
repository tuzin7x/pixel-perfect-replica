import { describe, expect, it } from "vitest";
import { closingSnapshots, marketFairForPick, marketScoreboard } from "./market-scoreboard";

describe("marketScoreboard", () => {
  it("compares the bot's hits and log loss with the market's on the same picks", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => ({ botP: 0.6, marketP: 0.8, won: true })),
      { botP: 0.6, marketP: 0.8, won: false },
    ];
    const s = marketScoreboard(rows);
    expect(s).toMatchObject({ n: 5, hits: 4, hitRate: 0.8 });
    expect(s.marketExpectedHits).toBeCloseTo(4);
    expect(s.marketExpectedRate).toBeCloseTo(0.8);
    expect(s.botLogLoss!).toBeCloseTo(0.592, 2);
    expect(s.marketLogLoss!).toBeCloseTo(0.500, 2);
    expect(s.deltaLogLoss!.mean).toBeCloseTo(0.092, 2);
    expect(s.verdict).toBe("amostra_insuficiente");
    expect(s.hitRateCi).not.toBeNull();
  });
  it("is empty without valid rows", () => {
    expect(marketScoreboard([{ botP: 1, marketP: 0.5, won: true }])).toMatchObject({ n: 0, hitRate: null, botLogLoss: null, deltaLogLoss: null, verdict: "amostra_insuficiente" });
  });
  it("concludes only when the paired IC95 excludes zero, with a reproducible interval", () => {
    const worse = Array.from({ length: 100 }, (_, i) => ({ botP: 0.55, marketP: 0.75, won: i % 5 !== 0, day: "d" + Math.floor(i / 3) }));
    const a = marketScoreboard(worse), b = marketScoreboard(worse);
    expect(a.deltaLogLoss).toEqual(b.deltaLogLoss);
    expect(a.deltaLogLoss!.lower).toBeLessThan(a.deltaLogLoss!.upper);
    expect(a.verdict).toBe("mercado_melhor");
    const coin = Array.from({ length: 60 }, (_, i) => ({ botP: 0.6, marketP: 0.6, won: i % 2 === 0 }));
    expect(marketScoreboard(coin).verdict).toBe("inconclusivo");
  });
});

describe("closingSnapshots", () => {
  it("keeps the last tradeable quote observed before kickoff", () => {
    const k = "2026-11-09T20:00:00Z";
    const m = closingSnapshots([
      { match_id: "a", observed_at: "2026-11-09T19:00:00Z", scheduled_at: k, tradeable: true },
      { match_id: "a", observed_at: "2026-11-09T19:50:00Z", scheduled_at: k, tradeable: false },
      { match_id: "a", observed_at: "2026-11-09T20:05:00Z", scheduled_at: k, tradeable: true },
      { match_id: "a", observed_at: "2026-11-09T19:40:00Z", scheduled_at: k, tradeable: true },
    ]);
    expect(m.get("a")!.observed_at).toBe("2026-11-09T19:40:00Z");
    expect(closingSnapshots([{ match_id: "a", observed_at: "2026-11-09T19:40:00Z", scheduled_at: k }], () => "2026-11-09T19:30:00Z").size).toBe(0);
  });
});

describe("marketFairForPick", () => {
  const snap = { team1_id: "a", team2_id: "b", team1_ask: 0.62, team1_bid: 0.58, team2_ask: 0.42, team2_bid: 0.38 };
  it("normalises the two midpoints and orients them to the picked team", () => {
    expect(marketFairForPick(snap, "a")).toBeCloseTo(0.6);
    expect(marketFairForPick(snap, "b")).toBeCloseTo(0.4);
    expect(marketFairForPick(snap, "z")).toBeNull();
  });
  it("rejects empty or wide books", () => {
    expect(marketFairForPick({ ...snap, team1_ask: 0.95, team1_bid: 0.05 }, "a")).toBeNull();
    expect(marketFairForPick({ ...snap, team2_bid: null }, "a")).toBeNull();
  });
});
