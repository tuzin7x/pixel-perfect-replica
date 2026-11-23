import { describe, expect, it } from "vitest";
import type { ObservedMarketTrade } from "./live-market-board";
import type { LargeMovement } from "@/features/terminal/lib/terminal-large-movements";
import { buildFixersPhaseReport } from "./fixers-phase-report";

const condition = "0x" + "a".repeat(64);
const other = "0x" + "b".repeat(64);
const wallet = "0x" + "1".repeat(40);
const kickoff = Date.parse("2026-11-23T19:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const asOf = kickoff + 45 * 60_000;
function fill(
  id: string, offsetMinutes: number, side: string, outcome: string,
  value: unknown, extra: Partial<ObservedMarketTrade> = {},
): ObservedMarketTrade {
  return {
    id, condition_id: condition, timestamp: iso(kickoff + offsetMinutes * 60_000),
    side, outcome, value_usd: value, wallet_id: "w1",
    wallet: { address: wallet, alias: "Carteira 1" }, ...extra,
  };
}
function movement(
  id: string, offsetMinutes: number, kind: LargeMovement["kind"],
): LargeMovement {
  return {
    id, kind, conditionId: condition, walletIds: ["w1"],
    at: iso(kickoff + offsetMinutes * 60_000), valueUsd: 1900,
    tradeIds: ["h1"], coverage: "trades",
  };
}
const input = {
  conditionId: condition, scheduledAt: iso(kickoff), matchStatus: "live",
  asOf, minUsd: 1000, movements: [] as LargeMovement[],
  trades: [] as ObservedMarketTrade[],
};

describe("Fixers evidence timeline per market", () => {
  it("reconstructs hours, minutes and live phases without mixing markets", () => {
    const rows = [
      fill("h1", -80, "BUY", "Equipe A", 1300),
      fill("h2", -60, "BUY", "Equipe B", 200, { wallet_id: "w2" }),
      fill("m1", -10, "SELL", "Equipe A", 300),
      fill("m2", -8, "BUY", "Equipe B", 1250),
      fill("l1", 15, "BUY", "Equipe B", 1500),
      fill("other", 22, "BUY", "Mapa 1", 90000, { condition_id: other }),
      fill("future", 65, "BUY", "Equipe B", 5000),
    ];
    const r = buildFixersPhaseReport({
      ...input, trades: rows, movements: [movement("s1", -8, "side-switch")],
    });
    expect(r.phases.map(x => x.phase)).toEqual(["hours", "minutes", "live"]);
    expect(r.phases.map(x => x.trades)).toEqual([2, 2, 1]);
    expect(r.phases.map(x => x.grossUsd)).toEqual([1500, 1550, 1500]);
    expect(r.phases[1]?.events.map(x => x.title)).toContain("Mudança de lado observada");
    expect(r.phases[1]?.events.map(x => x.title)).toContain("Troca de lado registrada");
    expect(r.phases[1]?.events.some(x => x.fact.includes("Mapa 1"))).toBe(false);
    expect(r.phases[1]?.lead?.outcome).toBe("Equipe B");
    expect(r.current?.phase).toBe("live");
  });
  it("is cumulative for the experimental index and never confuses it with fraud probability", () => {
    const r = buildFixersPhaseReport({
      ...input,
      trades: [
        fill("h", -70, "BUY", "A", 1500),
        fill("m1", -10, "SELL", "A", 900),
        fill("m2", -8, "BUY", "B", 1500),
        fill("l", 10, "BUY", "B", 1000, { wallet_id: "w2" }),
      ],
      movements: [
        movement("big", -70, "large-buy"),
        movement("switch", -8, "side-switch"),
        movement("burst", 10, "burst"),
      ],
    });
    const [hours, minutes, live] = r.phases;
    expect(hours?.score).toBeGreaterThanOrEqual(0);
    expect(hours?.score).toBeLessThan(20);
    expect(minutes?.score).toBeGreaterThan(hours?.score ?? 0);
    expect(live?.score).toBeGreaterThan(minutes?.score ?? 0);
    expect(live?.scoreChange).toBe((live?.score ?? 0) - (minutes?.score ?? 0));
    expect(live?.explanation.join(" ")).toContain("Índice heurístico");
    expect(r.scoredAs).toBe("observed-signals-v1");
  });
  it("refuses a score from incomplete dollar values, missing wallets or the 200-row cap", () => {
    const partial = buildFixersPhaseReport({ ...input, trades: [
      fill("x", -10, "BUY", "A", null),
      fill("y", -9, "BUY", "B", 1500),
    ] });
    expect(partial.current?.score).toBeNull();
    expect(partial.phases[1]?.buysUsd).toBeNull();
    expect(partial.phases[1]?.lead).toBeNull();
    const noId = buildFixersPhaseReport({
      ...input, trades: [fill("w", 1, "BUY", "A", 1200, { wallet_id: null })],
    });
    expect(noId.current?.score).toBeNull();
    const cap = buildFixersPhaseReport({
      ...input, trades: Array.from({ length: 200 }, (_, i) =>
        fill("f" + i, 1, "BUY", "A", 2000)),
    });
    expect(cap.sampleLimited).toBe(true);
    expect(cap.current?.score).toBeNull();
  });
  it("does not report cashout or change of side without verifiable sequence", () => {
    const one = buildFixersPhaseReport({
      ...input, trades: [fill("only", -8, "SELL", "A", 1200)],
    });
    expect(one.phases[1]?.events.map(x => x.title)).toEqual(["Venda relevante"]);
    expect(one.phases[1]?.events[0]?.meaning).toContain("não é possível confirmar cashout");
    const oppositeMarket = buildFixersPhaseReport({
      ...input, trades: [
        fill("sell", -10, "SELL", "A", 1300),
        fill("buy", -8, "BUY", "B", 1300, { condition_id: other }),
      ],
    });
    expect(oppositeMarket.phases[1]?.events.map(x => x.title))
      .not.toContain("Mudança de lado observada");
  });
  it("keeps pre-game phases distinct until the match is actually marked live", () => {
    const pending = buildFixersPhaseReport({
      ...input, matchStatus: "upcoming", asOf: kickoff - 5 * 60_000,
      trades: [fill("m", -10, "BUY", "A", 1200)],
    });
    expect(pending.phases.map(x => x.phase)).toEqual(["hours", "minutes"]);
    expect(pending.current?.phase).toBe("minutes");
    expect(pending.phases[1]?.trades).toBe(1);
  });
  it("does not count multiple volume alerts as independent signs", () => {
    const r = buildFixersPhaseReport({
      ...input, trades: [fill("a", -12, "BUY", "A", 1800)],
      movements: [
        movement("large-a", -12, "large-buy"),
        movement("large-b", -12, "large-sell"),
        movement("accumulated", -12, "accumulated-entry"),
        movement("burst", -12, "burst"),
      ],
    });
    expect(r.phases[1]?.score).toBeLessThan(20);
    expect(r.phases[1]?.verdict).toBe("baixa");
  });
  it("uses only server-verified tradeable price points known within the phase", () => {
    const r = buildFixersPhaseReport({
      ...input, trades: [fill("x", -10, "BUY", "A", 1900)],
      priceOutcomes: ["Equipe A", "Equipe B"],
      priceHistory: [
        { at: iso(kickoff - 20 * 60_000), knownAt: iso(kickoff - 19 * 60_000),
          midpoint1: 0.42, midpoint2: 0.58, tradeable: true },
        { at: iso(kickoff - 7 * 60_000), knownAt: iso(kickoff - 6 * 60_000),
          midpoint1: 0.51, midpoint2: 0.49, tradeable: true },
      ],
    });
    expect(r.phases[1]?.price?.outcome).toBe("Equipe A");
    expect(r.phases[1]?.price?.changePp).toBeCloseTo(9);
    expect(r.phases[1]?.explanation.join(" ")).toContain("Preço histórico verificado");
    const late = buildFixersPhaseReport({
      ...input, trades: [fill("x", -10, "BUY", "A", 1900)],
      priceHistory: [
        { at: iso(kickoff - 20 * 60_000), knownAt: iso(kickoff + 5 * 60_000),
          midpoint1: 0.42, midpoint2: 0.58, tradeable: true },
        { at: iso(kickoff - 7 * 60_000), knownAt: iso(kickoff + 5 * 60_000),
          midpoint1: 0.51, midpoint2: 0.49, tradeable: true },
      ],
    });
    expect(late.phases[1]?.price).toBeNull();
  });

  it("explains when qualified wallets disagree with the overall observed buying flow", () => {
    const rows = [
      fill("a", -15, "BUY", "Equipe A", 1300),
      fill("b", -12, "BUY", "Equipe B", 700, { wallet_id: "w2" }),
      fill("c", -11, "BUY", "Equipe B", 700, { wallet_id: "w3" }),
      fill("d", -10, "BUY", "Equipe B", 700, { wallet_id: "w4" }),
    ];
    const result = buildFixersPhaseReport({ ...input, trades: rows });
    expect(result.phases[1]?.lead?.outcome).toBe("Equipe B");
    expect(result.phases[1]?.walletFlow).toMatchObject({
      outcome: "Equipe A", usd: 1300, direction: "divergente",
    });
    expect(result.phases[1]?.explanation.join(" ")).toContain("Divergência observada");
  });
  it("never invents a score or market volume for an unlinked market", () => {
    const r = buildFixersPhaseReport({ ...input, conditionId: "invalid", trades: [] });
    expect(r.phases).toEqual([]);
    expect(r.current).toBeNull();
  });
});
