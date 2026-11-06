/**
 * Series-lab study (research only): walk-forward comparison of the production
 * series Elo (K24) against Glicko (uncertainty), player-level ratings (dated
 * Valve VRS rosters) and a calibrated logistic ensemble with as-of context
 * (rest, recent load, event tier, format). Every model sees a series only once
 * its result is available (BO1 2h / BO3 5h / BO5 8h after kickoff), so no
 * model gets same-day leakage. The ensemble is refitted every 250 series on
 * rows strictly before the current one. Chronological 60/20/20; feature sets
 * chosen on VALIDATION only; test read once; paired bootstrap IC95.
 * Input: dataset JSON with {finished, vrs, teamKeys}.
 * Usage: bunx tsx scripts/research/series-lab-study.ts <dataset.json>
 */
import { readFileSync } from "node:fs";
import { Glicko, GLICKO_PARAMS } from "../../src/lib/engine/glicko";
import { PlayerRating, RosterBook, PLAYER_PARAMS } from "../../src/lib/engine/player-rating";
import { fitLogistic, predictLogistic, logit, contextFeatures, CONTEXT_NAMES, type EnsembleModel } from "../../src/lib/engine/ensemble";

const file = process.argv[2];
if (!file) throw new Error("usage: series-lab-study.ts <dataset.json>");
const ds = JSON.parse(readFileSync(file, "utf8"));
type M = { id: string; at: number; f: string; a: string; b: string; y: number; tier: string | null };
const need = (f: string) => (f === "BO1" ? 1 : f === "BO5" ? 3 : 2);
const matches: M[] = (ds.finished as any[]).filter((m) => m.scheduled_at && m.team1_id && m.team2_id && m.team1_id !== m.team2_id &&
  ["BO1", "BO3", "BO5"].includes(m.format) && m.team1_score != null && m.team2_score != null &&
  Math.max(m.team1_score, m.team2_score) === need(m.format))
  .map((m) => ({ id: m.id, at: Date.parse(m.scheduled_at), f: m.format, a: m.team1_id, b: m.team2_id, y: m.team1_score > m.team2_score ? 1 : 0, tier: m.tier }))
  .filter((m) => m.at >= Date.parse("2026-01-01")).sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));
const dur = (f: string) => (f === "BO1" ? 2 : f === "BO5" ? 8 : 5) * 3600_000;
const keyOf: Record<string, string> = ds.teamKeys ?? {};
const book = new RosterBook();
for (const v of ds.vrs as any[]) if (Array.isArray(v.roster) && v.roster.length >= 5) book.add(v.team_key, Date.parse(v.published_on + "T00:00:00Z"), v.roster);
const rosterAt = (team: string, at: number) => { const k = keyOf[team]; return k ? book.at(k, at - 86400_000) : null; };

const E = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));
const elo = new Map<string, number>();
const gl = new Glicko(GLICKO_PARAMS);
const pr = new PlayerRating(PLAYER_PARAMS);
const lastPlayed = new Map<string, number[]>();
type Row = { y: number; f: string; seen: number; p: Record<string, number>; x: number[]; hasRoster: boolean };
const rows: Row[] = [];
const queue: { avail: number; m: M; ra: string[] | null; rb: string[] | null }[] = [];
const seen = new Map<string, number>();
let ens: EnsembleModel | null = null, ensBase: EnsembleModel | null = null, ensLite: EnsembleModel | null = null;
const LITE = ["elo", "glicko", ...CONTEXT_NAMES];
const lite = (x: number[]) => [x[0]!, x[1]!, ...x.slice(3)];
const FULL = ["elo", "glicko", "player", ...CONTEXT_NAMES];
const BASE = ["elo", "glicko", "player"];

