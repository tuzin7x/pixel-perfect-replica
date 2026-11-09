import { describe, expect, it } from "vitest";
import { loadV7Evidence, recordShadowV7Forecasts } from "./shadow-forecasts.server";
import { buildV7ShadowForecasts, shadowScoreboard, SHADOW_CHAMPION, SHADOW_CHALLENGER, SHADOW_V6, SHADOW_V7, SHADOW_CHALLENGERS, SHADOW_CLOCK_MARGIN_MS, type ShadowRow } from "./engine/shadow-forecast";
import { v7RosterEvents, type V7Evidence } from "./engine/v7-lab";

const H = 3600_000, NOW = Date.UTC(2026, 10, 3, 12);
const iso = (n: number) => new Date(n).toISOString();
const target = { id: "up", status: "upcoming", scheduled_at: iso(NOW + 20 * H), format: "BO3", team1_id: "A", team2_id: "B" };
const history = [{ ...target, id: "old", status: "finished", scheduled_at: iso(NOW - 48 * H), team1_score: 2, team2_score: 0 }];
const evidence: V7Evidence = { teams: [{ id: "A", name: "Aurora" }, { id: "B", name: "Other" }], observations: [],
  archive: [
    { published_on: "2026-10-05", position: 1, team_key: "aurora", roster: ["a", "b", "c", "d", "e"] },
    { published_on: "2026-11-02", position: 1, team_key: "aurora", roster: ["a", "b", "c", "f", "g"] },
  ] };

/** Query-aware fake: filtering and pagination happen before the engine sees data. */
function fakeDb(tables: Record<string, any[]>, failedTable?: string,serverCap=1000) {
  const reads: { table: string; filters: [string, string, any][]; range: number[] | null }[] = [];
  const writes: { table: string; rows: any[]; options: any }[] = [];
  const db = { from: (table: string) => {
    const filters: [string, string, any][] = [], order: [string, boolean][] = [];
    let bounds: number[] | null = null, cap = Infinity, rows: any[] | null = null, options: any;
    const q: any = {
      select: () => q, eq: (k: string, v: any) => { filters.push([k, "eq", v]); return q; },
      lt: (k: string, v: any) => { filters.push([k, "lt", v]); return q; },
      lte: (k: string, v: any) => { filters.push([k, "lte", v]); return q; },
      gt: (k: string, v: any) => { filters.push([k, "gt", v]); return q; },
      gte: (k: string, v: any) => { filters.push([k, "gte", v]); return q; },
      // Keyset cursor: scheduled_at.lt."X",and(scheduled_at.eq."X",id.lt."Y") (or gt/gt).
      or: (expr: string) => {
        const m = /^scheduled_at\.(lt|gt)\."([^"]+)",and\(scheduled_at\.eq\."[^"]+",id\.(?:lt|gt)\."([^"]+)"\)$/.exec(expr);
        if (!m) throw new Error("Unexpected or filter: " + expr);
        filters.push(["scheduled_at", "cursor", { op: m[1], at: m[2], id: m[3] }]); return q;
      },
      in: (k: string, v: any) => { filters.push([k, "in", v]); return q; },
      not: (k: string, _op: string, v: any) => { filters.push([k, "not", v]); return q; },
      order: (k: string, o: { ascending: boolean }) => { order.push([k, o.ascending]); return q; },
      limit: (n: number) => { cap = n; return q; }, range: (a: number, b: number) => { bounds = [a, b]; return q; },
      upsert: (r: any[], o: any) => { rows = r; options = o; return q; },
      then: (resolve: (v: any) => any) => {
        if (table === failedTable) return Promise.resolve(resolve({ data: null, error: new Error("source read failed") }));
        if (rows) {
          writes.push({ table, rows, options });
          tables[table] = [...tables[table] ?? [], ...rows];
          return Promise.resolve(resolve({ data: rows.map((_, i) => ({ id: `${i}` })), error: null }));
        }
        reads.push({ table, filters, range: bounds });
        const picked = (tables[table] ?? []).filter(r => filters.every(([k, op, v]) =>
          op === "eq" ? r[k] === v : op === "lt" ? r[k] < v : op === "lte" ? r[k] <= v :
            op === "gt" ? r[k] > v : op === "gte" ? r[k] >= v : op === "not" ? r[k] !== v :
            op === "cursor" ? (v.op === "lt" ? r[k] < v.at || (r[k] === v.at && r.id < v.id) : r[k] > v.at || (r[k] === v.at && r.id > v.id)) :
            v.includes(r[k]))).sort((a, b) => {
          for (const [k, asc] of order) { const cmp = a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0; if (cmp) return asc ? cmp : -cmp; }
          return 0;
        }).slice(0, cap);
        return Promise.resolve(resolve({ data: (bounds ? picked.slice(bounds[0], bounds[1]! + 1) : picked).slice(0,serverCap), error: null }));
      },
    };
    return q;
  } };
  return { db, reads, writes };
}

