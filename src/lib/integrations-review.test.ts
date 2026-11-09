import { describe, expect, it } from "vitest";
import { pregameMarketFixture } from "./schedule-board";
import { LATE_TICK_MS, tickDraft, tickTimeOk } from "./odds-ticks.server";
import { emptyRosterAttempt, kickoffRosterSkip, ROSTER_EMPTY_RETRY_MS } from "./engine/ingestion-priority";
import { sameKickoff, scheduleChangeRows } from "./engine/schedule-changes";
import { faceitSourcePatch, liquipediaSourcePatch, subtaskIssues } from "./engine/sync-observability";
import { polymarketAliasProposals } from "./engine/team-identity";
import { buildLabelAliases, labelKey, matchGammaEventDetailed, normalizedTeam, seriesFromEvents, type GammaEvent, type LocalFixture } from "./polymarket/market-data";
import { validClosingTick } from "./value-ledger.server";

const NOW = Date.parse("2026-11-09T12:00:00Z");
const H = 3600_000;
const iso = (t: number) => new Date(t).toISOString();

describe("item 1: confirmed reschedules count as pre-game fixtures (schedule-board rule)", () => {
  it("upcoming and fresh postponed-with-time pass; stale or untimed postponed and live do not", () => {
    expect(pregameMarketFixture({ status: "upcoming", scheduled_at: iso(NOW + H), live_updated_at: null }, NOW)).toBe(true);
    expect(pregameMarketFixture({ status: "postponed", scheduled_at: iso(NOW + 5 * H), fetched_at: iso(NOW - 10 * 60_000), live_updated_at: null }, NOW)).toBe(true);
    expect(pregameMarketFixture({ status: "postponed", scheduled_at: iso(NOW + 5 * H), fetched_at: iso(NOW - 2 * H), live_updated_at: null }, NOW)).toBe(false);
    expect(pregameMarketFixture({ status: "postponed", scheduled_at: null, fetched_at: iso(NOW), live_updated_at: null }, NOW)).toBe(false);
    expect(pregameMarketFixture({ status: "live", scheduled_at: iso(NOW - H), live_updated_at: iso(NOW) }, NOW)).toBe(false);
    expect(pregameMarketFixture({ status: "cancelled", scheduled_at: iso(NOW + H), live_updated_at: null }, NOW)).toBe(false);
  });
});

describe("item 2: ticks of a late start", () => {
  const kick = NOW;
  it("accepts a quote after the planned time only while upcoming/postponed and for at most 4h", () => {
    expect(tickTimeOk(kick - 1, kick)).toBe(true);
    expect(tickTimeOk(kick, kick)).toBe(false);
    expect(tickTimeOk(kick + H, kick, "upcoming")).toBe(true);
    expect(tickTimeOk(kick + H, kick, "postponed")).toBe(true);
    expect(tickTimeOk(kick + LATE_TICK_MS, kick, "upcoming")).toBe(false);
    expect(tickTimeOk(kick + H, kick, "live")).toBe(false);
    expect(tickTimeOk(kick + H, kick, "finished")).toBe(false);
  });
  it("tickDraft keeps a late open book only with the fixture status", () => {
    const m = { id: "m1", team1_id: "a", team2_id: "b", scheduled_at: iso(kick) };
    const q: any = { matchId: "m1", status: "open", resolved: false, marketId: "pm1", marketUrl: null, capturedAt: iso(kick + 30 * 60_000),
      team1: { ask: 0.6, bid: 0.58 }, team2: { ask: 0.42, bid: 0.4 }, tradeable: true, liquidity: "tradeable" };
    expect(tickDraft(m, q)).toBeNull();
    expect(tickDraft({ ...m, status: "upcoming" }, q)).toMatchObject({ match_id: "m1", scheduled_at: iso(kick) });
    expect(tickDraft({ ...m, status: "live" }, q)).toBeNull();
  });
  it("the paper close still uses only ticks before the REAL start", () => {
    const realStart = kick + 2 * H; // PandaScore overwrites scheduled_at with begin_at
    expect(validClosingTick(iso(realStart - 10 * 60_000), iso(kick - H), realStart)).toBe(true);
    expect(validClosingTick(iso(realStart + 60_000), iso(kick - H), realStart)).toBe(false);
    expect(validClosingTick(iso(realStart - 40 * 60_000), iso(kick - H), realStart)).toBe(false);
  });
});

