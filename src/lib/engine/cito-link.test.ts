import { describe, expect, it } from "vitest";
import { citoNameKey, linkCitoSeries, resolveCitoTeams } from "./cito-link";

const H = 3600_000;
const T0 = Date.UTC(2026, 10, 7, 14);
const teams = [
  { id: "acend", name: "Acend" }, { id: "ryvex", name: "Ryvex" },
  { id: "navi", name: "NAVI", short_name: "NAVI" }, { id: "mongolz", name: "The MongolZ" },
  { id: "dup1", name: "NO ORG" }, { id: "dup2", name: "NOORG" },
];
const fixtures = [
  { id: "m1", at: T0, team1Id: "ryvex", team2Id: "acend" },
  { id: "m2", at: T0 + 24 * H, team1Id: "acend", team2Id: "ryvex" },
  { id: "m3", at: T0 - 72 * H, team1Id: "navi", team2Id: "mongolz" },
  { id: "m4", at: T0 - 30 * H, team1Id: "mongolz", team2Id: "navi" },
];

describe("citoNameKey", () => {
  it("drops accents, case and punctuation", () => {
    expect(citoNameKey("QUINTESSÊNCIA")).toBe("quintessencia");
    expect(citoNameKey("ex-ENCE")).toBe("exence");
  });
});

describe("Cito ↔ PandaScore linking", () => {
  it("links rematches one day apart to the right fixture and records slot swaps", () => {
    const teamOf = resolveCitoTeams([], teams, fixtures);
    const s = [
      { id: "c1", at: T0 + 10 * 60_000, team1Name: "Acend", team2Name: "Ryvex" },
      { id: "c2", at: T0 + 24 * H, team1Name: "Acend", team2Name: "Ryvex" },
    ];
    const t = resolveCitoTeams(s, teams, fixtures, teamOf);
    expect(linkCitoSeries(s, t, fixtures)).toEqual([
      { citoId: "c1", matchId: "m1", swapped: true, window: "6h" },
      { citoId: "c2", matchId: "m2", swapped: false, window: "6h" },
    ]);
  });
  it("resolves a differently named team through series co-matched with our fixtures", () => {
    const s = [
      { id: "c3", at: T0 - 72 * H, team1Name: "Natus Vincere", team2Name: "The MongolZ" },
      { id: "c4", at: T0 - 30 * H, team1Name: "The MongolZ", team2Name: "Natus Vincere" },
    ];
    const t = resolveCitoTeams(s, teams, fixtures);
    expect(t.get("Natus Vincere")).toBe("navi");
    expect(linkCitoSeries(s, t, fixtures).map((l) => l.matchId)).toEqual(["m3", "m4"]);
  });
  it("never links an ambiguous name or an ambiguous fixture", () => {
    const t = resolveCitoTeams([{ id: "x", at: T0, team1Name: "No-Org", team2Name: "Acend" }], teams, fixtures);
    expect(t.has("No-Org")).toBe(false);
    const both = [{ id: "c5", at: T0 + 12 * H, team1Name: "Acend", team2Name: "Ryvex" }];
    expect(linkCitoSeries(both, resolveCitoTeams(both, teams, fixtures), fixtures)).toEqual([]);
  });
});
