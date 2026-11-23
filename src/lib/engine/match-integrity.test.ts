import { describe, expect, it } from "vitest";
import {
  analyzeIntegrity,
  buildIntegrityTimeline,
  integrityCheckpoints,
  paperEntry,
  PAPER_RULE,
  stageOf,
  verdictOf,
  type IntegrityInput,
  type IntegrityMarket,
  type IntegrityTrade,
} from "./match-integrity";

const K = Date.UTC(2026, 10, 23, 18, 0);
const MIN = 60_000,
  H = 3_600_000;
const series: IntegrityMarket = {
  conditionId: "0xs",
  kind: "series",
  label: "Série",
  outcomeSide: ["A", "B"],
};
const map1: IntegrityMarket = {
  conditionId: "0xm1",
  kind: "map",
  mapNumber: 1,
  label: "Mapa 1",
  outcomeSide: ["A", "B"],
};
let n = 0;
const tr = (
  p: Partial<IntegrityTrade> & {
    wallet: string;
    ts: number;
    price: number;
    usd: number;
    outcomeIndex: number;
  },
): IntegrityTrade => ({
  id: "t" + ++n,
  conditionId: "0xs",
  side: "BUY",
  size: p.usd / p.price,
  ...p,
});
const base = (trades: IntegrityTrade[], extra: Partial<IntegrityInput> = {}): IntegrityInput => ({
  matchId: "m1",
  teamA: "Favorito",
  teamB: "Azarão",
  kickoffMs: K,
  markets: [series, map1],
  trades,
  ...extra,
});

/** Balanced two-sided background: 20 small wallets each side, hours before, price ~0.70 for A. */
function background(): IntegrityTrade[] {
  const out: IntegrityTrade[] = [];
  for (let i = 0; i < 20; i++) {
    out.push(
      tr({ wallet: "0xa" + i, ts: K - 6 * H + i * 10 * MIN, price: 0.7, usd: 60, outcomeIndex: 0 }),
    );
    out.push(
      tr({
        wallet: "0xb" + i,
        ts: K - 6 * H + i * 10 * MIN + MIN,
        price: 0.3,
        usd: 40,
        outcomeIndex: 1,
      }),
    );
  }
  return out;
}

describe("match integrity: stages and direction", () => {
  it("splits hours before, minutes before and live at T-60 min and kickoff", () => {
    expect(stageOf(K - 61 * MIN, K)).toBe("pre_hours");
    expect(stageOf(K - 60 * MIN, K)).toBe("pre_minutes");
    expect(stageOf(K, K)).toBe("live");
  });
  it("selling a team's outcome is money toward the other team", () => {
    const a = analyzeIntegrity(
      base([
        tr({ wallet: "0x1", ts: K - 2 * H, price: 0.6, usd: 600, outcomeIndex: 0, side: "SELL" }),
      ]),
      K - H,
    );
    expect(a.directional.B).toBeCloseTo(600);
    expect(a.directional.A).toBe(0);
  });
  it("verdict bands", () => {
    expect([verdictOf(10), verdictOf(20), verdictOf(45), verdictOf(70)]).toEqual([
      "baixa",
      "moderada",
      "alta",
      "extremamente_alta",
    ]);
  });
});

