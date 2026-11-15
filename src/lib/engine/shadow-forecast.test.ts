import { describe, expect, it, vi } from "vitest";
import {
  buildShadowForecasts, shadowEligible, shadowSettlementDecision, shadowScoreboard, sha256Hex,
  SHADOW_CHAMPION, SHADOW_CHALLENGER, type ShadowRow, type ShadowTarget,
} from "./shadow-forecast";
import type { V5Raw } from "./v5-lab";

const H = 3600_000;
const NOW = Date.UTC(2026, 10, 3, 12);
const iso = (t: number) => new Date(t).toISOString();

function history(n: number, seed = 3): V5Raw[] {
  let x = seed;
  const rnd = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  const out: V5Raw[] = [];
  for (let i = 0; i < n; i++) {
    const a = `t${Math.floor(rnd() * 10)}`; let b = `t${Math.floor(rnd() * 10)}`; if (a === b) b = a === "t0" ? "t1" : "t0";
    const w = rnd() < 0.55;
    out.push({ id: `h${i}`, scheduled_at: iso(NOW - (n - i) * 6 * H), status: "finished", format: "BO3",
      team1_id: a, team2_id: b, team1_score: w ? 2 : 1, team2_score: w ? 1 : 2, tournament_id: "T", stage: "Group A" });
  }
  return out;
}
const target = (o: Partial<ShadowTarget> = {}): ShadowTarget =>
  ({ id: "up1", status: "upcoming", scheduled_at: iso(NOW + 5 * H), format: "BO3", team1_id: "t1", team2_id: "t2", tournament_id: "T", stage: "Playoffs", ...o });

describe("eligibility", () => {
  it("only upcoming fixtures with known distinct teams, valid format, kickoff in (now, now+24h]", () => {
    expect(shadowEligible(target(), NOW)).toBe(true);
    expect(shadowEligible(target({ scheduled_at: iso(NOW - 1) }), NOW)).toBe(false);
    expect(shadowEligible(target({ scheduled_at: iso(NOW + 25 * H) }), NOW)).toBe(false);
    expect(shadowEligible(target({ status: "postponed" }), NOW)).toBe(false);
    expect(shadowEligible(target({ status: "live" }), NOW)).toBe(false);
    expect(shadowEligible(target({ team2_id: null }), NOW)).toBe(false);
    expect(shadowEligible(target({ team2_id: "t1" }), NOW)).toBe(false);
    expect(shadowEligible(target({ format: null }), NOW)).toBe(false);
  });
});

