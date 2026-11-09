/**
 * Display of the ML model's prospective forecast (recorded before kickoff by
 * the GitHub Actions pipeline into shadow_forecasts). Pure. The side is the one
 * the recorded probability favours; odds never enter. Separate from the bot's
 * registered pick and from its WinRate ledger (own group: "Palpite ML").
 */
export const ML_PICK_MIN = 0.6;
export const ML_STRONG_MIN = 0.7;

export type MlForecast = { version: string; p1: number; recordedAt: string };
export type MlPickView = { name: string; percent: number; strong: boolean; version: string } | { name: null; percent: number; strong: false; version: string };

/** `sampleOk` = fallbackPickSampleOk (engine/sample-gate.ts): thin samples never become a pick. */
export function mlPickView(f: MlForecast | null | undefined, team1: string, team2: string, sampleOk = true): MlPickView | null {
  if (!f || typeof f.p1 !== "number" || !Number.isFinite(f.p1) || f.p1 <= 0 || f.p1 >= 1) return null;
  const side1 = f.p1 >= 0.5, p = side1 ? f.p1 : 1 - f.p1;
  const percent = Math.round(p * 1000) / 10;
  if (p < ML_PICK_MIN || !sampleOk) return { name: null, percent, strong: false, version: f.version };
  return { name: side1 ? team1 : team2, percent, strong: p >= ML_STRONG_MIN, version: f.version };
}

export type MlLedgerRow = { team1_prob: number; team1_won: boolean };
/** Accuracy over recorded picks (>= ML_PICK_MIN) and per confidence band. */
export function mlLedgerStats(rows: readonly MlLedgerRow[]) {
  const picks = rows.filter(r => Math.max(r.team1_prob, 1 - r.team1_prob) >= ML_PICK_MIN);
  const won = picks.filter(r => (r.team1_prob >= 0.5) === r.team1_won).length;
  const band = (lo: number, hi: number) => {
    const x = picks.filter(r => { const c = Math.max(r.team1_prob, 1 - r.team1_prob); return c >= lo && c < hi; });
    const w = x.filter(r => (r.team1_prob >= 0.5) === r.team1_won).length;
    return { n: x.length, won: w, winrate: x.length ? w / x.length : null };
  };
  return { forecasts: rows.length, picks: picks.length, won, lost: picks.length - won, winrate: picks.length ? won / picks.length : null,
    bands: [{ label: "60–65%", ...band(0.6, 0.65) }, { label: "65–70%", ...band(0.65, 0.7) }, { label: "≥70%", ...band(0.7, 1.01) }] };
}

/** Cumulative real win rate of ML picks per settlement day (rows in settlement order). */
export function mlEvolution(rows: readonly (MlLedgerRow & { settled_at: string })[]) {
  const out: { day: string; picks: number; winrate: number }[] = [];
  let n = 0, w = 0;
  for (const r of [...rows].sort((a, b) => a.settled_at.localeCompare(b.settled_at))) {
    if (Math.max(r.team1_prob, 1 - r.team1_prob) < ML_PICK_MIN) continue;
    n++; if ((r.team1_prob >= 0.5) === r.team1_won) w++;
    const day = r.settled_at.slice(0, 10), last = out.at(-1);
    const pt = { day, picks: n, winrate: Math.round((w / n) * 1000) / 1000 };
    if (last && last.day === day) out[out.length - 1] = pt; else out.push(pt);
  }
  return out;
}