describe("match integrity: scoring", () => {
  it("a quiet, balanced market is low suspicion", () => {
    const a = analyzeIntegrity(base(background()), K - 30 * MIN);
    expect(a.verdict).toBe("baixa");
  });

  it("few fresh wallets loading the underdog late, moving the price, scores extremely high", () => {
    const fix = [
      ...background(),
      tr({ wallet: "0xf1", ts: K - 40 * MIN, price: 0.31, usd: 6_000, outcomeIndex: 1 }),
      tr({ wallet: "0xf2", ts: K - 30 * MIN, price: 0.36, usd: 5_000, outcomeIndex: 1 }),
      tr({ wallet: "0xf3", ts: K - 20 * MIN, price: 0.42, usd: 4_000, outcomeIndex: 1 }),
      tr({ wallet: "0xf1", ts: K - 12 * MIN, price: 0.48, usd: 3_000, outcomeIndex: 1 }),
      tr({
        wallet: "0xf1",
        ts: K - 10 * MIN,
        price: 0.47,
        usd: 2_000,
        outcomeIndex: 1,
        conditionId: "0xm1",
      }),
    ];
    const hist = Object.fromEntries(
      ["0xf1", "0xf2", "0xf3"].map((w) => [w, { firstSeenMs: K - 2 * H, priorMatches: 0 }]),
    );
    const a = analyzeIntegrity(base(fix, { walletHistory: hist }), K - 5 * MIN);
    expect(a.focus).toBe("B");
    const keys = a.signals.map((s) => s.key);
    for (const k of [
      "one_sided",
      "concentration",
      "underdog_money",
      "price_move",
      "late_timing",
      "fresh_wallets",
    ])
      expect(keys).toContain(k);
    expect(a.verdict).toBe("extremamente_alta");
  });

  it("high volume from a broad crowd on the favourite is not treated as manipulation", () => {
    const crowd: IntegrityTrade[] = [];
    for (let i = 0; i < 80; i++)
      crowd.push(
        tr({
          wallet: "0xc" + i,
          ts: K - 50 * MIN + i * 20_000,
          price: 0.7,
          usd: 400,
          outcomeIndex: 0,
        }),
      );
    const a = analyzeIntegrity(base([...background(), ...crowd]), K - 5 * MIN);
    expect(a.totalUsd).toBeGreaterThan(30_000);
    expect(a.signals.map((s) => s.key)).toContain("broad_crowd");
    expect(a.score).toBeLessThan(45);
  });

  it("thin markets stay low until there is enough money", () => {
    const a = analyzeIntegrity(
      base([tr({ wallet: "0x1", ts: K - 20 * MIN, price: 0.2, usd: 300, outcomeIndex: 1 })]),
      K - 5 * MIN,
    );
    expect(a.score).toBeLessThan(20);
  });

  it("never reads a fill the system had not received yet (no look-ahead)", () => {
    const late = tr({
      wallet: "0xz",
      ts: K - 30 * MIN,
      price: 0.3,
      usd: 9_000,
      outcomeIndex: 1,
      receivedAt: K - 5 * MIN,
    });
    const before = analyzeIntegrity(base([...background(), late]), K - 10 * MIN);
    const after = analyzeIntegrity(base([...background(), late]), K - 4 * MIN);
    expect(before.directional.B).toBeLessThan(after.directional.B - 8_000);
  });
});

describe("match integrity: step-by-step report", () => {
  const trades = [
    ...background(),
    tr({ wallet: "0xf1", ts: K - 40 * MIN, price: 0.31, usd: 6_000, outcomeIndex: 1 }),
    tr({ wallet: "0xf2", ts: K - 20 * MIN, price: 0.4, usd: 6_000, outcomeIndex: 1 }),
    tr({ wallet: "0xf1", ts: K + 10 * MIN, price: 0.25, usd: 3_000, outcomeIndex: 1 }),
  ];
  const input = base(trades);
  it("checkpoints are increasing and include both stage boundaries", () => {
    const cps = integrityCheckpoints(input, K + 30 * MIN);
    expect(cps).toEqual([...cps].sort((a, b) => a - b));
    expect(cps).toContain(K - 60 * MIN);
    expect(cps).toContain(K);
    expect(cps[cps.length - 1]).toBe(K + 30 * MIN);
  });
  it("every update has the five sections and explains a rise in suspicion", () => {
    const tl = buildIntegrityTimeline(input, K + 30 * MIN);
    expect(tl.length).toBeGreaterThan(3);
    for (const u of tl) {
      expect(u.sections.situacao.facts.length).toBeGreaterThan(0);
      expect(u.sections.movimentacao.facts.length).toBeGreaterThan(0);
      expect(u.sections.conclusao.interpretation[0]).toMatch(/índice \d+\/100/);
    }
    const rise = tl.find((u) => u.previousScore != null && u.analysis.score - u.previousScore >= 3);
    expect(rise?.sections.impacto.interpretation[0]).toMatch(/SUBIU/);
    expect(
      tl.some((u) =>
        u.sections.movimentacao.facts.some((f) => f.includes("0xf1") || f.includes("entrou")),
      ),
    ).toBe(true);
    expect(tl[tl.length - 1]!.stage).toBe("live");
  });
  it("the score uses the whole history, not only the last move", () => {
    const tl = buildIntegrityTimeline(input, K + 30 * MIN);
    const last = tl[tl.length - 1]!;
    expect(last.analysis.signals.some((s) => s.key === "underdog_money")).toBe(true);
  });
});

