import { describe, expect, it } from "vitest";
import {
  CITO_LINK_FREE_EVERY_MS, CITO_LINK_PRO_EVERY_MS, citoLinesAsOf, citoLineUsableFrom, citoProState, isTraditionalBook, linkDue,
  minuteBudget, oddsBeforeStart, parseCitoMapLines, parseCitoOdds, parseCitoProFlag, parseCitoSchedule, parseCitoVeto,
  parseRateHeaders, quotaAllows, retryAfterMs, statsQueue, vetoAcceptance, vetoCanonical, vetoDue, vetoKnownBeforeStart,
  type LinkedFixture,
} from "./cito-pro";

const H = 3600_000;
const NOW = Date.UTC(2026, 10, 9, 15);

describe("flag and state", () => {
  it("is on only for explicit true-ish values", () => {
    for (const v of ["true", "1", "ON", " yes ", "sim"]) expect(parseCitoProFlag(v)).toBe(true);
    for (const v of [undefined, null, "", "false", "0", "tru", "enabled"]) expect(parseCitoProFlag(v)).toBe(false);
  });
  it("reports off < waiting for key/secret < waiting for plan < active", () => {
    expect(citoProState({ flag: false, hasKey: true, hasWebhookSecret: true, tier: "PRO" })).toBe("desligado");
    expect(citoProState({ flag: true, hasKey: true, hasWebhookSecret: false, tier: "PRO" })).toBe("aguardando_chave");
    expect(citoProState({ flag: true, hasKey: true, hasWebhookSecret: true, tier: "FREE" })).toBe("aguardando_plano");
    expect(citoProState({ flag: true, hasKey: true, hasWebhookSecret: true, tier: "pro" })).toBe("ativo");
    expect(citoProState({ flag: true, hasKey: true, hasWebhookSecret: true, tier: "BUSINESS" })).toBe("ativo");
  });
});

describe("rate limits (exemplo da documentação: https://citoapi.com/docs/rate-limits/)", () => {
  it("reads the documented quota headers", () => {
    const h = new Headers({ "X-Cito-Tier": "FREE", "X-RateLimit-Remaining": "26", "X-RateLimit-Monthly-Limit": "500",
      "X-RateLimit-Monthly-Remaining": "412", "X-RateLimit-Monthly-Reset": "1795079520" });
    expect(parseRateHeaders(h)).toEqual({ tier: "FREE", minuteRemaining: 26, monthlyLimit: 500, monthlyRemaining: 412,
      monthlyResetAt: new Date(1795079520 * 1000).toISOString() });
    expect(parseRateHeaders(new Headers()).monthlyRemaining).toBeNull();
  });
  it("honours Retry-After, then retry_at, else 60 s", () => {
    expect(retryAfterMs(new Headers({ "Retry-After": "34" }), {}, NOW)).toBe(34_000);
    expect(retryAfterMs(new Headers(), { error: { retry_at: new Date(NOW + 90_000).toISOString() } }, NOW)).toBe(90_000);
    expect(retryAfterMs(new Headers(), null, NOW)).toBe(60_000);
  });
  it("keeps a local minute budget and fails closed on unknown quota", () => {
    expect(minuteBudget(Array.from({ length: 89 }, () => NOW - 1000), NOW)).toBe(true);
    expect(minuteBudget(Array.from({ length: 90 }, () => NOW - 1000), NOW)).toBe(false);
    expect(minuteBudget(Array.from({ length: 90 }, () => NOW - 61_000), NOW)).toBe(true);
    expect(quotaAllows(null, 20)).toBe(false);
    expect(quotaAllows(19, 20)).toBe(false);
    expect(quotaAllows(20, 20)).toBe(true);
  });
  it("links at most daily on the free plan and every 15 min with Pro", () => {
    expect(linkDue(null, NOW, false)).toBe(true);
    expect(linkDue(new Date(NOW - 2 * H).toISOString(), NOW, false)).toBe(false);
    expect(linkDue(new Date(NOW - CITO_LINK_FREE_EVERY_MS).toISOString(), NOW, false)).toBe(true);
    expect(linkDue(new Date(NOW - CITO_LINK_PRO_EVERY_MS).toISOString(), NOW, true)).toBe(true);
    expect(linkDue(new Date(NOW - 5 * 60_000).toISOString(), NOW, true)).toBe(false);
  });
});

