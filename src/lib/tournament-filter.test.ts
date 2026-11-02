import { describe, expect, it } from "vitest";
import { matchesTournamentFilter, tournamentFilterOptions, tournamentNameKey } from "./tournament-filter";

const fixtures = [
  { tournament: { id: "stage-a", name: "IEM Beijing 2026" } },
  { tournament: { id: "stage-b", name: "IEM Beijing 2026" } },
  { tournament: { id: "stage-c", name: "  IEM   Beijing 2026  " } },
  { tournament: { id: "stage-d", name: "iem beijing 2026" } },
  { tournament: { id: "cct-groups", name: "CCT Europe Closed Qualifier: Series #13 2026" } },
  { tournament: { id: "cct-playoffs", name: "CCT Europe Closed Qualifier: Series #13 2026" } },
  { tournament: { id: "nodwin", name: "NODWIN Clutch Series Season 14 2026" } },
  { tournament: { id: "different-edition", name: "IEM Beijing 2027" } },
  { tournament: null },
];

describe("dashboard tournament picker", () => {
  it("displays a championship once despite multiple IDs for its stages", () => {
    const options = tournamentFilterOptions(fixtures);
    expect(options).toHaveLength(4);
    expect(options.filter(x => x.key === "iem beijing 2026")).toHaveLength(1);
    expect(options.filter(x => x.key === "cct europe closed qualifier: series #13 2026")).toHaveLength(1);
    expect(options.map(x => x.name)).toContain("NODWIN Clutch Series Season 14 2026");
  });

  it("selecting one championship includes matches across all its stage IDs", () => {
    const key = tournamentNameKey("IEM Beijing 2026");
    expect(fixtures.filter(m => matchesTournamentFilter(m,key))).toHaveLength(4);
    expect(fixtures.filter(m => matchesTournamentFilter(m,"all"))).toHaveLength(fixtures.length);
  });

  it("does not combine unrelated editions or different championships", () => {
    const key = tournamentNameKey("IEM Beijing 2026");
    expect(matchesTournamentFilter(fixtures[7]!,key)).toBe(false);
    expect(matchesTournamentFilter(fixtures[4]!,key)).toBe(false);
    expect(matchesTournamentFilter(fixtures[8]!,key)).toBe(false);
  });

  it("treats whitespace, casing and Unicode variants as identical", () => {
    expect(tournamentNameKey("  IEM  Beijing 2026 ")).toBe(tournamentNameKey("iem beijing 2026"));
    expect(tournamentNameKey("ＥＳＥＡ  Advanced")).toBe(tournamentNameKey("esea advanced"));
    expect(tournamentFilterOptions([{tournament:{id:"x",name:" "}}, {tournament:null}])).toEqual([]);
  });
});