describe("item 5: kickoff roster freshness and cool-down", () => {
  const next = new Map([["soon", NOW + 6 * H], ["later", NOW + 40 * H], ["empty", NOW + 3 * H], ["oldEmpty", NOW + 3 * H]]);
  it("24h freshness for a game in the next 24h, 5 days otherwise; 12h after an empty roster", () => {
    const skip = kickoffRosterSkip({ now: NOW, nextKickoff: next,
      lastSnapshotAt: new Map([["soon", NOW - 30 * H], ["later", NOW - 30 * H]]),
      lastEmptyAt: new Map([["empty", NOW - 2 * H], ["oldEmpty", NOW - ROSTER_EMPTY_RETRY_MS - 1]]) });
    expect(skip.has("soon")).toBe(false);
    expect(skip.has("later")).toBe(true);
    expect(skip.has("empty")).toBe(true);
    expect(skip.has("oldEmpty")).toBe(false);
  });
  it("an empty attempt is a no-match note or a non-5..10 roster, never a provider failure", () => {
    const base = { snapshot: false, failure: null, blocked: false, note: null, hadPlayers: false };
    expect(emptyRosterAttempt({ ...base, note: "no_matching_team_or_players" })).toBe(true);
    expect(emptyRosterAttempt({ ...base, hadPlayers: true })).toBe(true);
    expect(emptyRosterAttempt({ ...base, hadPlayers: true, snapshot: true })).toBe(false);
    expect(emptyRosterAttempt({ ...base, failure: "provider_timeout" })).toBe(false);
    expect(emptyRosterAttempt({ ...base, failure: "pandascore_http_429", blocked: true })).toBe(false);
  });
});

describe("item 6: kickoff history rows", () => {
  it("one row per changed kickoff; same instant in another format and first sightings are not changes", () => {
    const prev = new Map([["a", { status: "upcoming", scheduled_at: "2026-11-09 16:00:00Z" }],
      ["b", { status: "upcoming", scheduled_at: "2026-11-09T16:00:00Z" }], ["c", { status: "upcoming", scheduled_at: "2026-11-09T18:00:00Z" }]]);
    const rows = scheduleChangeRows(prev, [
      { id: "a", status: "upcoming", scheduled_at: "2026-11-09T16:00:00.000Z" },
      { id: "b", status: "live", scheduled_at: "2026-11-09T16:42:10.000Z", source_url: "https://api.pandascore.co/csgo/matches/2", fetched_at: "2026-11-09T16:43:00.000Z" },
      { id: "c", status: "postponed", scheduled_at: null },
      { id: "new", status: "upcoming", scheduled_at: "2026-11-10T10:00:00.000Z" },
    ]);
    expect(rows).toEqual([
      { match_id: "b", old_scheduled_at: "2026-11-09T16:00:00.000Z", new_scheduled_at: "2026-11-09T16:42:10.000Z", old_status: "upcoming", status: "live", source: "pandascore",
        source_id: "pandascore", source_url: "https://api.pandascore.co/csgo/matches/2", fetched_at: "2026-11-09T16:43:00.000Z" },
      { match_id: "c", old_scheduled_at: "2026-11-09T18:00:00.000Z", new_scheduled_at: null, old_status: "upcoming", status: "postponed", source: "pandascore",
        source_id: "pandascore", source_url: null, fetched_at: null },
    ]);
    expect(sameKickoff(null, null)).toBe(true);
    expect(sameKickoff(null, "2026-11-09T16:00:00Z")).toBe(false);
  });
});

describe("item 3: sub-step failures become issues and source rows show real runs", () => {
  it("errors and missing tables are issues; successes are not", () => {
    expect(subtaskIssues([{ label: "arquivo Valve", value: { error: "HTTP 500" } }, { label: "aliases de time", value: { nameKey: 1, coMatch: 0, unresolved: 3 } },
      { label: "x", value: { imported: 0, pending: 3, unavailable: true } }, { label: "y", value: null }]))
      .toEqual(["Falha em arquivo Valve: HTTP 500", "x indispon\u00edvel (tabela ausente)"]);
  });
  it("Liquipedia counts as synced only when requests were made", () => {
    expect(liquipediaSourcePatch({ status: "success", requests: 2, message: "" }, "T")).toEqual({ status: "connected", last_sync_at: "T", last_error: null });
    expect(liquipediaSourcePatch({ status: "skipped", requests: 0, message: "Sem tempo" }, "T")).toBeNull();
    expect(liquipediaSourcePatch({ status: "success", requests: 0, message: "" }, "T")).toBeNull();
    expect(liquipediaSourcePatch({ error: "falha" }, "T")).toEqual({ last_error: "falha" });
    expect(liquipediaSourcePatch(null, "T")).toBeNull();
  });
  it("FACEIT is connected after a run that queried it; quota blocks only set the error", () => {
    expect(faceitSourcePatch({ scanned: 6, failures: 0, quotaBlocked: false, reason: null }, "T")).toEqual({ status: "connected", enabled: true, last_sync_at: "T", last_error: null });
    expect(faceitSourcePatch({ scanned: 0, failures: 0, reason: "FACEIT_API_KEY ausente." }, "T")).toBeNull();
    expect(faceitSourcePatch({ scanned: 1, failures: 1, quotaBlocked: true, reason: "x" }, "T")).toMatchObject({ last_error: expect.any(String) });
  });
});