// Exemplo da documentação (https://citoapi.com/docs/api/cs2/matches/ , "Upcoming matches"), reduzido.
const DOC_UPCOMING = [{
  entityType: "cs2_match", id: "cs2-match-2400000", eventName: "IEM Beijing 2026", startsAt: "2026-11-04T04:30:00.000Z",
  bestOf: 3, status: "upcoming", team1Id: "cs2-team-11283", team2Id: "cs2-team-7175", team1Name: "Falcons", team2Name: "HEROIC",
  odds: [{ oddsKey: "market:6631754", matchId: "cs2-match-2400000", provider: "prediction_market", market: "h2h",
    team1Odds: 1.46, team2Odds: 3.17, drawOdds: null, team1ImpliedProb: 0.6849, team2ImpliedProb: 0.3155,
    liquidityUsd: 214871.2804, bestBid: 0.68, bestAsk: 0.69, spread: 0.01, marketStatus: "open", capturedAt: "2026-11-04T03:01:49.315Z" }],
}];

describe("schedule and odds parsing", () => {
  it("parses the documented upcoming row with its embedded odds", () => {
    const [s] = parseCitoSchedule(DOC_UPCOMING);
    expect(s).toMatchObject({ id: "cs2-match-2400000", team1Name: "Falcons", team2Name: "HEROIC", bestOf: 3, at: Date.parse("2026-11-04T04:30:00.000Z") });
    expect(s!.odds).toHaveLength(1);
    expect(s!.odds[0]).toMatchObject({ provider: "prediction_market", market: "h2h", team1Odds: 1.46, bestAsk: 0.69 });
  });
  it("drops malformed rows and odds of another match", () => {
    expect(parseCitoSchedule([{ id: "bad", startsAt: "x" }, null, "x"])).toEqual([]);
    expect(parseCitoOdds([{ ...DOC_UPCOMING[0]!.odds[0], matchId: "cs2-match-1" }], "cs2-match-2400000")).toEqual([]);
    expect(parseCitoOdds([{ ...DOC_UPCOMING[0]!.odds[0], team1Odds: 0.9 }], "cs2-match-2400000")).toEqual([]);
    expect(parseCitoOdds([{ ...DOC_UPCOMING[0]!.odds[0], market: "total_maps" }], "cs2-match-2400000")).toEqual([]);
  });
  it("uses only quotes before the real start and tells books from prediction markets", () => {
    expect(oddsBeforeStart({ capturedAt: "2026-11-04T03:01:49.315Z" }, Date.parse("2026-11-04T04:30:00Z"))).toBe(true);
    expect(oddsBeforeStart({ capturedAt: "2026-11-04T04:30:00Z" }, Date.parse("2026-11-04T04:30:00Z"))).toBe(false);
    expect(isTraditionalBook("prediction_market")).toBe(false);
    expect(isTraditionalBook("pinnacle")).toBe(true);
  });
});

/**
 * Forma do placeholder REAL observado em `/cs2/matches/upcoming` (2026-11-09, 22 itens:
 * `vetoStatus: "complete"` com só "pick", `teamId` nulo e mapas fora do pool, dias antes do
 * jogo). Conteúdo sintético; só a forma é copiada.
 */
const PLACEHOLDER = {
  id: "cs2-match-9000001", status: "upcoming", bestOf: 3, team1Id: "cs2-team-1", team2Id: "cs2-team-2", vetoStatus: "complete",
  vetoOrder: [
    { map: "cache", order: 1, action: "pick", teamId: null, teamName: null, mapName: "cache", mapNumber: null, played: false },
    { map: "ancient", order: 2, action: "pick", teamId: null, teamName: null, mapName: "ancient", mapNumber: null, played: false },
    { map: "dust2", order: 3, action: "pick", teamId: null, teamName: null, mapName: "dust2", mapNumber: null, played: false },
  ],
};
/** Exemplo da documentação (`/cs2/matches/{id}/veto`), completado para os 7 passos de um BO3. */
const t1 = "cs2-team-13026", t2 = "cs2-team-13833";
const DOC_VETO = {
  entityType: "cs2_match_veto", matchId: "cs2-match-2400075", status: "completed", bestOf: 3, team1Id: t1, team2Id: t2, vetoStatus: "complete",
  vetoOrder: [
    { map: "nuke", order: 1, action: "ban", teamId: t2 }, { map: "anubis", order: 2, action: "ban", teamId: t1 },
    { map: "ancient", order: 3, action: "pick", teamId: t2 }, { map: "dust2", order: 4, action: "pick", teamId: t1 },
    { map: "mirage", order: 5, action: "ban", teamId: t2 }, { map: "inferno", order: 6, action: "ban", teamId: t1 },
    { map: "train", order: 7, action: "decider", teamId: null },
  ],
};

