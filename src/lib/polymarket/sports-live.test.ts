/**
 * Live sports state of a linked CS2 series (R52). Fixtures follow the contract verified on the
 * official Gamma API on 2026-11-14 (FURIA x Team Falcons, event 1379578, gameId 1762448, observed
 * "3-4|1-0|Bo3" -> "6-4" -> "7-4" -> "7-5" on map 2/3, and 11 finished series matching the official
 * results; ALKA x Low Cortisol "000-000|0-0|Bo3" ended = cancelled in our data). Never seeded anywhere.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyMarketFrame, parseMarketFrames } from "./ws-market";
import {
  EMPTY_LIVE, eventTeams, liveFreshness, mentionsGame, parseCs2Period, parseCs2Score, reduceLive,
  snapshotFromGammaEvent, snapshotFromSportsMessage, type LiveIdentity, type LiveSnapshot, type LiveState,
} from "./sports-live";

const T = Date.parse("2026-11-14T13:09:00Z");
const id: LiveIdentity = { eventId: "1379578", slug: "cs2-furia-fal2-2026-11-14", gameId: "1762448",
  team1Label: "FURIA", team2Label: "Team Falcons", format: "BO3" };
const names = { t1: "FURIA", t2: "Team Falcons" };
const teams = [{ id: 177265, name: "FURIA", abbreviation: "furia", ordering: "home" }, { id: 172674, name: "Team Falcons", abbreviation: "fal2" }];
const event = (o: Record<string, unknown> = {}) => ({ id: "1379578", slug: "cs2-furia-fal2-2026-11-14", gameId: 1762448, teams,
  score: "3-4|1-0|Bo3", period: "2/3", live: true, ended: false, elapsed: null, updatedAt: "2026-11-14T12:59:07.284169Z", ...o });
const snap = (json: unknown, at = T, ident = id): LiveSnapshot => {
  const r = snapshotFromGammaEvent(json, ident, at);
  if (!r.ok || !r.value.snapshot) throw new Error("no snapshot: " + JSON.stringify(r));
  return r.value.snapshot;
};
const apply = (...xs: LiveSnapshot[]) => xs.reduce<LiveState>((s, x) => reduceLive(s, x, names), EMPTY_LIVE);

describe("CS2 score and period (verified grammar only)", () => {
  it("reads rounds, maps and best-of; 000-000 is 'no round data', not 0-0", () => {
    expect(parseCs2Score("3-4|1-0|Bo3")).toEqual({ rounds: { a: 3, b: 4 }, maps: { a: 1, b: 0 }, bestOf: 3 });
    expect(parseCs2Score("000-000|0-2|Bo3")).toEqual({ rounds: null, maps: { a: 0, b: 2 }, bestOf: 3 });
    expect(parseCs2Score("0-0|1-0|Bo3")!.rounds).toEqual({ a: 0, b: 0 });
    expect(parseCs2Score("16-14|1-1|Bo3")!.rounds).toEqual({ a: 16, b: 14 }); // overtime
    expect(parseCs2Score("000-000|1-0|Bo1")).toEqual({ rounds: null, maps: { a: 1, b: 0 }, bestOf: 1 });
  });
  it("anything outside the grammar is never interpreted (other sports, impossible series, junk)", () => {
    for (const bad of ["2-1", "14-7", "7-11|1-1|Bo4", "7-11|2-2|Bo3", "7-11|3-0|Bo3", "7-11|2-0|Bo1", "a-b|0-0|Bo3",
      "100-3|0-0|Bo3", "3-4|1-0|Bo3|x", "3-4 |1-0|Bo3", "", null, 42, {}, "1".repeat(40)])
      expect(parseCs2Score(bad), String(bad)).toBeNull();
  });
  it("period is <map>/<N> with N equal to the series format", () => {
    expect(parseCs2Period("2/3", 3)).toBe(2);
    expect(parseCs2Period("0/3", 3)).toBe(0);
    for (const bad of ["2/5", "4/3", "1H", "Q1", "FT", "", null]) expect(parseCs2Period(bad, 3)).toBeNull();
  });
});

describe("identity of the linked event", () => {
  it("orients by the event's teams against the linked market's labels; swapped, substituted or ambiguous", () => {
    expect(eventTeams(teams, id)!.orientation).toBe("same");
    expect(eventTeams(teams, { team1Label: "Team Falcons", team2Label: "FURIA" })!.orientation).toBe("swapped");
    expect(eventTeams([teams[0], { name: "Team Liquid" }], id)).toBeNull();                 // replaced opponent
    expect(eventTeams([{ name: "FURIA" }, { name: "furia" }], id)).toBeNull();                // ambiguous
    expect(eventTeams([teams[0]], id)).toBeNull();
    expect(eventTeams(undefined, id)).toBeNull();
  });
  it("the snapshot belongs to the fixture's slots, also when the fixture lists the teams the other way", () => {
    const s = snap(event());
    expect(s).toMatchObject({ source: "gamma", rounds: { t1: 3, t2: 4 }, maps: { t1: 1, t2: 0 }, map: 2, bestOf: 3, live: true, ended: false,
      version: Date.parse("2026-11-14T12:59:07.284169Z"), versionKnown: true });
    const swapped = snap(event(), T, { ...id, team1Label: "Team Falcons", team2Label: "FURIA" });
    expect(swapped).toMatchObject({ rounds: { t1: 4, t2: 3 }, maps: { t1: 0, t2: 1 } });
  });
  it("returns the event's own official game id, so the Sports channel can match a link that carried none", () => {
    const r = snapshotFromGammaEvent(event(), { ...id, gameId: null }, T);
    expect(r.ok && r.value.gameId).toBe("1762448");
  });
  it("refuses another event, another official game id, other teams or another format; waits before the first score", () => {
    expect(snapshotFromGammaEvent(event({ id: "999" }), id, T)).toEqual({ ok: false, reason: "other_event" });
    expect(snapshotFromGammaEvent(event({ slug: "cs2-other-2026-11-14" }), id, T)).toEqual({ ok: false, reason: "other_event" });
    expect(snapshotFromGammaEvent(event({ gameId: 236654 }), id, T)).toEqual({ ok: false, reason: "game_mismatch" }); // a map's id
    expect(snapshotFromGammaEvent(event({ teams: [teams[0], { name: "Team Liquid" }] }), id, T)).toEqual({ ok: false, reason: "teams_mismatch" });
    expect(snapshotFromGammaEvent(event(), { ...id, format: "BO1" }, T)).toEqual({ ok: false, reason: "format_mismatch" });
    expect(snapshotFromGammaEvent(event({ score: "2-1", period: "2H" }), id, T)).toEqual({ ok: false, reason: "malformed_score" });
    expect(snapshotFromGammaEvent(event({ score: null, period: null, live: false }), id, T))
      .toMatchObject({ ok: true, value: { snapshot: null, waiting: true } });
    expect(snapshotFromGammaEvent("<html>", id, T)).toEqual({ ok: false, reason: "malformed" });
  });
  it("a provider time in the future is not trusted as the version", () => {
    const s = snap(event({ updatedAt: "2026-11-14T15:00:00Z" }));
    expect(s).toMatchObject({ version: T, versionKnown: false });
  });
});

describe("Sports WebSocket messages (documented shape + the real capture of 2026-11-14)", () => {
  const verified = (() => { const r = snapshotFromGammaEvent(event(), id, T); if (!r.ok) throw new Error(); return r.value.teams; })();
  it("documented shape: by slug, versioned by last_update; the soccer-style elapsed clock is never used", () => {
    const r = snapshotFromSportsMessage({ slug: id.slug, live: true, ended: false, score: "8-5|1-0|Bo3", period: "2/3",
      elapsed: "00:05", last_update: "2026-11-14T13:10:00Z" }, id, verified, T + 60_000);
    expect(r).toMatchObject({ ok: true, value: { source: "sports_ws", rounds: { t1: 8, t2: 5 }, version: Date.parse("2026-11-14T13:10:00Z") } });
  });
  it("real shape: by official game id, home = the event's first team, status ignored, received time as version", () => {
    const r = snapshotFromSportsMessage({ gameId: 1762448, leagueAbbreviation: "cs2", homeTeam: "FURIA", awayTeam: "Team Falcons",
      status: "running", score: "8-5|1-0|Bo3", period: "2/3", live: true, ended: false }, id, verified, T);
    expect(r).toMatchObject({ ok: true, value: { rounds: { t1: 8, t2: 5 }, versionKnown: false, version: T } });
  });
  it("a team named differently by the channel is accepted when the other side is the event's in the same order", () => {
    // Real: event 1383040 teams ["Phantom", "ex-Zero Tenacity"]; the channel calls the away team "Hype Tech".
    const pha: LiveIdentity = { eventId: "1383040", slug: "cs2-pha-zerote-2026-11-15", gameId: "1796496", team1Label: "Phantom", team2Label: "ex-Zero Tenacity", format: "BO3" };
    const t = eventTeams([{ name: "Phantom", abbreviation: "pha" }, { name: "ex-Zero Tenacity", abbreviation: "zerote" }], pha)!;
    const msg = { gameId: 1796496, leagueAbbreviation: "cs2", homeTeam: "Phantom", awayTeam: "Hype Tech", status: "running", score: "000-000|0-1|Bo3", period: "2/3", live: true, ended: false };
    expect(snapshotFromSportsMessage(msg, pha, t, T)).toMatchObject({ ok: true, value: { rounds: null, maps: { t1: 0, t2: 1 }, map: 2 } });
  });
  it("other games (Valorant/Dota share the grammar), any sign of a swapped order, no side recognised and unknown types are refused", () => {
    expect(snapshotFromSportsMessage({ gameId: 1805916, leagueAbbreviation: "val", homeTeam: "LGD Gaming", awayTeam: "XJG", status: "running",
      score: "000-000|0-1|Bo3", period: "2/3", live: true, ended: false }, id, verified, T)).toEqual({ ok: false, reason: "other_event" });
    expect(snapshotFromSportsMessage({ gameId: 555, score: "1-0", period: "1H" }, id, verified, T)).toEqual({ ok: false, reason: "other_event" });
    expect(snapshotFromSportsMessage({ gameId: 1762448, homeTeam: "Team Falcons", awayTeam: "FURIA", score: "5-8|0-1|Bo3" }, id, verified, T))
      .toEqual({ ok: false, reason: "orientation_unproven" });
    expect(snapshotFromSportsMessage({ gameId: 1762448, homeTeam: "Team Liquid", awayTeam: "FURIA", score: "5-8|0-1|Bo3" }, id, verified, T))
      .toEqual({ ok: false, reason: "orientation_unproven" });
    expect(snapshotFromSportsMessage({ gameId: 1762448, homeTeam: "Team Liquid", awayTeam: "Team Spirit", score: "8-5|1-0|Bo3" }, id, verified, T))
      .toEqual({ ok: false, reason: "teams_mismatch" });
    expect(snapshotFromSportsMessage({ gameId: 1762448, homeTeam: "FURIA", awayTeam: "Falcons Academy", score: "8-5|1-0|Bo3" }, id, verified, T).ok).toBe(true);
    expect(snapshotFromSportsMessage({ gameId: 1762448, type: "kill", killer: "KSCERATO", victim: "m0NESY" }, id, verified, T))
      .toEqual({ ok: false, reason: "no_score" });
    expect(snapshotFromSportsMessage([1, 2], id, verified, T)).toEqual({ ok: false, reason: "malformed" });
  });
  it("the real end of a map: rounds turn 000-000 before the maps go up; nothing is invented in between", () => {
    const ax: LiveIdentity = { eventId: "1382370", slug: "cs2-axorfy-tdp-2026-11-14", gameId: "1786741", team1Label: "Axorfy Gaming", team2Label: "Turma do Pagode", format: "BO3" };
    const t = eventTeams([{ name: "Axorfy Gaming", abbreviation: "axorfy" }, { name: "Turma do Pagode", abbreviation: "tdp" }], ax)!;
    const frame = (score: string, period: string) => ({ gameId: 1786741, leagueAbbreviation: "cs2", homeTeam: "Axorfy Gaming", awayTeam: "Turma do Pagode",
      status: "running", score, period, live: true, ended: false });
    const seq: [string, string, string][] = [["11-4|0-0|Bo3", "1/3", "2026-11-14T13:36:39.270Z"], ["11-4|0-0|Bo3", "1/3", "2026-11-14T13:36:58.900Z"],
      ["12-4|0-0|Bo3", "1/3", "2026-11-14T13:37:19.064Z"], ["000-000|0-0|Bo3", "1/3", "2026-11-14T13:39:41.505Z"], ["000-000|1-0|Bo3", "2/3", "2026-11-14T13:42:23.903Z"]];
    let s = EMPTY_LIVE;
    for (const [score, period, at] of seq) {
      const r = snapshotFromSportsMessage(frame(score, period), ax, t, Date.parse(at));
      if (r.ok) s = reduceLive(s, r.value, { t1: "Axorfy Gaming", t2: "Turma do Pagode" });
    }
    expect(s.entries.map((e) => e.text)).toEqual([
      "Acompanhamento iniciado: mapa 1 de 3, mapas 0–0, rounds 11–4",
      "Mapa 1 · round 16: Axorfy Gaming (12–4)",
      "Mapa 1 encerrado: Axorfy Gaming (mapas 1–0)",
    ]);
    expect(s.snapshot).toMatchObject({ rounds: null, maps: { t1: 1, t2: 0 }, map: 2 });
  });
  it("the pre-filter is cheap on a broadcast of other sports", () => {
    const other = JSON.stringify({ gameId: 90123806, leagueAbbreviation: "cde", homeTeam: "FC Balagne", awayTeam: "Montpellier HSC", status: "InProgress", score: "0-1", elapsed: "37", period: "1H", live: true, ended: false });
    expect(mentionsGame(other, id)).toBe(false);
    expect(mentionsGame('{"gameId":1762448}', id)).toBe(true);
    const t0 = performance.now();
    for (let i = 0; i < 20_000; i++) mentionsGame(other, id);
    expect(performance.now() - t0).toBeLessThan(250);
  });
});

describe("reducer: order, gaps, corrections, maps and the cap", () => {
  const at = (score: string, updatedAt: string, o: Record<string, unknown> = {}) => snap(event({ score, updatedAt, ...o }));
  it("a single +1 is a round; a jump is a gap (rounds never invented); a cached older read is ignored", () => {
    const s = apply(at("3-4|1-0|Bo3", "2026-11-14T12:59:07Z"), at("6-4|1-0|Bo3", "2026-11-14T13:03:30Z"),
      at("5-4|1-0|Bo3", "2026-11-14T13:02:00Z"), at("7-4|1-0|Bo3", "2026-11-14T13:05:53Z"), at("7-5|1-0|Bo3", "2026-11-14T13:08:56Z"));
    expect(s.entries.map((e) => e.kind)).toEqual(["start", "gap", "round", "round"]);
    expect(s.entries[1]!.text).toBe("Mapa 2: rounds passaram de 3–4 para 6–4 (atualizações intermediárias não recebidas)");
    expect(s.entries[2]!.text).toBe("Mapa 2 · round 11: FURIA (7–4)");
    expect(s.entries[3]!.text).toBe("Mapa 2 · round 12: Team Falcons (7–5)");
    expect(s.ignored).toBe(1);
    expect(s.snapshot!.rounds).toEqual({ t1: 7, t2: 5 });
  });
  it("duplicates and replays add nothing; a newer lower score is the source's correction", () => {
    const a = at("7-4|1-0|Bo3", "2026-11-14T13:05:53Z");
    let s = apply(a, a, { ...a, receivedAt: a.receivedAt + 30_000 });
    expect(s.entries).toHaveLength(1);
    s = reduceLive(s, at("6-4|1-0|Bo3", "2026-11-14T13:06:30Z"), names);
    expect(s.entries.at(-1)).toMatchObject({ kind: "correction", text: "Mapa 2: rounds corrigidos pela fonte, de 7–4 para 6–4" });
  });
  it("a map ends once (rounds reset, sides of the series never swap at the half or on a new map)", () => {
    const s = apply(at("12-12|0-0|Bo3", "2026-11-14T11:40:00Z", { period: "1/3" }), at("13-12|0-0|Bo3", "2026-11-14T11:42:00Z", { period: "1/3" }),
      at("0-0|1-0|Bo3", "2026-11-14T11:44:00Z", { period: "2/3" }), at("1-0|1-0|Bo3", "2026-11-14T12:01:00Z", { period: "2/3" }));
    expect(s.entries.map((e) => e.text)).toEqual([
      "Acompanhamento iniciado: mapa 1 de 3, mapas 0–0, rounds 12–12",
      "Mapa 1 · round 25: FURIA (13–12)",
      "Mapa 1 encerrado: FURIA (mapas 1–0)",
      "Mapa 2 · round 1: FURIA (1–0)",
    ]);
  });
  it("the end of the series is shown, and an end without a decided score is never a result", () => {
    const won = apply(at("000-000|1-0|Bo3", "2026-11-14T12:00:00Z"), at("000-000|2-0|Bo3", "2026-11-14T13:00:00Z", { ended: true, live: false }));
    expect(won.entries.map((e) => e.text)).toEqual(["Acompanhamento iniciado: mapa 2 de 3, mapas 1–0",
      "Mapa 2 encerrado: FURIA (mapas 2–0)", "Encerrada na fonte: FURIA (mapas 2–0)"]);
    const cancelled = apply(at("000-000|0-0|Bo3", "2026-11-13T19:00:00Z", { period: "0/3", live: false }),
      at("000-000|0-0|Bo3", "2026-11-13T20:00:00Z", { period: "0/3", live: false, ended: true }));
    expect(cancelled.entries.at(-1)!.text).toBe("Encerrada na fonte sem placar decidido (mapas 0–0; pode ser cancelamento)");
  });
  it("keeps at most the cap and counts what it dropped", () => {
    let s = EMPTY_LIVE;
    for (let r = 0; r < 30; r++) s = reduceLive(s, at(r + "-0|0-0|Bo3", new Date(Date.parse("2026-11-14T10:00:00Z") + r * 60_000).toISOString(), { period: "1/3" }), names, 10);
    expect(s.entries).toHaveLength(10);
    expect(s.dropped).toBe(20);
    expect(s.entries.at(-1)!.text).toBe("Mapa 1 · round 29: FURIA (29–0)");
  });
});

describe("freshness label", () => {
  it("real time only after a matching message in the last minute on an open socket", () => {
    expect(liveFreshness({ restReadAt: T, restFailing: false, wsMessageAt: T - 10_000, wsOpen: true }, T, 45_000)).toBe("realtime");
    expect(liveFreshness({ restReadAt: T, restFailing: false, wsMessageAt: T - 10_000, wsOpen: false }, T, 45_000)).toBe("periodic");
    expect(liveFreshness({ restReadAt: T - 200_000, restFailing: false, wsMessageAt: null, wsOpen: true }, T, 45_000)).toBe("stale");
    expect(liveFreshness({ restReadAt: T, restFailing: true, wsMessageAt: null, wsOpen: false }, T, 45_000)).toBe("stale");
    expect(liveFreshness({ restReadAt: null, restFailing: false, wsMessageAt: null, wsOpen: false }, T, 45_000)).toBe("none");
  });
});

describe("isolation (display only)", () => {
  it("sports state never changes a CLOB book (no event_type, no token), even with the book's own tokens allowed", () => {
    const token = "6".repeat(77);
    const book = { asset_id: token, timestamp: String(T), min_order_size: "5", asks: [{ price: "0.6", size: "100" }], bids: [{ price: "0.58", size: "100" }] };
    const books = new Map([[token, book]]);
    for (const raw of [JSON.stringify({ gameId: 1762448, score: "7-5|1-0|Bo3", period: "2/3", live: true }), JSON.stringify(event()),
      JSON.stringify({ gameId: 1762448, asset_id: token, score: "7-5|1-0|Bo3" })])
      for (const f of parseMarketFrames(raw)) expect(applyMarketFrame(books, f, new Set([token]), T)).toEqual([]);
    expect(books.get(token)).toBe(book);
  });
  it("the live modules import nothing that chooses, records or settles a pick", () => {
    for (const f of ["src/lib/polymarket/sports-live.ts", "src/lib/polymarket/sports-live-socket.ts", "src/lib/polymarket/use-sports-live.ts", "src/components/match-live-status.tsx"]) {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]!);
      // engine/live-win-prob is the display-only "Placar × preço" math (owner 2026-11-24): pure, no pick, no record.
      for (const i of imports.filter((x) => x !== "@/lib/engine/live-win-prob")) expect(i, f + " imports " + i).not.toMatch(/engine\/|settle|pregame|opinion|ledger|supabase|\.server|functions|query-persist|react-query/);
    }
    const math = readFileSync(join(process.cwd(), "src/lib/engine/live-win-prob.ts"), "utf8");
    expect([...math.matchAll(/from\s+"([^"]+)"/g)]).toEqual([]); // imports nothing at all
    for (const f of [] as string[]) {
    }
  });
});
