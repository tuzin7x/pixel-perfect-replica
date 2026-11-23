/**
 * Performance & Validation (7x NEXT seção 13): does the monitor work? Pure. For every finished match with a
 * recorded check, take the highest recorded index and the side its money pointed to (focus), and compare with
 * the official winner. Grouped by the highest verdict, with Wilson 95% intervals. A focus side winning more
 * often is NOT proof of anything (favourites attract money); the price-adjusted test is the paper entries.
 */
export interface SnapRow { match_id: string; as_of: string; score: number; verdict: string; focus: string | null }
export interface MatchResult { id: string; winnerSide: "A" | "B" | null }
export interface Band { band: string; matches: number; withFocus: number; focusWon: number; rate: number | null; ci95: [number, number] | null }

export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null;
  const p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

const BAND = (v: string) => (v === "alta" || v === "extremamente_alta" ? "alta ou mais" : v === "moderada" ? "moderada" : "baixa");

export function validateMonitor(snaps: SnapRow[], results: MatchResult[]): Band[] {
  const res = new Map(results.map((r) => [r.id, r.winnerSide]));
  const best = new Map<string, SnapRow>();
  for (const s of snaps) {
    const cur = best.get(s.match_id);
    if (!cur || s.score > cur.score) best.set(s.match_id, s);
  }
  const bands = new Map<string, Band>();
  for (const name of ["baixa", "moderada", "alta ou mais"]) bands.set(name, { band: name, matches: 0, withFocus: 0, focusWon: 0, rate: null, ci95: null });
  for (const [id, s] of best) {
    if (!res.has(id)) continue;
    const winner = res.get(id) ?? null;
    if (!winner) continue;
    const b = bands.get(BAND(s.verdict))!;
    b.matches++;
    if (s.focus === "A" || s.focus === "B") { b.withFocus++; if (s.focus === winner) b.focusWon++; }
  }
  return [...bands.values()].map((b) => ({ ...b, rate: b.withFocus ? b.focusWon / b.withFocus : null, ci95: wilson(b.focusWon, b.withFocus) }));
}