describe("veto guard (Engenheiro de Dados, 2026-11-09)", () => {
  it("rejects the /matches/upcoming placeholder (all picks, null teams, upcoming)", () => {
    const v = parseCitoVeto(PLACEHOLDER)!;
    expect(vetoAcceptance(v)).toEqual({ ok: false, reason: "not_announced" });
    // Even if it were live, null teams and no ban keep it out.
    expect(vetoAcceptance({ ...v, seriesStatus: "live" })).toEqual({ ok: false, reason: "team_missing" });
  });
  it("rejects the same placeholder with a repeated map", () => {
    const rep = { ...PLACEHOLDER, status: "live", vetoOrder: PLACEHOLDER.vetoOrder.map((s, i) => ({ ...s, teamId: i % 2 ? "cs2-team-1" : "cs2-team-2", map: "ancient", action: i ? "pick" : "ban" })) };
    expect(vetoAcceptance(parseCitoVeto(rep)!)).toEqual({ ok: false, reason: "repeated_map" });
  });
  it("accepts a complete veto of a finished series (decider may have no team)", () => {
    const v = parseCitoVeto(DOC_VETO)!;
    expect(v.steps).toHaveLength(7);
    expect(vetoAcceptance(v)).toEqual({ ok: true });
    expect(vetoCanonical(v)).toBe("1|ban|nuke|cs2-team-13833;2|ban|anubis|cs2-team-13026;3|pick|ancient|cs2-team-13833;4|pick|dust2|cs2-team-13026;5|ban|mirage|cs2-team-13833;6|ban|inferno|cs2-team-13026;7|decider|train|-");
  });
  it("needs a ban and a pick, a team on every ban/pick, and only the two series teams", () => {
    const onlyBans = { ...DOC_VETO, vetoOrder: DOC_VETO.vetoOrder.filter((s) => s.action !== "pick") };
    expect(vetoAcceptance(parseCitoVeto(onlyBans)!)).toEqual({ ok: false, reason: "no_ban_or_pick" });
    const noTeam = { ...DOC_VETO, vetoOrder: DOC_VETO.vetoOrder.map((s, i) => (i === 2 ? { ...s, teamId: null } : s)) };
    expect(vetoAcceptance(parseCitoVeto(noTeam)!)).toEqual({ ok: false, reason: "team_missing" });
    const foreign = { ...DOC_VETO, vetoOrder: DOC_VETO.vetoOrder.map((s, i) => (i === 0 ? { ...s, teamId: "cs2-team-1" } : s)) };
    expect(vetoAcceptance(parseCitoVeto(foreign)!)).toEqual({ ok: false, reason: "foreign_team" });
  });
  it("an upcoming veto counts only with an explicit announcement time, and pending never", () => {
    const upcoming = { ...DOC_VETO, status: "upcoming" };
    expect(vetoAcceptance(parseCitoVeto(upcoming)!)).toEqual({ ok: false, reason: "not_announced" });
    expect(vetoAcceptance(parseCitoVeto({ ...upcoming, vetoAnnouncedAt: "2026-11-04T21:50:00Z" })!)).toEqual({ ok: true });
    expect(vetoAcceptance(parseCitoVeto({ ...DOC_VETO, vetoStatus: "pending" })!)).toEqual({ ok: false, reason: "status" });
  });
  it("an unknown action makes the veto unusable", () => {
    const odd = { ...DOC_VETO, vetoOrder: [...DOC_VETO.vetoOrder.slice(0, 6), { map: "train", order: 7, action: "random", teamId: null }] };
    expect(vetoAcceptance(parseCitoVeto(odd)!)).toEqual({ ok: false, reason: "status" });
  });
  it("knowledge time is our observation, strictly before the real start", () => {
    expect(vetoKnownBeforeStart("2026-11-04T21:59:00Z", Date.parse("2026-11-04T22:00:00Z"))).toBe(true);
    expect(vetoKnownBeforeStart("2026-11-04T22:00:00Z", Date.parse("2026-11-04T22:00:00Z"))).toBe(false);
  });
});

