import { describe, expect, it } from "vitest";
import { marketCell, matchesBoardSearch, modelCell, sectionShown } from "./board-view";
import type { TransparentAssessment } from "@/lib/engine/transparent-assessment";
import type { QuoteResult } from "@/lib/polymarket/market-data";

const a = (kind: TransparentAssessment["kind"], p1 = 0.62): TransparentAssessment => ({
  probability1: p1, probability2: 1 - p1, kind, evidenceCount: 3, confidence: "moderada", summary: "", botViews: [],
});
const NOW = Date.parse("2026-11-03T16:00:00Z");
const q = (over: Partial<QuoteResult> = {}): QuoteResult => ({
  matchId: "m1", fixtureStatus: "upcoming", eventId: "e", marketId: "mk", marketUrl: "https://polymarket.com/event/cs2-a-b",
  team1Label: "A", team2Label: "B", marketTitle: "", gameStartTime: "2026-11-03T18:00:00Z",
  capturedAt: new Date(NOW - 10_000).toISOString(), bookUpdatedAt: null, token1: "1", token2: "2",
  source: "Polymarket CLOB", feed: "rest", status: "open", liquidity: "tradeable",
  team1: { ask: 0.55, bid: 0.53, askSize: 50, decimalOdds: 1.82 },
  team2: { ask: 0.47, bid: 0.45, askSize: 50, decimalOdds: 2.13 },
  spread1: 0.02, spread2: 0.02, tournament: null, format: "BO3", verifying: false, tradeable: true, simulationOnly: true,
  ...over,
});

describe("board search", () => {
  it("matches team or tournament, ignoring case and accents", () => {
    expect(matchesBoardSearch(["FURIA", "Vitality", "Copa São Paulo"], "sao paulo")).toBe(true);
    expect(matchesBoardSearch(["FURIA", "Vitality", "IEM"], "furia iem")).toBe(true);
    expect(matchesBoardSearch(["FURIA", "Vitality", "IEM"], "navi")).toBe(false);
    expect(matchesBoardSearch(["FURIA"], "  ")).toBe(true);
  });
});

describe("status filter", () => {
  it("keeps only the chosen section; favorites only under Todos", () => {
    expect(sectionShown("live", "live")).toBe(true);
    expect(sectionShown("live", "upcoming")).toBe(false);
    expect(sectionShown("soon", "favorites")).toBe(false);
    expect(sectionShown("all", "favorites")).toBe(true);
  });
});

describe("model cell", () => {
  it("shows % only for a recorded model, for the picked side", () => {
    expect(modelCell(a("recorded_model", 0.62), "team1")).toEqual({ kind: "percent", value: 62 });
    expect(modelCell(a("recorded_model", 0.62), "team2")).toEqual({ kind: "percent", value: 38 });
  });
  it("never shows % for form index, preliminary, neutral, missing side or degenerate p", () => {
    expect(modelCell(a("exploratory_form"), "team1").kind).toBe("none");
    expect(modelCell(a("preliminary"), "team1").kind).toBe("none");
    expect(modelCell(a("neutral"), "team1").kind).toBe("none");
    expect(modelCell(a("recorded_model"), null).kind).toBe("none");
    expect(modelCell(a("recorded_model", 1), "team1").kind).toBe("none");
    expect(modelCell(undefined, "team1").kind).toBe("none");
  });
});

describe("market cell", () => {
  it("shows odds only for a fresh tradeable quote of the same fixture", () => {
    expect(marketCell(q(), "m1", NOW)).toEqual({ kind: "odds", odds1: 1.82, odds2: 2.13 });
  });
  it("never shows a price when missing, other fixture, stale, wide spread or suspended", () => {
    expect(marketCell(undefined, "m1", NOW)).toEqual({ kind: "none", label: "Sem mercado vinculado" });
    expect(marketCell(q(), "m2", NOW).kind).toBe("none");
    expect(marketCell(q({ capturedAt: new Date(NOW - 10 * 60_000).toISOString() }), "m1", NOW))
      .toEqual({ kind: "none", label: "Preço desatualizado" });
    expect(marketCell(q({ liquidity: "wide_spread" }), "m1", NOW)).toEqual({ kind: "none", label: "Spread largo · sem odd" });
    expect(marketCell(q({ status: "suspended" }), "m1", NOW)).toEqual({ kind: "none", label: "Mercado suspenso" });
  });
});
