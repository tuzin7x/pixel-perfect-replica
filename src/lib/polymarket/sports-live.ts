/**
 * "Acompanhamento ao vivo" (CS2): the official Polymarket SPORTS STATE of one linked series
 * (series score in maps, current map, rounds of the current map when the source has them, live/ended).
 * It is not odds (the CLOB book is `ws-market.ts`) and not in-game events: no documented free and
 * authorized source gives kills, bomb plants or defuses (docs/research/live-log-fontes-2026-11-14.md).
 * Display only (R52): never a pick, a probability, a result, a settlement or a statistic input.
 *
 * CS2 contract verified on 2026-11-14 on the official Gamma API (12 series against the official
 * results in the database, one live series followed round by round):
 * - `score` = "<rounds A>-<rounds B>|<maps A>-<maps B>|Bo<N>"; "000-000" means the source has NO round
 *   data for this series (it is not 0-0); side A is `teams[0]` of the event;
 * - `period` = "<current map>/<N>" ("0/N" before the first map);
 * - `updatedAt` = when the source last changed the event; `gameId` = official sports game id, equal to
 *   the series market's `gameId` (the cross id carried by the fail-closed market link).
 * The Sports WebSocket carries the same `score`/`period`/`live`/`ended` with the same `gameId`, verified on a
 * 10-min capture (2026-11-14, owner's runner, 7 live CS2 series): `{gameId, leagueAbbreviation:"cs2",
 * homeTeam, awayTeam, status:"running", score, period, live, ended}`, no `slug`, no `last_update`, home =
 * the event's `teams[0]`, each live game re-sent about every 20 s; at the end of a map the rounds turn
 * "000-000" before the maps go up. Its messages are applied only after the event's identity and team order
 * were verified on the REST snapshot.
 * Pure, deterministic and side-effect free; nothing here is stored.
 */
import { normalizedTeam, officialGameId } from "./market-data";

export type Cs2Score = { rounds: { a: number; b: number } | null; maps: { a: number; b: number }; bestOf: 1 | 3 | 5 };
export type LiveIdentity = {
  eventId: string; slug: string; gameId: string | null;
  /** The linked series market's outcome labels for the fixture's team 1 / team 2 (Polymarket names). */
  team1Label: string; team2Label: string;
  format: "BO1" | "BO3" | "BO5" | null;
};
/** Verified on the REST snapshot: event side A = fixture team 1 ("same") or team 2 ("swapped"). */
export type Orientation = "same" | "swapped";
export type EventTeams = { a: { name: string; abbr: string | null }; b: { name: string; abbr: string | null }; orientation: Orientation };
export type LiveSnapshot = {
  source: "gamma" | "sports_ws";
  /** Provider update time (ms) when the source gives one (`versionKnown`), else our receive time. */
  version: number; versionKnown: boolean; receivedAt: number;
  live: boolean | null; ended: boolean | null;
  /** Oriented to the fixture's team 1 / team 2. Rounds null = the source has no round data. */
  rounds: { t1: number; t2: number } | null;
  maps: { t1: number; t2: number };
  bestOf: 1 | 3 | 5; map: number | null;
  /** The score text exactly as the source sent it (shown on hover, never re-interpreted). */
  raw: string;
};
export type SnapshotResult<T> = { ok: true; value: T } | { ok: false; reason: LiveReject };
export type LiveReject = "malformed" | "other_event" | "game_mismatch" | "teams_mismatch" | "format_mismatch"
  | "no_score" | "malformed_score" | "orientation_unproven";

const SCORE_RE = /^(\d{1,3})-(\d{1,3})\|(\d)-(\d)\|Bo([135])$/;
const NO_ROUNDS = "000-000";
const FUTURE_SKEW_MS = 120_000;

/** Pure: the CS2 score string, strictly. Anything else is null (never guessed). */
export function parseCs2Score(raw: unknown): Cs2Score | null {
  if (typeof raw !== "string" || raw.length > 24) return null;
  const m = SCORE_RE.exec(raw.trim());
  if (!m) return null;
  const bestOf = Number(m[5]) as 1 | 3 | 5;
  const ma = Number(m[3]), mb = Number(m[4]), need = (bestOf + 1) / 2;
  if (ma > need || mb > need || ma + mb > bestOf || (ma === need && mb === need)) return null;
  const roundsText = m[1] + "-" + m[2];
  const ra = Number(m[1]), rb = Number(m[2]);
  // "000-000" is the source's "no round data"; any other value is a real round score (0-0 included).
  const rounds = roundsText === NO_ROUNDS ? null : ra <= 99 && rb <= 99 ? { a: ra, b: rb } : undefined;
  if (rounds === undefined) return null;
  return { rounds, maps: { a: ma, b: mb }, bestOf };
}

