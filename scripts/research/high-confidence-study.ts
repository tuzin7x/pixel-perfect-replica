/**
 * "Alta confiança" study — research only, no DB writes, no odds.
 * Usage: bun scripts/research/high-confidence-study.ts <finished.json> <teams.json> <vrs.json> [out.json]
 * Chronological protocol: decisions from 2024-08-07; first 60% = exploration
 * (unused for selection), next 20% = validation (rule chosen here), last 20% =
 * test, read once after the rule is locked.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { prepareMatches, walkV4, V4_BASELINE, wilson } from "../../src/lib/engine/ai-v4-lab";
import { prepareV6, walkV6, V6_SHADOW_PARAMS } from "../../src/lib/engine/v6-lab";
import { VrsArchive } from "../../src/lib/valve-archive";

const [fm, ft, fv, out] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(fm!, "utf8"));
const names = new Map<string, string>(JSON.parse(readFileSync(ft!, "utf8")).map((t: any) => [t.id, t.name]));
const vrs = new VrsArchive(JSON.parse(readFileSync(fv!, "utf8")).map((e: any) => ({ ...e, published_on: String(e.published_on).slice(0, 10) })));
const { matches } = prepareMatches(raw);
const { matches: m6 } = prepareV6(raw);
const elo = new Map(walkV4(matches, V4_BASELINE).map(r => [r.id, r]));
const v6 = new Map(walkV6(m6, { ...V6_SHADOW_PARAMS, availability: "embargo24h", leadMs: 0 }).map(r => [r.id, r]));
const DAY = 86400_000, EMB = DAY, FROM = Date.parse("2024-08-07T00:00:00Z");
const sorted = [...matches].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
const seen = new Map<string, { at: number; won: boolean }[]>(); const pend: typeof sorted = []; let head = 0;
type Row = { at: number; f: string; p: number; v6: number; y: boolean; nMin: number; recMin: number; rankP: number | null; rankO: number | null; form: number | null; h2h: number };
const rows: Row[] = [];
const h2hMap = new Map<string, number>(); // key a|b -> wins of a minus b (applied results)
for (const m of sorted) {
  while (head < pend.length && pend[head]!.at + EMB <= m.at) {
    const x = pend[head++]!; const aw = x.sa > x.sb;
    for (const [t, w] of [[x.a, aw], [x.b, !aw]] as const) { const l = seen.get(t) ?? []; l.push({ at: x.at, won: w }); seen.set(t, l); }
    const k = x.a < x.b ? `${x.a}|${x.b}` : `${x.b}|${x.a}`; const sgn = (x.a < x.b) === aw ? 1 : -1; h2hMap.set(k, (h2hMap.get(k) ?? 0) + sgn);
  }
  pend.push(m);
  if (m.at < FROM) continue;
  const e = elo.get(m.id)!, s6 = v6.get(m.id); if (!s6) continue;
  const side1 = e.p >= 0.5; const pp = side1 ? e.p : 1 - e.p; const pv6 = side1 ? s6.p : 1 - s6.p;
  const la = seen.get(m.a) ?? [], lb = seen.get(m.b) ?? [];
  const rec = (l: { at: number }[]) => l.filter(x => x.at > m.at - 90 * DAY).length;
  const ra = vrs.rankAt(names.get(m.a) ?? "", m.at), rb = vrs.rankAt(names.get(m.b) ?? "", m.at);
  const fresh = (r: any) => r && m.at - Date.parse(r.publishedOn + "T00:00:00Z") <= 45 * DAY ? r.position : null;
  const [rp, ro] = side1 ? [fresh(ra), fresh(rb)] : [fresh(rb), fresh(ra)];
  const last10 = (l: { won: boolean }[]) => { const x = l.slice(-10); return x.length >= 5 ? x.filter(y => y.won).length / x.length : null; };
  const fp = side1 ? last10(la) : last10(lb), fo = side1 ? last10(lb) : last10(la);
  const k = m.a < m.b ? `${m.a}|${m.b}` : `${m.b}|${m.a}`; const hv = h2hMap.get(k) ?? 0; const pickIsA = side1 ? m.a : m.b;
  rows.push({ at: m.at, f: m.format, p: pp, v6: pv6, y: (m.sa > m.sb) === side1, nMin: Math.min(la.length, lb.length), recMin: Math.min(rec(la), rec(lb)),
    rankP: rp, rankO: ro, form: fp !== null && fo !== null ? fp - fo : null, h2h: (pickIsA < (side1 ? m.b : m.a)) ? hv : -hv });
}
const n = rows.length, c60 = rows[Math.floor(n * 0.6)]!.at, c80 = rows[Math.floor(n * 0.8)]!.at;
type Rule = { t: number; s: number; rank: "any" | "noConflict" | "better"; sample: boolean; form: number | null };
const rules: Rule[] = [];
for (const t of [0.6, 0.62, 0.65, 0.68, 0.7, 0.72, 0.75]) for (const s of [0, 0.55, 0.6, 0.65]) for (const rank of ["any", "noConflict", "better"] as const)
  for (const sample of [false, true]) for (const form of [null, 0, 0.1]) rules.push({ t, s, rank, sample, form });
const pass = (r: Row, u: Rule) => r.p >= u.t && (u.s === 0 || r.v6 >= u.s) && (!u.sample || (r.nMin >= 5 && r.recMin >= 2)) &&
  (u.rank === "any" || (r.rankP !== null && r.rankO !== null && (u.rank === "better" ? r.rankP < r.rankO : r.rankP - r.rankO < 25))) &&
  (u.form === null || (r.form !== null && r.form >= u.form));
const score = (rs: Row[], u: Rule) => { const x = rs.filter(r => pass(r, u)); const c = x.filter(r => r.y).length; return { n: x.length, c, acc: x.length ? c / x.length : 0, lo: wilson(c, x.length)?.lower ?? 0 }; };
const val = rows.filter(r => r.at >= c60 && r.at < c80), test = rows.filter(r => r.at >= c80), expl = rows.filter(r => r.at < c60);
const days = (rs: Row[]) => (rs.at(-1)!.at - rs[0]!.at) / DAY;
const evals = rules.map(u => ({ u, v: score(val, u) }));
// Selection: validation Wilson lower >= 0.65 and n >= 60; maximise picks.
const ok = evals.filter(e => e.v.lo >= 0.65 && e.v.n >= 60).sort((a, b) => b.v.n - a.v.n || b.v.acc - a.v.acc);
const chosen = ok[0];
const baseline = { t: 0.7, s: 0, rank: "any", sample: false, form: null } as Rule;
const moderate = { t: 0.6, s: 0, rank: "noConflict", sample: true, form: null } as Rule;
const report = {
  rows: n, periods: { exploration: expl.length, validation: val.length, test: test.length, valDays: days(val), testDays: days(test),
    c60: new Date(c60).toISOString(), c80: new Date(c80).toISOString() },
  chosen: chosen ? { rule: chosen.u, validation: chosen.v, test: score(test, chosen.u), testPerDay: score(test, chosen.u).n / days(test) } : null,
  top10Validation: ok.slice(0, 10).map(e => ({ rule: e.u, v: e.v })),
  references: Object.fromEntries([["elo70", baseline], ["moderate60", moderate]].map(([k, u]) => [k, { val: score(val, u as Rule), test: score(test, u as Rule) }])),
};
console.log(JSON.stringify(report, null, 1));
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
// Robustness (reported, never used for selection): the locked rule on the
// earlier exploration window, per format and per quarter.
if (chosen) {
  const u = chosen.u, q = new Map<string, Row[]>();
  for (const r of expl) { const d = new Date(r.at); const k = `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`; q.set(k, [...(q.get(k) ?? []), r]); }
  console.log("ROBUST", JSON.stringify({ exploration: score(expl, u), byQuarter: [...q].map(([k, rs]) => [k, score(rs, u).n, +score(rs, u).acc.toFixed(3)]),
    testByFormat: ["BO1", "BO3", "BO5"].map(f => [f, score(test.filter(r => r.f === f), u)]) }));
}
// Production rule = locked rule + the existing sample gates and rank-conflict
// block (stricter only; added for cold-start compliance, not tuned on test).
{
  const prod: Rule = { t: 0.6, s: 0.65, rank: "any", sample: true, form: null };
  const prodNC = (r: Row) => pass(r, prod) && !(r.rankP !== null && r.rankO !== null && r.rankP - r.rankO >= 25);
  const sc = (rs: Row[]) => { const x = rs.filter(prodNC); const c = x.filter(r => r.y).length; return { n: x.length, c, acc: x.length ? c / x.length : 0, lo: wilson(c, x.length)?.lower ?? 0 }; };
  console.log("PROD", JSON.stringify({ exploration: sc(expl), validation: sc(val), test: sc(test), testPerDay: sc(test).n / days(test) }));
}
