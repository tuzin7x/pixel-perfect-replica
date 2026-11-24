import { describe, expect, it } from "vitest";
import { marketLabel, outcomeLabel, parseEventMarkets, marketStatusOf } from "./event-markets";

const c = (n: number) => "0x" + String(n).repeat(64).slice(0, 64);
const mk = (n: number, group: string, question: string, outcomes: string[], extra: Record<string, unknown> = {}) => ({
  conditionId: c(n), groupItemTitle: group, question, outcomes: JSON.stringify(outcomes), clobTokenIds: JSON.stringify([`${n}11111111111`, `${n}22222222222`]),
  closed: false, active: true, acceptingOrders: true, ...extra,
});

describe("event markets", () => {
  it("labels series, maps, totals and handicaps in pt-BR", () => {
    expect(marketLabel("Map 2 Winner", "")).toBe("Mapa 2 · vencedor");
    expect(marketLabel("Match Winner", "A vs B (BO3)")).toBe("Série · vencedor");
    expect(marketLabel("O/U 2.5 Games", "Games Total: O/U 2.5")).toBe("Total de mapas 2,5");
    expect(marketLabel("Map Handicap: DRAMA (-1.5) vs  Phantom Academy (+1.5)", "")).toBe("Handicap de mapas · DRAMA -1,5");
    expect(outcomeLabel("Over")).toBe("Mais");
    expect(outcomeLabel(" Phantom Academy")).toBe("Phantom Academy");
  });
  it("lists every open market, series first then maps in order, closed ones dropped", () => {
    const ev = { markets: [
      mk(1, "Map 1 Winner", "A vs B - Map 1 Winner", ["A", "B"], { closed: true }),
      mk(2, "Map 2 Winner", "A vs B - Map 2 Winner", ["A", " B"]),
      mk(3, "Match Winner", "Counter-Strike: A vs B (BO3) - Cup", ["A", "B"]),
      mk(4, "O/U 2.5 Games", "Games Total: O/U 2.5", ["Over", "Under"]),
      mk(5, "Map Handicap: A (-1.5) vs B (+1.5)", "Map Handicap: A (-1.5) vs B (+1.5)", ["A", "B"]),
    ] };
    const out = parseEventMarkets(ev);
    expect(out.map((m) => m.label)).toEqual(["Série · vencedor", "Mapa 2 · vencedor", "Total de mapas 2,5", "Handicap de mapas · A -1,5"]);
    expect(out[0]?.market).toBe("A vs B (BO3) - Cup");
    expect(out[2]?.outcomes.map((o) => o.name)).toEqual(["Mais", "Menos"]);
    expect(out[1]?.outcomes[1]).toEqual({ name: "B", tokenId: "222222222222" });
  });
  it("ignores malformed markets", () => {
    expect(parseEventMarkets({ markets: [{ conditionId: "x", clobTokenIds: "[]" }] })).toEqual([]);
    expect(parseEventMarkets(null)).toEqual([]);
  });
});

describe("marketStatusOf", () => {
  it("ended market with a settled side names the winner", () => {
    expect(marketStatusOf({ closed: true, outcomePrices: '["0","1"]', outcomes: '["A","B"]' })).toEqual({ ended: true, winnerIndex: 1, winnerName: "B" });
    expect(marketStatusOf({ acceptingOrders: false, outcomePrices: ["0.995", "0.005"] })).toEqual({ ended: true, winnerIndex: 0, winnerName: null });
  });
  it("an open market at 99¢ is not ended; an ended one without a settled price has no winner", () => {
    expect(marketStatusOf({ closed: false, acceptingOrders: true, outcomePrices: '["0.99","0.01"]' })).toEqual({ ended: false, winnerIndex: null, winnerName: null });
    expect(marketStatusOf({ closed: true, outcomePrices: '["0.5","0.5"]' })).toEqual({ ended: true, winnerIndex: null, winnerName: null });
  });
});
