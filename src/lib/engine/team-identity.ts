/**
 * One team identity across sources (pure). External names (Liquipedia today)
 * resolve to our team ids by:
 *  1. name_key: the normalised external name equals exactly one local team's
 *     normalised name or short name (Liquipedia, since 2026-11-10: a unique
 *     FULL-name match wins over other teams' short names, and our own name is
 *     also keyed with the external normalisation; see `NameKeyOptions`);
 *  2. co_match: the external series (date, A vs B) where A is already known
 *     lines up with our own fixture of A within ±36h; if >= 2 such series agree
 *     on the same opponent id and none disagree, B -> that id.
 * Ambiguity never links. Odds are not involved.
 */
export type LocalTeam = { id: string; name: string; short_name?: string | null };
export type ExtSeries = { at: number; a: string; b: string };
export type LocalFixture = { at: number; t1: string; t2: string };
export type AliasProposal = { alias: string; teamId: string; method: "name_key" | "co_match"; evidence: string };

export type NameKeyOptions = {
  /** A key that is the FULL name of exactly one local team links to it even when
   * other teams use the same key as their short name ("dnk": the team named DNK,
   * not the two national sides whose short name is DNK). Two full names with the
   * same key stay ambiguous; short names are consulted only when no full name matches. */
  fullNameFirst?: boolean;
  /** Our full names are ALSO keyed by this function, so both sides drop the same
   * suffix ("KUUSAMO.gg" -> "kuusamo", like Liquipedia's "kuusamo"). */
  localNameAlsoBy?: (n: string) => string;
};

/** Default (no options): one pooled key per name and short name, exactly one team. */
export function nameKeyProposals(names: readonly string[], teams: readonly LocalTeam[], extKey: (n: string) => string,
  localKey: (n: string) => string, opts: NameKeyOptions = {}): AliasProposal[] {
  const byName = new Map<string, Set<string>>(), byShort = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, id: string) => { if (k) m.set(k, (m.get(k) ?? new Set()).add(id)); };
  for (const t of teams) {
    if (t.name) { add(byName, localKey(t.name), t.id); if (opts.localNameAlsoBy) add(byName, opts.localNameAlsoBy(t.name), t.id); }
    if (t.short_name) add(opts.fullNameFirst ? byShort : byName, localKey(t.short_name), t.id);
  }
  const out: AliasProposal[] = [];
  for (const n of names) {
    const k = extKey(n);
    const full = byName.get(k);
    // A full-name match decides: one team links, several never link (short names are not consulted).
    const ids = full ?? byShort.get(k);
    if (ids && ids.size === 1) out.push({ alias: n, teamId: [...ids][0]!, method: "name_key", evidence: `nome normalizado "${k}"` });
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
