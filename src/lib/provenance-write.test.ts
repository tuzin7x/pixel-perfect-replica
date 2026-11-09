import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { missingColumnError, withoutColumns, writeWithNewColumns } from "./provenance-write";
import { tickDraft } from "./odds-ticks.server";
import { snapshotDraft } from "./market-snapshots.server";
import { scheduleChangeRows } from "./engine/schedule-changes";

// Writers of the tables that got provenance columns in migration 0150.
describe("writeWithNewColumns (migration 0150 pending = same write without the new columns)", () => {
  it("retries once without the new columns only on a missing-column error", async () => {
    const seen: unknown[][] = [];
    const missing = async (rows: Record<string, unknown>[]) => {
      seen.push(rows);
      return seen.length === 1 ? { error: { code: "PGRST204", message: "Could not find the 'source_id' column of 'x' in the schema cache" } } : { error: null };
    };
    const r = await writeWithNewColumns([{ a: 1, source_id: "pandascore" }], ["source_id"], missing);
    expect(r.error).toBeNull();
    expect(seen).toEqual([[{ a: 1, source_id: "pandascore" }], [{ a: 1 }]]);
  });
  it("never retries other errors (a guard refusal or duplicate stays an error)", async () => {
    let calls = 0;
    const r = await writeWithNewColumns([{ a: 1 }], ["source_id"], async () => { calls++; return { error: { code: "23514", message: "check_violation" } }; });
    expect(calls).toBe(1);
    expect(r.error?.code).toBe("23514");
    expect(missingColumnError({ code: "PGRST204", message: "Could not find the 'other' column" }, ["source_id"])).toBe(false);
    expect(missingColumnError({ code: "42703", message: 'column "fetched_at" does not exist' }, ["fetched_at"])).toBe(true);
    expect(withoutColumns([{ a: 1, b: 2, c: 3 }], ["b", "c"])).toEqual([{ a: 1 }]);
  });
});

describe("writers fill source_id / source_url / fetched_at", () => {
  it("odds tick carries source_id (fetched_at is stamped by its trigger)", () => {
    const m = { id: "m1", team1_id: "a", team2_id: "b", scheduled_at: "2026-11-06T14:00:00Z" };
    const q: any = { matchId: "m1", status: "open", resolved: false, marketId: "pm1", marketUrl: "https://polymarket.com/x",
      capturedAt: "2026-11-06T12:00:00Z", team1: { ask: 0.6, bid: 0.58 }, team2: { ask: 0.42, bid: 0.4 }, tradeable: true, liquidity: "tradeable" };
    expect(tickDraft(m, q)).toMatchObject({ source: "polymarket", source_id: "polymarket", source_url: "https://polymarket.com/x" });
  });
  it("kickoff snapshot carries the event URL and the time the book was read", () => {
    const q: any = { matchId: "m1", status: "open", resolved: false, marketId: "pm1", marketUrl: "https://polymarket.com/event/x",
      capturedAt: "2026-11-06T13:40:00.000Z", team1: { ask: 0.6, bid: 0.58 }, team2: { ask: 0.42, bid: 0.4 }, tradeable: true, liquidity: "tradeable" };
    expect(snapshotDraft({ id: "m1", team1_id: "a", team2_id: "b", format: "BO3", scheduled_at: "2026-11-06T14:00:00Z" }, q))
      .toMatchObject({ source_id: "polymarket", source_url: "https://polymarket.com/event/x", fetched_at: "2026-11-06T13:40:00.000Z" });
  });
  it("schedule change copies the fixture's provider URL and fetch time", () => {
    const rows = scheduleChangeRows(new Map([["m", { status: "upcoming", scheduled_at: "2026-11-09T16:00:00Z" }]]),
      [{ id: "m", status: "upcoming", scheduled_at: "2026-11-09T18:00:00Z", source_url: "https://api.pandascore.co/csgo/matches/1", fetched_at: "2026-11-09T15:00:00.000Z" }]);
    expect(rows[0]).toMatchObject({ source_id: "pandascore", source_url: "https://api.pandascore.co/csgo/matches/1", fetched_at: "2026-11-09T15:00:00.000Z" });
  });
  it("every other writer sends the new columns (source check)", () => {
    const src = (f: string) => readFileSync(`src/lib/${f}`, "utf8");
    const maps = src("liquipedia-maps.server.ts");
    expect(maps).toMatch(/source_id: "liquipedia", source_url: sourceUrl, parser_version/); // map results
    expect(maps).toMatch(/source_id: "liquipedia", source_url: sourceUrl, fetched_at: fetchedAt \}\)\)\);/); // vetoes
    expect(src("valve-archive.server.ts")).toContain('source_id: "valve", source_url: url');
    expect(src("engine/pandascore-rosters.server.ts")).toContain('source_id:"pandascore",source_url:pandaTeamUrl(team.external_id),fetched_at:timestamp');
    expect(src("engine/enrichment-jobs.server.ts").match(/source_id:"faceit",source_url:result\.sourceUrl,fetched_at:at/g)?.length).toBe(2);
    expect(src("faceit-webhook.server.ts")).toContain('source_id:"faceit"');
    expect(src("providers/pandascore-live.server.ts")).toContain("source_url:match.sourceUrl,fetched_at:fetchedAt");
  });
});
