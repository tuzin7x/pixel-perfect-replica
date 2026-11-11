/**
 * Liquipedia map-history backfill (owner-approved 2026-11-11): category discovery with a saved
 * cursor, content read in batches inside 4 requests, only series from Aug 2024 on are stored and
 * never overwrite a stored row, an all-older event does not queue its subpages, a title the
 * answer does not bring is given up after 3 tries, and the step ends by itself. No network.
 */
import { describe, expect, it } from "vitest";
import { BACKFILL_CATEGORIES, BACKFILL_MAX_REQUESTS, backfillPageStatus, backfillTitleWanted, runLiquipediaBackfill } from "./liquipedia-backfill.server";

type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const keys: Record<string, string[]> = { liquipedia_backfill_pages: ["title"], liquipedia_backfill_state: ["key"],
    liquipedia_map_results: ["page_title", "match_key", "map_index"], liquipedia_map_vetoes: ["page_title", "match_key", "team_name", "round", "action"] };
  const from = (table: string) => {
    const all = tables[table] ?? (tables[table] = []);
    const preds: ((r: Row) => boolean)[] = [];
    const orders: string[] = [];
    let lim = Infinity, update: Row | null = null, head = false;
    const run = () => {
      const hit = all.filter((r) => preds.every((p) => p(r)));
      if (update) { for (const r of hit) Object.assign(r, update); return { data: null, error: null }; }
      if (head) return { data: null, count: hit.length, error: null };
      const rows = hit.slice().sort((a, b) => { for (const c of orders) { if (a[c] < b[c]) return -1; if (a[c] > b[c]) return 1; } return 0; });
      return { data: rows.slice(0, lim).map((r) => ({ ...r })), error: null };
    };
    const b: any = {
      select: (_c: string, o?: { head?: boolean }) => { head = o?.head === true; return b; },
      is: (c: string, v: any) => { preds.push((r) => (r[c] ?? null) === v); return b; },
      eq: (c: string, v: any) => { preds.push((r) => r[c] === v); return b; },
      order: (c: string) => { orders.push(c); return b; },
      limit: (n: number) => { lim = n; return b; },
      update: (v: Row) => { update = v; return b; },
      upsert: (v: Row | Row[], o?: { ignoreDuplicates?: boolean }) => {
        for (const r of Array.isArray(v) ? v : [v]) {
          const cur = all.find((x) => keys[table]!.every((k) => x[k] === r[k]));
          if (cur) { if (!o?.ignoreDuplicates) Object.assign(cur, r); }
          else all.push({ attempts: 0, fetched_at: null, discovered_at: String(all.length).padStart(6, "0"), ...r });
        }
        return Promise.resolve({ data: null, error: null });
      },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(run).then(res, rej),
    };
    return b;
  };
  return { from } as any;
}

const NOW = Date.parse("2026-11-11T12:00:00Z");
const series = (date: string, a = "natus vincere", b = "parivision") => `{{Match|bestof=1|opponent1={{TeamOpponent|${a}}}|opponent2={{TeamOpponent|${b}}}|date=${date} 18:00 {{Abbr/UTC}}|finished=true
|map1={{Map|map=Mirage|score1=13|score2=9|finished=true}}}}`;
const pageOf = (title: string, content: string, links: string[] = [], i = 0) => ({ title, pageid: 100 + i, revisions: [{ revid: 900 + i, slots: { main: { content } } }], links: links.map((t) => ({ title: t })) });
const allDone = () => BACKFILL_CATEGORIES.map(([key]) => ({ key, cursor: null, done: true }));

