/** V7 research only: production series Elo plus dated roster-change shrink.
 * No promotion, odds, fitted parameters or database access in this module. */
import { VrsArchive, VRS_KNOWN_EDITIONS, editionUrl, type ArchiveEntry } from "../valve-archive";
import { teamKey } from "../team-key";
import { lineupAsOf, type RosterObservation } from "./lineup-asof";
import { V4_BASELINE, V4_EMBARGO_MS, selectOnValidation, type V4Match, type V4Row } from "./ai-v4-lab";

export const V7_VERSION = "v7-roster-2026-11-05";
export type V7Params = { shrink: number };
/** Fraction of the distance from 1500 removed, declared before any study.
 * Never retune this version in place. Validation selection is research only. */
export const V7_SHADOW_PARAMS: Readonly<V7Params> = Object.freeze({ shrink: 0.5 });
export const V7_GRID: readonly V7Params[] = [0, 0.25, 0.5, 0.75, 1].map(shrink => ({ shrink }));
export const V7_PRIOR = 1500;
const DAY = 86400_000;
export type V7ArchiveEntry = Pick<ArchiveEntry, "published_on" | "position" | "team_key" | "roster">;
export type V7Evidence = {
  archive: readonly V7ArchiveEntry[];
  teams: readonly { id: string; name: string }[];
  observations: readonly RosterObservation[];
};
export type V7RosterEvent = {
  teamId: string; edition: string; previousEdition: string; at: number;
  source: "valve" | "pandascore" | "missing"; changed: number | null;
  /** Source-native roster identities, kept separate (Valve names != local UUIDs). */
  before: string[]; after: string[]; observedAt: string[]; sourceUrls: string[];
};
const five = (ids: readonly string[]) => ids.length === 5 &&
  ids.every(x => typeof x === "string" && x.trim().length > 0) &&
  new Set(ids.map(x => x.trim().toLowerCase())).size === 5;
const availableAt = (edition: string) => Date.parse(`${edition}T00:00:00Z`) + DAY;

/** One comparison per team/edition, available only after the entire edition
 * day. PandaScore is a fallback comparing snapshots AS OF those same edition
 * boundaries, never today's roster projected into the past. Observations
 * arriving between editions can first contribute at the next boundary.
 * Ambiguous team names, expanded benches, conflicts and stale snapshots fail
 * closed. A missing comparison is explicitly distinct from zero changes. */
