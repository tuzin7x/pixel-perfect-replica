/**
 * One team identity across sources (pure). External names (Liquipedia today)
 * resolve to our team ids by:
 *  1. name_key: the normalised external name equals exactly one local team's
 *     normalised name or short name;
 *  2. co_match: the external series (date, A vs B) where A is already known
 *     lines up with our own fixture of A within ±36h; if >= 2 such series agree
 *     on the same opponent id and none disagree, B -> that id.
 * Ambiguity never links. Odds are not involved.
 */
export type LocalTeam = { id: string; name: string; short_name?: string | null };
export type ExtSeries = { at: number; a: string; b: string };
export type LocalFixture = { at: number; t1: string; t2: string };
export type AliasProposal = { alias: string; teamId: string; method: "name_key" | "co_match"; evidence: string };

export function nameKeyProposals(names: readonly string[], teams: readonly LocalTeam[], extKey: (n: string) => string,
  localKey: (n: string) => string): AliasProposal[] {
  const byKey = new Map<string, Set<string>>();
  for (const t of teams) for (const n of [t.name, t.short_name]) {
    if (!n) continue;
    const k = localKey(n); if (!k) continue;
    byKey.set(k, (byKey.get(k) ?? new Set()).add(t.id));
  }
  const out: AliasProposal[] = [];
  for (const n of names) {
    const ids = byKey.get(extKey(n));
    if (ids && ids.size === 1) out.push({ alias: n, teamId: [...ids][0]!, method: "name_key", evidence: `nome normalizado "${extKey(n)}"` });
  }
  return out;
}

const WINDOW = 36 * 3600_000;

export function coMatchProposals(series: readonly ExtSeries[], fixtures: readonly LocalFixture[], known: ReadonlyMap<string, string>,
  minAgree = 2): AliasProposal[] {
  const byTeam = new Map<string, LocalFixture[]>();
  for (const f of fixtures) for (const id of [f.t1, f.t2]) byTeam.set(id, [...(byTeam.get(id) ?? []), f]);
  const votes = new Map<string, Map<string, number>>();
  for (const s of series) {
    for (const [mine, other] of [[s.a, s.b], [s.b, s.a]] as const) {
      const id = known.get(mine);
      if (!id || known.has(other)) continue;
      const near = (byTeam.get(id) ?? []).filter((f) => Math.abs(f.at - s.at) <= WINDOW);
      const opp = [...new Set(near.map((f) => (f.t1 === id ? f.t2 : f.t1)))];
      if (opp.length !== 1) continue;
      const v = votes.get(other) ?? new Map<string, number>();
      v.set(opp[0]!, (v.get(opp[0]!) ?? 0) + 1); votes.set(other, v);
    }
  }
  const taken = new Set(known.values());
  const out: AliasProposal[] = [];
  for (const [alias, v] of votes) {
    if (v.size !== 1) continue;
    const [teamId, n] = [...v][0]!;
    if (n >= minAgree && !taken.has(teamId)) out.push({ alias, teamId, method: "co_match", evidence: `${n} séries casadas com partidas nossas (±36h)` });
  }
  return out;
}

/**
 * Polymarket outcome labels (2026-11-09). Seed = labels whose normalised text
 * equals exactly one of our FULL team names (the rule the market linker
 * already applies; short names never seed) plus the stored polymarket aliases;
 * only co_match proposals (>= 2 agreeing series) are new links.
 */
export function polymarketAliasProposals(series: readonly ExtSeries[], teams: readonly LocalTeam[], fixtures: readonly LocalFixture[],
  existing: ReadonlyMap<string, string>, key: (n: string) => string, minAgree = 2): AliasProposal[] {
  const known = new Map(existing);
  const labels = [...new Set(series.flatMap((s) => [s.a, s.b]))].filter((n) => !known.has(n));
  for (const p of nameKeyProposals(labels, teams.map((t) => ({ id: t.id, name: t.name })), key, key)) known.set(p.alias, p.teamId);
  return coMatchProposals(series, fixtures, known, minAgree);
}