describe("backfill rules", () => {
  it("reads a title unless it names only years before the backfill", () => {
    expect(backfillTitleWanted("IEM/Cologne/2025", 2026)).toBe(true);
    expect(backfillTitleWanted("ESEA/Season 51/Advanced/Europe", 2026)).toBe(true);
    expect(backfillTitleWanted("BLAST/Premier/2023/Fall", 2026)).toBe(false);
    expect(backfillTitleWanted("ESL One/Cologne/2019", 2026)).toBe(false);
  });
  it("classifies a page by the dates of its series", () => {
    const since = Date.parse("2024-08-01T00:00:00Z");
    expect(backfillPageStatus([], since, NOW)).toBe("empty");
    expect(backfillPageStatus([null], since, NOW)).toBe("empty");
    expect(backfillPageStatus(["2023-05-01T10:00:00Z"], since, NOW)).toBe("old");
    expect(backfillPageStatus(["2023-05-01T10:00:00Z", "2024-09-01T10:00:00Z"], since, NOW)).toBe("ok");
  });
});

describe("runLiquipediaBackfill", () => {
  it("lists a category, saves the cursor and reads the new pages inside 4 requests", async () => {
    const tables: Record<string, Row[]> = { liquipedia_backfill_state: [], liquipedia_backfill_pages: [], liquipedia_team_aliases: [{ short_name: "natus vincere", canonical_name: "Natus Vincere" }] };
    const asked: Record<string, string>[] = [];
    const query = async (p: Record<string, string>) => {
      asked.push(p);
      if (p.list) return { continue: { cmcontinue: "next|1" }, query: { categorymembers: [{ title: "IEM/Cologne/2025" }, { title: "ESL One/Cologne/2019" }, { title: "Bad|Title" }] } };
      return { query: { pages: [pageOf("IEM/Cologne/2025", series("2025-07-30") + series("2024-06-01", "furia", "mouz"), ["IEM/Cologne/2025/Playoffs", "Other/Page"])] } };
    };
    const text = await runLiquipediaBackfill(fakeDb(tables), NOW, Date.now() + 60_000, { query, disabled: false });
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatchObject({ list: "categorymembers", cmtitle: "Category:S-Tier Tournaments", cmsort: "timestamp", cmdir: "desc", cmend: "2024-05-01T00:00:00Z" });
    expect(asked[0]!.cmcontinue).toBeUndefined();
    expect(tables.liquipedia_backfill_state).toMatchObject([{ key: "S", cursor: "next|1", done: false }]);
    // Only the series from Aug 2024 on, with the stored team name; the subpage joins the queue.
    expect(tables.liquipedia_map_results).toHaveLength(1);
    expect(tables.liquipedia_map_results![0]).toMatchObject({ page_title: "IEM/Cologne/2025", team1_name: "Natus Vincere", map_name: "Mirage", score1: 13, score2: 9, source_id: "liquipedia" });
    expect(tables.liquipedia_map_results![0]!.source_url).toBe("https://liquipedia.net/counterstrike/index.php?curid=100&oldid=900");
    const pages = Object.fromEntries(tables.liquipedia_backfill_pages!.map((r) => [r.title, r]));
    expect(Object.keys(pages).sort()).toEqual(["IEM/Cologne/2025", "IEM/Cologne/2025/Playoffs"]);
    expect(pages["IEM/Cologne/2025"]).toMatchObject({ status: "ok", matches_found: 2, maps_stored: 1 });
    expect(pages["IEM/Cologne/2025/Playoffs"]).toMatchObject({ fetched_at: null, parent_title: "IEM/Cologne/2025" });
    expect(text).toContain("2 pedidos, 1 páginas, 1 séries, 1 mapas");
  });

  it("continues a category from its cursor and ends it when the listing ends", async () => {
    const tables: Record<string, Row[]> = { liquipedia_backfill_state: [{ key: "S", cursor: "next|1", done: false }], liquipedia_backfill_pages: [] };
    const asked: Record<string, string>[] = [];
    await runLiquipediaBackfill(fakeDb(tables), NOW, Date.now() + 60_000, { disabled: false, query: async (p) => { asked.push(p); return { query: { categorymembers: [] } }; } });
    expect(asked[0]!.cmcontinue).toBe("next|1");
    expect(tables.liquipedia_backfill_state![0]).toMatchObject({ key: "S", cursor: null, done: true });
  });

  it("never overwrites a stored row, skips the subpages of an older event and stays inside the request limit", async () => {
    const queued = (title: string, i: number): Row => ({ title, tier: "B", parent_title: null, discovered_at: String(i).padStart(6, "0"), fetched_at: null, attempts: 0 });
    const titles = Array.from({ length: 20 }, (_, i) => "Event/2025/" + String(i).padStart(2, "0"));
    const tables: Record<string, Row[]> = { liquipedia_backfill_state: allDone(), liquipedia_backfill_pages: [queued("Old/Event", 0), ...titles.map((t, i) => queued(t, i + 1))],
      liquipedia_map_results: [] };
    let n = 0;
    const query = async (p: Record<string, string>) => { n++;
      return { query: { pages: p.titles!.split("|").map((t, i) => pageOf(t, t === "Old/Event" ? series("2022-03-01") : series("2025-03-0" + (i + 1)), [t + "/Playoffs"], i)) } }; };
    const db = fakeDb(tables);
    await runLiquipediaBackfill(db, NOW, Date.now() + 60_000, { query, disabled: false });
    expect(n).toBe(BACKFILL_MAX_REQUESTS);
    const pages = Object.fromEntries(tables.liquipedia_backfill_pages!.map((r) => [r.title, r]));
    expect(pages["Old/Event"]).toMatchObject({ status: "old", maps_stored: 0 });
    expect(pages["Old/Event/Playoffs"]).toBeUndefined();
    expect(pages["Event/2025/00/Playoffs"]).toBeDefined();
    expect(tables.liquipedia_backfill_pages!.filter((r) => r.status === "ok")).toHaveLength(15);
    // A row the live collector already stored keeps its values.
    const first = tables.liquipedia_map_results![0]!;
    first.score1 = 99; tables.liquipedia_backfill_pages!.find((r) => r.title === first.page_title)!.fetched_at = null;
    await runLiquipediaBackfill(db, NOW, Date.now() + 60_000, { query, disabled: false });
    expect(tables.liquipedia_map_results!.find((r) => r.page_title === first.page_title)!.score1).toBe(99);
  });

  it("gives up a title the answer never brings after 3 tries, marks a missing page and then reports the end", async () => {
    const tables: Record<string, Row[]> = { liquipedia_backfill_state: allDone(), liquipedia_backfill_pages: [
      { title: "Gone/2025", tier: "C", discovered_at: "1", fetched_at: null, attempts: 0 }, { title: "Renamed/2025", tier: "C", discovered_at: "2", fetched_at: null, attempts: 0 }] };
    const query = async () => ({ query: { pages: [{ title: "Gone/2025", missing: true }] } });
    const db = fakeDb(tables);
    for (let i = 0; i < 3; i++) await runLiquipediaBackfill(db, NOW, Date.now() + 60_000, { query, disabled: false });
    const pages = Object.fromEntries(tables.liquipedia_backfill_pages!.map((r) => [r.title, r]));
    expect(pages["Gone/2025"]).toMatchObject({ status: "missing" });
    expect(pages["Renamed/2025"]).toMatchObject({ status: "skipped", attempts: 3 });
    expect(await runLiquipediaBackfill(db, NOW, Date.now() + 60_000, { query: async () => { throw new Error("no request expected"); }, disabled: false })).toBe("concluído");
  });

  it("is idle when paused or while the migration is pending, and asks nothing without time", async () => {
    expect(await runLiquipediaBackfill(fakeDb({}), NOW, Date.now() + 60_000, { disabled: true })).toBe("pausado");
    const noTable = { from: () => ({ select: () => Promise.resolve({ data: null, error: { code: "PGRST205" } }) }) } as any;
    expect(await runLiquipediaBackfill(noTable, NOW, Date.now() + 60_000, { disabled: false })).toBe("migração 0174 pendente");
    let n = 0;
    const text = await runLiquipediaBackfill(fakeDb({ liquipedia_backfill_state: [], liquipedia_backfill_pages: [] }), NOW, Date.now() + 5_000, { disabled: false, query: async () => { n++; return {}; } });
    expect(n).toBe(0);
    expect(text).toContain("0 pedidos");
  });
});
