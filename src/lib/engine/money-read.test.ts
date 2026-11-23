import { describe, expect, it } from "vitest";
import { moneyRead, type MoneyReadInput } from "./money-read";

const base: MoneyReadInput = { teamA: "Alfa", teamB: "Beta", overall: { A: 8000, B: 1000 }, last15: { A: 900, B: 100 }, priceOpenA: 0.5, priceNowA: 0.52,
  askA: 0.53, askB: 0.49, eloA: 0.6, suspiciousOn: { A: 1, B: 0 }, score: 55 };

describe("moneyRead", () => {
  it("is strong only when independent facts agree", () => {
    const r = moneyRead(base);
    expect(r.side).toBe("A");
    expect(r.strength).toBe("forte");
    expect(r.headline).toBe("Dinheiro concentrado em Alfa");
    expect(r.fairOdds).toBe(1.67);
    expect(r.edgePp).toBe(7);
    expect(r.oddsNow).toBe(1.89);
  });
  it("never calls a read strong with a clearly negative edge or a price that already ran", () => {
    const r = moneyRead({ ...base, eloA: 0.4, priceOpenA: 0.4, priceNowA: 0.6, askA: 0.61 });
    expect(r.strength).not.toBe("forte");
    expect(r.checks.some((c) => c.ok === false && c.text.includes("já subiu"))).toBe(true);
  });
  it("reports split money and missing data without naming a side", () => {
    expect(moneyRead({ ...base, overall: { A: 500, B: 450 } }).side).toBeNull();
    expect(moneyRead({ ...base, overall: { A: 100, B: 50 } }).strength).toBe("sem_dados");
  });
  it("flags a late reversal against the side", () => {
    const r = moneyRead({ ...base, last15: { A: 50, B: 900 } });
    expect(r.checks[1]).toMatchObject({ ok: false });
  });
  it("does not compare the pregame Elo with an in-play price", () => {
    const r = moneyRead({ ...base, live: true });
    expect(r.edgePp).toBeNull();
    expect(r.checks.some((c) => c.ok === null && c.text.includes("não considera o placar"))).toBe(true);
  });
});
