import { describe, expect, it } from "vitest";
import { coMatchProposals, nameKeyProposals } from "./team-identity";
import { liquipediaTeamKey, teamKey, teamKeyNoDotSuffix } from "@/lib/team-key";

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
describe("team identity", () => {
  it("links an external name only when exactly one local team shares its key", () => {
    const teams = [{ id: "v", name: "Team Vitality", short_name: "Vitality" }, { id: "n", name: "Natus Vincere", short_name: "NAVI" }];
    const p = nameKeyProposals(["vitality", "navi", "unknown"], teams, key, key);
    expect(p.map((x) => [x.alias, x.teamId])).toEqual([["vitality", "v"], ["navi", "n"]]);
  });
  // Map coverage 2026-11-10: "dnk" (Liquipedia) was ambiguous between the team NAMED DNK and two
  // national sides whose SHORT name is DNK; "kuusamo" never met our "KUUSAMO.gg" (key "kuusamogg").
  it("with fullNameFirst a unique full-name match wins over other teams' short names; two full names stay ambiguous", () => {
    const teams = [{ id: "dnk", name: "DNK", short_name: "DNK" }, { id: "den", name: "Denmark", short_name: "DNK" }, { id: "den-fe", name: "Denmark fe", short_name: "DNK" },
      { id: "tcf", name: "The Chosen Few", short_name: "TCF" }, { id: "bench", name: "BENCHPRESS", short_name: "TCF" },
      { id: "x1", name: "Twin", short_name: "TW1" }, { id: "x2", name: "TWIN", short_name: "TW2" }, { id: "solo", name: "Solo Squad", short_name: "SOLO" }];
    const links = (o?: Parameters<typeof nameKeyProposals>[4]) =>
      nameKeyProposals(["dnk", "tcf", "twin", "solo"], teams, key, key, o).map((x) => [x.alias, x.teamId]);
    // Pooled keys (default, still used by the other sources): "dnk" has three teams, never linked.
    expect(links()).toEqual([["solo", "solo"]]);
    // Full name first: DNK links; "tcf" (two short names) and "twin" (two full names) never link.
    expect(links({ fullNameFirst: true })).toEqual([["dnk", "dnk"], ["solo", "solo"]]);
  });
  it("keys our own names with the extra normalisation too, and still needs exactly one team", () => {
    const noSuffix = (n: string) => key(n.toLowerCase().replace(/\.[a-z]{2}$/, ""));
    const teams = [{ id: "ksm", name: "KUUSAMO.gg", short_name: "KSM" }, { id: "a", name: "Alpha.gg" }, { id: "b", name: "Alpha" }];
    expect(nameKeyProposals(["kuusamo", "alpha"], teams, key, key).map((x) => [x.alias, x.teamId])).toEqual([["alpha", "b"]]);
    // "kuusamo" now meets KUUSAMO.gg; "alpha" could be Alpha or Alpha.gg: ambiguous, never linked.
    expect(nameKeyProposals(["kuusamo", "alpha"], teams, key, key, { fullNameFirst: true, localNameAlsoBy: noSuffix }).map((x) => [x.alias, x.teamId]))
      .toEqual([["kuusamo", "ksm"]]);
  });
  // Review 2026-11-10: "mibr.fe" (Liquipedia, women's roster) was keyed "mibr" and linked to MIBR.
  it("with the real key functions a women's roster name links to the women's team, never to the main roster", () => {
    const teams = [{ id: "mibr", name: "MIBR", short_name: "MIBR" }, { id: "mibr-fe", name: "MIBR fe", short_name: "MIBR.F" },
      { id: "furia", name: "FURIA", short_name: "FURIA" }, { id: "nouns-fe", name: "Nouns.fe", short_name: "NOUNS.F" }];
    const p = nameKeyProposals(["mibr.fe", "mibr", "furia.fe", "nouns", "nouns.fe"], teams, liquipediaTeamKey, teamKey,
      { fullNameFirst: true, localNameAlsoBy: teamKeyNoDotSuffix });
    // "furia.fe" has no women's team here and "nouns" (men) has no team here: neither is linked.
    expect(p.map((x) => [x.alias, x.teamId])).toEqual([["mibr.fe", "mibr-fe"], ["mibr", "mibr"], ["nouns.fe", "nouns-fe"]]);
  });
  it("co-matches an unknown name through >= 2 agreeing fixtures and never on conflict", () => {
    const d = (h: number) => Date.parse("2026-10-01T00:00:00Z") + h * 3600_000;
    const known = new Map([["vitality", "v"]]);
    const fixtures = [{ at: d(0), t1: "v", t2: "x" }, { at: d(200), t1: "x", t2: "v" }];
    const series = [{ at: d(2), a: "vitality", b: "spirit." }, { at: d(201), a: "spirit.", b: "vitality" }];
    expect(coMatchProposals(series, fixtures, known)).toEqual([expect.objectContaining({ alias: "spirit.", teamId: "x", method: "co_match" })]);
    expect(coMatchProposals(series.slice(0, 1), fixtures, known)).toEqual([]);
    const conflict = [...fixtures, { at: d(400), t1: "v", t2: "y" }];
    expect(coMatchProposals([...series, { at: d(401), a: "vitality", b: "spirit." }], conflict, known)).toEqual([]);
  });
});