/** Pure: "<map>/<N>" with N = best-of; "0/N" = before the first map. Null when absent or inconsistent. */
export function parseCs2Period(raw: unknown, bestOf: 1 | 3 | 5): number | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d)\/(\d)$/.exec(raw.trim());
  if (!m || Number(m[2]) !== bestOf) return null;
  const map = Number(m[1]);
  return map <= bestOf ? map : null;
}

const teamOf = (raw: unknown): { name: string; abbr: string | null } | null => {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.name !== "string" || !t.name.trim() || t.name.length > 140) return null;
  return { name: t.name.trim(), abbr: typeof t.abbreviation === "string" && t.abbreviation.length <= 40 ? t.abbreviation.trim().toLowerCase() : null };
};

/** Pure: which fixture team is the event's side A. Names must equal the linked market's labels
 * (same Polymarket naming); ambiguous or substituted teams give null (no orientation, no score). */
export function eventTeams(raw: unknown, id: Pick<LiveIdentity, "team1Label" | "team2Label">): EventTeams | null {
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const a = teamOf(raw[0]), b = teamOf(raw[1]);
  if (!a || !b) return null;
  const ka = normalizedTeam(a.name), kb = normalizedTeam(b.name), k1 = normalizedTeam(id.team1Label), k2 = normalizedTeam(id.team2Label);
  if (!ka || !kb || ka === kb || k1 === k2) return null;
  if (ka === k1 && kb === k2) return { a, b, orientation: "same" };
  if (ka === k2 && kb === k1) return { a, b, orientation: "swapped" };
  return null;
}

const orient = (s: Cs2Score, o: Orientation) => o === "same"
  ? { rounds: s.rounds ? { t1: s.rounds.a, t2: s.rounds.b } : null, maps: { t1: s.maps.a, t2: s.maps.b } }
  : { rounds: s.rounds ? { t1: s.rounds.b, t2: s.rounds.a } : null, maps: { t1: s.maps.b, t2: s.maps.a } };
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
const providerTime = (v: unknown, receivedAt: number): number | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 0 && t <= receivedAt + FUTURE_SKEW_MS ? t : null;
};

function snapshotFrom(source: LiveSnapshot["source"], ev: Record<string, unknown>, id: LiveIdentity, o: Orientation,
  receivedAt: number, versionField: unknown): SnapshotResult<LiveSnapshot> {
  if (ev.score == null) return { ok: false, reason: "no_score" };
  const s = parseCs2Score(ev.score);
  if (!s) return { ok: false, reason: "malformed_score" };
  if (id.format && id.format !== "BO" + s.bestOf) return { ok: false, reason: "format_mismatch" };
  const v = providerTime(versionField, receivedAt);
  return { ok: true, value: { source, version: v ?? receivedAt, versionKnown: v !== null, receivedAt,
    live: bool(ev.live), ended: bool(ev.ended), ...orient(s, o), bestOf: s.bestOf,
    map: parseCs2Period(ev.period, s.bestOf), raw: String(ev.score).trim() } };
}

/** Pure: one Gamma event (`GET /events/{id}`) -> the verified teams and an oriented snapshot. */
export function snapshotFromGammaEvent(json: unknown, id: LiveIdentity, receivedAt: number):
  SnapshotResult<{ teams: EventTeams; snapshot: LiveSnapshot | null; waiting: boolean; gameId?: string | null }> {
  if (!json || typeof json !== "object" || Array.isArray(json)) return { ok: false, reason: "malformed" };
  const ev = json as Record<string, unknown>;
  if (String(ev.id ?? "") !== id.eventId || (typeof ev.slug === "string" && ev.slug !== id.slug)) return { ok: false, reason: "other_event" };
  const gid = officialGameId(ev.gameId);
  if (id.gameId && gid && gid !== id.gameId) return { ok: false, reason: "game_mismatch" };
  const teams = eventTeams(ev.teams, id);
  if (!teams) return { ok: false, reason: "teams_mismatch" };
  const snap = snapshotFrom("gamma", ev, id, teams.orientation, receivedAt, ev.updatedAt);
  // Before the first published score the event is real and linked: waiting, not an error.
  // The event's own official game id (when the market link carried none) lets the Sports channel match this game.
  const gameId = gid ?? null;
  if (!snap.ok) return snap.reason === "no_score" ? { ok: true, value: { teams, snapshot: null, waiting: true, gameId } } : snap;
  return { ok: true, value: { teams, snapshot: snap.value, waiting: false, gameId } };
}

