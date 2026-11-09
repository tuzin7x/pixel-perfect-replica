/**
 * Map collector run (Analista Esportivo v1, 2026-11-09): the wrong link
 * "CCT Europe Series #13 2026" -> "CCT/2026/Europe/Series 2" is searched again
 * and replaced (old title kept in `relinked`), a numbered league whose page is
 * already stored links WITHOUT a request, the tournaments playing in the next
 * 48h are searched first, their pages are the first ones read for LAN/online,
 * and the run stays within its 4 Liquipedia requests. The provider is mocked
 * (no network); the fake database mirrors the rows seen in production.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const requests: Record<string, string>[] = [];
vi.mock("@/lib/providers/liquipedia.server", () => ({
  LiquipediaProvider: class {
    requests = 0;
    private max: number;
    constructor(_db: unknown, o: { maxRequests?: number }) { this.max = o.maxRequests ?? 4; }
    async query(p: Record<string, string>) {
      if (this.requests >= this.max) throw new Error("Limite de requisições Liquipedia atingido nesta execução.");
      this.requests++; requests.push(p);
      if (p.list === "search") {
        const q = p.srsearch ?? "";
        if (q.startsWith("intitle:13 cct europe series")) return { query: { search: [{ title: "CCT/2026/Europe/Series 12" }, { title: "CCT/2026/Europe/Series 13" }] } };
        if (q.startsWith("intitle:59 esea advanced europe")) return { query: { search: [{ title: "ESEA/Season 59/Advanced/Europe" }, { title: "ESEA/Season 59/Advanced/North America" }] } };
        return { query: { search: [] } };
      }
      if (p.titles) {
        return { query: { pages: p.titles.split("|").map((title, i) => ({ title, pageid: 100 + i,
          revisions: [{ revid: 900 + i, slots: { main: { content: "{{Infobox league\n|name=" + title + "\n|type=Online\n}}\n" } } }], links: [] })) } };
      }
      return { query: {} };
    }
  },
}));

type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const keyOf: Record<string, string> = { liquipedia_tournament_links: "pandascore_name", liquipedia_map_pages: "title", liquipedia_team_aliases: "short_name" };
  const upserts: { table: string; rows: Row[] }[] = [];
  const cmp = (a: any, b: any) => (typeof a === "string" && typeof b === "string" && /^\d{4}-/.test(a) && /^\d{4}-/.test(b) ? Date.parse(a) - Date.parse(b) : a < b ? -1 : a > b ? 1 : 0);
  const from = (table: string) => {
    const preds: ((r: Row) => boolean)[] = [];
    const orders: { col: string; asc: boolean }[] = [];
    let lim = Infinity, off = 0, update: Row | null = null;
    const run = () => {
      const all = tables[table] ?? (tables[table] = []);
      const hit = all.filter((r) => preds.every((p) => p(r)));
      if (update) { for (const r of hit) Object.assign(r, update); return { data: null, error: null }; }
      let rows = hit.slice();
      if (orders.length) rows.sort((a, b) => { for (const o of orders) { const c = cmp(a[o.col], b[o.col]); if (c) return o.asc ? c : -c; } return 0; });
      return { data: rows.slice(off, off + lim).map((r) => ({ ...r })), error: null };
    };
    const b: any = {
      select: () => b,
      eq: (c: string, v: any) => { preds.push((r) => r[c] === v); return b; },
      neq: (c: string, v: any) => { preds.push((r) => r[c] !== v); return b; },
      is: (c: string, v: any) => { preds.push((r) => (r[c] ?? null) === v); return b; },
      gt: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) > 0); return b; },
      gte: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) >= 0); return b; },
      lt: (c: string, v: any) => { preds.push((r) => r[c] != null && cmp(r[c], v) < 0); return b; },
      in: (c: string, vs: any[]) => { preds.push((r) => vs.includes(r[c])); return b; },
      not: (c: string) => { preds.push((r) => r[c] != null); return b; },
      or: () => b, // due-page filters: every stored page is due in this scenario
      order: (c: string, o?: { ascending?: boolean }) => { orders.push({ col: c, asc: o?.ascending !== false }); return b; },
      limit: (n: number) => { lim = n; return b; },
      range: (a: number, z: number) => { off = a; lim = z - a + 1; return b; },
      update: (v: Row) => { update = v; return b; },
      upsert: (v: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => {
        const rows = Array.isArray(v) ? v : [v];
        upserts.push({ table, rows: rows.map((r) => ({ ...r })) });
        const all = tables[table] ?? (tables[table] = []);
        const key = o?.onConflict ?? keyOf[table];
        for (const r of rows) {
          const cur = key && !key.includes(",") ? all.find((x) => x[key] === r[key]) : undefined;
          if (cur) { if (!o?.ignoreDuplicates) Object.assign(cur, r); } else all.push({ ...r });
        }
        return Promise.resolve({ data: null, error: null });
      },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    };
    return b;
  };
  return { db: { from } as any, tables, upserts };
}

const NOW = Date.parse("2026-11-09T19:30:00Z"), H = 3600_000, iso = (t: number) => new Date(t).toISOString();
const page = (title: string, o: Row = {}): Row => ({ title, tier: "B", parent_title: null, discovered_at: iso(NOW - 4 * 24 * H), last_fetched_at: iso(NOW - 25 * H),
  last_status: "ok", matches_found: 10, event_type: null, latest_match_at: null, ...o });

afterEach(() => { vi.useRealTimers(); requests.length = 0; });

describe("collectLiquipediaMaps: tournament links and LAN/online order", () => {
  it("replaces the wrong #13 link, links stored numbered leagues for free and types the next-48h events first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
    const { db, tables } = fakeDb({
      liquipedia_team_aliases: [],
      liquipedia_map_pages: [
        // Newest root discovered 1h ago: the 6h category discovery does not run.
        page("CCT/2026/Europe/Series 2", { tier: "C", discovered_at: iso(NOW - 1 * H), last_fetched_at: null, matches_found: 0, last_status: null }),
        page("NODWIN Gaming/Clutch Series/13"), page("NODWIN Gaming/Clutch Series/14", { matches_found: 0 }),
        page("NODWIN Gaming/Clutch Series/14/Play-In", { parent_title: "NODWIN Gaming/Clutch Series/14", event_type: "online" }),
        page("Intel Extreme Masters/2026/Beijing", { tier: "S", event_type: "offline", last_fetched_at: iso(NOW - 1 * H) }),
      ],
      tournaments: [
        { id: "t-cct13", name: "CCT Europe Series #13 2026", tier: "c" },
        { id: "t-nodwin", name: "NODWIN Clutch Series Season 14 2026", tier: "d" },
        { id: "t-esea", name: "ESEA Advanced Europe season 59 2026", tier: "d" },
        { id: "t-oldc", name: "Old C Cup 2026", tier: "c" },
        { id: "t-iem", name: "IEM Beijing 2026", tier: "s" },
      ],
      matches: [
        { id: "m1", tournament_id: "t-cct13", scheduled_at: iso(NOW + 17 * H), status: "upcoming" },
        { id: "m2", tournament_id: "t-nodwin", scheduled_at: iso(NOW + 14 * H), status: "upcoming" },
        { id: "m3", tournament_id: "t-esea", scheduled_at: iso(NOW + 22 * H), status: "upcoming" },
        { id: "m4", tournament_id: "t-oldc", scheduled_at: iso(NOW - 10 * 24 * H), status: "finished" },
        { id: "m5", tournament_id: "t-iem", scheduled_at: iso(NOW - 2 * 24 * H), status: "finished" },
      ],
      market_kickoff_snapshots: [], polymarket_odds_ticks: [],
      liquipedia_tournament_links: [
        { pandascore_name: "CCT Europe Series #13 2026", tier: "C", liquipedia_title: "CCT/2026/Europe/Series 2", searched_at: "2026-11-09T15:07:07.255Z",
          candidates: ["CCT/2026/Europe/Series 2", "CCT/2026/Europe/Series 11", "CCT/2026/Europe/Series 12", "CCT/2026/Europe/Series 7"] },
        { pandascore_name: "IEM Beijing 2026", tier: "S", liquipedia_title: "Intel Extreme Masters/2026/Beijing", searched_at: "2026-11-06T18:37:06.871Z", candidates: [] },
      ],
      liquipedia_map_results: [], liquipedia_map_vetoes: [],
    });
    const { collectLiquipediaMaps } = await import("./liquipedia-maps.server");
    const r = await collectLiquipediaMaps(db, { deadline: NOW + 60_000, maxRequests: 4 });

    const link = (n: string) => tables.liquipedia_tournament_links!.find((l) => l.pandascore_name === n)?.liquipedia_title;
    expect(link("CCT Europe Series #13 2026")).toBe("CCT/2026/Europe/Series 13");
    expect(link("NODWIN Clutch Series Season 14 2026")).toBe("NODWIN Gaming/Clutch Series/14");
    expect(link("ESEA Advanced Europe season 59 2026")).toBe("ESEA/Season 59/Advanced/Europe");
    expect(r.relinked).toEqual([{ name: "CCT Europe Series #13 2026", from: "CCT/2026/Europe/Series 2", to: "CCT/2026/Europe/Series 13" }]);
    expect(r.linkedLocal).toBe(1);
    expect(r.upcomingUnlinked).toBe(0);
    // Searches: the two upcoming events first (soonest first), the old C cup last; NODWIN cost no request.
    const searches = requests.filter((p) => p.list === "search").map((p) => p.srsearch);
    expect(searches).toEqual(["intitle:13 cct europe series 2026", "intitle:59 esea advanced europe 2026", "intitle:2026 old c cup"]);
    // The one content request starts with the next-48h events, soonest first.
    const content = requests.find((p) => p.titles)!.titles!.split("|");
    expect(content.slice(0, 3)).toEqual(["NODWIN Gaming/Clutch Series/14", "CCT/2026/Europe/Series 13", "ESEA/Season 59/Advanced/Europe"]);
    const typeOf = (t: string) => tables.liquipedia_map_pages!.find((p) => p.title === t)?.event_type;
    expect(["NODWIN Gaming/Clutch Series/14", "CCT/2026/Europe/Series 13", "ESEA/Season 59/Advanced/Europe"].map(typeOf)).toEqual(["online", "online", "online"]);
    expect(r.requests).toBe(4);
    expect(requests).toHaveLength(4);
  });
});