describe("buildShadowForecasts", () => {
  const h = history(600);
  it("records exactly one champion and one challenger forecast per eligible fixture", () => {
    const d = buildShadowForecasts(h, [target(), target({ id: "late", scheduled_at: iso(NOW - H) })], NOW);
    expect(d.map(x => x.model_version)).toEqual([SHADOW_CHAMPION, SHADOW_CHALLENGER]);
    expect(d.every(x => x.match_id === "up1" && x.team1_prob > 0 && x.team1_prob < 1)).toBe(true);
    expect(d.every(x => Date.parse(x.data_cutoff_at) === NOW - 24 * H)).toBe(true);
  });
  it("no future leakage: history rows at/after now (even with results) are ignored", () => {
    const leak: V5Raw = { id: "future", scheduled_at: iso(NOW + H), status: "finished", format: "BO3", team1_id: "t1", team2_id: "t2", team1_score: 2, team2_score: 0 };
    expect(buildShadowForecasts([...h, leak], [target()], NOW)).toEqual(buildShadowForecasts(h, [target()], NOW));
  });
  it("results inside the 24h embargo do not change the forecast (only the known kickoff may, via rest)", () => {
    const recent = (s1: number, s2: number): V5Raw => ({ id: "recent", scheduled_at: iso(NOW - 2 * H), status: "finished", format: "BO3", team1_id: "t1", team2_id: "t2", team1_score: s1, team2_score: s2 });
    const a = buildShadowForecasts([...h, recent(2, 0)], [target()], NOW).map(x => x.team1_prob);
    const b = buildShadowForecasts([...h, recent(0, 2)], [target()], NOW).map(x => x.team1_prob);
    expect(b).toEqual(a);
  });
  it("never uses results newer than the recording-time 24h cutoff for a game tomorrow", () => {
    // A fixture 23h ahead previously allowed a match finished 2h before NOW:
    // its 24h embargo elapsed by kickoff, but NOT by forecast recording.
    const tomorrow = target({ id: "tomorrow", scheduled_at: iso(NOW + 23 * H) });
    const raw = (id: string, at: number, a: number, b: number): V5Raw => ({
      id, scheduled_at: iso(at), status: "finished", format: "BO3",
      team1_id: "t1", team2_id: "t2", team1_score: a, team2_score: b,
    });
    const cutoff = NOW - 24 * H;
    const baseline = buildShadowForecasts(h, [tomorrow], NOW);
    const fresh = buildShadowForecasts([
      ...h, raw("late-result", NOW - 2 * H, 2, 0),
    ], [tomorrow], NOW);
    const opposite = buildShadowForecasts([
      ...h, raw("late-result", NOW - 2 * H, 0, 2),
    ], [tomorrow], NOW);
    const boundary = buildShadowForecasts([
      ...h, raw("exact-boundary", cutoff, 2, 0),
    ], [tomorrow], NOW);
    expect(fresh).toEqual(baseline);
    expect(opposite).toEqual(baseline);
    expect(boundary).toEqual(baseline);
    expect(baseline.every(d => d.data_cutoff_at === iso(cutoff))).toBe(true);
    const oldEnough = buildShadowForecasts([
      ...h, raw("embargo-cleared", cutoff - 1000, 2, 0),
    ], [tomorrow], NOW);
    expect(oldEnough[0]!.inputs.historySeries).toBe(
      Number(baseline[0]!.inputs.historySeries) + 1,
    );
  });
  it("other upcoming fixtures never feed each other (placeholder results never applied)", () => {
    const alone = buildShadowForecasts(h, [target({ scheduled_at: iso(NOW + 23 * H) })], NOW);
    const withOther = buildShadowForecasts(h, [target({ id: "up0", scheduled_at: iso(NOW + H), team1_id: "t3", team2_id: "t4" }), target({ scheduled_at: iso(NOW + 23 * H) })], NOW)
      .filter(x => x.match_id === "up1");
    expect(withOther.map(x => x.team1_prob)).toEqual(alone.map(x => x.team1_prob));
  });
  it("odds fields on inputs never change any forecast", () => {
    const withOdds = h.map(r => ({ ...r, team1_odds: 4.76, reference_odds: 1.2 })) as V5Raw[];
    expect(buildShadowForecasts(withOdds, [{ ...target(), odds: 4.76 } as ShadowTarget], NOW).map(x => x.team1_prob))
      .toEqual(buildShadowForecasts(h, [target()], NOW).map(x => x.team1_prob));
  });
  it("is deterministic, including the feature hash", async () => {
    const a = buildShadowForecasts(h, [target()], NOW), b = buildShadowForecasts(h, [target()], NOW);
    expect(a).toEqual(b);
    expect(await sha256Hex(a[1]!.hashInput)).toMatch(/^[0-9a-f]{64}$/);
    expect(await sha256Hex(a[0]!.hashInput)).not.toBe(await sha256Hex(a[1]!.hashInput));
  });
  it("without any history both models fall back to 50% and abstain from a side", () => {
    const d = buildShadowForecasts([], [target()], NOW);
    expect(d.map(x => x.team1_prob)).toEqual([0.5, 0.5]);
    expect(d.map(x => x.chosen_team_id)).toEqual([null, null]);
    expect(d[1]!.coverage).toMatchObject({ fitted: false, newTeam: true });
  });
});

