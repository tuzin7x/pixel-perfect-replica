/**
 * FACEIT official match -> dated observation (2026-11-10). Pure rules; the server part is
 * `faceit-observation.server.ts`. Shapes measured live through the admin probe on an ESL
 * Challenger League match (`EU ECL S52 Cup 11 - Playoffs`). Evaluation only (R30, R50 style):
 * nothing here feeds a pick, gate, stake or model.
 */
import { normalizedTeam } from "@/lib/polymarket/market-data";

export type FaceitRosterPlayer = { id: string; nickname: string };
export type FaceitObservation = {
  faceitMatchId: string; status: string;
  competitionId: string | null; competitionName: string | null; organizerId: string | null;
  bestOf: number | null; team1Name: string | null; team2Name: string | null;
  roster1: FaceitRosterPlayer[]; roster2: FaceitRosterPlayer[];
  mapsPicked: string[];
  scheduledAt: string | null; configuredAt: string | null; startedAt: string | null;
};

const ID = /^[A-Za-z0-9-]{4,100}$/;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
/** FACEIT sends epoch seconds (some fields in ms); 0 / missing = unknown. */
const time = (v: unknown): string | null => {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  const ms = v > 1e11 ? v : v * 1000;
  return ms > Date.parse("2020-01-01") && ms < Date.parse("2100-01-01") ? new Date(ms).toISOString() : null;
};
const roster = (team: unknown): FaceitRosterPlayer[] => {
  const list = obj(team)["roster"];
  if (!Array.isArray(list)) return [];
  const out: FaceitRosterPlayer[] = [];
  for (const p of list.slice(0, 10)) {
    const id = str(obj(p)["player_id"], 100), nickname = str(obj(p)["nickname"], 60);
    if (id && ID.test(id)) out.push({ id, nickname: nickname ?? "" });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
};

/** Pure: what one `/matches/{id}` answer says, or null when it is not that match / not CS2. */
export function buildFaceitObservation(match: unknown, expectedId: string): FaceitObservation | null {
  const m = obj(match);
  if (m["match_id"] !== expectedId || !ID.test(expectedId)) return null;
  if (typeof m["game"] === "string" && !/^cs(2|go)$/i.test(m["game"])) return null;
  const teams = obj(m["teams"]);
  const pick = obj(obj(m["voting"])["map"])["pick"];
  const maps = Array.isArray(pick) ? pick.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_ -]{2,40}$/.test(x)).slice(0, 7) : [];
  const bestOf = typeof m["best_of"] === "number" && m["best_of"] >= 1 && m["best_of"] <= 7 ? m["best_of"] : null;
  return {
    faceitMatchId: expectedId, status: (str(m["status"], 30) ?? "UNKNOWN").toUpperCase(),
    competitionId: str(m["competition_id"], 100), competitionName: str(m["competition_name"], 200), organizerId: str(m["organizer_id"], 100),
    bestOf, team1Name: str(obj(teams["faction1"])["name"], 120), team2Name: str(obj(teams["faction2"])["name"], 120),
    roster1: roster(teams["faction1"]), roster2: roster(teams["faction2"]), mapsPicked: maps,
    scheduledAt: time(m["scheduled_at"]), configuredAt: time(m["configured_at"]), startedAt: time(m["started_at"]),
  };
}

/** Canonical text of what was seen (hashed server-side): a new row only when it changes. */
export const observationCanonical = (o: FaceitObservation): string =>
  [o.faceitMatchId, o.status, o.mapsPicked.join(","), o.roster1.map((p) => p.id).join(","), o.roster2.map((p) => p.id).join(",")].join("|");

export type LinkFixture = { id: string; scheduledAt: string | null; team1Id: string; team2Id: string; team1Name: string; team2Name: string };
export type FaceitLink = { matchId: string; method: "names_time" | "roster_overlap" };
export const FACEIT_LINK_WINDOW_MS = 12 * 3600_000;
/** A side is identified by its players when at least this many of them are linked to one of our teams. */
export const FACEIT_MIN_ROSTER_OVERLAP = 3;

/**
 * Pure: our fixture for a FACEIT match, or null (ambiguity never links). First by the two
 * normalised team names, then by players: `teamOfPlayer` maps a FACEIT player id to our team
 * (from reviewed FACEIT identities + current rosters). Only fixtures within 12 h of `at`.
 */
export function linkFaceitObservation(o: FaceitObservation, fixtures: readonly LinkFixture[],
  teamOfPlayer: ReadonlyMap<string, string>, at: number): FaceitLink | null {
  const near = fixtures.filter((f) => f.scheduledAt && Math.abs(Date.parse(f.scheduledAt) - at) <= FACEIT_LINK_WINDOW_MS);
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");
  if (o.team1Name && o.team2Name) {
    const key = pairKey(normalizedTeam(o.team1Name), normalizedTeam(o.team2Name));
    const hit = near.filter((f) => pairKey(normalizedTeam(f.team1Name), normalizedTeam(f.team2Name)) === key);
    if (hit.length === 1) return { matchId: hit[0]!.id, method: "names_time" };
    if (hit.length > 1) return null;
  }
  const side = (players: readonly FaceitRosterPlayer[]): string | null => {
    const count = new Map<string, number>();
    for (const p of players) { const t = teamOfPlayer.get(p.id); if (t) count.set(t, (count.get(t) ?? 0) + 1); }
    const best = [...count].sort((a, b) => b[1] - a[1]);
    return best[0] && best[0][1] >= FACEIT_MIN_ROSTER_OVERLAP && (!best[1] || best[1][1] < best[0][1]) ? best[0][0] : null;
  };
  const a = side(o.roster1), b = side(o.roster2);
  if (!a || !b || a === b) return null;
  const hit = near.filter((f) => pairKey(f.team1Id, f.team2Id) === pairKey(a, b));
  return hit.length === 1 ? { matchId: hit[0]!.id, method: "roster_overlap" } : null;
}