describe("match integrity: simulated entry (integrity-paper-v1)", () => {
  const trades = [
    ...background(),
    tr({ wallet: "0xf1", ts: K - 40 * MIN, price: 0.31, usd: 6_000, outcomeIndex: 1 }),
    tr({ wallet: "0xf2", ts: K - 30 * MIN, price: 0.36, usd: 5_000, outcomeIndex: 1 }),
    tr({ wallet: "0xf3", ts: K - 20 * MIN, price: 0.42, usd: 4_000, outcomeIndex: 1 }),
    tr({ wallet: "0xf1", ts: K - 12 * MIN, price: 0.48, usd: 3_000, outcomeIndex: 1 }),
  ];
  const input = base(trades, {
    walletHistory: Object.fromEntries(
      ["0xf1", "0xf2", "0xf3"].map((w) => [w, { firstSeenMs: K - 2 * H, priorMatches: 0 }]),
    ),
  });
  it("enters once, on the focus side, at the last fill + 1 c, and settles by the official winner", () => {
    const tl = buildIntegrityTimeline(input, K + H);
    const e = paperEntry(input, tl, "B", K + 3 * H)!;
    expect(e).not.toBeNull();
    expect(e.side).toBe("B");
    expect(e.score).toBeGreaterThanOrEqual(PAPER_RULE.minScore);
    expect(e.enteredAt).toBe(tl.find((u) => u.analysis.score >= PAPER_RULE.minScore)!.asOf);
    expect(e.result).toBe("won");
    const cost = e.price + 0.05 * e.price * (1 - e.price);
    expect(e.profitUsd).toBeCloseTo(10 / cost - 10, 6);
    expect(paperEntry(input, tl, "A", K + 3 * H)!.profitUsd).toBe(-10);
    expect(paperEntry(input, tl, null, K + 3 * H)!.result).toBe("pending");
  });
  it("no entry when the index never reaches the threshold", () => {
    const quiet = base(background());
    expect(paperEntry(quiet, buildIntegrityTimeline(quiet, K + H), "A", K + 3 * H)).toBeNull();
  });
});

describe("match integrity: real-data lessons", () => {
  it("fills at a resolved price (> 97% or < 3%) are not directional money", () => {
    const a = analyzeIntegrity(
      base([
        tr({ wallet: "0x1", ts: K + H, price: 0.999, usd: 5_000, outcomeIndex: 1, side: "SELL" }),
      ]),
      K + 2 * H,
    );
    expect(a.directional.A + a.directional.B).toBe(0);
  });
  it("live price swings (the public scoreboard) never raise a price-move signal", () => {
    const live: IntegrityTrade[] = [];
    for (let i = 0; i < 30; i++)
      live.push(
        tr({
          wallet: "0xl" + (i % 12),
          ts: K + i * 3 * MIN,
          price: 0.2 + i * 0.02,
          usd: 300,
          outcomeIndex: i % 2,
        }),
      );
    const a = analyzeIntegrity(base([...background(), ...live]), K + 2 * H);
    expect(a.signals.map((s) => s.key)).not.toContain("price_move");
  });
  it("says so when nothing was captured before kickoff", () => {
    const tl = buildIntegrityTimeline(
      base([tr({ wallet: "0x1", ts: K + H, price: 0.5, usd: 2_000, outcomeIndex: 0 })]),
      K + 2 * H,
    );
    expect(tl[tl.length - 1]!.sections.situacao.facts.join(" ")).toMatch(
      /não capturou nenhuma operação antes do início/,
    );
  });
  it("one signal per kind: several markets moving add facts, not weight", () => {
    const fix = [...background()];
    for (const c of ["0xs", "0xm1"])
      for (let i = 0; i < 12; i++)
        fix.push(
          tr({
            wallet: "0xq" + i,
            conditionId: c,
            ts: K - 50 * MIN + i * 3 * MIN,
            price: 0.3 + i * 0.02,
            usd: 400,
            outcomeIndex: 1,
          }),
        );
    const a = analyzeIntegrity(base(fix), K - MIN);
    expect(a.signals.filter((s) => s.key === "price_move").length).toBeLessThanOrEqual(1);
  });
});
