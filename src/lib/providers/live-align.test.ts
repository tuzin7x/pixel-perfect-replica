import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alignLiveScore } from "./live-align";

/* ---------- pure aligner ---------- */
const team = (externalId: string) => ({ externalId, name: externalId, shortName: null, country: null, logoUrl: null, sourceId: "pandascore", sourceUrl: null, fetchedAt: "x" }) as any;
const prov = (a: string | null, b: string | null, s1: number | null, s2: number | null, format: any = "BO3") =>
  ({ team1: a ? team(a) : null, team2: b ? team(b) : null, team1Score: s1, team2Score: s2, format });
const stored = { team1: ["A"], team2: ["B"], format: "BO3" };

describe("alignLiveScore (audit A1)", () => {
  it("keeps the score when the provider order matches the stored slots", () => {
    expect(alignLiveScore(stored, prov("A", "B", 2, 0))).toEqual({ ok: true, swapped: false, team1Score: 2, team2Score: 0 });
  });
  it("swaps the score back when the provider lists the teams in reverse (A 2-0 B listed as B/A)", () => {
    expect(alignLiveScore(stored, prov("B", "A", 0, 2))).toEqual({ ok: true, swapped: true, team1Score: 2, team2Score: 0 });
  });
  it("rejects a replaced opponent instead of giving its score to the stored team", () => {
    expect(alignLiveScore(stored, prov("A", "C", 0, 2))).toEqual({ ok: false, reason: "team_mismatch" });
    expect(alignLiveScore(stored, prov("C", "A", 2, 0))).toEqual({ ok: false, reason: "team_mismatch" });
  });
  it("rejects a score when an identity is missing on either side", () => {
    expect(alignLiveScore(stored, prov(null, "B", 1, 0))).toEqual({ ok: false, reason: "identity_missing" });
    expect(alignLiveScore({ ...stored, team2: null }, prov("A", "B", 1, 0))).toEqual({ ok: false, reason: "identity_missing" });
  });
  it("still allows a status/schedule change without a score when identity is unknown", () => {
    expect(alignLiveScore({ team1: null, team2: null, format: null }, prov(null, null, null, null))).toEqual({ ok: true, swapped: false, team1Score: null, team2Score: null });
  });
  it("rejects a changed format and a half score", () => {
    expect(alignLiveScore(stored, prov("A", "B", 1, 0, "BO1"))).toEqual({ ok: false, reason: "format_changed" });
    expect(alignLiveScore(stored, prov("A", "B", 1, null))).toEqual({ ok: false, reason: "incomplete_score" });
  });
  it("accepts any of several PandaScore ids of the same stored team", () => {
    expect(alignLiveScore({ team1: ["A", "A2"], team2: ["B"], format: "BO3" }, prov("B", "A2", 1, 2))).toMatchObject({ ok: true, swapped: true, team1Score: 2, team2Score: 1 });
  });
});

/* ---------- the real refreshPandascoreLiveMatches against an in-memory database ---------- */
type Row = Record<string, any>;
const tables: Record<string, Row[]> & { matches: Row[]; external_ids: Row[] } = { matches: [], external_ids: [] };
let beforeUpdate: ((table: string, id: string) => void) | null = null;

function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null, insert: Row[] | null = null, limit = Infinity;
  const q: any = {
    select: () => q, order: () => q,
    limit: (n: number) => { limit = n; return q; },
    eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q; },
    is: (c: string, v: unknown) => { filters.push(r => (r[c] ?? null) === v); return q; },
    in: (c: string, v: unknown[]) => { filters.push(r => v.includes(r[c])); return q; },
    lt: (c: string, v: string) => { filters.push(r => r[c] < v); return q; },
    lte: (c: string, v: string) => { filters.push(r => r[c] <= v); return q; },
    gte: (c: string, v: string) => { filters.push(r => r[c] >= v); return q; },
    update: (v: Row) => { patch = v; return q; },
    insert: (v: Row | Row[]) => { insert = Array.isArray(v) ? v : [v]; return q; },
    then: (resolve: (x: unknown) => unknown) => {
      const rows = (tables[table] ??= []);
      if (insert) { rows.push(...insert); return Promise.resolve(resolve({ data: insert, error: null })); }
      if (patch) {
        const target = rows.filter(r => filters.every(f => f(r)));
        for (const r of target) beforeUpdate?.(table, r.id);
        const hit = rows.filter(r => filters.every(f => f(r)));
        for (const r of hit) Object.assign(r, patch);
        return Promise.resolve(resolve({ data: hit.map(r => ({ id: r.id })), error: null }));
      }
      return Promise.resolve(resolve({ data: rows.filter(r => filters.every(f => f(r))).slice(0, limit), error: null }));
    },
  };
  return q;
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (t: string) => query(t) } }));
vi.mock("@/lib/schedule-changes.server", () => ({ recordScheduleChanges: async () => ({ recorded: 0 }) }));

