/**
 * Re-audit F10 (2026-11-14): the team filter ran on the first 500 rows AFTER the limit, so a team that
 * only appeared later read as "no matches". The fake applies every filter, the order and the range, so
 * a filter moved back after the limit (or a lost truncation flag) fails here.
 */
import { describe, expect, it } from "vitest";

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { teams: [], matches: [] };

function fakeDb() {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const sorts: [string, boolean][] = [];
      let lo = 0, hi = Infinity;
      const like = (pattern: string) => new RegExp("^" + pattern.split("%").map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i");
      const q = {
        select() { return q; },
        ilike(k: string, pattern: string) { const re = like(pattern); rows = rows.filter(r => re.test(String(r[k] ?? ""))); return q; },
        eq(k: string, v: unknown) { rows = rows.filter(r => r[k] === v); return q; },
        // only the shape the tool sends: "team1_id.in.(a,b),team2_id.in.(a,b)"
        or(expr: string) {
          const parts = [...expr.matchAll(/(\w+)\.in\.\(([^)]*)\)/g)].map(m => [m[1]!, new Set(m[2]!.split(","))] as const);
          rows = rows.filter(r => parts.some(([k, ids]) => ids.has(String(r[k]))));
          return q;
        },
        order(k: string, o?: { ascending?: boolean }) { sorts.push([k, o?.ascending !== false]); return q; },
        limit(n: number) { hi = Math.min(hi, n - 1); return q; },
        range(a: number, b: number) { lo = a; hi = b; return q; },
        then(ok: (v: unknown) => unknown) {
          const sorted = [...rows].sort((x, y) => {
            for (const [k, asc] of sorts) { const a = String(x[k]), b = String(y[k]); if (a !== b) return (a < b ? -1 : 1) * (asc ? 1 : -1); }
            return 0;
          });
          return Promise.resolve({ data: sorted.slice(lo, hi + 1), error: null }).then(ok);
        },
      };
      return q;
    },
  };
}
import { likeLiteral, listMatchesPage, matchesText } from "./list-matches-query";

const team = (id: string, name: string) => ({ id, name });
const pad = (i: number) => String(i).padStart(4, "0");
function seed(n: number, vitalityFrom: number, vitalityCount: number) {
  tables["teams"] = [team("a", "Alpha"), team("b", "Beta"), team("v", "Team Vitality")];
  tables["matches"] = Array.from({ length: n }, (_, i) => {
    const vit = i >= vitalityFrom && i < vitalityFrom + vitalityCount;
    const t1 = vit ? team("v", "Team Vitality") : team("a", "Alpha"), t2 = team("b", "Beta");
    return { id: "m" + pad(i), status: i % 2 ? "finished" : "upcoming", format: "BO3", scheduled_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(),
      team1_id: t1.id, team2_id: t2.id, team1: t1, team2: t2, tournament: null };
  });
}
// Same answer shape as the tool (structuredContent + text), built by the runtime-neutral module.
const call = async (args: Record<string, unknown>) => {
  const page = await listMatchesPage<{ id: string; status: string; format: string | null; scheduled_at: string | null; team1: { name: string } | null; team2: { name: string } | null }>(fakeDb(), args);
  return { content: [{ text: matchesText(page.rows, page) }], structuredContent: { matches: page.rows, truncated: page.truncated, nextOffset: page.nextOffset } };
};

describe("list_matches (MCP) filters the team before the limit (re-audit F10)", () => {
  it("a team that only appears beyond row 500 is found, with and without a status filter", async () => {
    seed(600, 550, 10);
    const all = await call({ team: "vitality" });
    expect(all.structuredContent.matches.map(m => m.id)).toEqual(Array.from({ length: 10 }, (_, i) => "m" + pad(550 + i)));
    expect(all.structuredContent.truncated).toBe(false);
    const upcoming = await call({ team: "Vitality", status: "upcoming" });
    expect(upcoming.structuredContent.matches).toHaveLength(5);
    expect(upcoming.content[0]!.text).not.toContain("Nenhuma partida");
  });
  it("pages with an explicit truncation flag and the next offset, never a silent cut", async () => {
    seed(600, 550, 30);
    const first = await call({ team: "vitality" });
    expect(first.structuredContent.matches).toHaveLength(25);
    expect(first.structuredContent).toMatchObject({ truncated: true, nextOffset: 25 });
    expect(first.content[0]!.text).toContain("offset=25");
    const second = await call({ team: "vitality", offset: 25 });
    expect(second.structuredContent.matches.map(m => m.id)).toEqual(Array.from({ length: 5 }, (_, i) => "m" + pad(575 + i)));
    expect(second.structuredContent).toMatchObject({ truncated: false, nextOffset: null });
  });
  it("without a team: the first page by date, flagged when more exist", async () => {
    seed(30, 0, 0);
    const r = await call({ limit: 10 });
    expect(r.structuredContent.matches.map(m => m.id)).toEqual(Array.from({ length: 10 }, (_, i) => "m" + pad(i)));
    expect(r.structuredContent).toMatchObject({ truncated: true, nextOffset: 10 });
    expect((await call({ limit: 30 })).structuredContent.truncated).toBe(false);
  });
  it("an unknown team says so, and LIKE wildcards in the text never widen the search", async () => {
    seed(20, 5, 3);
    expect((await call({ team: "Liquid" })).content[0]!.text).toContain("Nenhuma equipe registrada com \"Liquid\"");
    expect(likeLiteral("a_b%c*")).toBe("abc");
    await expect(call({ team: "%" })).rejects.toThrow(/Informe parte do nome/);
  });
});
