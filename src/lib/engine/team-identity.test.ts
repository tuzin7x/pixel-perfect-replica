import { describe, expect, it } from "vitest";
import { coMatchProposals, nameKeyProposals } from "./team-identity";

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
describe("team identity", () => {
  it("links an external name only when exactly one local team shares its key", () => {
    const teams = [{ id: "v", name: "Team Vitality", short_name: "Vitality" }, { id: "n", name: "Natus Vincere", short_name: "NAVI" }];
    const p = nameKeyProposals(["vitality", "navi", "unknown"], teams, key, key);
    expect(p.map((x) => [x.alias, x.teamId])).toEqual([["vitality", "v"], ["navi", "n"]]);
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
