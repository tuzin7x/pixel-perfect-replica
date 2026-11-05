/**
 * Historical backtest of the bot's PICK POLICY (not only of the model).
 * For every finished series, in chronological order and with the same 24h
 * result embargo as production, it asks: "would the bot have recommended a
 * side before kickoff?" using only information available then:
 *  - production Elo (elo-series-v1, K=24) probability, walk-forward;
 *  - sample gates: >= 5 series per team and >= 2 in the previous 90 days;
 *  - an independent channel: both teams in the official Valve VRS edition
 *    published before the kickoff (<= 45 days old), with no strong rank
 *    contradiction (picked team >= 25 places below its opponent);
 *  - probability >= 58% for the chosen side.
 * Then it checks the official result. Odds never enter. Pure function.
 */
import { walkV4, V4_BASELINE, wilson, type V4Format, type V4Match } from "./ai-v4-lab";
import type { VrsArchive } from "../valve-archive";

export const POLICY_MIN_P = 0.58;
export const POLICY_MIN_SERIES = 5;
export const POLICY_MIN_RECENT = 2;
export const POLICY_RANK_MAX_AGE_DAYS = 45;
export const POLICY_RANK_CONFLICT = 25;
const EMBARGO = 24 * 3600_000, DAY = 86400_000;

export type PolicyMatch = V4Match & { name1: string; name2: string };
export type PolicyDecision = {
  id: string; at: number; format: V4Format; p1: number; team1Won: boolean;
  side: "team1" | "team2" | null; won: boolean | null;
  blocked: "probability" | "sample" | "recent" | "no_rank" | "rank_conflict" | null;
};

export function backtestPickPolicy(ms: readonly PolicyMatch[], vrs: VrsArchive, opts: { from?: number } = {}): PolicyDecision[] {
  const sorted = [...ms].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const p = new Map(walkV4(sorted, V4_BASELINE).map((r) => [r.id, r]));
  const seen = new Map<string, number[]>(); // applied (embargoed) result times per team
  const pending: PolicyMatch[] = [];
  let head = 0;
  const out: PolicyDecision[] = [];
  for (const m of sorted) {
    while (head < pending.length && pending[head]!.at + EMBARGO <= m.at) {
      const x = pending[head++]!;
      for (const t of [x.a, x.b]) { const l = seen.get(t) ?? []; l.push(x.at); seen.set(t, l); }
    }
    pending.push(m);
    if (opts.from && m.at < opts.from) continue;
    const row = p.get(m.id)!;
    const p1 = row.p;
    const y = m.sa > m.sb;
    const decide = (blocked: PolicyDecision["blocked"], side: PolicyDecision["side"]): PolicyDecision =>
      ({ id: m.id, at: m.at, format: m.format, p1, team1Won: y, side, won: side ? (side === "team1") === y : null, blocked });
    const side: "team1" | "team2" | null = p1 >= POLICY_MIN_P ? "team1" : 1 - p1 >= POLICY_MIN_P ? "team2" : null;
    if (!side) { out.push(decide("probability", null)); continue; }
    const la = seen.get(m.a) ?? [], lb = seen.get(m.b) ?? [];
    if (Math.min(la.length, lb.length) < POLICY_MIN_SERIES) { out.push(decide("sample", null)); continue; }
    const recent = (l: number[]) => l.filter((t) => t > m.at - 90 * DAY).length;
    if (Math.min(recent(la), recent(lb)) < POLICY_MIN_RECENT) { out.push(decide("recent", null)); continue; }
    const ra = vrs.rankAt(m.name1, m.at), rb = vrs.rankAt(m.name2, m.at);
    const fresh = (r: { publishedOn: string } | null) => !!r && m.at - Date.parse(r.publishedOn + "T00:00:00Z") <= POLICY_RANK_MAX_AGE_DAYS * DAY;
    if (!ra || !rb || !fresh(ra) || !fresh(rb)) { out.push(decide("no_rank", null)); continue; }
    const picked = side === "team1" ? ra.position : rb.position, other = side === "team1" ? rb.position : ra.position;
    if (picked - other >= POLICY_RANK_CONFLICT) { out.push(decide("rank_conflict", null)); continue; }
    out.push(decide(null, side));
  }
  return out;
}

export type PolicySummary = {
  evaluated: number; picks: number; correct: number; accuracy: number | null; wilson95: { lower: number; upper: number } | null;
  coverage: number | null; byFormat: Record<V4Format, { picks: number; correct: number; accuracy: number | null }>;
  blocked: Record<string, number>;
  /** Same games, model only (>= 58%, no evidence gates): what the gates add. */
  modelOnly: { picks: number; correct: number; accuracy: number | null };
  from: string | null; to: string | null; perWeek: number | null;
};

export function summarizePolicy(ds: readonly PolicyDecision[]): PolicySummary {
  const picks = ds.filter((d) => d.side);
  const correct = picks.filter((d) => d.won).length;
  const fmt = (f: V4Format) => { const x = picks.filter((d) => d.format === f); const c = x.filter((d) => d.won).length; return { picks: x.length, correct: c, accuracy: x.length ? c / x.length : null }; };
  const blocked: Record<string, number> = {};
  for (const d of ds) if (d.blocked) blocked[d.blocked] = (blocked[d.blocked] ?? 0) + 1;
  const strong = ds.filter((d) => Math.max(d.p1, 1 - d.p1) >= POLICY_MIN_P);
  const strongOk = strong.filter((d) => (d.p1 >= 0.5) === d.team1Won).length;
  const first = ds[0]?.at ?? null, last = ds.at(-1)?.at ?? null;
  const weeks = first !== null && last !== null ? Math.max(1, (last - first) / (7 * DAY)) : null;
  return {
    evaluated: ds.length, picks: picks.length, correct, accuracy: picks.length ? correct / picks.length : null,
    wilson95: wilson(correct, picks.length), coverage: ds.length ? picks.length / ds.length : null,
    byFormat: { BO1: fmt("BO1"), BO3: fmt("BO3"), BO5: fmt("BO5") }, blocked,
    modelOnly: { picks: strong.length, correct: strongOk, accuracy: strong.length ? strongOk / strong.length : null },
    from: first !== null ? new Date(first).toISOString() : null, to: last !== null ? new Date(last).toISOString() : null,
    perWeek: weeks ? picks.length / weeks : null,
  };
}
