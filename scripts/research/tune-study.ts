/**
 * Monthly parameter tuning (research only). Grid-searches Glicko (c, rd0) on
 * the VALIDATION window of the same walk-forward used in series-lab-study,
 * then reads the test window once for the best grid point vs the predeclared
 * production shadow params. A better point never changes a running version in
 * place: it becomes a NEW version string, recorded prospectively.
 * Usage: bunx tsx scripts/research/tune-study.ts <dataset.json>
 */
import { readFileSync } from "node:fs";
import { Glicko, GLICKO_PARAMS, type GlickoParams } from "../../src/lib/engine/glicko";

const ds = JSON.parse(readFileSync(process.argv[2] ?? "", "utf8"));
const need = (f: string) => (f === "BO1" ? 1 : f === "BO5" ? 3 : 2);
const dur = (f: string) => (f === "BO1" ? 2 : f === "BO5" ? 8 : 5) * 3600_000;
const ms = (ds.finished as any[]).filter((m) => m.scheduled_at && m.team1_id && m.team2_id && m.team1_id !== m.team2_id &&
  ["BO1", "BO3", "BO5"].includes(m.format) && m.team1_score != null && m.team2_score != null && Math.max(m.team1_score, m.team2_score) === need(m.format) &&
  Date.parse(m.scheduled_at) >= Date.parse("2026-01-01"))
  .map((m) => ({ at: Date.parse(m.scheduled_at), f: m.format, a: m.team1_id, b: m.team2_id, y: m.team1_score > m.team2_score ? 1 : 0, id: m.id }))
  .sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
const ll = (q: number, y: number) => { const p = Math.min(0.99, Math.max(0.01, q)); return -(y * Math.log(p) + (1 - y) * Math.log(1 - p)); };
function run(p: GlickoParams) {
  const g = new Glicko(p); const queue: typeof ms = []; const out: number[] = [];
  for (const m of ms) {
    queue.sort((x, y) => x.at + dur(x.f) - (y.at + dur(y.f)));
    while (queue.length && queue[0]!.at + dur(queue[0]!.f) <= m.at) { const q = queue.shift()!; g.update(q.a, q.b, q.y === 1, q.at); }
    out.push(ll(g.win(m.a, m.b, m.at), m.y));
    queue.push(m);
  }
  return out;
}
const n = ms.length, v0 = Math.floor(n * 0.6), t0 = Math.floor(n * 0.8);
const avg = (xs: number[]) => +(xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(4);
const grid: { p: GlickoParams; val: number; losses: number[] }[] = [];
for (const c of [4, 8, 12, 16, 24, 32]) for (const rd0 of [250, 350]) for (const rdMin of [30, 50, 80]) {
  const p = { ...GLICKO_PARAMS, c, rd0, rdMin }; const l = run(p);
  grid.push({ p, val: avg(l.slice(v0, t0)), losses: l });
}
grid.sort((a, b) => a.val - b.val);
const best = grid[0]!, base = grid.find((g) => g.p.c === GLICKO_PARAMS.c && g.p.rd0 === GLICKO_PARAMS.rd0 && g.p.rdMin === GLICKO_PARAMS.rdMin)!;
console.log(JSON.stringify({ series: n, top5: grid.slice(0, 5).map((g) => ({ ...g.p, val: g.val })), predeclared: { ...base.p, val: base.val },
  test: { best: avg(best.losses.slice(t0)), predeclared: avg(base.losses.slice(t0)) } }, null, 2));
