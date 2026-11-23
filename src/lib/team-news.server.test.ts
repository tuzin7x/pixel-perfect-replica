/**
 * News block of the match page (Analista Esportivo v1, 2026-11-10): dated
 * Liquipedia media entries of the two teams, free source, no external request.
 * Before: `getMatchNews` called a paid web search and the block showed
 * "indisponível" without dated items.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { loadTeamNews } from "./team-news.server";
import { loadLiquipediaKeyOf } from "./team-identity.server";
import { liquipediaTeamKey, teamKey } from "./team-key";

type Row = Record<string, any>;
/** Minimal PostgREST stand-in: eq / in / gte / lte / order / limit over in-memory tables. */
function fakeDb(tables: Record<string, Row[] | { error: Row }>) {
  const reads: string[] = [];
  const from = (table: string) => {
    reads.push(table);
    const preds: ((r: Row) => boolean)[] = [];
    let order: { col: string; asc: boolean } | null = null, lim = Infinity;
    const b: any = {
      select: () => b,
      eq: (c: string, v: any) => { preds.push((r) => r[c] === v); return b; },
      in: (c: string, vs: any[]) => { preds.push((r) => vs.includes(r[c])); return b; },
      gte: (c: string, v: any) => { preds.push((r) => r[c] >= v); return b; },
      lte: (c: string, v: any) => { preds.push((r) => r[c] <= v); return b; },
      order: (c: string, o?: { ascending?: boolean }) => { order = { col: c, asc: o?.ascending !== false }; return b; },
      limit: (n: number) => { lim = n; return b; },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve().then(() => {
        const t = tables[table];
        if (!t) return { data: null, error: { code: "PGRST205", message: "Could not find the table" } };
        if (!Array.isArray(t)) return { data: null, error: t.error };
        const rows = t.filter((r) => preds.every((p) => p(r)));
        if (order) rows.sort((x, y) => (x[order!.col] < y[order!.col] ? -1 : x[order!.col] > y[order!.col] ? 1 : 0) * (order!.asc ? 1 : -1));
        return { data: rows.slice(0, lim), error: null };
      }).then(res, rej),
    };
    return b;
  };
  return { db: { from } as any, reads };
}

const KICK = Date.parse("2026-11-10T18:00:00Z"), NOW = Date.parse("2026-11-10T12:00:00Z");
const media = (o: Row): Row => ({ team_name: "vitality", published_on: "2026-11-08", url: "https://www.hltv.org/news/1/a", title: "apEX: ready", outlet: "hltv",
  author: "Striker", player: "apEX", kind: "interview", language: null, page_title: "Sample/2026",
  source_url: "https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2", fetched_at: "2026-11-09T10:00:00.000Z", ...o });
const fixture = { team1Id: "t-vit", team2Id: "t-fal", team1Name: "Team Vitality", team2Name: "Team Falcons", team1Short: "VIT", team2Short: "FLC", kickoffMs: KICK };
// The one Liquipedia identity (alias first, normalised name as fallback), as `dossierKeyOf` builds it.
const ALIAS: Record<string, string> = { vitality: teamKey("Team Vitality"), falcons: teamKey("Team Falcons"), "team spirit": teamKey("Spirit") };
const keyOf = (n: string) => ALIAS[n] ?? liquipediaTeamKey(n);

afterEach(() => { vi.restoreAllMocks(); });

