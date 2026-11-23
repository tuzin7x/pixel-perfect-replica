import { describe, expect, it } from "vitest";
import { analyzeIntegrity, PAPER_RULE, type IntegrityInput, type IntegrityTrade } from "./engine/match-integrity";
import { paperEntryNow, snapshotDue } from "./integrity-recorder.server";

const K = Date.UTC(2026, 10, 23, 18), MIN = 60_000;
let n = 0;
const tr = (p: Partial<IntegrityTrade> & { ts: number; price: number; usd: number; outcomeIndex: number; wallet: string }): IntegrityTrade =>
  ({ id: "t" + ++n, conditionId: "0xs", side: "BUY", size: p.usd / p.price, ...p });
const input = (trades: IntegrityTrade[]): IntegrityInput => ({
  matchId: "m", teamA: "A", teamB: "B", kickoffMs: K, trades,
  markets: [{ conditionId: "0xs", kind: "series", label: "Série (ML)", outcomeSide: ["A", "B"] }],
});

describe("integrity recorder", () => {
  it("records a first snapshot only with data, then on a change of stage or index, or new money after the stage cadence", () => {
    const i = input([tr({ wallet: "w", ts: K - 3 * 60 * MIN, price: 0.5, usd: 500, outcomeIndex: 0 })]);
    const a = analyzeIntegrity(i, K - 2 * 60 * MIN);
    expect(snapshotDue(null, analyzeIntegrity(input([]), K - 2 * 60 * MIN))).toBe(false);
    expect(snapshotDue(null, a)).toBe(true);
    const same = { as_of: new Date(K - 2 * 60 * MIN).toISOString(), stage: a.stage, score: a.score, total_usd: a.totalUsd };
    expect(snapshotDue(same, a)).toBe(false);
    expect(snapshotDue({ ...same, stage: "pre_minutes" }, a)).toBe(true);
    expect(snapshotDue({ ...same, total_usd: 100, as_of: new Date(K - 4 * 60 * MIN).toISOString() }, a)).toBe(true);
  });
  it("enters at the last fill of the focus side + 1 c, never above the cap", () => {
    const trades = [tr({ wallet: "w", ts: K - 30 * MIN, price: 0.4, usd: 5_000, outcomeIndex: 1 })];
    const a = { ...analyzeIntegrity(input(trades), K - 10 * MIN), focus: "B" as const };
    const e = paperEntryNow(input(trades), a, K - 10 * MIN)!;
    expect(e.side).toBe("B");
    expect(e.price).toBeCloseTo(0.41);
    expect(e.stake_usd).toBe(PAPER_RULE.stakeUsd);
    const pricey = [tr({ wallet: "w", ts: K - 30 * MIN, price: 0.95, usd: 5_000, outcomeIndex: 1 })];
    expect(paperEntryNow(input(pricey), { ...analyzeIntegrity(input(pricey), K - 10 * MIN), focus: "B" }, K - 10 * MIN)).toBeNull();
  });
});