/** Pure: does a raw Sports WS frame mention this game at all (cheap pre-filter before JSON.parse). */
export function mentionsGame(raw: string, id: Pick<LiveIdentity, "gameId" | "slug">): boolean {
  return (id.gameId !== null && raw.includes(id.gameId)) || (id.slug.length > 0 && raw.includes(id.slug));
}

const sameTeam = (v: unknown, t: { name: string; abbr: string | null }) => typeof v === "string" && v.length <= 140
  && (normalizedTeam(v) === normalizedTeam(t.name) || (t.abbr !== null && v.trim().toLowerCase() === t.abbr));

/** Pure: one Sports WS message -> an oriented snapshot, only for THIS game (slug or official game id)
 * and only once the REST snapshot verified the event's teams. The channel may name a team differently from
 * the event (seen: "Hype Tech" for "ex-Zero Tenacity", "Team WorldEdit" for "WorldEdit Club"), so one side
 * recognised in the event's order is enough (home = side A); any sign of the swapped order, or no side
 * recognised, is refused (the order of its score would be unproven). Unknown fields (`status`, ...) are
 * ignored, never interpreted. */
export function snapshotFromSportsMessage(msg: unknown, id: LiveIdentity, teams: EventTeams, receivedAt: number): SnapshotResult<LiveSnapshot> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) return { ok: false, reason: "malformed" };
  const m = msg as Record<string, unknown>;
  const bySlug = typeof m.slug === "string" && m.slug === id.slug;
  const gid = officialGameId(m.gameId);
  if (!bySlug && !(gid !== undefined && gid === id.gameId)) return { ok: false, reason: "other_event" };
  if (gid !== undefined && id.gameId && gid !== id.gameId) return { ok: false, reason: "game_mismatch" };
  if (m.homeTeam !== undefined || m.awayTeam !== undefined) {
    if (sameTeam(m.homeTeam, teams.b) || sameTeam(m.awayTeam, teams.a)) return { ok: false, reason: "orientation_unproven" };
    if (!sameTeam(m.homeTeam, teams.a) && !sameTeam(m.awayTeam, teams.b)) return { ok: false, reason: "teams_mismatch" };
  }
  return snapshotFrom("sports_ws", m, id, teams.orientation, receivedAt, m.last_update);
}

export type LiveEntryKind = "start" | "round" | "gap" | "map" | "correction" | "ended";
export type LiveEntry = { id: number; at: number; kind: LiveEntryKind; map: number | null; text: string };
export type LiveState = { snapshot: LiveSnapshot | null; entries: LiveEntry[]; dropped: number; seq: number; ignored: number };
export const EMPTY_LIVE: LiveState = { snapshot: null, entries: [], dropped: 0, seq: 0, ignored: 0 };
/** Entries kept in memory for one page view (newest last); older ones are counted, not kept. */
export const LIVE_ENTRY_CAP = 60;

const pair = (x: { t1: number; t2: number }) => x.t1 + "–" + x.t2;
const sameContent = (a: LiveSnapshot, b: LiveSnapshot) => a.live === b.live && a.ended === b.ended && a.map === b.map
  && a.maps.t1 === b.maps.t1 && a.maps.t2 === b.maps.t2 && (a.rounds?.t1 ?? -1) === (b.rounds?.t1 ?? -1) && (a.rounds?.t2 ?? -1) === (b.rounds?.t2 ?? -1);

/** Pure: what changed between two consecutive accepted states. Only observed changes are written:
 * a round is "won" only when exactly one side went up by one; any bigger jump is a gap (rounds we did
 * not see are never invented), and any decrease is the source correcting itself. */
