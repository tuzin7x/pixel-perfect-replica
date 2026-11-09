import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { marketRealityPaper } from "@/lib/market-reality-paper";
import type { MarketReality } from "@/lib/market-reality.functions";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (f: unknown) => f }));
vi.mock("@/lib/market-reality.functions", () => ({ getMarketReality: vi.fn() }));

import { MarketRealityBanner } from "./market-reality-banner";

// Gestor de Banca D1 (2026-11-09): the evidence rule is the series NET of the Polymarket taker fee;
// the gross series is shown labelled "não decide" (same as BankrollsPanel / bankroll.functions.ts).
// 160 bets at ask 0,50 closing at mid 0,51: gross CLV +2% on every one (gross rule PASSES), but net
// of the fee (0,05 x 0,5 x 0,5 = 0,0125 per share) the CLV is 0,51 / 0,5125 - 1 < 0 (net rule fails).
const rows = Array.from({ length: 160 }, () => ({
  clv: 0.02, would_bet: true, outcome: null, entry_source: "live_book", market_fair: 0.5, entry_policy: "first_sight",
  entry_ask: 0.5, entry_bid: 0.49, closing_fair: 0.51, model_p: 0.6, flag: null, line_move: null, unit_pnl: null,
}));

describe("marketRealityPaper: the net series decides", () => {
  const p = marketRealityPaper(rows);
  it("gross passes, net does not, and `gate` follows the NET series", () => {
    expect(p.betsWithClv).toBe(160);
    expect(p.grossGate).toBe("passou");
    expect(p.net.n).toBe(160);
    expect(p.net.gate).toBe("nao_passou");
    expect(p.gate).toBe("nao_passou");
  });
  it("a gross-only edge (net edge < 3%) never counts toward the net 150", () => {
    const thin = marketRealityPaper(rows.map((r) => ({ ...r, model_p: 0.52 })));
    expect(thin.grossGate).toBe("passou");
    expect(thin.net.n).toBe(0);
    expect(thin.gate).toBe("amostra");
  });
});

describe("MarketRealityBanner evidence text", () => {
  it("labels the net series as the evidence rule and the gross one 'não decide'", () => {
    const data = {
      n: 40, hits: 25, hitRate: 0.625, hitRateCi: { lo: 0.47, hi: 0.76 }, marketExpectedHits: 26, marketExpectedRate: 0.65,
      botLogLoss: 0.62, marketLogLoss: 0.58, deltaLogLoss: null, verdict: "sem_prova",
      closeSources: { tick: 40, snapshot_t30: 0 }, paper: marketRealityPaper(rows), checkedAt: "2026-11-09T00:00:00Z",
    } as unknown as MarketReality;
    const qc = new QueryClient();
    qc.setQueryData(["market_reality_v5"], data);
    const { container } = render(<QueryClientProvider client={qc}><MarketRealityBanner /></QueryClientProvider>);
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    const rule = text.slice(text.indexOf("Regra de evidência"));
    expect(rule).toMatch(/^Regra de evidência \(série líquida da taxa da Polymarket; é a que decide\)/);
    // The verdict right after the rule is the NET one (não passou), not the gross PASSOU.
    expect(rule.slice(0, rule.indexOf("Mesma regra"))).toContain("· não passou");
    expect(rule.slice(0, rule.indexOf("Mesma regra"))).not.toContain("PASSOU");
    expect(rule).toMatch(/Mesma regra na série bruta[^.]*· PASSOU \(não decide\)/);
    expect(text).not.toContain("só referência");
  });
});