// Exemplo da documentação (`/cs2/matches/{id}/maps`), reduzido; o objeto aninhado `player` (agregados na data da consulta) deve ser descartado.
const DOC_MAPS = [
  { entityType: "cs2_map", id: "cs2-match-2400075-map-1", matchId: "cs2-match-2400075", mapNumber: 1, mapName: "Ancient", status: "completed",
    team1Score: 13, team2Score: 5, winnerTeamId: t1, startedAt: "2026-11-03T22:10:00.000Z", endedAt: "2026-11-03T22:55:00.000Z",
    playerStats: [{ id: "x", mapId: "cs2-match-2400075-map-1", playerId: "cs2-player-23673", playerName: "1AYALA", teamId: t2, kills: 12, deaths: 15,
      assists: 5, adr: 89.5, kast: 0.6111, rating: 0.92, ratingVersion: "cito_rating_1", headshots: null, firstKills: 3, firstDeaths: 5,
      player: { rating: 1.03, careerStats: { rating: 1.03 } } }] },
  { id: "cs2-match-2400075-map-2", mapNumber: 2, mapName: "Dust2", status: "completed", resultType: "forfeit", isForfeit: true, playerStats: [] },
  { id: "cs2-match-2400075-map-3", mapNumber: 3, mapName: "TBA", status: "map_not_played", playerStats: [] },
];

describe("per-map player lines (as of the game)", () => {
  it("keeps only the line of that map and drops request-date aggregates", () => {
    const lines = parseCitoMapLines(DOC_MAPS, "cs2-match-2400075");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ citoMapId: "cs2-match-2400075-map-1", mapName: "ancient", playerId: "cs2-player-23673", teamId: t2,
      kills: 12, adr: 89.5, kast: 0.6111, rating: 0.92, mapStartedAt: "2026-11-03T22:10:00.000Z" });
    expect(JSON.stringify(lines[0])).not.toContain("careerStats");
    expect(JSON.stringify(lines[0])).not.toContain("1AYALA");
  });
  it("ignores maps of another series", () => {
    expect(parseCitoMapLines(DOC_MAPS, "cs2-match-1")).toEqual([]);
  });
  it("enforces the 24h embargo and our own fetch time", () => {
    const row = { series_started_at: "2026-11-03T22:00:00Z", fetched_at: "2026-11-04T02:00:00Z" };
    expect(citoLineUsableFrom(row)).toBe(Date.parse("2026-11-04T22:00:00Z"));
    expect(citoLinesAsOf([row], Date.parse("2026-11-04T21:59:00Z"))).toEqual([]);
    expect(citoLinesAsOf([row], Date.parse("2026-11-04T22:00:00Z"))).toEqual([row]);
    const late = { series_started_at: "2026-11-01T22:00:00Z", fetched_at: "2026-11-05T10:00:00Z" };
    expect(citoLinesAsOf([late], Date.parse("2026-11-05T09:00:00Z"))).toEqual([]);
  });
});

describe("collector planning", () => {
  const f = (o: Partial<LinkedFixture>): LinkedFixture => ({ matchId: "m", citoId: "cs2-match-1", at: NOW, status: "upcoming", team1Id: "a", team2Id: "b", ...o });
  it("polls a veto from T-2h to T+4h until one is accepted", () => {
    expect(vetoDue(f({ at: NOW + 3 * H }), NOW, false)).toBe(false);
    expect(vetoDue(f({ at: NOW + 2 * H }), NOW, false)).toBe(true);
    expect(vetoDue(f({ at: NOW - 4 * H, status: "finished" }), NOW, false)).toBe(true);
    expect(vetoDue(f({ at: NOW - 5 * H, status: "finished" }), NOW, false)).toBe(false);
    expect(vetoDue(f({ at: NOW }), NOW, true)).toBe(false);
    expect(vetoDue(f({ at: NOW, status: "cancelled" }), NOW, false)).toBe(false);
  });
  it("queues finished fixtures without lines, teams playing in 48h first, then most recent", () => {
    const list = [
      f({ citoId: "cs2-match-1", status: "finished", at: NOW - 2 * H }),
      f({ citoId: "cs2-match-2", status: "finished", at: NOW - 30 * H, team1Id: "hot" }),
      f({ citoId: "cs2-match-3", status: "finished", at: NOW - 3 * H }),
      f({ citoId: "cs2-match-4", status: "finished", at: NOW - 20 * 24 * H }),
      f({ citoId: "cs2-match-5", status: "finished", at: NOW - 30 * 60_000 }),
      f({ citoId: "cs2-match-6", status: "finished", at: NOW - 5 * H }),
      f({ citoId: "cs2-match-7", status: "upcoming", at: NOW + H }),
    ];
    const q = statsQueue(list, new Set(["cs2-match-6"]), new Set(["cs2-match-3"]), new Set(["hot"]), NOW, 4);
    expect(q.map((x) => x.citoId)).toEqual(["cs2-match-2", "cs2-match-1"]);
  });
});
