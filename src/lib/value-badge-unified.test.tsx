import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { pickOddsView, pickValueView, marketCell } from "./board-view";
import { firstExecutableMids, orientLineOpen } from "./line-open";
import { ValueBadge } from "@/components/match-row";
import type { QuoteResult } from "./polymarket/market-data";
import { BANKS } from "./engine/bankrolls";
import { financialEligibility } from "./engine/financial-eligibility";

const NOW = Date.parse("2026-11-09T12:00:00Z");
const quote = (t1: { ask: number; bid: number; askSize?: number }, t2: { ask: number; bid: number; askSize?: number }): QuoteResult => ({
  matchId: "m1", fixtureStatus: "upcoming", eventId: "e", marketId: "pm", marketUrl: "https://polymarket.com/event/x",
  team1Label: "Grêmio", team2Label: "Zetta", marketTitle: "Grêmio vs Zetta", gameStartTime: "2026-11-09T15:00:00Z",
  capturedAt: new Date(NOW - 5_000).toISOString(), bookUpdatedAt: null, token1: "a", token2: "b", source: "Polymarket CLOB", feed: "rest",
  status: "open", liquidity: "tradeable",
  team1: { ask: t1.ask, bid: t1.bid, askSize: t1.askSize ?? NaN, decimalOdds: 1 / t1.ask },
  team2: { ask: t2.ask, bid: t2.bid, askSize: t2.askSize ?? NaN, decimalOdds: 1 / t2.ask },
  spread1: Math.round((t1.ask - t1.bid) * 1e4) / 1e4, spread2: Math.round((t2.ask - t2.bid) * 1e4) / 1e4,
  tournament: null, format: "BO3",
} as QuoteResult);
const insight = (p1: number) => ({
  assessment: undefined,
  frozenBotPick: { side: "team1" as const, percent: p1 * 100, probability: p1, source: "form" as const, validated: false as const,
    recordedAt: "2026-11-09T10:00:00Z", basis: "model" as const },
}) as never;
const html = (v: ReturnType<typeof pickOddsView>) => renderToStaticMarkup(<ValueBadge v={v} />);

describe("one value reading for card, highlight and match page", () => {
  it("Grêmio x Zetta: wide spread shows 'spread largo' (no EV number) everywhere", () => {
    // Odd 1,10 with a 7 c spread: the old highlight said "@1,10 · sem valor", the page "EV −18%".
    const q = quote({ ask: 0.91, bid: 0.84, askSize: 40 }, { ask: 0.16, bid: 0.09, askSize: 300 });
    const v = pickValueView(insight(0.75), q, "m1", NOW)!;
    expect(v.guard).toBe("spread");
    // The three screens call the same function with the same inputs: identical output.
    expect(pickOddsView(undefined, marketCell(q, "m1", NOW), undefined, { frozen: (insight(0.75) as any).frozenBotPick, quote: q })).toEqual(v);
    const out = html(v);
    expect(out).toContain("spread largo");
    expect(out).not.toContain("EV ");
    expect(out).toContain("liquidez US$ 36 no ask"); // 40 shares × 0,91
  });
  it("EV gross and net, minimum odd, liquidity and line move in one badge", () => {
    const q = quote({ ask: 0.5, bid: 0.49, askSize: 12 }, { ask: 0.51, bid: 0.5, askSize: 500 });
    const open = firstExecutableMids([{ observed_at: "2026-11-08T12:00:00Z", team1_id: "A", team2_id: "B", tradeable: true,
      team1_ask: 0.53, team1_bid: 0.51, team2_ask: 0.49, team2_bid: 0.47 }]);
    const v = pickValueView(insight(0.6), q, "m1", NOW, orientLineOpen(open, "A", "B"))!;
    expect(v.askUsd).toBeCloseTo(6, 9);
    expect(v.lineMove).toBeCloseTo(0.495 - 0.52, 9);
    expect(v.lineSince).toBe("2026-11-08T12:00:00Z");
    const out = html(v);
    expect(out).toContain("bruto");
    expect(out).toContain("após taxa");
    expect(out).toContain("odd mín.");
    expect(out).toContain("liquidez US$ 6 no ask");
    expect(out).toContain("linha −2,5 pp desde a abertura");
  });
  it("unknown size reads 'liquidez desconhecida'; no opening line shows no line chip", () => {
    const q = quote({ ask: 0.5, bid: 0.49 }, { ask: 0.51, bid: 0.5 });
    const v = pickValueView(insight(0.6), q, "m1", NOW)!;
    expect(v.askUsd).toBeNull();
    expect(v.lineMove).toBeNull();
    const out = html(v);
    expect(out).toContain("liquidez desconhecida");
    expect(out).not.toContain("desde a abertura");
  });
  it("orientation follows team ids, not team1/team2 order", () => {
    const open = firstExecutableMids([
      { observed_at: "2026-11-08T11:00:00Z", team1_id: "A", team2_id: "B", tradeable: true, team1_ask: 0.7, team1_bid: 0.5, team2_ask: 0.5, team2_bid: 0.48 },
      { observed_at: "2026-11-08T12:00:00Z", team1_id: "A", team2_id: "B", tradeable: true, team1_ask: 0.55, team1_bid: 0.53, team2_ask: 0.47, team2_bid: 0.45 },
    ]);
    expect(open).toEqual({ B: { mid: 0.49, at: "2026-11-08T11:00:00Z" }, A: { mid: 0.54, at: "2026-11-08T12:00:00Z" } });
    expect(orientLineOpen(open, "B", "A")).toEqual({ team1: open.B, team2: open.A });
    expect(orientLineOpen(undefined, "A", "B")).toBeNull();
  });
  it("Painel card, highlight and match page all render the shared ValueBadge from pickValueView", () => {
    const src = (p: string) => readFileSync(p, "utf8");
    expect(src("src/components/match-card.tsx")).toContain("pickValueView(");
    // The Painel page lives in components/painel-dashboard.tsx since performance v2 (2026-11-10).
    expect(src("src/components/painel-dashboard.tsx")).toContain("pickValueView(");
    expect(src("src/components/painel-overview.tsx")).toContain("<ValueBadge");
    // The match page's summary box moved to match-live-summary.tsx (refactor stage 5, PR #274).
    const page = src("src/components/match-live-workspace.tsx") + src("src/components/match-live-summary.tsx");
    expect(page).toContain("pickValueView(");
    expect(page).toContain("<ValueBadge");
    // No ad-hoc "% × odd" EV left in the highlight or the match page.
    for (const p of ["src/components/painel-overview.tsx", "src/components/match-live-workspace.tsx", "src/components/match-live-summary.tsx"])
      expect(src(p)).not.toMatch(/percent\s*\/\s*100\)\s*\*\s*odd/);
  });
});

