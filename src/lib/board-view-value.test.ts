import { describe, expect, it } from "vitest";
import { pickOddsView } from "./board-view";
import { edgeNet } from "./engine/value-ledger";

const assess = (p1: number) => ({
  kind: "recorded_model", probability1: p1, probability2: 1 - p1, evidenceCount: 3, confidence: "baixa", summary: "",
  botViews: [{ mode: "ai", side: p1 > 0.5 ? "team1" : "team2", label: "AI", evidence: [], basis: "moderate" }],
  evidenceGrade: { level: 1, label: "Baixa evidência", reasons: [] }, validatedModel: false,
}) as never;
const quote = (t1: { ask: number; bid: number }, t2: { ask: number; bid: number }) => ({
  team1: { ...t1, askSize: 100, decimalOdds: 1 / t1.ask }, team2: { ...t2, askSize: 100, decimalOdds: 1 / t2.ask },
  spread1: Math.round((t1.ask - t1.bid) * 10000) / 10000, spread2: Math.round((t2.ask - t2.bid) * 10000) / 10000,
}) as never;
const odds = (q: any) => ({ kind: "odds" as const, odds1: q.team1.decimalOdds, odds2: q.team2.decimalOdds });

describe("card EV badge: same guards as the paper ledger", () => {
  it("shows gross and net EV with the minimum odd when the book is tight and the model is near the market", () => {
    const q = quote({ ask: 0.5, bid: 0.49 }, { ask: 0.51, bid: 0.5 });
    const v = pickOddsView(assess(0.6), odds(q), undefined, { quote: q })!;
    expect(v.guard).toBeNull();
    expect(v.ev).toBeCloseTo(0.2, 9);
    expect(v.evNet).toBeCloseTo(edgeNet(0.6, 0.5)!, 9);
    expect(v.minOdds).toBeCloseTo(1.03 / 0.6, 9);
    expect(v.minOddsNet!).toBeGreaterThan(v.minOdds!);
  });
  it("model more than 15 pp from the no-margin market: 'diverge do mercado' (XI Esport x MASONIC case)", () => {
    // Market fair of the pick ~0,45, model 0,68: 23 pp apart, EV +55% at odd 2,27.
    const q = quote({ ask: 0.44, bid: 0.43 }, { ask: 0.57, bid: 0.56 });
    const v = pickOddsView(assess(0.68), odds(q), undefined, { quote: q })!;
    expect(v.ev!).toBeGreaterThan(0.5);
    expect(v.guard).toBe("divergence");
  });
  it("spread above 5 c: 'spread largo'", () => {
    const q = quote({ ask: 0.5, bid: 0.43 }, { ask: 0.57, bid: 0.5 });
    expect(pickOddsView(assess(0.62), odds(q), undefined, { quote: q })!.guard).toBe("spread");
  });
  it("ML and ensemble picks use the frozen ledger probability of the picked side", () => {
    const q = quote({ ask: 0.6, bid: 0.59 }, { ask: 0.42, bid: 0.41 });
    const frozen = { side: "team2" as const, percent: 52.3, probability: 0.523, source: "form" as const, validated: false as const,
      recordedAt: "2026-11-09T10:00:00Z", basis: "ml" as const };
    // No Elo assessment at all: the frozen ML pick alone drives the badge.
    const v = pickOddsView(null, odds(q), undefined, { frozen, quote: q })!;
    expect(v.odd).toBeCloseTo(1 / 0.42, 9);
    expect(v.ev).toBeCloseTo(0.523 / 0.42 - 1, 9);
    expect(v.guard).toBeNull();
    const ens = pickOddsView(null, odds(q), undefined, { frozen: { ...frozen, basis: "ensemble", probability: null }, quote: q })!;
    expect(ens.ev).toBeCloseTo(0.523 / 0.42 - 1, 9);
    // Without a frozen pick, an abstaining assessment shows nothing.
    expect(pickOddsView(null, odds(q), undefined, { quote: q })).toBeNull();
  });
});
