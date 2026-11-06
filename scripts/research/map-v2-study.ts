/**
 * Map-model v2 study (research only). Walk-forward over Liquipedia map
 * results: every series is forecast with maps strictly before its first map,
 * then all models learn from it. Compares map-v1 (production shadow params),
 * series Elo K24 and map-v2 variants (round margin, simulated veto, data pool).
 * Variants are chosen on VALIDATION only; the test window is read once for the
 * chosen variant. Chronological 60/20/20, paired bootstrap IC95.
 * Input: pipe-separated export, one map per line, the last 8 fields being
 * epoch|team1|team2|best_of|map_index|map|score1|score2 (key = the rest).
 * Usage: bunx tsx scripts/research/map-v2-study.ts <maps.txt>
 */
import { readFileSync } from "node:fs";
import { MapModel, MAP_MODEL_PARAMS } from "../../src/lib/engine/map-model";
import { MapModelV2, MAP_MODEL_V2_PARAMS, type MapModelV2Params, type Format } from "../../src/lib/engine/map-model-v2";

const file = process.argv[2];
if (!file) throw new Error("usage: map-v2-study.ts <maps.txt>");
type Row = { key: string; at: number; a: string; b: string; bo: number; idx: number; map: string; s1: number; s2: number };
const rows: Row[] = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => {
  const f = l.split("|"), n = f.length;
  return { key: f.slice(0, n - 8).join("|"), at: Number(f[n - 8]) * 1000, a: f[n - 7]!, b: f[n - 6]!, bo: Number(f[n - 5]), idx: Number(f[n - 4]), map: f[n - 3]!, s1: Number(f[n - 2]), s2: Number(f[n - 1]) };
});
const groups = new Map<string, Row[]>();
for (const r of rows) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
const list = [...groups.values()].map((g) => g.sort((x, y) => x.idx - y.idx)).sort((x, y) => x[0]!.at - y[0]!.at);
const FALLBACK = ["Ancient", "Anubis", "Cache", "Dust II", "Inferno", "Mirage", "Nuke"];
const V1_POOL = ["Ancient", "Anubis", "Cache", "Dust II", "Inferno", "Mirage", "Nuke"];
const E = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));
const clamp = (p: number) => Math.min(0.99, Math.max(0.01, p));
const ll = (p: number, y: number) => -(y * Math.log(clamp(p)) + (1 - y) * Math.log(1 - clamp(p)));

type Variant = { name: string; params: MapModelV2Params };
const variants: Variant[] = [];
for (const mov of [0, 1]) for (const comfort of [0, 1]) for (const edge of [0, 0.5, 1])
  variants.push({ name: `mov${mov}-c${comfort}-e${edge}`, params: { ...MAP_MODEL_V2_PARAMS, mov, comfort, edge } });