const match = { id: "up1", status: "finished", format: "BO3", scheduled_at: iso(NOW + 5 * H), team1_id: "t1", team2_id: "t2", team1_score: 2, team2_score: 1 };
const row = { team1_id: "t1", team2_id: "t2", scheduled_at: iso(NOW + 5 * H), created_at: iso(NOW) };

describe("shadowSettlementDecision", () => {
  it("settles a consistent official result", () => {
    expect(shadowSettlementDecision(row, match)).toEqual({ action: "settle", winnerTeamId: "t1", team1Won: true });
    expect(shadowSettlementDecision(row, { ...match, team1_score: 0, team2_score: 2 })).toMatchObject({ team1Won: false });
  });
  it("cancelled voids; postponed and unknown kickoff wait", () => {
    expect(shadowSettlementDecision(row, { ...match, status: "cancelled" })).toMatchObject({ action: "void", reason: "cancelled" });
    expect(shadowSettlementDecision(row, { ...match, status: "postponed", scheduled_at: null })).toMatchObject({ action: "wait" });
    expect(shadowSettlementDecision(row, { ...match, status: "postponed" })).toMatchObject({ action: "wait" });
  });
  it("conflicting or partial scores wait instead of scoring", () => {
    expect(shadowSettlementDecision(row, { ...match, team1_score: 1, team2_score: 1 })).toMatchObject({ action: "wait" });
    expect(shadowSettlementDecision(row, { ...match, team1_score: 3, team2_score: 1 })).toMatchObject({ action: "wait" });
    expect(shadowSettlementDecision(row, { ...match, format: null })).toMatchObject({ action: "wait" });
  });
  it("moved kickoff or replaced team voids; a same-day slip either way is accepted", () => {
    expect(shadowSettlementDecision(row, { ...match, scheduled_at: iso(NOW + 30 * H) })).toMatchObject({ action: "void", reason: "kickoff_changed" });
    expect(shadowSettlementDecision(row, { ...match, scheduled_at: iso(NOW + 4 * H) })).toMatchObject({ action: "settle" });
    expect(shadowSettlementDecision(row, { ...match, scheduled_at: iso(NOW - 0.5 * H) })).toMatchObject({ action: "void", reason: "kickoff_changed" });
    expect(shadowSettlementDecision(row, { ...match, scheduled_at: iso(NOW + 5.5 * H) })).toMatchObject({ action: "settle" });
    expect(shadowSettlementDecision(row, { ...match, team2_id: "t9" })).toMatchObject({ action: "void", reason: "team_reassigned" });
  });
  it("a forecast created at/after kickoff is never scored", () => {
    expect(shadowSettlementDecision({ ...row, created_at: row.scheduled_at }, match)).toMatchObject({ action: "void", reason: "recorded_after_kickoff" });
  });
});

const sr = (id: string, role: "champion" | "challenger", p: number, y: boolean | null, o: Partial<ShadowRow> = {}): ShadowRow => ({
  id: id + role, match_id: id, model_version: role === "champion" ? SHADOW_CHAMPION : SHADOW_CHALLENGER, model_role: role,
  team1_id: "a", team2_id: "b", format: "BO3", scheduled_at: iso(NOW), created_at: iso(NOW - H), team1_prob: p,
  outcome: y === null ? "pending" : "settled", team1_won: y, settle_reason: null, ...o });

