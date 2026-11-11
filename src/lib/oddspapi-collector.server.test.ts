import { describe, expect, it } from "vitest";
import { runOddspapiCollector } from "./oddspapi-collector.server";

// Tiny in-memory stand-in for the query builder: only what the collector uses.
type Row = Record<string, any>;
function fake(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const preds: ((r: Row) => boolean)[] = [];
    const t = (v: any) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : v);
    const b: any = {
      select: () => b, order: () => b, limit: () => b,
      gte: (c: string, v: any) => (preds.push((r) => t(r[c]) >= t(v)), b),
      lte: (c: string, v: any) => (preds.push((r) => t(r[c]) <= t(v)), b),
      in: (c: string, v: any[]) => (preds.push((r) => v.includes(r[c])), b),
      not: (c: string) => (preds.push((r) => r[c] !== null && r[c] !== undefined), b),
      insert: async (row: Row) => { rows().push({ requested_at: new Date(NOW).toISOString(), ...row }); return { error: null }; },
      upsert: async (list: Row[], o: { onConflict: string }) => {
        const keys = o.onConflict.split(",");
        for (const r of list) if (!rows().some((x) => keys.every((k) => x[k] === r[k]))) rows().push({ fetched_at: new Date(NOW).toISOString(), ...r });
        return { error: null };
      },
      then: (ok: (v: any) => any) => ok({ data: rows().filter((r) => preds.every((p) => p(r))), error: null }),
    };
    return b;
  };
  return { from, tables };
}

const NOW = Date.parse("2026-11-10T22:00:00Z");
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const pt = (createdAt: string, price: number) => ({ createdAt, price, active: true });
const FIXTURES = [{ fixtureId: "id1704460976485146", participant1Name: "Sanctum", participant2Name: "Natus Vincere Junior",
  startTime: "2026-11-10T14:10:00.000Z", trueStartTime: "2026-11-10T14:06:45.089Z", tournamentId: 44609 }];
const HISTORY = { bookmakers: { pinnacle: { markets: { "171": { outcomes: {
  "171": { players: { "0": [pt("2026-11-10T05:00:00.000Z", 3.2), pt("2026-11-10T14:30:00.000Z", 9)] } },
  "172": { players: { "0": [pt("2026-11-10T05:00:00.000Z", 1.33)] } } } } } } } };
const base = () => ({
  matches: [{ id: "m1", status: "finished", scheduled_at: "2026-11-10T14:07:00Z", team1_id: "t1", team2_id: "t2",
    team1: { name: "Natus Vincere Junior" }, team2: { name: "Sanctum" } }],
  pregame_opinions: [{ match_id: "m1", picked_team_id: "t1" }],
  oddspapi_requests: [] as Row[], oddspapi_fixture_links: [] as Row[], oddspapi_price_points: [] as Row[],
});
const deps = (calls: string[], history: unknown = HISTORY) => ({
  hasKey: () => true, keyOf: key, ourKey: key,
  fetchJson: async (path: string) => { calls.push(path); return { status: 200, json: path.startsWith("/v4/fixtures") ? FIXTURES : history }; },
});