describe("EV de mercado is the main number; the model EV is secondary (quant review round 2)", () => {
  it("market EV = no-margin fair / (ask + taker fee) − 1, shown before the model's, labelled β=0", () => {
    const q = quote({ ask: 0.5, bid: 0.49, askSize: 100 }, { ask: 0.51, bid: 0.5, askSize: 100 });
    const v = pickValueView(insight(0.6), q, "m1", NOW)!;
    const fair = 0.495 / (0.495 + 0.505);
    expect(v.marketEv).toBeCloseTo(fair / (0.5 + 0.05 * 0.5 * 0.5) - 1, 12);
    expect(v.marketEv!).toBeLessThan(0); // no validated correction: the market's own EV is negative
    const out = html(v);
    expect(out).toContain("EV de mercado −3,4% (líquido da taxa)");
    expect(out).toContain("modelo, não validado (β=0)");
    expect(out.indexOf("EV de mercado")).toBeLessThan(out.indexOf("modelo, não validado"));
  });
  it("wide spread hides both numbers; divergence hides only the model's", () => {
    const wide = pickValueView(insight(0.75), quote({ ask: 0.91, bid: 0.84 }, { ask: 0.16, bid: 0.09 }), "m1", NOW)!;
    expect(html(wide)).not.toContain("EV de mercado");
    const div = pickValueView(insight(0.9), quote({ ask: 0.5, bid: 0.49 }, { ask: 0.51, bid: 0.5 }), "m1", NOW)!;
    expect(div.guard).toBe("divergence");
    const out = html(div);
    expect(out).toContain("EV de mercado");
    expect(out).toContain("diverge do mercado");
    expect(out).not.toContain("modelo, não validado");
  });
  it("fin-v1: the financial condition frozen at recording is the main chip, separate from the pick (<= 3 chips)", () => {
    const q = quote({ ask: 0.57, bid: 0.55, askSize: 100 }, { ask: 0.45, bid: 0.43, askSize: 100 });
    const withFin = (fin: unknown) => ({ ...(insight(0.66) as any), frozenBotPick: { ...(insight(0.66) as any).frozenBotPick, financial: fin } }) as never;
    const entry = financialEligibility({ basis: "model", probability: 0.66, side: { ask: 0.57, bid: 0.55, askSize: 100 }, other: { ask: 0.45, bid: 0.43 },
      marketVerified: true, marketStart: "2026-11-09T15:00:00Z", fixtureStart: "2026-11-09T15:00:00Z" });
    const out = html(pickValueView(withFin(entry), q, "m1", NOW));
    expect(out).toContain('data-financial="entry"');
    expect(out).toContain("entrada (simulação) @ 1,75");
    expect(out).not.toContain("EV de mercado");
    const none = financialEligibility({ basis: "model", probability: 0.8, side: { ask: 0.74, bid: 0.72, askSize: 100 }, other: { ask: 0.28, bid: 0.26 },
      marketVerified: true, marketStart: "2026-11-09T15:00:00Z", fixtureStart: "2026-11-09T15:00:00Z" });
    const v = pickValueView(withFin(none), quote({ ask: 0.74, bid: 0.72, askSize: 100 }, { ask: 0.28, bid: 0.26 }), "m1", NOW)!;
    const out2 = html(v);
    expect(out2).toContain('data-financial="none"');
    expect(out2).toContain("sem entrada: odd 1,35 &lt; 1,60");
    expect(out2).toContain("o palpite continua");
    expect((out2.match(/data-chip=""/g) ?? []).length).toBeLessThanOrEqual(3);
    // An older record without a verdict keeps the market-EV chip.
    expect(html(pickValueView(insight(0.66), q, "m1", NOW))).toContain("EV de mercado");
  });
  it("the controlled bank is labelled 'sem vantagem validada'", () => {
    const ctl = BANKS.find((b) => b.id === "controlada-v2");
    expect(ctl?.tag).toBe("sem vantagem validada");
  });
});