describe("shadowScoreboard", () => {
  it("with no rows everything is n=0 and 'aguardando partidas'", () => {
    const b = shadowScoreboard([]);
    expect(b.status).toBe("aguardando partidas");
    expect(b.segments.ALL).toMatchObject({ pairs: 0, verdict: "aguardando partidas" });
    expect(b.segments.ALL.champion.accuracy).toBeNull();
  });
  it("counts only paired settled fixtures; pending, void and unpaired are reported", () => {
    const b = shadowScoreboard([
      sr("m1", "champion", 0.6, true), sr("m1", "challenger", 0.7, true),
      sr("m2", "champion", 0.6, null), sr("m2", "challenger", 0.6, null),
      sr("m3", "champion", 0.6, null, { outcome: "void", settle_reason: "cancelled" }),
      sr("m4", "champion", 0.6, false),
    ]);
    expect(b.segments.ALL.pairs).toBe(1);
    expect(b.pending).toBe(2);
    expect(b.voided).toEqual({ cancelled: 1 });
    expect(b.unpaired).toBe(1);
    expect(b.status).toBe("amostra insuficiente");
    expect(b.segments.BO5.pairs).toBe(0);
  });
  it("excludes conflicting settled outcomes and incompatible fixture snapshots", () => {
    const valid = [sr("ok", "champion", 0.6, true), sr("ok", "challenger", 0.7, true)];
    const conflicting = [sr("conflict", "champion", 0.6, true), sr("conflict", "challenger", 0.7, false)];
    const changedTeams = [sr("teams", "champion", 0.6, true), sr("teams", "challenger", 0.7, true, { team2_id: "different" })];
    const changedKickoff = [sr("time", "champion", 0.6, true), sr("time", "challenger", 0.7, true, { scheduled_at: iso(NOW + H) })];
    const wrongVersion = [sr("version", "champion", 0.6, true), sr("version", "challenger", 0.7, true, { model_version: "unrelated" })];
    const b = shadowScoreboard([...valid, ...conflicting, ...changedTeams, ...changedKickoff, ...wrongVersion]);
    expect(b.segments.ALL.pairs).toBe(1);
    expect(b.unpaired).toBe(7); // unrelated version is excluded from this board entirely
    expect(b.segments.ALL.champion.correct).toBe(1);
    expect(b.segments.ALL.challenger.correct).toBe(1);
  });
  it("needs at least 30 pairs before any verdict", () => {
    const rows = Array.from({ length: 29 }, (_, i) => [sr(`m${i}`, "champion", 0.6, i % 2 === 0), sr(`m${i}`, "challenger", 0.65, i % 2 === 0)]).flat();
    expect(shadowScoreboard(rows).segments.ALL.verdict).toBe("amostra insuficiente");
  });
  it("50% forecasts are abstentions for accuracy but still count in Brier/log loss", () => {
    const b = shadowScoreboard([sr("m1", "champion", 0.5, true), sr("m1", "challenger", 0.6, true)]);
    expect(b.segments.ALL.champion).toMatchObject({ n: 1, decided: 0, accuracy: null });
    expect(b.segments.ALL.champion.brier).toBeCloseTo(0.25);
  });
});