export function describeChange(prev: LiveSnapshot | null, next: LiveSnapshot, names: { t1: string; t2: string }): { kind: LiveEntryKind; text: string }[] {
  const mapLabel = (n: number | null) => (n ? "Mapa " + n : "Série");
  if (!prev) {
    const parts = [next.map ? "mapa " + next.map + " de " + next.bestOf : "série melhor de " + next.bestOf, "mapas " + pair(next.maps)];
    if (next.rounds) parts.push("rounds " + pair(next.rounds));
    return [{ kind: "start", text: "Acompanhamento iniciado: " + parts.join(", ") }];
  }
  const out: { kind: LiveEntryKind; text: string }[] = [];
  const dm1 = next.maps.t1 - prev.maps.t1, dm2 = next.maps.t2 - prev.maps.t2;
  if (dm1 < 0 || dm2 < 0) out.push({ kind: "correction", text: "Placar de mapas corrigido pela fonte: de " + pair(prev.maps) + " para " + pair(next.maps) });
  else if (dm1 + dm2 === 1) out.push({ kind: "map", text: "Mapa " + (prev.maps.t1 + prev.maps.t2 + 1) + " encerrado: " + (dm1 ? names.t1 : names.t2) + " (mapas " + pair(next.maps) + ")" });
  else if (dm1 + dm2 > 1) out.push({ kind: "gap", text: "Mapas passaram de " + pair(prev.maps) + " para " + pair(next.maps) + " (atualizações intermediárias não recebidas)" });
  const sameMap = dm1 === 0 && dm2 === 0 && prev.map === next.map;
  if (sameMap && prev.rounds && next.rounds) {
    const d1 = next.rounds.t1 - prev.rounds.t1, d2 = next.rounds.t2 - prev.rounds.t2;
    if (d1 < 0 || d2 < 0) out.push({ kind: "correction", text: mapLabel(next.map) + ": rounds corrigidos pela fonte, de " + pair(prev.rounds) + " para " + pair(next.rounds) });
    else if (d1 + d2 === 1) out.push({ kind: "round", text: mapLabel(next.map) + " · round " + (next.rounds.t1 + next.rounds.t2) + ": " + (d1 ? names.t1 : names.t2) + " (" + pair(next.rounds) + ")" });
    else if (d1 + d2 > 1) out.push({ kind: "gap", text: mapLabel(next.map) + ": rounds passaram de " + pair(prev.rounds) + " para " + pair(next.rounds) + " (atualizações intermediárias não recebidas)" });
  }
  if (next.ended === true && prev.ended !== true) {
    const decided = next.maps.t1 !== next.maps.t2;
    out.push({ kind: "ended", text: decided ? "Encerrada na fonte: " + (next.maps.t1 > next.maps.t2 ? names.t1 : names.t2) + " (mapas " + pair(next.maps) + ")"
      : "Encerrada na fonte sem placar decidido (mapas " + pair(next.maps) + "; pode ser cancelamento)" });
  }
  return out;
}

/** Pure reducer: newest provider version wins (a replayed, cached or out-of-order snapshot is ignored),
 * equal content only confirms, entries are capped. */
export function reduceLive(state: LiveState, next: LiveSnapshot, names: { t1: string; t2: string }, cap = LIVE_ENTRY_CAP): LiveState {
  const prev = state.snapshot;
  if (prev && next.version < prev.version) return { ...state, ignored: state.ignored + 1 };
  if (prev && sameContent(prev, next)) return next.version > prev.version || next.receivedAt > prev.receivedAt ? { ...state, snapshot: { ...next, version: Math.max(prev.version, next.version) } } : state;
  if (prev && next.version === prev.version) return { ...state, ignored: state.ignored + 1 }; // same version, other content: keep the first
  let seq = state.seq;
  const add = describeChange(prev, next, names).map((c) => ({ id: ++seq, at: next.receivedAt, kind: c.kind, map: next.map, text: c.text }));
  const all = [...state.entries, ...add];
  const drop = Math.max(0, all.length - cap);
  return { snapshot: next, entries: drop ? all.slice(drop) : all, dropped: state.dropped + drop, seq, ignored: state.ignored };
}

export type LiveTransport = { restReadAt: number | null; restFailing: boolean; wsMessageAt: number | null; wsOpen: boolean };
/** How the panel labels its data: real time only after a matching Sports WS message in the last minute;
 * otherwise the periodic REST read (the source caches each read up to ~5 min); "stale" when reads fail. */
export function liveFreshness(t: LiveTransport, now: number, pollMs: number): "realtime" | "periodic" | "stale" | "none" {
  if (t.wsOpen && t.wsMessageAt !== null && now - t.wsMessageAt <= 60_000) return "realtime";
  if (t.restReadAt === null) return t.restFailing ? "stale" : "none";
  return now - t.restReadAt <= 3 * pollMs && !t.restFailing ? "periodic" : "stale";
}