describe("item 4: Polymarket label aliases (co-match)", () => {
  const teams = [{ id: "rounds", name: "ROUNDS", short_name: "RGG" }, { id: "dinero", name: "DINERO" }, { id: "sinqu", name: "SINQU" },
    { id: "prestige", name: "Prestige" }];
  const fx = [{ at: NOW - 96 * H, t1: "dinero", t2: "rounds" }, { at: NOW + 4 * H, t1: "sinqu", t2: "rounds" }, { at: NOW + 28 * H, t1: "prestige", t2: "rounds" }];
  it("links a label after >= 2 agreeing series co-matched with our fixtures", () => {
    const series = [{ at: NOW - 96 * H, a: "DINERO", b: "RoundsGG" }, { at: NOW + 4 * H, a: "SINQU", b: "RoundsGG" }];
    expect(polymarketAliasProposals(series, teams, fx, new Map(), normalizedTeam))
      .toEqual([expect.objectContaining({ alias: "RoundsGG", teamId: "rounds", method: "co_match" })]);
  });
  it("one series is not enough, and a short name is never a seed (it can only link by co-match)", () => {
    expect(polymarketAliasProposals([{ at: NOW + 4 * H, a: "SINQU", b: "RoundsGG" }], teams, fx, new Map(), normalizedTeam)).toEqual([]);
    const viaShort = polymarketAliasProposals([{ at: NOW + 4 * H, a: "RGG", b: "SINQU" }, { at: NOW + 28 * H, a: "RGG", b: "Prestige" }],
      teams, fx, new Map(), normalizedTeam);
    expect(viaShort).toEqual([expect.objectContaining({ alias: "RGG", teamId: "rounds", method: "co_match" })]);
  });
  it("disagreeing votes never link", () => {
    const fx2 = [...fx, { at: NOW + 200 * H, t1: "dinero", t2: "prestige" }];
    const series = [{ at: NOW - 96 * H, a: "DINERO", b: "Mystery" }, { at: NOW + 200 * H, a: "DINERO", b: "Mystery" }, { at: NOW + 4 * H, a: "SINQU", b: "Mystery" }];
    expect(polymarketAliasProposals(series, teams, fx2, new Map(), normalizedTeam)).toEqual([]);
  });
});

const TOKEN_A = "62724510943005574015541457988451629132565631942443944533334305291885089584823";
const TOKEN_B = "54767785566023983265881248396901668895558331358489423288673554913491980334998";
describe("item 4: the alias is consulted before the plain normalized label", () => {
  it("links SINQU vs RoundsGG to our ROUNDS fixture only with the alias; ambiguous keys are dropped", () => {
    const aliases = buildLabelAliases([{ alias: "RoundsGG", teamName: "ROUNDS" }, { alias: "Twin", teamName: "A" }, { alias: "twin", teamName: "B" }]);
    expect(labelKey("RoundsGG", aliases)).toBe("rounds");
    expect(labelKey("Twin", aliases)).toBe("twin");
    expect(labelKey("FURIA", aliases)).toBe("furia");
    const title = "Counter-Strike: SINQU vs RoundsGG (BO3) - Cup";
    const ev: GammaEvent = { id: "e1", slug: "cs2-sinqu-roundsgg", title, markets: [{
      id: "mw", groupItemTitle: "Match Winner", question: title, acceptingOrders: true,
      outcomes: JSON.stringify(["SINQU", "RoundsGG"]), clobTokenIds: JSON.stringify([TOKEN_A, TOKEN_B]), gameStartTime: "2026-11-09T16:00:00Z" }] };
    const f: LocalFixture = { id: "m", team1Name: "ROUNDS", team2Name: "SINQU", scheduledAt: "2026-11-09T16:00:00Z", format: "BO3", status: "upcoming" };
    expect(matchGammaEventDetailed([ev], f, NOW).reason).toBe("no_market");
    const linked = matchGammaEventDetailed([ev], f, NOW, aliases);
    expect(linked.reason).toBe("linked");
    expect(linked.match).toMatchObject({ token1: TOKEN_B, token2: TOKEN_A, outcome1: "RoundsGG" });
    expect(seriesFromEvents([ev, ev])).toEqual([{ marketId: "mw", at: Date.parse("2026-11-09T16:00:00Z"), a: "SINQU", b: "RoundsGG" }]);
  });
});