function flush(until: number) {
  queue.sort((x, y) => x.avail - y.avail);
  while (queue.length && queue[0]!.avail <= until) {
    const { m, ra, rb } = queue.shift()!;
    const pa = elo.get(m.a) ?? 1500, pb = elo.get(m.b) ?? 1500, e = E(pa, pb);
    elo.set(m.a, pa + 24 * (m.y - e)); elo.set(m.b, pb - 24 * (m.y - e));
    gl.update(m.a, m.b, m.y === 1, m.at);
    pr.update(m.a, m.b, ra, rb, m.y === 1);
    seen.set(m.a, (seen.get(m.a) ?? 0) + 1); seen.set(m.b, (seen.get(m.b) ?? 0) + 1);
  }
}
for (const m of matches) {
  flush(m.at);
  const ra = rosterAt(m.a, m.at), rb = rosterAt(m.b, m.at);
  const p: Record<string, number> = {
    elo: E(elo.get(m.a) ?? 1500, elo.get(m.b) ?? 1500),
    glicko: gl.win(m.a, m.b, m.at),
    player: pr.win(m.a, m.b, ra, rb),
  };
  const hist = (t: string) => (lastPlayed.get(t) ?? []).filter((x) => x < m.at);
  const ha = hist(m.a), hb = hist(m.b);
  const ctx = contextFeatures({
    restHoursA: ha.length ? (m.at - ha[ha.length - 1]!) / 3600_000 : null, restHoursB: hb.length ? (m.at - hb[hb.length - 1]!) / 3600_000 : null,
    load48hA: ha.filter((x) => m.at - x <= 48 * 3600_000).length, load48hB: hb.filter((x) => m.at - x <= 48 * 3600_000).length,
    tier: m.tier, format: m.f,
  });
  const x = [logit(p.elo), logit(p.glicko), logit(p.player), ...ctx];
  // Refit on rows strictly before this one, every 250 rows, once enough exist.
  if (rows.length >= 1000 && rows.length % 250 === 0) {
    ens = fitLogistic(rows.map((r) => r.x), rows.map((r) => r.y), FULL);
    ensBase = fitLogistic(rows.map((r) => r.x.slice(0, 3)), rows.map((r) => r.y), BASE);
    ensLite = fitLogistic(rows.map((r) => lite(r.x)), rows.map((r) => r.y), LITE);
  }
  p.ensemble = ens ? predictLogistic(ens, x) : p.elo;
  p.ensembleBase = ensBase ? predictLogistic(ensBase, x.slice(0, 3)) : p.elo;
  p.ensembleLite = ensLite ? predictLogistic(ensLite, lite(x)) : p.elo;
  rows.push({ y: m.y, f: m.f, seen: Math.min(seen.get(m.a) ?? 0, seen.get(m.b) ?? 0), p, x, hasRoster: !!(ra && rb) });
  for (const t of [m.a, m.b]) lastPlayed.set(t, [...(lastPlayed.get(t) ?? []).slice(-10), m.at]);
  queue.push({ avail: m.at + dur(m.f), m, ra, rb });
}
const clamp = (q: number) => Math.min(0.99, Math.max(0.01, q));
const ll = (q: number, y: number) => -(y * Math.log(clamp(q)) + (1 - y) * Math.log(1 - clamp(q)));
const n = rows.length, v0 = Math.floor(n * 0.6), t0 = Math.floor(n * 0.8);
const val = rows.slice(v0, t0), test = rows.slice(t0);
const mean = (xs: Row[], k: string) => +(xs.reduce((s, r) => s + ll(r.p[k]!, r.y), 0) / xs.length).toFixed(4);
const acc = (xs: Row[], k: string) => +(xs.reduce((s, r) => s + +((r.p[k]! >= 0.5 ? 1 : 0) === r.y), 0) / xs.length).toFixed(3);
function boot(xs: Row[], k: string, base = "elo") {
  const d = xs.map((r) => ll(r.p[k]!, r.y) - ll(r.p[base]!, r.y));
  let seed = 13; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const bs: number[] = [];
  for (let b = 0; b < 2000; b++) { let s = 0; for (let i = 0; i < d.length; i++) s += d[Math.floor(rnd() * d.length)]!; bs.push(s / d.length); }
  bs.sort((a, b) => a - b);
  return { diff: +(d.reduce((s, x) => s + x, 0) / d.length).toFixed(4), ci95: [+bs[50]!.toFixed(4), +bs[1949]!.toFixed(4)] };
}
const models = ["elo", "glicko", "player", "ensembleBase", "ensemble", "ensembleLite"];
const calib = (xs: Row[], k: string) => [0.5, 0.6, 0.7, 0.8].map((lo) => {
  const b = xs.filter((r) => { const c = Math.max(r.p[k]!, 1 - r.p[k]!); return c >= lo && c < lo + 0.1; });
  return { band: `${lo * 100}-${lo * 100 + 10}%`, n: b.length, hit: b.length ? +(b.filter((r) => (r.p[k]! >= 0.5 ? 1 : 0) === r.y).length / b.length).toFixed(3) : null };
});
const valRank = models.map((k) => ({ k, ll: mean(val, k) })).sort((a, b) => a.ll - b.ll);
const chosen = valRank[0]!.k;
console.log(JSON.stringify({
  series: n, validationN: val.length, testN: test.length, withRosterTest: test.filter((r) => r.hasRoster).length,
  validation: Object.fromEntries(models.map((k) => [k, mean(val, k)])), chosenOnValidation: chosen,
  test: Object.fromEntries(models.map((k) => [k, { ll: mean(test, k), acc: acc(test, k), vsElo: k === "elo" ? null : boot(test, k) }])),
  testWithRosters: Object.fromEntries(["player", "ensemble"].map((k) => [k, boot(test.filter((r) => r.hasRoster), k)])),
  ensembleLiteWeights: ensLite ? Object.fromEntries(ensLite.names.map((nm, i) => [nm, +ensLite!.w[i]!.toFixed(3)])) : null,
  ensembleWeights: ens ? Object.fromEntries(ens.names.map((nm, i) => [nm, +ens!.w[i]!.toFixed(3)])) : null,
  calibration: { elo: calib(test, "elo"), chosen: calib(test, chosen) },
}, null, 2));

