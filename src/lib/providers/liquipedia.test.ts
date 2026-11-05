import { describe, expect, it } from "vitest";
import { parseLiquipediaRoster, liquipediaRosterDate, liquipediaPlayerIds } from "./liquipedia";

const page = (content: string) => "{{Infobox team|name=Example}}\n" + content;
describe("Liquipedia dated roster extraction", () => {
  it("handles nested templates, reference/link pipes and separates staff from roster roles", () => {
    const result = parseLiquipediaRoster(page(`
{{Squad|status=active
|{{Person|id=Alpha|name=[[Example|Display]]|joindate=2025-01-02 <ref>{{cite web|date=2030-01-01|url=https://example.com}}</ref>}}
|{{Person|id=Coach|role=Coach|joindate=2025-02-01}}
|{{Person|id=Substitute|role=Stand-in|joindate={{abbr|2025-02-04|stand-in until 2025-03-01}}}}
}}
{{Squad|type=staff|status=active|{{Person|id=Manager|role=CEO|joindate=2020-01-01}}}}
`));
    expect(result.status).toBe("ok");
    expect(result.entries.map(e => [e.playerTitle, e.role, e.rosterStatus])).toEqual([
      ["Alpha", "Player", "active"], ["Coach", "Coach", "active"], ["Substitute", "Stand-in", "active"],
    ]);
    expect(result.entries[0]!.joined).toMatchObject({ date: "2025-01-02", precision: "day" });
    expect(result.entries[2]!.joined).toMatchObject({ date: null, precision: "ambiguous" });
    expect(result.entries.every(e => e.playerExternalId === null)).toBe(true);
  });
  it("preserves repeated tenures and distinguishes inactive from released", () => {
    const r = parseLiquipediaRoster(page(`{{Squad|status=former
|{{Person|id=Alpha|joindate=2024-01-01|inactivedate=2024-02-01|leavedate=2024-03-01}}
|{{Person|id=Alpha|role=Coach|joindate=2025-01-01|leavedate=2025-02-01}}}}`));
    expect(r.entries).toHaveLength(2);
    expect(r.entries.map(e => e.entryIndex)).toEqual([0, 1]);
    expect(r.entries[0]!.inactive.date).toBe("2024-02-01");
    expect(r.entries[0]!.left.date).toBe("2024-03-01");
    expect(r.entries[1]!.joined.date).toBe("2025-01-01");
  });
  it.each([
    ["2024-02-29", "day", "2024-02-29"], ["2025-02-29", "ambiguous", null],
    ["2025-02", "month", null], ["2025", "year", null], [undefined, "unknown", null],
    ["2025-02-??", "ambiguous", null], ["{{abbr|2025-01-01|loan intervals}}", "ambiguous", null],
  ])("does not manufacture a date for %s", (input, precision, date) => {
    expect(liquipediaRosterDate(input)).toMatchObject({ precision, date });
  });
  it("marks contradictory dates explicitly without storing a fabricated interval", () => {
    const r = parseLiquipediaRoster(page("{{Squad|status=former|{{Person|id=Alpha|joindate=2025-03-01|leavedate=2024-03-01}}}}"));
    expect(r.entries[0]).toMatchObject({ dateIssues: ["leave_before_join"], joined: { date: null }, left: { date: null } });
  });
  it("distinguishes unsupported source format from a genuinely empty roster", () => {
    expect(parseLiquipediaRoster("{{Person|id=Alpha}} ")).toMatchObject({ status: "unsupported", entries: [] });
    expect(parseLiquipediaRoster(page("{{OtherRosterFormat|data=unknown}}"))).toMatchObject({ status: "unsupported", entries: [] });
    expect(parseLiquipediaRoster(page("{{Squad|status=active|}}"))).toMatchObject({ status: "empty", entries: [] });
    expect(parseLiquipediaRoster(page("{{Squad|status=active|{{Person|id=Alpha|link=valorant:Alpha}}}}"))).toMatchObject({ status: "unsupported", entries: [] });
    expect(parseLiquipediaRoster(page("{{Squad|status=active|{{Squad|status=former|{{Person|id=Alpha}}}}}}"))).toMatchObject({ status: "unsupported", entries: [] });
  });
  it("fails on incomplete/conflicting input rather than importing a partial history", () => {
    expect(() => parseLiquipediaRoster(page("{{Squad|status=active|{{Person|id=Alpha}}"))).toThrow("incompleto");
    expect(() => parseLiquipediaRoster(page("{{Squad|status=active|{{Person|id=Alpha|id=Beta}}}}"))).toThrow("conflitante");
  });
});

describe("Liquipedia canonical player identity", () => {
  it("uses only MediaWiki normalization/redirects, never a similar nickname", () => {
    const result = liquipediaPlayerIds({ query: {
      normalized: [{ from: "alpha_alias", to: "Alpha alias" }], redirects: [{ from: "Alpha alias", to: "Alpha" }],
      pages: [{ pageid: 12, ns: 0, title: "Alpha" }, { pageid: 13, ns: 0, title: "Similar" }],
    } }, ["alpha_alias", "Alph", "Similar"]);
    expect(result.get("alpha_alias")).toEqual({ id: "12", title: "Alpha" });
    expect(result.has("Alph")).toBe(false);
  });
  it("rejects disambiguation, missing pages, interwiki, wrong namespace and redirect cycles", () => {
    const result = liquipediaPlayerIds({ query: { redirects: [{ from: "Cycle", to: "Loop" }, { from: "Loop", to: "Cycle" }], pages: [
      { title: "Missing", ns: 0, missing: true }, { title: "Ambiguous", ns: 0, pageid: 5, pageprops: { disambiguation: "" } },
      { title: "File:Alpha", ns: 6, pageid: 6 }, { title: "valorant:Alpha", ns: 0, pageid: 7 },
    ] } }, ["Cycle", "Missing", "Ambiguous", "File:Alpha", "valorant:Alpha"]);
    expect(result.size).toBe(0);
  });
});
