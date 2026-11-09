/**
 * Links CitoAPI CS2 series to our PandaScore fixtures (pure). Cito carries no
 * PandaScore ids, so:
 *  1. team identity: reuse `nameKeyProposals` (unique normalised name) and
 *     `coMatchProposals` (>= 2 series agreeing with our fixtures) from
 *     team-identity.ts; ambiguity never links;
 *  2. fixture: both teams resolved and exactly ONE of our fixtures between
 *     them within ±6h (rematches 1-2 days apart are common), else exactly one
 *     within ±36h. Several candidates never link.
 * Odds are not involved.
 */
import { coMatchProposals, nameKeyProposals, type LocalFixture, type LocalTeam } from "./team-identity";

export type CitoSeries = { id: string; at: number; team1Name: string; team2Name: string };
export type OurFixture = { id: string; at: number; team1Id: string; team2Id: string };
export type CitoLink = { citoId: string; matchId: string; swapped: boolean; window: "6h" | "36h" };

const H = 3600_000;

export function citoNameKey(n: string): string {
  return n.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Team name -> our team id, from unique names first, then co-matched series. */
export function resolveCitoTeams(series: readonly CitoSeries[], teams: readonly LocalTeam[],
  fixtures: readonly OurFixture[], known: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const names = [...new Set(series.flatMap((s) => [s.team1Name, s.team2Name]))];
  const out = new Map(known);
  for (const p of nameKeyProposals(names.filter((n) => !out.has(n)), teams, citoNameKey, citoNameKey)) out.set(p.alias, p.teamId);
  const local: LocalFixture[] = fixtures.map((f) => ({ at: f.at, t1: f.team1Id, t2: f.team2Id }));
  for (const p of coMatchProposals(series.map((s) => ({ at: s.at, a: s.team1Name, b: s.team2Name })), local, out)) out.set(p.alias, p.teamId);
  return out;
}

export function linkCitoSeries(series: readonly CitoSeries[], teamOf: ReadonlyMap<string, string>,
  fixtures: readonly OurFixture[]): CitoLink[] {
  const byPair = new Map<string, OurFixture[]>();
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const f of fixtures) {
    const k = key(f.team1Id, f.team2Id);
    byPair.set(k, [...(byPair.get(k) ?? []), f]);
  }
  const out: CitoLink[] = [];
  const used = new Set<string>();
  for (const s of series) {
    const a = teamOf.get(s.team1Name), b = teamOf.get(s.team2Name);
    if (!a || !b || a === b) continue;
    const cands = byPair.get(key(a, b)) ?? [];
    let window: CitoLink["window"] = "6h";
    let near = cands.filter((f) => Math.abs(f.at - s.at) <= 6 * H);
    if (near.length === 0) { window = "36h"; near = cands.filter((f) => Math.abs(f.at - s.at) <= 36 * H); }
    if (near.length !== 1) continue;
    const f = near[0]!;
    if (used.has(f.id)) continue;
    used.add(f.id);
    out.push({ citoId: s.id, matchId: f.id, swapped: f.team1Id !== a, window });
  }
  return out;
}