// ---- Pick-policy study: which selection rule raises the hit rate? ----
// A policy picks a side (or abstains) per series; the hit rate counts only picks.
type Policy = { name: string; pick: (r: Row) => 1 | 0 | null };
const side = (p: number, min: number) => (p >= min ? 1 : 1 - p >= min ? 0 : null);
const policies: Policy[] = [
  { name: "elo>=58 (atual)", pick: (r) => side(r.p.elo!, 0.58) },
  { name: "elo>=60", pick: (r) => side(r.p.elo!, 0.6) },
  { name: "elo>=58 + ensemble concorda>=55", pick: (r) => { const s = side(r.p.elo!, 0.58); return s != null && side(r.p.ensembleLite!, 0.55) === s ? s : null; } },
  { name: "elo>=58 + glicko concorda>=55", pick: (r) => { const s = side(r.p.elo!, 0.58); return s != null && side(r.p.glicko!, 0.55) === s ? s : null; } },
  { name: "ensemble>=60", pick: (r) => side(r.p.ensembleLite!, 0.6) },
  { name: "ensemble>=62", pick: (r) => side(r.p.ensembleLite!, 0.62) },
  { name: "ensemble>=65", pick: (r) => side(r.p.ensembleLite!, 0.65) },
  { name: "elo>=60 + ensemble>=60 mesmo lado", pick: (r) => { const s = side(r.p.elo!, 0.6); return s != null && side(r.p.ensembleLite!, 0.6) === s ? s : null; } },
];
const wilsonLo = (k: number, n: number) => { if (!n) return null; const z = 1.96, p = k / n; return +(((p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n))).toFixed(3); };
const evalPol = (xs: Row[], pol: Policy) => {
  const picks = xs.map((r) => ({ s: pol.pick(r), y: r.y })).filter((x) => x.s != null);
  const hit = picks.filter((x) => x.s === x.y).length;
  return { picks: picks.length, coverage: +(picks.length / xs.length).toFixed(3), hit: picks.length ? +(hit / picks.length).toFixed(3) : null, wilson95lo: wilsonLo(hit, picks.length) };
};
console.log(JSON.stringify({ pickPolicies: policies.map((pol) => ({ name: pol.name, validation: evalPol(val, pol), test: evalPol(test, pol) })) }, null, 2));
