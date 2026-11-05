import { afterEach, describe, expect, it, vi } from "vitest";
import { LiquipediaProvider } from "./providers/liquipedia.server";
import { runLiquipediaRosterResearch, liquipediaUpcomingTeams, liquipediaSnapshotPayload } from "./liquipedia-rosters.server";
import type { NormalizedRosterHistory } from "./providers/types";
const H = 3600_000, NOW = Date.UTC(2026, 10, 5, 12), iso = (n: number) => new Date(n).toISOString();
const snapshot = (pageId = "100"): NormalizedRosterHistory => ({ sourceId: "liquipedia", teamExternalId: pageId, pageTitle: "Example", revisionId: "9",
  revisionAt: "2025-06-01T00:00:00Z", fetchedAt: iso(NOW), sourceUrl: `https://liquipedia.net/counterstrike/index.php?curid=${pageId}&oldid=9`,
  contentHash: "a".repeat(64), parserVersion: "squad-person-v1", parseStatus: "ok", entries: [{ entryIndex: 0, playerExternalId: "200", playerTitle: "Alpha",
    role: "Player", rosterStatus: "former", joined: { date: "2024-01-01", precision: "day", raw: "2024-01-01" },
    left: { date: "2025-01-01", precision: "day", raw: "2025-01-01" }, inactive: { date: null, precision: "unknown", raw: null }, dateIssues: [] }] });
function fakeDb(tables: Record<string, any[]>, opts: { cap?: number; acquired?: boolean; storeError?: boolean } = {}) {
  const reads: string[] = [], writes: string[] = [];
  const rpc = vi.fn(async (name: string, args: any): Promise<any> => {
    if (name === "start_liquipedia_roster_job") return { data: { acquired: opts.acquired ?? true, token: "job-token", log_id: "log" }, error: null };
    if (name === "finish_liquipedia_roster_job") return { data: { finished: true, status: args.p_status }, error: null };
    if (name === "store_liquipedia_roster_snapshot") return opts.storeError ? { data: null, error: new Error("rollback") } :
      { data: { snapshot_id: "snapshot", entries_inserted: 1, players_created: 1,
        unmapped_players: args.p_snapshot.entries[0].player_page_id === null ? 1 : 0, duplicate: false }, error: null };
    throw new Error(`Unexpected RPC ${name}`);
  });
  const db = { rpc, from: (table: string) => {
    const filters: ((r: any) => boolean)[] = [], orders: [string, boolean][] = [];
    let bounds = [0, Infinity];
    const q: any = {
      select: () => q, eq: (k: string, v: any) => { filters.push(r => r[k] === v); return q; },
      gt: (k: string, v: any) => { filters.push(r => r[k] > v); return q; },
      lte: (k: string, v: any) => { filters.push(r => r[k] <= v); return q; },
      in: (k: string, v: any[]) => { filters.push(r => v.map(String).includes(String(r[k]))); return q; },
      order: (k: string, o: { ascending: boolean }) => { orders.push([k, o.ascending]); return q; },
      range: (a: number, b: number) => { bounds = [a, b]; return q; },
      update: () => { writes.push(table); return q; }, insert: () => { writes.push(table); return q; },
      then: (resolve: (v: unknown) => unknown) => {
        reads.push(table);
        const data = (tables[table] ?? []).filter(r => filters.every(f => f(r))).sort((a, b) => {
          for (const [k, asc] of orders) { const c = a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0; if (c) return asc ? c : -c; } return 0;
        }).slice(bounds[0], bounds[1]! + 1).slice(0, opts.cap ?? 1000);
        return Promise.resolve(resolve({ data, error: null }));
      },
    }; return q;
  } };
  return { db, rpc, reads, writes };
}
const fixture = (id: string, when: number, a = "A", b = "B", status = "upcoming") =>
  ({ id, scheduled_at: iso(when), team1_id: a, team2_id: b, status });