describe("loadTeamNews", () => {
  it("returns the dated items of the two teams only, newest first, and makes no external request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => { throw new Error("no network in the news block"); });
    const { db, reads } = fakeDb({
      team_aliases: [{ source: "liquipedia", alias: "vitality", team_id: "t-vit" }, { source: "liquipedia", alias: "falcons", team_id: "t-fal" },
        { source: "liquipedia", alias: "team spirit", team_id: "t-spirit" }],
      // "flc" was stored before the short name was resolved to "falcons".
      liquipedia_team_aliases: [{ short_name: "flc", canonical_name: "falcons" }, { short_name: "falcons", canonical_name: "falcons" }],
      liquipedia_media_links: [
        media({}),
        media({ team_name: "flc", published_on: "2026-11-09", url: "https://youtu.be/x", title: "NiKo media day", outlet: null, kind: "video" }),
        media({ team_name: "team spirit", published_on: "2026-11-09", url: "https://example.org/spirit", title: "Another team" }),
        media({ published_on: "2026-10-01", url: "https://example.org/old", title: "Before the 30-day window" }),
      ],
    });
    const news = await loadTeamNews(db, keyOf, fixture, NOW);
    expect(news).toMatchObject({ status: "found", windowDays: 30, from: "2026-10-11", to: "2026-11-10", total: 2, checkedAt: new Date(NOW).toISOString() });
    expect(news.items.map((i) => [i.date, i.outlet, i.title, i.url, i.teamName])).toEqual([
      ["2026-11-09", "youtu.be", "NiKo media day", "https://youtu.be/x", "Team Falcons"],
      ["2026-11-08", "HLTV.org", "apEX: ready", "https://www.hltv.org/news/1/a", "Team Vitality"],
    ]);
    expect(news.items.every((i) => i.sourceUrl.startsWith("https://liquipedia.net/") && !!i.pageTitle && !!i.fetchedAt)).toBe(true);
    expect(reads).toEqual(["team_aliases", "liquipedia_team_aliases", "liquipedia_media_links"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // Review 2026-11-10: production had the aliases "mibr.fe" -> MIBR and "furia.fe" -> FURIA (old
  // name rule), so the women's roster items reached the men's team by the alias path too.
  it("never shows the women's roster ('mibr.fe') for MIBR, even with the wrong alias stored; the women's team gets it", async () => {
    const tables = {
      team_aliases: [
        { source: "liquipedia", alias: "mibr.fe", team_id: "t-mibr", method: "name_key", team: { name: "MIBR" } },
        { source: "liquipedia", alias: "mibr", team_id: "t-mibr", method: "name_key", team: { name: "MIBR" } },
        { source: "liquipedia", alias: "imperial", team_id: "t-imp", method: "name_key", team: { name: "Imperial" } },
      ],
      liquipedia_team_aliases: [{ short_name: "mibr.fe", canonical_name: "mibr.fe" }, { short_name: "mibr", canonical_name: "mibr" }],
      liquipedia_media_links: [
        media({ team_name: "mibr.fe", url: "https://example.org/fe", title: "MIBR fe: title run" }),
        media({ team_name: "mibr", published_on: "2026-11-07", url: "https://example.org/men", title: "MIBR: roster move" }),
      ],
    };
    // The real identity of the page: stored aliases first (`loadLiquipediaKeyOf`), normalised name as fallback.
    const realKeyOf = await loadLiquipediaKeyOf(fakeDb(tables).db);
    expect(realKeyOf("mibr.fe")).not.toBe(teamKey("MIBR"));
    expect(realKeyOf("mibr.fe")).toBe(teamKey("MIBR fe"));
    const men = { team1Id: "t-mibr", team2Id: "t-imp", team1Name: "MIBR", team2Name: "Imperial", team1Short: "MIBR", team2Short: "IMP", kickoffMs: KICK };
    const news = await loadTeamNews(fakeDb(tables).db, realKeyOf, men, NOW);
    expect(news.items.map((i) => [i.title, i.teamName])).toEqual([["MIBR: roster move", "MIBR"]]);
    // Only the women's item on the pages: explicit empty state for the men's fixture.
    const onlyFe = { ...tables, liquipedia_media_links: tables.liquipedia_media_links.slice(0, 1) };
    expect(await loadTeamNews(fakeDb(onlyFe).db, realKeyOf, men, NOW)).toMatchObject({ status: "empty", total: 0, items: [] });
    // Even a caller that still resolves the stale alias to MIBR does not make the loader read "mibr.fe" rows.
    const staleKeyOf = (n: string) => (n === "mibr.fe" ? teamKey("MIBR") : realKeyOf(n));
    expect(await loadTeamNews(fakeDb(onlyFe).db, staleKeyOf, men, NOW)).toMatchObject({ status: "empty", total: 0 });
    // The women's team (alias linked to it, as migration 0171 leaves it) gets its own item.
    const fixed = { ...tables, team_aliases: [{ source: "liquipedia", alias: "mibr.fe", team_id: "t-mibr-fe", method: "name_key", team: { name: "MIBR fe" } }, ...tables.team_aliases.slice(1)] };
    const women = await loadTeamNews(fakeDb(fixed).db, await loadLiquipediaKeyOf(fakeDb(fixed).db),
      { ...men, team1Id: "t-mibr-fe", team1Name: "MIBR fe", team1Short: "MIBR.F" }, NOW);
    expect(women.items.map((i) => [i.title, i.teamName])).toEqual([["MIBR fe: title run", "MIBR fe"]]);
  });

  it("is an explicit empty state when the pages list nothing for the two teams", async () => {
    const { db } = fakeDb({ team_aliases: [], liquipedia_team_aliases: [], liquipedia_media_links: [media({ team_name: "team spirit" })] });
    expect(await loadTeamNews(db, keyOf, fixture, NOW)).toMatchObject({ status: "empty", items: [], total: 0, from: "2026-10-11", to: "2026-11-10" });
  });

  it("is an explicit error state when a read fails (e.g. migration 0170 not applied), never a thrown request", async () => {
    const missingTable = fakeDb({ team_aliases: [], liquipedia_team_aliases: [] });
    expect(await loadTeamNews(missingTable.db, keyOf, fixture, NOW)).toMatchObject({ status: "error", items: [], windowDays: 30 });
    const brokenAlias = fakeDb({ team_aliases: { error: { code: "57014", message: "timeout" } }, liquipedia_team_aliases: [], liquipedia_media_links: [] });
    expect((await loadTeamNews(brokenAlias.db, keyOf, fixture, NOW)).status).toBe("error");
  });
});

describe("match news uses no paid search", () => {
  it("the news path has no Firecrawl call left", () => {
    expect(existsSync("src/lib/news-context.server.ts")).toBe(false);
    for (const file of ["src/lib/pregame-insights.functions.ts", "src/lib/opinions/pregame-insights.server.ts", "src/lib/team-news.server.ts", "src/lib/engine/team-news.ts",
      "src/components/team-news-block.tsx"]) {
      const text = readFileSync(file, "utf8");
      expect([file, /firecrawl|findFreshCS2Context/i.test(text)]).toEqual([file, false]);
    }
  });
});
