/**
 * Map-model study (research only): walk-forward comparison of the map-level
 * model (engine/map-model.ts, predeclared MAP_MODEL_PARAMS) against a series
 * Elo baseline (K=24) on the SAME Liquipedia series, chronologically.
 * Input: compact export (see docs/research/map-model.md). Each series is
 * forecast with information strictly before its first map, then both models
 * learn from it. Metrics on the last 40% (validation 20% + test 20%, read once).
 * Usage: bunx tsx scripts/research/map-model-study.ts <export.json>
 */
import { readFileSync } from "node:fs";
import { MapModel, MAP_MODEL_PARAMS } from "../../src/lib/engine/map-model";

const file = process.argv[2];
if (!file) throw new Error("usage: map-model-study.ts <export.json>");
const raw = JSON.parse(readFileSync(file, "utf8")).rows[0];
const mapName = new Map<number, string>(String(raw.maps).split(",").map((x: string) => { const i = x.lastIndexOf(":"); return [Number(x.slice(i + 1)), x.slice(0, i)]; }));
type Row = { s: number; at: number; a: number; b: number; bo: number; idx: number; map: string; w: number };
const rows: Row[] = String(raw.rows).split(";").map((l: string) => { const [s, m, a, b, bo, idx, mp, w] = l.split(",").map(Number); return { s: s!, at: m! * 60_000, a: a!, b: b!, bo: bo!, idx: idx!, map: mapName.get(mp!)!, w: w! }; });
const series = new Map<number, Row[]>();
for (const r of rows) series.set(r.s, [...(series.get(r.s) ?? []), r]);
const list = [...series.values()].map((g) => g.sort((x, y) => x.idx - y.idx)).sort((x, y) => x[0]!.at - y[0]!.at);

const POOL = ["Ancient", "Anubis", "Dust II", "Inferno", "Mirage", "Nuke", "Cache", "Overpass", "Train", "Vertigo"];
const model = new MapModel(MAP_MODEL_PARAMS);
const elo = new Map<string, number>();
const E = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));
type Out = { pMap: number; pElo: number; y: number; bo: number; seen: number };
const out: Out[] = [];
const seenCount = new Map<string, number>();
for (const g of list) {
  const f = g[0]!; const A = "t" + f.a, B = "t" + f.b;
  const winsA = g.filter((r) => r.w === 1).length, winsB = g.length - winsA;
  if (winsA === winsB) continue;
  const bo = f.bo === 1 || f.bo === 3 || f.bo === 5 ? f.bo : g.length >= 3 ? 3 : g.length === 1 ? 1 : 3;
  const fmt = bo === 1 ? "BO1" : bo === 5 ? "BO5" : "BO3";
  const recentPool = POOL.filter((m) => m !== "Train" && m !== "Vertigo" && m !== "Overpass" || false);
  const pMap = model.seriesWin(A, B, fmt, f.at, recentPool);
  const ra = elo.get(A) ?? 1500, rb = elo.get(B) ?? 1500;
  const pElo = E(ra, rb);
  const y = winsA > winsB ? 1 : 0;
  out.push({ pMap, pElo, y, bo, seen: Math.min(seenCount.get(A) ?? 0, seenCount.get(B) ?? 0) });
  for (const r of g) model.update({ at: r.at, a: A, b: B, map: r.map, aWon: r.w === 1 });
  elo.set(A, ra + 24 * (y - pElo)); elo.set(B, rb - 24 * (y - pElo));
  seenCount.set(A, (seenCount.get(A) ?? 0) + 1); seenCount.set(B, (seenCount.get(B) ?? 0) + 1);
}
const ll = (p: number, y: number) => -(y * Math.log(Math.min(0.99, Math.max(0.01, p))) + (1 - y) * Math.log(1 - Math.min(0.99, Math.max(0.01, p))));
const report = (name: string, xs: Out[]) => {
  if (!xs.length) return { name, n: 0 };
  const m = (f: (o: Out) => number) => xs.reduce((s, o) => s + f(o), 0) / xs.length;
  // Paired bootstrap of the log-loss difference (map - elo).
  const diffs = xs.map((o) => ll(o.pMap, o.y) - ll(o.pElo, o.y));
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const boots: number[] = [];
  for (let b = 0; b < 2000; b++) { let s = 0; for (let i = 0; i < diffs.length; i++) s += diffs[Math.floor(rnd() * diffs.length)]!; boots.push(s / diffs.length); }
  boots.sort((a, b) => a - b);
  return { name, n: xs.length, llMap: +m((o) => ll(o.pMap, o.y)).toFixed(4), llElo: +m((o) => ll(o.pElo, o.y)).toFixed(4),
    accMap: +m((o) => +((o.pMap >= 0.5 ? 1 : 0) === o.y)).toFixed(3), accElo: +m((o) => +((o.pElo >= 0.5 ? 1 : 0) === o.y)).toFixed(3),
    diff: +m((o) => ll(o.pMap, o.y) - ll(o.pElo, o.y)).toFixed(4), ci95: [+boots[50]!.toFixed(4), +boots[1949]!.toFixed(4)] };
};
const n = out.length, valStart = Math.floor(n * 0.6), testStart = Math.floor(n * 0.8);
const result = {
  series: n, params: MAP_MODEL_PARAMS,
  validation: report("validation", out.slice(valStart, testStart)),
  test: report("test", out.slice(testStart)),
  testExperienced: report("test, both teams >= 5 prior series", out.slice(testStart).filter((o) => o.seen >= 5)),
  testBO3: report("test BO3", out.slice(testStart).filter((o) => o.bo === 3)),
};
console.log(JSON.stringify(result, null, 2));