const tables = () => ({ matches: [fixture("soon", NOW + H)], external_ids: [
  { id: "link1", source_id: "liquipedia", entity_type: "team", entity_id: "A", external_id: "100" },
  { id: "link2", source_id: "liquipedia", entity_type: "team", entity_id: "B", external_id: "101" },
], liquipedia_roster_cache: [] as any[] });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("Liquipedia isolated research ingestion", () => {
  it("discovers only future upcoming fixtures through48h, paginating actual returned counts", async () => {
    const run = fakeDb({ matches: [fixture("now", NOW), fixture("in", NOW + H), fixture("end", NOW + 48 * H, "C", "D"),
      fixture("after", NOW + 48 * H + 1, "E", "F"), fixture("live", NOW + H, "G", "H", "live")] }, { cap: 1 });
    expect(await liquipediaUpcomingTeams(run.db, NOW, Date.now() + 10000)).toEqual(["A", "B", "C", "D"]);
    expect(run.reads).toHaveLength(3); expect(run.writes).toEqual([]);
  });
  it("takes the atomic lease, imports only two linked teams and writes research through the storage RPC", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const t = tables(); t.matches.push(fixture("next", NOW + H, "C", "D"));
    t.external_ids.push({ id: "link3", source_id: "liquipedia", entity_type: "team", entity_id: "C", external_id: "102" });
    const fetch = vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory").mockImplementation(async ({ teamExternalId }) => snapshot(teamExternalId));
    const run = fakeDb(t, { cap: 1 }), r = await runLiquipediaRosterResearch(run.db, "admin");
    expect(r).toMatchObject({ status: "success", attemptedTeams: 2, entriesStored: 2, resolvedEntriesStored: 2, teamsEligible: 4, teamsMapped: 3 });
    expect(fetch.mock.calls.map(c => c[0].teamExternalId)).toEqual(["100", "101"]);
    const store = run.rpc.mock.calls.filter(c => c[0] === "store_liquipedia_roster_snapshot");
    expect(store[0]![1]).toMatchObject({ p_job_token: "job-token", p_team_id: "A", p_snapshot: { revision_at: "2025-06-01T00:00:00Z", fetched_at: iso(NOW) } });
    expect(run.writes).toEqual([]); // no direct writes into competitive tables, cache, or source state
    expect(run.rpc.mock.calls.at(-1)).toMatchObject(["finish_liquipedia_roster_job", { p_status: "success", p_details: { modelUsed: false, resolvedEntriesStored: 2 } }]);
  });
  it("performs no network or evidence work when another job owns the lease", async () => {
    const fetch = vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory"), run = fakeDb(tables(), { acquired: false });
    expect((await runLiquipediaRosterResearch(run.db, "admin")).status).toBe("skipped");
    expect(fetch).not.toHaveBeenCalled(); expect(run.reads).toEqual([]); expect(run.rpc).toHaveBeenCalledTimes(1);
  });
  it("does not guess team identity from an unlinked or ambiguous name", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW); const t = tables();
    t.external_ids = [t.external_ids[0]!, { ...t.external_ids[0]!, id: "conflict", external_id: "103" }];
    const fetch = vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory"), run = fakeDb(t);
    const r = await runLiquipediaRosterResearch(run.db, "admin");
    expect(r).toMatchObject({ teamsMapped: 0, requests: 0, entriesStored: 0 }); expect(fetch).not.toHaveBeenCalled();
    expect(r.message).toContain("vínculo Liquipedia revisado");
  });
  it("reuses persisted positive/empty cache without reissuing API requests", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW); const t = tables();
    t.liquipedia_roster_cache = [{ team_page_id: 100, team_id: "A", next_fetch_at: iso(NOW + H), last_checked_at: iso(NOW - H) },
      { team_page_id: 101, team_id: "B", next_fetch_at: iso(NOW + H), last_checked_at: iso(NOW - H) }];
    const fetch = vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory"), run = fakeDb(t);
    expect(await runLiquipediaRosterResearch(run.db, "admin")).toMatchObject({ teamsCached: 2, attemptedTeams: 0, entriesStored: 0 });
    expect(fetch).not.toHaveBeenCalled(); expect(run.writes).toEqual([]);
  });
  it("stops on provider failure without caching error responses or sending another task", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const fetch = vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory").mockRejectedValue(new Error("Liquipedia solicitou espera")), run = fakeDb(tables());
    expect(await runLiquipediaRosterResearch(run.db, "admin")).toMatchObject({ status: "error", entriesStored: 0 });
    expect(fetch).toHaveBeenCalledTimes(1); expect(run.rpc.mock.calls.some(c => c[0] === "store_liquipedia_roster_snapshot")).toBe(false);
    expect(run.writes).toEqual([]);
  });
  it("does not advance counters or source state if the atomic storage operation fails", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory").mockResolvedValue(snapshot());
    const run = fakeDb(tables(), { storeError: true });
    expect(await runLiquipediaRosterResearch(run.db, "admin")).toMatchObject({ status: "error", entriesStored: 0, resolvedEntriesStored: 0 });
    expect(run.writes).toEqual([]);
  });
  it("keeps unresolved player histories explicit and never reports usable linked records", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW); const s = snapshot(); s.entries[0]!.playerExternalId = null;
    vi.spyOn(LiquipediaProvider.prototype, "fetchRosterHistory").mockResolvedValue(s);
    expect(await runLiquipediaRosterResearch(fakeDb(tables()).db, "admin")).toMatchObject({ unresolvedEntries: 2, resolvedEntriesStored: 0 });
  });
  it("closes the job even when a custom User-Agent is invalid", async () => {
    vi.stubEnv("LIQUIPEDIA_USER_AGENT", "node-fetch"); const run = fakeDb(tables());
    expect((await runLiquipediaRosterResearch(run.db, "admin")).status).toBe("error");
    expect(run.rpc.mock.calls.at(-1)![0]).toBe("finish_liquipedia_roster_job"); expect(run.reads).toEqual([]);
  });
  it("retains the three distinct dates when normalizing a snapshot for storage", () => {
    const s = liquipediaSnapshotPayload(snapshot());
    expect(s).toMatchObject({ revision_at: "2025-06-01T00:00:00Z", fetched_at: iso(NOW),
      entries: [{ joined_at: "2024-01-01", left_at: "2025-01-01", inactive_at: null, inactive_precision: "unknown" }] });
  });
});