const apiMatch = (id: number, status: string, opp: Array<[string, number | null]>, games = 3) => ({
  id, status, number_of_games: games, scheduled_at: "2026-11-13T18:00:00Z", begin_at: "2026-11-13T18:00:00Z",
  opponents: opp.map(([t]) => ({ opponent: { id: Number(t), name: "T" + t } })),
  results: opp.map(([t, s]) => ({ team_id: Number(t), score: s })),
  tournament: { id: 9, name: "Cup", tier: "c" },
});
let running: any[] = [], past: any[] = [];

async function refresh() {
  const { refreshPandascoreLiveMatches } = await import("./pandascore-live.server");
  return refreshPandascoreLiveMatches();
}
function seed(format = "BO3") {
  tables.matches = [{ id: "m1", source_id: "pandascore", status: "live", scheduled_at: "2026-11-13T18:00:00+00:00", fetched_at: "2026-11-13T19:00:00Z",
    team1_score: 0, team2_score: 0, team1_id: "tA", team2_id: "tB", format }];
  tables.external_ids = [
    { source_id: "pandascore", entity_type: "match", external_id: "500", entity_id: "m1" },
    { source_id: "pandascore", entity_type: "team", external_id: "1", entity_id: "tA" },
    { source_id: "pandascore", entity_type: "team", external_id: "2", entity_id: "tB" },
  ];
}

describe("refreshPandascoreLiveMatches writes the score into the stored slots (audit A1)", () => {
  beforeEach(() => {
    vi.stubEnv("PANDASCORE_API_KEY", "test-key");
    vi.stubEnv("PANDASCORE_BETTING_LICENSE_APPROVED", "true");
    beforeUpdate = null; running = []; past = [];
    vi.stubGlobal("fetch", vi.fn(async (u: URL) => {
      const s = String(u);
      const body = s.includes("/running") ? running : s.includes("/past") ? past : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("normal order", async () => {
    seed(); past = [apiMatch(500, "finished", [["1", 2], ["2", 0]])];
    const r = await refresh();
    expect(tables.matches[0]).toMatchObject({ status: "finished", team1_score: 2, team2_score: 0 });
    expect(r.integrityRejected).toBe(0);
  });
  it("reverse order: provider B/A with A 2-0 B is stored as A 2-0 B (was A 0-2 B)", async () => {
    seed(); past = [apiMatch(500, "finished", [["2", 0], ["1", 2]])];
    await refresh();
    expect(tables.matches[0]).toMatchObject({ status: "finished", team1_score: 2, team2_score: 0 });
    expect(tables.matches[0]).not.toHaveProperty("winner_team_id");
  });
  it("replaced opponent: C's score never goes to B, and the rejection is reported", async () => {
    seed(); past = [apiMatch(500, "finished", [["1", 0], ["3", 2]])];
    const r = await refresh();
    expect(tables.matches[0]).toMatchObject({ status: "live", team1_score: 0, team2_score: 0 });
    expect(r.rejectedByReason).toEqual({ team_mismatch: 1 });
  });
  it("missing identity with a score is rejected", async () => {
    seed(); tables.external_ids = tables.external_ids.filter(e => e.entity_id !== "tB");
    past = [apiMatch(500, "finished", [["1", 2], ["2", 0]])];
    const r = await refresh();
    expect(tables.matches[0]!.status).toBe("live");
    expect(r.rejectedByReason).toEqual({ identity_missing: 1 });
  });
  it("changed format is rejected", async () => {
    seed("BO3"); past = [apiMatch(500, "finished", [["1", 1], ["2", 0]], 1)];
    const r = await refresh();
    expect(tables.matches[0]!.status).toBe("live");
    expect(r.rejectedByReason).toEqual({ format_changed: 1 });
  });
  it("write race: a full sync replaces team2 before the UPDATE, so nothing is written", async () => {
    seed(); past = [apiMatch(500, "finished", [["2", 0], ["1", 2]])];
    beforeUpdate = (table, id) => { if (table === "matches" && id === "m1") tables.matches[0]!.team2_id = "tC"; };
    const r = await refresh();
    expect(tables.matches[0]).toMatchObject({ status: "live", team1_score: 0, team2_score: 0, team2_id: "tC" });
    expect(r.updated).toBe(0);
    expect(r.rejectedByReason).toEqual({ concurrent_change: 1 });
  });
});