type Out = { y: number; bo: number; seen: number; p: Record<string, number>; score?: { pred: string; actual: string } };
const v1 = new MapModel(MAP_MODEL_PARAMS);
const v2s = variants.map((v) => ({ v, m: new MapModelV2(v.params) }));
const elo = new Map<string, number>();
const seen = new Map<string, number>();
const out: Out[] = [];
for (const g of list) {
  const f = g[0]!;
  const winsA = g.filter((r) => r.s1 > r.s2).length, winsB = g.length - winsA;
  if (winsA === winsB) continue;
  const bo = f.bo === 1 || f.bo === 3 || f.bo === 5 ? f.bo : g.length === 1 ? 1 : g.length >= 4 ? 5 : 3;
  const fmt: Format = bo === 1 ? "BO1" : bo === 5 ? "BO5" : "BO3";
  const y = winsA > winsB ? 1 : 0;
  const p: Record<string, number> = {};
  p.v1 = v1.seriesWin(f.a, f.b, fmt, f.at, V1_POOL);
  const ra = elo.get(f.a) ?? 1500, rb = elo.get(f.b) ?? 1500;
  p.elo = E(ra, rb);
  for (const { v, m } of v2s) p[v.name] = m.seriesWin(f.a, f.b, fmt, f.at, m.activePool(f.at, FALLBACK));
  out.push({ y, bo, seen: Math.min(seen.get(f.a) ?? 0, seen.get(f.b) ?? 0), p });
  for (const r of g) {
    const game = { at: r.at, a: f.a, b: f.b, map: r.map, aWon: r.s1 > r.s2, roundsA: r.s1, roundsB: r.s2 };
    // Liquipedia rows keep team1/team2 per map; align to the series' first row.
    if (r.a !== f.a) { game.aWon = r.s2 > r.s1; game.roundsA = r.s2; game.roundsB = r.s1; }
    v1.update(game);
    for (const { m } of v2s) m.update(game);
  }
  elo.set(f.a, ra + 24 * (y - p.elo)); elo.set(f.b, rb - 24 * (y - p.elo));
  seen.set(f.a, (seen.get(f.a) ?? 0) + 1); seen.set(f.b, (seen.get(f.b) ?? 0) + 1);
}
const n = out.length, valStart = Math.floor(n * 0.6), testStart = Math.floor(n * 0.8);
const val = out.slice(valStart, testStart), test = out.slice(testStart);
const mean = (xs: Out[], k: string) => xs.reduce((s, o) => s + ll(o.p[k]!, o.y), 0) / xs.length;
const acc = (xs: Out[], k: string) => xs.reduce((s, o) => s + +((o.p[k]! >= 0.5 ? 1 : 0) === o.y), 0) / xs.length;
function boot(xs: Out[], k: string, base: string) {
  const d = xs.map((o) => ll(o.p[k]!, o.y) - ll(o.p[base]!, o.y));
  let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const bs: number[] = [];
  for (let b = 0; b < 2000; b++) { let s = 0; for (let i = 0; i < d.length; i++) s += d[Math.floor(rnd() * d.length)]!; bs.push(s / d.length); }
  bs.sort((x, y) => x - y);
  return { diff: +(d.reduce((s, x) => s + x, 0) / d.length).toFixed(4), ci95: [+bs[50]!.toFixed(4), +bs[1949]!.toFixed(4)] };
}
const ranking = variants.map((v) => ({ name: v.name, val: +mean(val, v.name).toFixed(4) })).sort((x, y) => x.val - y.val);
const best = ranking[0]!.name;
const calib = (xs: Out[], k: string) => [0.5, 0.6, 0.7, 0.8].map((lo) => {
  const b = xs.filter((o) => { const c = Math.max(o.p[k]!, 1 - o.p[k]!); return c >= lo && c < lo + 0.1; });
  const hit = b.filter((o) => (o.p[k]! >= 0.5 ? 1 : 0) === o.y).length;
  return { band: `${lo * 100}-${lo * 100 + 10}%`, n: b.length, hit: b.length ? +(hit / b.length).toFixed(3) : null };
});
console.log(JSON.stringify({
  series: n, validationN: val.length, testN: test.length,
  validationRanking: ranking.slice(0, 8), validationV1: +mean(val, "v1").toFixed(4), validationElo: +mean(val, "elo").toFixed(4),
  chosen: best,
  test: {
    ll: { chosen: +mean(test, best).toFixed(4), v1: +mean(test, "v1").toFixed(4), elo: +mean(test, "elo").toFixed(4) },
    acc: { chosen: +acc(test, best).toFixed(3), v1: +acc(test, "v1").toFixed(3), elo: +acc(test, "elo").toFixed(3) },
    vsV1: boot(test, best, "v1"), vsElo: boot(test, best, "elo"),
    bo3: { n: test.filter((o) => o.bo === 3).length, vsV1: boot(test.filter((o) => o.bo === 3), best, "v1") },
    calibrationChosen: calib(test, best),
  },
}, null, 2));
