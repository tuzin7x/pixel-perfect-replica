import { describe, expect, it } from "vitest";
import { fakeDb } from "@/test/fake-postgrest";
import { finishedHistory, shadowRunContext, sliceHistory, V6_COLS } from "./shadow-forecasts.server";
import { SHADOW_CLOCK_MARGIN_MS } from "./engine/shadow-forecast";

const HISTORY_COLS = "id,scheduled_at,status,format,team1_id,team2_id,team1_score,team2_score,tournament_id,stage";
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** n finished series, one every 20 min back from `now`, with some identical kickoffs. */
function history(n: number, now: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: "m" + String(i).padStart(6, "0"), status: "finished", format: "BO3", team1_id: "a" + (i % 7), team2_id: "b" + (i % 5),
    team1_score: 2, team2_score: i % 2, tournament_id: null, stage: null, tournament: { tier: "b" },
    scheduled_at: iso(now - Math.floor(i / 2) * 20 * 60_000 - 5 * 60_000),
  }));
}

describe("sliceHistory (shared base read == each step's own read)", () => {
  it("equals the direct read for every cutoff, capped or not", async () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    const rows = history(400, now);
    const { db } = fakeDb({ matches: rows });
    const baseBefore = iso(now - SHADOW_CLOCK_MARGIN_MS);
    for (const [baseMax, max] of [[1000, 300], [120, 100], [400, 400]] as const) {
      const base = await finishedHistory(db, baseBefore, baseMax, 50, V6_COLS);
      for (const back of [0, 1, 6, 24]) {
        const before = iso(now - SHADOW_CLOCK_MARGIN_MS - back * H);
        const direct = await finishedHistory(db, before, max, 50, V6_COLS);
        const s = sliceHistory(base, baseMax, before, max, false);
        // Either exact, or (capped base that cannot prove completeness) null -> direct read.
        if (s) expect(s).toEqual(direct);
        else expect(base.length).toBe(baseMax);
      }
    }
  });

  it("strips the tournament embed for HISTORY_COLS readers (V7)", () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    const s = sliceHistory(history(3, now), 10, iso(now), 10, true)!;
    expect(s.every((r) => !("tournament" in r))).toBe(true);
  });
});

describe("shadowRunContext", () => {
  it("V6 + series lab + V7 share ONE history read; map v1 + v2 share ONE map read; rows equal the direct reads", async () => {
    const now = Date.parse("2026-11-09T12:00:00Z");
    const rows = history(300, now);
    const mapRows = Array.from({ length: 30 }, (_, i) => ({ id: "x" + String(i).padStart(4, "0"), played_at: iso(now - (i + 30) * H),
      team1_name: "A", team2_name: "B", map_name: "Mirage", score1: 13, score2: i % 13 }));
    const { db, calls } = fakeDb({ matches: rows, liquipedia_map_results: mapRows });
    const ctx = shadowRunContext(db, now);
    const v6Before = iso(now - SHADOW_CLOCK_MARGIN_MS);
    const v7Before = iso(now - SHADOW_CLOCK_MARGIN_MS - 24 * H);
    const v6 = await ctx.history(v6Before, V6_COLS, 20_000);
    const lab = await ctx.history(v6Before, V6_COLS, 20_000);
    const v7 = await ctx.history(v7Before, HISTORY_COLS, 20_000);
    const readsShared = calls["matches"]!;
    expect(v6).toEqual(await finishedHistory(db, v6Before, 20_000, 1000, V6_COLS));
    expect(lab).toEqual(v6);
    const directV7 = (await finishedHistory(db, v7Before, 20_000, 1000, V6_COLS)).map(({ tournament: _t, ...r }) => r);
    expect(v7).toEqual(directV7);
    expect(readsShared).toBe(2); // 1 page + the empty page that ends the keyset read
    const from = iso(now - 400 * 24 * H), before = iso(now - 24 * H);
    const m1 = await ctx.mapRows(from, before), m2 = await ctx.mapRows(from, before);
    expect(m1).toBe(m2);
    expect(calls["liquipedia_map_results"]).toBe(1);
    // Same rows and order as the old `.order("id").range(...)` loop.
    expect(m1.map((r: any) => r.id)).toEqual(mapRows.filter((r) => r.played_at < before).map((r) => r.id).sort());
  });
});