describe("server ledger (fake db)", () => {
  function fake(tables: Record<string, any[]>) {
    const writes: { table: string; op: string; value: any }[] = [];
    const filters: { table: string; field: string; value: string }[] = [];
    const db = { from: vi.fn((table: string) => {
      let op = "select", value: any, advanced = false, bounds: [number,number] | null = null;
      const q: any = {
        select: () => q, eq: () => q,
        lt: (field: string, value: string) => { filters.push({ table, field, value }); return q; },
        lte: () => q, gt: () => q, not: () => q, in: () => q, order: () => q, limit: () => q,
        range: (a:number,b:number) => { bounds=[a,b]; return q; },
        or: () => { advanced = true; return q; },
        update: (v: any) => { op = "update"; value = v; return q; },
        upsert: (v: any) => { op = "upsert"; value = v; return q; },
        then: (res: (v: unknown) => unknown) => {
          if (op !== "select") writes.push({ table, op, value });
          const data = op === "upsert" ? value.map((_: any, i: number) => ({ id: String(i) })) : advanced ? [] : tables[table] ?? [];
          return Promise.resolve(res({ data:bounds?data.slice(bounds[0],bounds[1]+1):data, error: null }));
        },
      };
      return q;
    }) };
    return { db, writes, filters };
  }
  it("p12 (owner, 2026-11-15): records only the champion Elo once (V5 off) and skips fixtures already recorded", async () => {
    const { recordShadowForecasts } = await import("../shadow-forecasts.server");
    const up = { ...target(), team1_score: null, team2_score: null };
    const first = fake({ matches: [up], shadow_forecasts: [] });
    expect((await recordShadowForecasts(first.db, NOW)).recorded).toBe(1);
    expect(first.filters).toContainEqual({
      table: "matches", field: "scheduled_at", value: iso(NOW - 24 * H),
    });
    const rows = first.writes.find(w => w.op === "upsert")!.value;
    expect(rows.every((r: any) => /^[0-9a-f]{64}$/.test(r.feature_hash) && !("hashInput" in r))).toBe(true);
    expect(rows.map((r: any) => r.model_version)).toEqual([SHADOW_CHAMPION]);
    // a fixture whose champion row exists is done, even without a V5 row
    const again = fake({ matches: [up], shadow_forecasts: [{ match_id: "up1", model_version: SHADOW_CHAMPION }] });
    expect((await recordShadowForecasts(again.db, NOW)).recorded).toBe(0);
    expect(again.writes).toEqual([]);
  });
  it("settlement is idempotent: only pending rows are updated, guarded by outcome=pending", async () => {
    const { settleShadowForecasts } = await import("../shadow-forecasts.server");
    const pending = { id: "s1", match_id: "up1", ...row };
    const run = fake({ shadow_forecasts: [pending], matches: [match] });
    expect(await settleShadowForecasts(run.db)).toEqual({ settled: 1, voided: 0 });
    expect(run.writes[0]!.value).toMatchObject({ outcome: "settled", team1_won: true, winner_team_id: "t1" });
    const second = fake({ shadow_forecasts: [], matches: [match] });
    expect(await settleShadowForecasts(second.db)).toEqual({ settled: 0, voided: 0 });
    expect(second.writes).toEqual([]);
  });
});

describe("V6 challenger (prospective)", () => {
  const h = history(600);
  it("records one V6 row per fixture kicking off within 6h, never further out", async () => {
    const { buildV6ShadowForecasts, SHADOW_V6, SHADOW_V6_Q3, SHADOW_CLOCK_MARGIN_MS } = await import("./shadow-forecast");
    const d = buildV6ShadowForecasts(h, [target(), target({ id: "far", scheduled_at: iso(NOW + 7 * H) })], NOW);
    // V6 as pre-registered plus its corrected-queue twin (audit A7), same fixture, same cutoff.
    expect(d.map(x => [x.match_id, x.model_version, x.model_role])).toEqual([["up1", SHADOW_V6, "challenger"], ["up1", SHADOW_V6_Q3, "challenger"]]);
    expect(Date.parse(d[0]!.data_cutoff_at)).toBe(NOW - SHADOW_CLOCK_MARGIN_MS);
    expect(d[0]!.inputs).toMatchObject({ oddsUsed: false, recordWindowHours: 6 });
  });
  it("uses a same-day result once its series duration has passed, but not one still in progress by rule", async () => {
    const { buildV6ShadowForecasts } = await import("./shadow-forecast");
    const r = (id: string, at: number, s1: number, s2: number): V5Raw => ({ id, scheduled_at: iso(at), status: "finished", format: "BO3", team1_id: "t1", team2_id: "t2", team1_score: s1, team2_score: s2 });
    const p = (extra: V5Raw[]) => buildV6ShadowForecasts([...h, ...extra], [target()], NOW)[0]!.team1_prob;
    // Finished 6h ago (BO3 = 5h): counts, and its direction matters.
    expect(p([r("done", NOW - 6 * H, 2, 0)])).toBeGreaterThan(p([r("done", NOW - 6 * H, 0, 2)]));
    // Started 3h ago: still inside the conservative duration → ignored.
    expect(p([r("running", NOW - 3 * H, 2, 0)])).toBe(p([r("running", NOW - 3 * H, 0, 2)]));
  });
  it("no future leakage: rows at/after the cutoff are ignored", async () => {
    const { buildV6ShadowForecasts } = await import("./shadow-forecast");
    const leak: V5Raw = { id: "future", scheduled_at: iso(NOW + H), status: "finished", format: "BO3", team1_id: "t1", team2_id: "t2", team1_score: 2, team2_score: 0 };
    expect(buildV6ShadowForecasts([...h, leak], [target()], NOW)).toEqual(buildV6ShadowForecasts(h, [target()], NOW));
  });
  it("each scoreboard pairs the champion only with its own challenger version", async () => {
    const { SHADOW_V6 } = await import("./shadow-forecast");
    const v6 = (id: string, p: number, y: boolean) => sr(id, "challenger", p, y, { id: id + "v6", model_version: SHADOW_V6 });
    const rows = [sr("m1", "champion", 0.6, true), sr("m1", "challenger", 0.7, true), v6("m1", 0.4, true),
      sr("m2", "champion", 0.6, false), v6("m2", 0.3, false)];
    const v5 = shadowScoreboard(rows);
    expect(v5.segments.ALL.pairs).toBe(1);
    expect(v5.segments.ALL.challenger.correct).toBe(1);
    expect(v5.unpaired).toBe(1); // m2 champion has no V5 partner
    const b6 = shadowScoreboard(rows, SHADOW_V6, "V6");
    expect(b6.segments.ALL.pairs).toBe(2);
    expect(b6.segments.ALL.challenger.correct).toBe(1);
    expect(b6.unpaired).toBe(0);
  });
});

