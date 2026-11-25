import { describe, expect, it } from "vitest";
import { chartCardSvg, hourlyBars, type ChartCardInput } from "./chart-card";

const K = Date.UTC(2026, 10, 25, 18), H = 3_600_000;
export const sampleCard = (o: Partial<ChartCardInput> = {}): ChartCardInput => ({
  kind: "palpite", teamA: "PuckChamp", teamB: "Power Rangers", side: "B", subtitle: "European Pro League · Group B · BO3", status: "AO VIVO · MAPA 2 · 1–0",
  line: Array.from({ length: 90 }, (_, i) => ({ t: K - 8 * H + i * 7 * 60_000, p: 0.6 + 0.04 * Math.sin(i / 6) + (i > 60 ? (i - 60) * 0.008 : 0) })),
  bars: hourlyBars(Array.from({ length: 300 }, (_, i) => ({ ts: K - 8 * H + i * 120_000, usd: 50 + (i % 17) * 40 })), K - 8 * H, K + 2 * H),
  alertMs: K - 40 * 60_000, kickoffMs: K, endMs: K + 2 * H, entryPrice: 0.63, priceBefore: 0.66, priceStart: 0.66,
  money6h: { total: 945, wallets: 3, sideShare: 0.98 }, stakeUsd: 100, result: null,
  footer: "Últimos 30 dias: 48/59 (81%) · ROI +10% com unidade de US$ 100",
  who: [{ name: "RN01", kind: "elite", usd: 2300 }, { name: "0x12ab…9f3c", kind: "nova", usd: 1500 }, { name: "0x77aa…0b1d", kind: "grande", usd: 4200 }],
  why: ["Ao vivo o dinheiro foi contra: US$ 8.600 em PuckChamp x US$ 4.400 em Power Rangers.", "2 carteira(s) do alerta trocaram de lado para PuckChamp."], ...o,
});

describe("Telegram chart card (owner 2026-11-25)", () => {
  it("hourly money buckets", () => {
    expect(hourlyBars([{ ts: 10, usd: 5 }, { ts: H + 1, usd: 7 }, { ts: 3 * H, usd: 99 }], 0, 2 * H)).toEqual([{ t: 0, usd: 5 }, { t: H, usd: 7 }]);
  });
  it("pick card: BETAR team @ odd, alert mark, stats and escaped names", () => {
    const svg = chartCardSvg(sampleCard({ teamA: "A & B <x>" }));
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain(">BETAR<");
    expect(svg).toContain(">Power Rangers<");
    expect(svg).toContain(">1,59<");
    expect(svg).toContain("ALERTA 1,59");
    expect(svg).toContain("US$ 945 · 98%");
    expect(svg).toContain("1,52 → 1,59");
    expect(svg).toContain("A &amp; B &lt;x&gt;");
    expect(svg).toContain("AO VIVO · MAPA 2 · 1–0");
    expect(svg).toContain("QUEM ENTROU EM POWER RANGERS");
    expect(svg).toContain(">ELITE<");
    expect(svg).toContain(">RN01<");
    expect(svg).toContain(">CONTA NOVA<");
  });
  it("result card shows won/lost and the profit", () => {
    const svg = chartCardSvg(sampleCard({ kind: "resultado", status: "ENCERRADO", result: { won: true, profit: 59.2, score: "2–0" } }));
    expect(svg).toContain(">GANHOU<");
    expect(svg).toContain("+US$ 59");
    expect(svg).toContain("+59% · 2–0");
    expect(svg).toContain("RESULTADO DO PALPITE");
    expect(svg).toContain(">100%<");
    expect(svg).toContain("POR QUE GANHOU");
  });
});
