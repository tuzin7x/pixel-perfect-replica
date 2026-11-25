import { describe, expect, it } from "vitest";
import { chartCardSvg, hourlyBars, type ChartCardInput } from "./chart-card";

const K = Date.UTC(2026, 10, 25, 18), H = 3_600_000;
export const sampleCard = (o: Partial<ChartCardInput> = {}): ChartCardInput => ({
  kind: "palpite", match: "PuckChamp x Power Rangers (BO3)", subtitle: "European Pro League Group B", team: "Power Rangers",
  line: Array.from({ length: 90 }, (_, i) => ({ t: K - 8 * H + i * 7 * 60_000, p: 0.6 + 0.04 * Math.sin(i / 6) + (i > 60 ? (i - 60) * 0.008 : 0) })),
  bars: hourlyBars(Array.from({ length: 300 }, (_, i) => ({ ts: K - 8 * H + i * 120_000, usd: 50 + (i % 17) * 40 })), K - 8 * H, K + 2 * H),
  alertMs: K - 40 * 60_000, kickoffMs: K, endMs: K + 2 * H, entryPrice: 0.63, priceBefore: 0.66, priceStart: 0.66,
  money6h: { total: 945, wallets: 3, sideShare: 0.98 }, stakeUsd: 100, result: null,
  footer: "Últimos 30 dias: 48/59 (81%) · ROI +10% com unidade de US$ 100", ...o,
});

describe("Telegram chart card (owner 2026-11-25)", () => {
  it("hourly money buckets", () => {
    expect(hourlyBars([{ ts: 10, usd: 5 }, { ts: H + 1, usd: 7 }, { ts: 3 * H, usd: 99 }], 0, 2 * H)).toEqual([{ t: 0, usd: 5 }, { t: H, usd: 7 }]);
  });
  it("pick card: alert mark, panel and escaped names", () => {
    const svg = chartCardSvg(sampleCard({ match: "A & B <x>" }));
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain("ALERTA @ 1,59");
    expect(svg).toContain("Power Rangers @ 1,59");
    expect(svg).toContain("US$ 945 · 3 carteiras");
    expect(svg).toContain("1,52 → 1,59 → 1,52");
    expect(svg).toContain("A &amp; B &lt;x&gt;");
    expect(svg).toContain("ENTRAR AGORA");
  });
  it("result card shows won/lost and the profit", () => {
    const svg = chartCardSvg(sampleCard({ kind: "resultado", result: { won: true, profit: 59.2, score: "2–0" } }));
    expect(svg).toContain("GANHOU");
    expect(svg).toContain("2–0 · +US$ 59 (+59%)");
    expect(svg).toContain("RESULTADO DO PALPITE");
  });
});