describe("V7 prospective forecasts", () => {
  it("records only V7, with frozen shrink, evidence fingerprint and explicit missing coverage", () => {
    const drafts = buildV7ShadowForecasts(history, [target], NOW, v7RosterEvents(evidence), "snapshot-hash");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ model_role: "challenger", model_version: SHADOW_V7,
      data_cutoff_at: iso(NOW - SHADOW_CLOCK_MARGIN_MS),
      inputs: { params: { shrink: 0.5 }, embargoHours: 24, oddsUsed: false, rosterEvidenceHash: "snapshot-hash" },
      coverage: { rosterMissingTeam1: false, rosterMissingTeam2: true, shrinksTeam1: 1 } });
  });
  it("tomorrow's fixture sees neither tomorrow's edition nor a result still embargoed at recording", () => {
    const future = v7RosterEvents(evidence).map(e => ({ ...e, at: NOW + H }));
    const recent = { ...history[0]!, id: "recent", scheduled_at: iso(NOW - H) };
    const base = buildV7ShadowForecasts(history, [target], NOW, [], "same");
    expect(buildV7ShadowForecasts([...history, recent], [target], NOW, future, "same")).toEqual(base);
    expect(buildV7ShadowForecasts([...history, { ...recent, team1_score: 0, team2_score: 2 }], [target], NOW, future, "same")).toEqual(base);
  });
  it("each board is independent of every other known or unknown challenger", () => {
    const row = (model_version: string, p: number): ShadowRow => ({ id: model_version, match_id: "m", model_version,
      model_role: model_version === SHADOW_CHAMPION ? "champion" : "challenger", team1_id: "A", team2_id: "B",
      format: "BO3", scheduled_at: iso(NOW), created_at: iso(NOW - H), team1_prob: p, outcome: "settled", team1_won: true, settle_reason: null });
    const rows = [row(SHADOW_CHAMPION, 0.6), row(SHADOW_CHALLENGER, 0.7), row(SHADOW_V6, 0.3), row(SHADOW_V7, 0.8), row("unknown-future", 0.1)];
    expect(SHADOW_CHALLENGERS).toEqual(expect.arrayContaining([SHADOW_CHALLENGER, SHADOW_V6, SHADOW_V7])); // plus map/research challengers
    for (const [version, p] of [[SHADOW_CHALLENGER, 0.7], [SHADOW_V6, 0.3], [SHADOW_V7, 0.8]] as const) {
      const board = shadowScoreboard(rows, version);
      expect(board).toEqual(shadowScoreboard([...rows].reverse(), version));
      expect(board).toMatchObject({ total: 2, unpaired: 0, segments: { ALL: { pairs: 1 } } });
      expect(board.segments.ALL.challenger.logLoss).toBeCloseTo(-Math.log(p), 12);
    }
  });
});

