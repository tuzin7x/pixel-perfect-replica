/**
 * Review 2026-11-10: the Liquipedia name "mibr.fe" (women's roster) was stored as an
 * alias of MIBR by the old name rule (".fe" dropped like a country suffix). The alias
 * readers must ignore such a row and the resolver must propose the women's team.
 */
import { describe, expect, it } from "vitest";
import { fakeDb } from "@/test/fake-postgrest";
import { loadLiquipediaKeyOf, resolveTeamAliases } from "./team-identity.server";
import { teamKey } from "./team-key";

const NOW = Date.parse("2026-11-10T12:00:00Z");
const TEAMS = [{ id: "t-mibr", name: "MIBR", short_name: "MIBR" }, { id: "t-mibr-fe", name: "MIBR fe", short_name: "MIBR.F" },
  { id: "t-furia", name: "FURIA", short_name: "FURIA" }, { id: "t-zen", name: "Zen", short_name: "ZEN" }];
const WRONG = [
  { id: "a1", source: "liquipedia", alias: "mibr.fe", team_id: "t-mibr", method: "name_key", team: { name: "MIBR" } },
  { id: "a2", source: "liquipedia", alias: "furia.fe", team_id: "t-furia", method: "name_key", team: { name: "FURIA" } },
  { id: "a3", source: "liquipedia", alias: "mibr", team_id: "t-mibr", method: "name_key", team: { name: "MIBR" } },
];

describe("Liquipedia identity of a women's roster", () => {
  it("loadLiquipediaKeyOf never resolves 'x.fe' to the main roster, stored alias or not", async () => {
    const keyOf = await loadLiquipediaKeyOf(fakeDb({ team_aliases: WRONG }).db);
    expect(keyOf("mibr")).toBe(teamKey("MIBR"));
    expect(keyOf("mibr.fe")).toBe(teamKey("MIBR fe"));
    expect(keyOf("furia.fe")).toBe(teamKey("FURIA fe"));
    expect(keyOf("zen (female team)")).not.toBe(teamKey("Zen"));
    expect((await loadLiquipediaKeyOf({ from: () => { throw new Error("db down"); } }))("mibr.fe")).toBe(teamKey("MIBR fe"));
  });

  it("resolveTeamAliases proposes the women's team for 'mibr.fe' and never links a women's name to another roster", async () => {
    const map = (id: string, a: string, b: string) => ({ id, played_at: "2026-10-01T22:00:00Z", team1_name: a, team2_name: b, match_key: id, page_title: "Sample/2026" });
    const fake = fakeDb({ team_aliases: WRONG, teams: TEAMS, matches: [],
      liquipedia_map_results: [map("m1", "mibr.fe", "furia.fe"), map("m2", "mibr", "zen (female team)")] });
    const written: any[] = [];
    const db = { from: (t: string) => Object.assign(fake.db.from(t), { upsert: async (rows: any[]) => { written.push(...rows); return { error: null }; } }) };
    await resolveTeamAliases(db, NOW);
    const links = written.map((r) => [r.alias, r.team_id]);
    expect(links).toContainEqual(["mibr.fe", "t-mibr-fe"]);
    // No "FURIA fe" team and no women's Zen here: those names stay unresolved instead of reaching FURIA / Zen.
    expect(links.filter(([alias]) => alias === "furia.fe" || alias === "zen (female team)")).toEqual([]);
    expect(links.some(([alias, id]) => String(alias).includes("fe") && (id === "t-mibr" || id === "t-furia" || id === "t-zen"))).toBe(false);
  });
});
