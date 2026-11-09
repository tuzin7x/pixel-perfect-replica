import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshKickoffRosters } from "./kickoff-rosters.server";

/** Minimal in-memory stand-in for the Supabase query builder (only what the job uses). */
type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "upsert" = "select", payload: Row[] = [], single = false, lim = Infinity;
    const b: any = {
      select: () => b, order: () => b, range: () => b,
      limit: (n: number) => { lim = n; return b; },
      eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return b; },
      neq: (c: string, v: any) => { filters.push((r) => r[c] !== v); return b; },
      is: (c: string, v: any) => { filters.push((r) => (r[c] ?? null) === v); return b; },
      in: (c: string, v: any[]) => { filters.push((r) => v.includes(r[c])); return b; },
      gt: (c: string, v: any) => { filters.push((r) => r[c] > v); return b; },
      gte: (c: string, v: any) => { filters.push((r) => r[c] >= v); return b; },
      lte: (c: string, v: any) => { filters.push((r) => r[c] <= v); return b; },
      maybeSingle: () => { single = true; return b; },
      single: () => { single = true; return b; },
      insert: (p: Row | Row[]) => { op = "insert"; payload = Array.isArray(p) ? p : [p]; return b; },
      upsert: (p: Row | Row[]) => { op = "upsert"; payload = Array.isArray(p) ? p : [p]; return b; },
      then: (res: (v: any) => void) => {
        const t = (tables[table] ??= []);
        if (op !== "select") {
          const rows = payload.map((p) => ({ id: table + "-" + (t.length + 1), ...p }));
          t.push(...rows);
          return Promise.resolve({ data: single ? rows[0] : rows, error: null }).then(res);
        }
        const rows = t.filter((r) => filters.every((f) => f(r))).slice(0, lim);
        return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(res);
      },
    };
    return b;
  };
  return { from, tables };
}

const NOW = Date.parse("2026-11-09T15:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

describe("refreshKickoffRosters (batched, never-observed first)", () => {
  beforeEach(() => {
    vi.stubEnv("PANDASCORE_API_KEY", "test-token");
    vi.stubEnv("PANDASCORE_BETTING_LICENSE_APPROVED", "true");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("clears a 39-team queue with one list request, and the next run has nothing pending", async () => {
    const teams = Array.from({ length: 39 }, (_, i) => ({ id: "team-" + i, name: "Team " + i }));
    const matches = Array.from({ length: 20 }, (_, i) => ({ team1_id: teams[2 * i]?.id ?? null, team2_id: teams[2 * i + 1]?.id ?? null,
      scheduled_at: iso(NOW + (i + 1) * 3600_000), status: "upcoming", fetched_at: iso(NOW), live_updated_at: null }));
    const db = fakeDb({
      matches, teams,
      external_ids: teams.map((t, i) => ({ source_id: "pandascore", entity_type: "team", entity_id: t.id, external_id: String(1000 + i) })),
      // team-0 was observed once, 30 days ago: a renewal, ordered after the never-observed teams.
      pandascore_roster_observations: [{ team_id: "team-0", observed_at: iso(NOW - 30 * 86400_000) }],
      data_sync_logs: [], players: [], rosters: [],
    });
    const fetchMock = vi.fn(async (url: string) => {
      const ids = decodeURIComponent(new URL(url).searchParams.get("filter[id]") ?? "").split(",");
      // The last team has no roster on PandaScore: empty answer (12h cool-down).
      return new Response(JSON.stringify(ids.filter((x) => x !== "1038").map((x) => ({ id: Number(x), name: "Team " + (Number(x) - 1000),
        players: Array.from({ length: 5 }, (_, k) => ({ id: Number(x) * 10 + k, name: "p" + x + "_" + k })) }))), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const r1 = await refreshKickoffRosters(db as any, { now: NOW });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/csgo/teams?per_page=50&filter[id]=");
    const log1 = db.tables["data_sync_logs"]!.at(-1)!.details;
    expect(log1).toMatchObject({ pendingBefore: 39, attempted: 39, snapshots: 38, pandascoreRequests: 1, emptyTeamIds: ["team-38"] });
    // Every team plays within 24h; all but team-0 have never been observed.
    expect(log1.neverObservedFirst).toBe(38);
    expect(r1).toMatchObject({ attempted: 39, snapshots: 38 });

    const r2 = await refreshKickoffRosters(db as any, { now: NOW + 3600_000 });
    expect(db.tables["data_sync_logs"]!.at(-1)!.details).toMatchObject({ pendingBefore: 0, attempted: 0 });
    expect(r2.attempted).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops on a provider block (429) without further requests", async () => {
    const teams = Array.from({ length: 60 }, (_, i) => ({ id: "t" + i, name: "T" + i }));
    const matches = Array.from({ length: 30 }, (_, i) => ({ team1_id: teams[2 * i]!.id, team2_id: teams[2 * i + 1]!.id,
      scheduled_at: iso(NOW + 3600_000), status: "upcoming", fetched_at: iso(NOW), live_updated_at: null }));
    const db = fakeDb({ matches, teams, data_sync_logs: [], pandascore_roster_observations: [],
      external_ids: teams.map((t, i) => ({ source_id: "pandascore", entity_type: "team", entity_id: t.id, external_id: String(i + 1) })) });
    const fetchMock = vi.fn(async () => new Response("", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await refreshKickoffRosters(db as any, { now: NOW, maxTeams: 60 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(db.tables["data_sync_logs"]!.at(-1)!.details).toMatchObject({ quotaBlocked: true, emptyTeamIds: [] });
  });
});
