import { describe, expect, it } from "vitest";
import { marketKindOf, nameScore, resolveOutcomeSides } from "./integrity-monitor.server";

describe("integrity monitor: market and outcome identity", () => {
  it("classifies the Polymarket CS2 market names", () => {
    expect(marketKindOf("Counter-Strike: Envy vs Sinners (BO3) - RUSH Brno")).toEqual({
      kind: "series",
      mapNumber: null,
    });
    expect(marketKindOf("Counter-Strike: Envy vs Sinners - Map 2 Winner")).toEqual({
      kind: "map",
      mapNumber: 2,
    });
    expect(marketKindOf("Map Handicap: FF (-1.5) vs ReThink (+1.5)").kind).toBe("handicap");
    expect(marketKindOf("Games Total: O/U 2.5").kind).toBe("totals");
  });
  it("maps outcome names to the fixture's teams and never links an ambiguous pair", () => {
    expect(
      resolveOutcomeSides(
        [
          { index: 0, name: "Envy" },
          { index: 1, name: "Sinners" },
        ],
        "Envy",
        "Sinners",
      ),
    ).toEqual(["A", "B"]);
    expect(
      resolveOutcomeSides(
        [
          { index: 0, name: "Sinners" },
          { index: 1, name: "Envy" },
        ],
        "Envy",
        "Sinners",
      ),
    ).toEqual(["B", "A"]);
    expect(
      resolveOutcomeSides(
        [{ index: 1, name: "FC Famalicão" }],
        "Rebels Gaming",
        "FC Famalicão Esports",
      ),
    ).toEqual(["A", "B"]);
    expect(
      resolveOutcomeSides(
        [
          { index: 0, name: "Team X" },
          { index: 1, name: "Team Y" },
        ],
        "Envy",
        "Sinners",
      ),
    ).toEqual([null, null]);
    expect(
      resolveOutcomeSides(
        [
          { index: 0, name: "Envy" },
          { index: 1, name: "Envy" },
        ],
        "Envy",
        "Sinners",
      ),
    ).toEqual([null, null]);
    expect(nameScore("ex-Copenhagen Wolves", "ex-Copenhagen Wolves")).toBe(1);
  });
});