describe("V6 server recorder (fake db)", () => {
  it("inserts only missing V6 rows and reads history with the tier embed", async () => {
    const { recordShadowV6Forecasts } = await import("../shadow-forecasts.server");
    const { SHADOW_V6 } = await import("./shadow-forecast");
    const selects: string[] = [];
    const writes: any[] = [];
    const tables: Record<string, any[]> = {
      matches: [{ ...target(), team1_score: null, team2_score: null, tournament: { tier: "a" } }],
      shadow_forecasts: [],
    };
    const db = { from: (table: string) => {
      let op = "select", value: any, bounds: [number,number] | null = null, afterCursor = false;
      const q: any = {
        select: (c?: string) => { if (c) selects.push(table + ":" + c); return q; },
        eq: () => q, lt: () => q, lte: () => q, gt: () => q, not: () => q, in: () => q, order: () => q, limit: () => q,
        // The single fixture row is the whole history page; a keyset follow-up page is empty.
        or: () => { afterCursor = true; return q; },
        range: (a:number,b:number) => { bounds=[a,b]; return q; },
        upsert: (v: any) => { op = "upsert"; value = v; return q; },
        then: (res: (v: unknown) => unknown) => {
          if (op === "upsert") writes.push(...value);
          const data = op === "upsert" ? value.map((_: any, i: number) => ({ id: String(i) })) : afterCursor ? [] : tables[table] ?? [];
          return Promise.resolve(res({ data:bounds?data.slice(bounds[0],bounds[1]+1):data, error: null }));
        },
      };
      return q;
    } };
    const r = await recordShadowV6Forecasts(db, NOW);
    expect(r).toEqual({ recorded: 2, eligible: 1 });
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({ match_id: "up1", model_version: SHADOW_V6, model_role: "challenger" });
    expect(writes[0].coverage.eventTier).toBe("a");
    expect(/^[0-9a-f]{64}$/.test(writes[0].feature_hash)).toBe(true);
    expect(selects.some(s => s.startsWith("matches:") && s.includes("tournament:tournaments(tier)"))).toBe(true);
    tables.shadow_forecasts = [{ match_id: "up1", model_version: SHADOW_V6 }, { match_id: "up1", model_version: (await import("./shadow-forecast")).SHADOW_V6_Q3 }];
    writes.length = 0;
    expect((await recordShadowV6Forecasts(db, NOW)).recorded).toBe(0);
    expect(writes).toEqual([]);
  });
});
