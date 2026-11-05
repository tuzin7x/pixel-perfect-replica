import { describe, expect, it } from "vitest";
import { editionUrl, newerEditionCandidates, VrsArchive, VRS_KNOWN_EDITIONS } from "./valve-archive";

describe("Valve archive", () => {
  it("builds the raw URL of an edition", () => {
    expect(editionUrl("2024-09-04")).toBe("https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/invitation/2024/standings_global_2024_09_04.md");
    expect(VRS_KNOWN_EDITIONS.length).toBe(28);
  });
  it("guesses only Mondays after the last known edition", () => {
    expect(newerEditionCandidates(Date.parse("2026-11-05T00:00:00Z"))).toEqual([]);
    expect(newerEditionCandidates(Date.parse("2026-12-08T00:00:00Z"))).toEqual(["2026-12-07", "2026-11-30", "2026-11-23", "2026-11-16", "2026-11-09"]);
  });
  const rows = [
    { published_on: "2026-10-05", position: 3, team_key: "furia", roster: ["FalleN", "KSCERATO", "yuurih", "molodoy", "YEKINDAR"] },
    { published_on: "2026-11-02", position: 2, team_key: "furia", roster: ["FalleN", "KSCERATO", "yuurih", "molodoy", "skullz"] },
    { published_on: "2026-11-02", position: 9, team_key: "furia", roster: ["a", "b", "c", "d", "e"] },
  ];
  it("as-of: uses only an edition published before the kickoff (not the same day)", () => {
    const a = new VrsArchive(rows);
    expect(a.rankAt("FURIA", Date.parse("2026-11-02T18:00:00Z"))?.publishedOn).toBe("2026-10-05");
    expect(a.rankAt("FURIA", Date.parse("2026-11-03T10:00:00Z"))).toMatchObject({ position: 2, publishedOn: "2026-11-02" });
    expect(a.rankAt("FURIA", Date.parse("2026-10-01T10:00:00Z"))).toBeNull();
  });
  it("roster changes vs the previous edition", () => {
    const a = new VrsArchive(rows);
    expect(a.rosterChangesAt("FURIA", Date.parse("2026-11-10T00:00:00Z"))).toBe(1);
    expect(a.rosterChangesAt("FURIA", Date.parse("2026-10-10T00:00:00Z"))).toBeNull();
  });
});
