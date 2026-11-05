/** Exploration on top of high-confidence-study rows: finer consensus grids,
 * mean-of-models rule and an "elite" sub-band. Selection on validation only. */
import { readFileSync } from "node:fs";
import { prepareMatches, walkV4, V4_BASELINE, wilson } from "../../src/lib/engine/ai-v4-lab";
import { prepareV6, walkV6 } from "../../src/lib/engine/v6-lab";
import { CONSENSUS_V6_PARAMS } from "../../src/lib/engine/consensus";
const [fm] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(fm!, "utf8"));
const { matches } = prepareMatches(raw); const { matches: m6 } = prepareV6(raw);
const elo = new Map(walkV4(matches, V4_BASELINE).map(r => [r.id, r]));
const v6 = new Map(walkV6(m6, CONSENSUS_V6_PARAMS).map(r => [r.id, r]));
const FROM = Date.parse("2024-08-07T00:00:00Z");
type R = { at: number; e: number; v: number; y: boolean; n: number; f: string };
const rows: R[] = [];
for (const m of [...matches].sort((a, b) => a.at - b.at)) {
  if (m.at < FROM) continue; const a = elo.get(m.id)!, b = v6.get(m.id); if (!b) continue;
  const s1 = a.p >= 0.5; rows.push({ at: m.at, e: s1 ? a.p : 1 - a.p, v: s1 ? b.p : 1 - b.p, y: (m.sa > m.sb) === s1, n: Math.min(a.nA, a.nB), f: m.format });
}
const N = rows.length, c60 = rows[Math.floor(N * .6)]!.at, c80 = rows[Math.floor(N * .8)]!.at;
const sets = { expl: rows.filter(r => r.at < c60), val: rows.filter(r => r.at >= c60 && r.at < c80), test: rows.filter(r => r.at >= c80) };
const sc = (rs: R[], f: (r: R) => boolean) => { const x = rs.filter(f); const c = x.filter(r => r.y).length; return { n: x.length, acc: +(x.length ? c / x.length : 0).toFixed(3), lo: +(wilson(c, x.length)?.lower ?? 0).toFixed(3) }; };
const cands: { k: string; f: (r: R) => boolean }[] = [];
for (const t of [.55, .57, .58, .6, .62]) for (const s of [.6, .62, .65, .68, .7]) cands.push({ k: `e${t}&v${s}&n5`, f: r => r.e >= t && r.v >= s && r.n >= 5 });
for (const m of [.6, .62, .63, .64, .65, .67, .7]) cands.push({ k: `mean${m}&n5&agree`, f: r => r.v >= .5 && (r.e + r.v) / 2 >= m && r.n >= 5 });
const res = cands.map(c => ({ k: c.k, val: sc(sets.val, c.f) }));
const ok = res.filter(r => r.val.lo >= .65 && r.val.n >= 60).sort((a, b) => b.val.n - a.val.n).slice(0, 8);
for (const o of ok) { const c = cands.find(x => x.k === o.k)!; console.log(o.k, "val", JSON.stringify(o.val), "test", JSON.stringify(sc(sets.test, c.f)), "expl", JSON.stringify(sc(sets.expl, c.f))); }
// Elite sub-band inside the current production rule (e>=.6, v>=.65, n>=5)
for (const [k, f] of [["prod", (r: R) => r.e >= .6 && r.v >= .65 && r.n >= 5], ["elite e.7v.7", (r: R) => r.e >= .7 && r.v >= .7 && r.n >= 5], ["elite min.68", (r: R) => r.e >= .68 && r.v >= .68 && r.n >= 5]] as const)
  console.log("BAND", k, JSON.stringify({ expl: sc(sets.expl, f), val: sc(sets.val, f), test: sc(sets.test, f) }));