describe("runOddspapiCollector", () => {
  it("is idle without the key", async () => {
    const calls: string[] = [];
    expect(await runOddspapiCollector(fake(base()), NOW, Date.now() + 60_000, { ...deps(calls), hasKey: () => false })).toBe("aguardando_chave");
    expect(calls).toEqual([]);
  });

  it("lists once, links the same pair, and stores the pre-kickoff history oriented to our fixture", async () => {
    const db = fake(base()), calls: string[] = [];
    const out = await runOddspapiCollector(db, NOW, Date.now() + 60_000, deps(calls));
    expect(calls).toEqual([
      "/v4/fixtures?sportId=17&from=2026-11-09T20:00:00Z&to=2026-11-10T20:00:00Z",
      "/v4/historical-odds?fixtureId=id1704460976485146&bookmakers=pinnacle,thunderpick.io,gamdom",
    ]);
    expect(out).toContain("1 vinculados");
    expect(out).toContain("histórico: 1 jogos, 1 pontos");
    expect(calls.filter((c) => c.startsWith("/v4/historical"))).toHaveLength(1);
    expect(db.tables["oddspapi_fixture_links"]).toMatchObject([{ match_id: "m1", fixture_ref: "id1704460976485146", swapped: true,
      source_url: "https://api.oddspapi.io/v4/fixtures?sportId=17&from=2026-11-09T20:00:00Z&to=2026-11-10T20:00:00Z" }]);
    // Provider's participant 1 (Sanctum) is our team 2; the point after the real start is dropped.
    expect(db.tables["oddspapi_price_points"]).toMatchObject([{ match_id: "m1", bookmaker: "pinnacle", observed_at: "2026-11-10T05:00:00.000Z",
      team1_price: 1.33, team2_price: 3.2, active: true, swapped: true, scheduled_at: "2026-11-10T14:06:45.089Z" }]);
    expect(JSON.stringify(db.tables)).not.toMatch(/apikey/i);
    expect(db.tables["oddspapi_requests"]!.map((r) => [r.kind, r.http_status, r.items])).toEqual([["fixtures", 200, 1], ["historical", 200, 1]]);

    // Next run: no second list in the same day, nothing left to ask.
    const again: string[] = [];
    expect(await runOddspapiCollector(db, NOW + 5 * 60_000, Date.now() + 60_000, deps(again))).toBe("histórico: nada a pedir");
    expect(again).toEqual([]);
  });

  it("asks a failed history at most twice and never past the daily budget", async () => {
    const db = fake(base()), calls: string[] = [];
    const failing = { ...deps(calls), fetchJson: async (path: string) => { calls.push(path); return path.startsWith("/v4/fixtures") ? { status: 200, json: FIXTURES } : { status: 500, json: null }; } };
    await runOddspapiCollector(db, NOW, Date.now() + 60_000, failing);
    await runOddspapiCollector(db, NOW + 5 * 60_000, Date.now() + 60_000, failing);
    await runOddspapiCollector(db, NOW + 10 * 60_000, Date.now() + 60_000, failing);
    expect(calls.filter((c) => c.startsWith("/v4/historical"))).toHaveLength(2);

    const spent = fake({ ...base(), oddspapi_requests: Array.from({ length: 8 }, () => ({ kind: "historical", fixture_ref: "idOTHER000", http_status: 200, items: 0, requested_at: "2026-11-10T01:00:00Z" })) });
    const none: string[] = [];
    expect(await runOddspapiCollector(spent, NOW, Date.now() + 60_000, deps(none))).toBe("cota do dia usada");
    expect(none).toEqual([]);
  });

  it("asks one history per run and does not count a 429 as a try of the fixture", async () => {
    const two = base();
    two.matches.push({ id: "m2", status: "finished", scheduled_at: "2026-11-10T15:00:00Z", team1_id: "t3", team2_id: "t4", team1: { name: "Honved" }, team2: { name: "Butterfly" } });
    const db = fake(two), calls: string[] = [];
    const list = [...FIXTURES, { fixtureId: "id1705112276639630", participant1Name: "Honved", participant2Name: "Butterfly", startTime: "2026-11-10T15:00:00.000Z", trueStartTime: null, tournamentId: 51122 }];
    let limited = true;
    const d = { ...deps(calls), fetchJson: async (path: string) => { calls.push(path);
      return path.startsWith("/v4/fixtures") ? { status: 200, json: list } : limited ? { status: 429, json: null } : { status: 200, json: HISTORY }; } };
    expect(await runOddspapiCollector(db, NOW, Date.now() + 60_000, d)).toContain("limite de velocidade da fonte (429)");
    expect(calls.filter((c) => c.startsWith("/v4/historical"))).toHaveLength(1);
    await runOddspapiCollector(db, NOW + 5 * 60_000, Date.now() + 60_000, d);
    await runOddspapiCollector(db, NOW + 10 * 60_000, Date.now() + 60_000, d);
    limited = false;
    // Three 429s later the fixture with the pick (m1) is still asked, and stored.
    await runOddspapiCollector(db, NOW + 15 * 60_000, Date.now() + 60_000, d);
    expect(calls.filter((c) => c.startsWith("/v4/historical"))).toHaveLength(4);
    expect(db.tables["oddspapi_price_points"]!.map((r) => r.match_id)).toEqual(["m1"]);
  });

  it("does not ask anything when the job has no time left for a request", async () => {
    const calls: string[] = [];
    expect(await runOddspapiCollector(fake(base()), NOW, Date.now() + 5_000, deps(calls))).toBe("adiado (tempo)");
    expect(calls).toEqual([]);
  });
});