describe("V7 recorder and point-in-time reads", () => {
  const tables = () => ({ matches: [...history, { ...target, team1_score: null, team2_score: null }], shadow_forecasts: [],
    teams: [...evidence.teams], valve_ranking_entries: evidence.archive.map(e => ({ ...e, fetched_at: iso(NOW - H) })), pandascore_roster_observations: [] });
  it("uses idempotent append-only inserts, and the second run performs no evidence work", async () => {
    const run = fakeDb(tables());
    expect(await recordShadowV7Forecasts(run.db, NOW)).toEqual({ recorded: 1, eligible: 1 });
    expect(run.writes).toHaveLength(1);
    expect(run.writes[0]).toMatchObject({ table: "shadow_forecasts", options: { onConflict: "match_id,model_version", ignoreDuplicates: true } });
    expect(run.writes[0]!.rows[0]).toMatchObject({ model_version: SHADOW_V7 });
    expect(run.writes[0]!.rows[0].feature_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(run.writes[0]!.rows[0].inputs.rosterEvidenceHash).toMatch(/^[a-f0-9]{64}$/);
    const readCount = run.reads.length;
    expect(await recordShadowV7Forecasts(run.db, NOW)).toEqual({ recorded: 0, eligible: 1 });
    expect(run.reads.slice(readCount).map(r => r.table)).toEqual(["matches", "shadow_forecasts"]);
    expect(run.writes).toHaveLength(1);
  });
  it("caps archive import/roster observation time and paginates beyond a Supabase page", async () => {
    const archive = Array.from({ length: 1001 }, (_, i) => ({ ...evidence.archive[0], position: i + 1, fetched_at: iso(NOW - H) }));
    const run = fakeDb({ teams: [...evidence.teams], valve_ranking_entries: [...archive, { ...evidence.archive[1], fetched_at: iso(NOW + H) }],
      pandascore_roster_observations: [
        { id: "before", team_id: "A", observed_at: iso(NOW - H), player_ids: ["1", "2", "3", "4", "5"], source_url: "https://api.pandascore.co/teams/1" },
        { id: "after", team_id: "A", observed_at: iso(NOW + H), player_ids: ["1", "2", "3", "6", "7"], source_url: "https://api.pandascore.co/teams/1" },
      ] });
    const loaded = await loadV7Evidence(run.db, ["A"], NOW);
    expect(loaded.archive).toHaveLength(1001);
    expect(loaded.observations).toHaveLength(1);
    expect(loaded.observations[0]!.observedAt).toBe(iso(NOW - H));
    expect(run.reads.filter(r => r.table === "valve_ranking_entries").map(r => r.range)).toEqual([[0, 999], [1000, 1999], [1001, 2000]]);
    expect(run.writes).toEqual([]);
  });
  it("reads all archive rows, observations and team mappings even with a 100-row server cap", async () => {
    const teams=[...evidence.teams,...Array.from({length:203},(_,i)=>({id:`t${i}`,name:`Name${i}`}))];
    const archive=Array.from({length:250},(_,i)=>({...evidence.archive[0],position:i+1,fetched_at:iso(NOW-H)}));
    const observations=Array.from({length:250},(_,i)=>({id:`obs${i}`,team_id:"A",observed_at:iso(NOW-H+i*1000),
      player_ids:["1","2","3","4","5"],source_url:"https://api.pandascore.co/teams/1"}));
    const run=fakeDb({teams,valve_ranking_entries:archive,pandascore_roster_observations:observations},undefined,100);
    const loaded=await loadV7Evidence(run.db,teams.map(t=>t.id),NOW);
    expect(loaded.teams).toHaveLength(205);
    expect(loaded.archive).toHaveLength(250);
    expect(loaded.observations).toHaveLength(250);
    expect(run.reads.filter(r=>r.table==="valve_ranking_entries").map(r=>r.range?.[0])).toEqual([0,100,200,250]);
    expect(run.writes).toEqual([]);
  });
  it("fails without inserting a misleading forecast when an evidence read fails", async () => {
    const run = fakeDb(tables(), "pandascore_roster_observations");
    await expect(recordShadowV7Forecasts(run.db, NOW)).rejects.toThrow("source read failed");
    expect(run.writes).toEqual([]);
  });
  it("defers expired evidence reads without starting another query or writing a forecast", async () => {
    const run=fakeDb(tables());
    await expect(loadV7Evidence(run.db,["A"],NOW,0)).rejects.toThrow("limite de tempo");
    expect(run.reads).toEqual([]);
    expect(run.writes).toEqual([]);
  });
});