export function v7RosterEvents(e: V7Evidence): V7RosterEvent[] {
  const valid = e.archive.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.published_on) &&
    Number.isFinite(availableAt(r.published_on)));
  // The confirmed catalog prevents a WHOLE missing import from bridging two
  // months. These calendar markers carry no roster data. Newer editions count
  // only when actually present in the export (never guessed future Mondays).
  const editions = [...new Set([...VRS_KNOWN_EDITIONS, ...valid.map(r => r.published_on)])].sort();
  const present = new Set(valid.map(r => r.published_on));
  const calendar = editions.filter(date => !present.has(date)).map(published_on =>
    ({ published_on, position: 1, team_key: "", roster: [] as string[] }));
  const counts = new Map<string, number>();
  for (const r of valid) {
    const k = `${r.published_on}|${r.team_key}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  // Preserve even unusable entries/editions: otherwise "previous edition"
  // would silently skip missing/ambiguous rosters and span extra months.
  const archive = new VrsArchive([...calendar, ...valid.map(r => ({ ...r, roster:
    counts.get(`${r.published_on}|${r.team_key}`) === 1 && five(r.roster)
      ? r.roster.map(x => x.trim().toLowerCase()) : [] }))]);
  const names = new Map<string, Set<string>>();
  for (const t of e.teams) {
    const key = teamKey(t.name), ids = names.get(key) ?? new Set<string>();
    ids.add(t.id); names.set(key, ids);
  }
  const out: V7RosterEvent[] = [];
  for (const t of [...new Map(e.teams.map(t => [t.id, t])).values()]) {
    const key = teamKey(t.name);
    const mine = e.observations.filter(o => o.teamId === t.id);
    for (let i = 1; i < editions.length; i++) {
      const edition = editions[i]!, previousEdition = editions[i - 1]!, at = availableAt(edition);
      const base = { teamId: t.id, edition, previousEdition, at };
      const uniqueName = !!key && names.get(key)?.size === 1;
      const changed = uniqueName ? archive.rosterChangesAt(t.name, at) : null;
      if (changed !== null) {
        out.push({ ...base, source: "valve", changed,
          before: archive.rankAt(t.name, availableAt(previousEdition))!.roster,
          after: archive.rankAt(t.name, at)!.roster, observedAt: [],
          sourceUrls: [editionUrl(previousEdition), editionUrl(edition)] });
        continue;
      }
      // Identity is an exact local team ID here, independent of name matching.
      const before = lineupAsOf(mine, t.id, new Date(availableAt(previousEdition)).toISOString());
      const after = lineupAsOf(mine, t.id, new Date(at).toISOString());
      if (before.status === "known_before" && after.status === "known_before" &&
        five(before.playerIds) && five(after.playerIds)) {
        out.push({ ...base, source: "pandascore", changed: before.playerIds.filter(id => !after.playerIds.includes(id)).length,
          before: before.playerIds, after: after.playerIds,
          observedAt: [before.observedAt!, after.observedAt!], sourceUrls: [before.sourceUrl!, after.sourceUrl!] });
      } else out.push({ ...base, source: "missing", changed: null, before: [], after: [], observedAt: [], sourceUrls: [] });
    }
  }
  return out.sort((a, b) => a.at - b.at || a.teamId.localeCompare(b.teamId));
}

export type V7Row = V4Row & {
  ratingA: number; ratingB: number; shrinksA: number; shrinksB: number;
  rosterA: V7RosterEvent | null; rosterB: V7RosterEvent | null;
};
type Team = { r: number; n: number; shrinks: number; roster: V7RosterEvent | null };
export type V7WalkOptions = { forecastOnly?: ReadonlySet<string>; asOf?: number };

/** Same k24 series Elo / 24h result embargo as walkV4(V4_BASELINE).
 * Roster events and embargoed results are applied in availability order;
 * ties apply results before the edition's shrink. Each event is consumed once.
 * asOf caps prospective evidence at recording time, not target kickoff. */
export function walkV7(input: readonly V4Match[], p: V7Params, events: readonly V7RosterEvent[], opts: V7WalkOptions = {}): V7Row[] {
  if (!Number.isFinite(p.shrink) || p.shrink < 0 || p.shrink > 1 ||
    (opts.asOf !== undefined && !Number.isFinite(opts.asOf))) throw new Error("Parâmetros V7 inválidos.");
  const matches = [...input].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const roster = [...events].sort((a, b) => a.at - b.at || a.teamId.localeCompare(b.teamId));
  const teams = new Map<string, Team>();
  const get = (id: string) => {
    if (!teams.has(id)) teams.set(id, { r: V7_PRIOR, n: 0, shrinks: 0, roster: null });
    return teams.get(id)!;
  };
  const expected = (a: Team, b: Team) => 1 / (1 + 10 ** (-(a.r - b.r) / 400));
  const pending: V4Match[] = [], seen = new Set<string>();
  let ri = 0, mi = 0;
  const rows: V7Row[] = [];
  for (const m of matches) {
    const cutoff = Math.min(m.at, opts.asOf ?? m.at);
    for (;;) {
      const resultAt = mi < pending.length ? pending[mi]!.at + V4_EMBARGO_MS : Infinity;
      const rosterAt = ri < roster.length ? roster[ri]!.at : Infinity;
      if (Math.min(resultAt, rosterAt) > cutoff) break;
      if (resultAt <= rosterAt) {
        const result = pending[mi++]!, a = get(result.a), b = get(result.b);
        const d = V4_BASELINE.k * ((result.sa > result.sb ? 1 : 0) - expected(a, b));
        a.r += d; b.r -= d; a.n++; b.n++;
      } else {
        const event = roster[ri++]!, key = `${event.teamId}|${event.edition}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const t = get(event.teamId); t.roster = event;
        if (event.changed !== null && event.changed >= 2) {
          t.r = V7_PRIOR + (t.r - V7_PRIOR) * (1 - p.shrink); t.shrinks++;
        }
      }
    }
    const a = get(m.a), b = get(m.b);
    rows.push({ id: m.id, at: m.at, format: m.format, p: Math.min(0.99, Math.max(0.01, expected(a, b))),
      y: m.sa > m.sb ? 1 : 0, nA: a.n, nB: b.n, ratingA: a.r, ratingB: b.r,
      shrinksA: a.shrinks, shrinksB: b.shrinks, rosterA: a.roster, rosterB: b.roster });
    if (!opts.forecastOnly?.has(m.id)) pending.push(m);
  }
  return rows;
}

/** The grid never even walks the test suffix. Ties retain the smallest shrink. */
export function selectV7Shrink(matches: readonly V4Match[], events: readonly V7RosterEvent[], from: number, to: number) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to ||
    !matches.some(m => m.at >= from && m.at < to)) throw new Error("Janela de validação V7 vazia ou inválida.");
  return selectOnValidation(V7_GRID.map(key => ({ key,
    rows: walkV7(matches.filter(m => m.at < to), key, events.filter(e => e.at < to)) })), from, to);
}
