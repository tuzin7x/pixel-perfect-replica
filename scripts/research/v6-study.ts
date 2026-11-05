/**
 * 7x Bot V6 study — research only. Reads a JSON export of finished matches,
 * never the ledger, never writes the DB. No odds input exists.
 *
 * Usage: bun scripts/research/v6-study.ts <finished.json> [out.json] [scoredFromIso]
 *
 * Export (admin SQL, one JSON array):
 *   select m.id, m.scheduled_at, m.status, m.format, m.team1_id, m.team2_id,
 *          m.team1_score, m.team2_score, m.tournament_id, m.stage, t.tier
 *   from matches m left join tournaments t on t.id = m.tournament_id
 *   where m.status = 'finished' order by m.scheduled_at, m.id;
 *
 * Protocol (same as V4/V5): pre-Sep-2026 rows are warm-up only; scored rows
 * are cut 60/20/20 chronologically. The grid is chosen on validation log loss;
 * the test window is read once. V6_SHADOW_PARAMS was declared before any run
 * and is reported separately (it is what the prospective shadow records).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { walkV4, byFormat, chronoCuts, inRange, metricsV4, pairedDelta, V4_BASELINE, type V4Row } from "../../src/lib/engine/ai-v4-lab";
import { prepareV6, selectiveTable, walkV6, V6_GRID, V6_OFF, V6_SHADOW_PARAMS, V6_VERSION, type V6Params } from "../../src/lib/engine/v6-lab";

const [file, outFile] = process.argv.slice(2);
if (!file) { console.error("Uso: bun scripts/research/v6-study.ts <finished.json> [out.json]"); process.exit(1); }
const raw = JSON.parse(readFileSync(file, "utf8"));
const { matches, excluded } = prepareV6(raw);
const hash = createHash("sha256").update(matches.map(m => `${m.id}:${m.sa}-${m.sb}:${m.tier ?? "-"}`).join(",")).digest("hex").slice(0, 16);

// Optional 3rd arg: first scored date (default 2026-09-01; earlier rows are warm-up only).
const WINDOW_FROM = Date.parse(process.argv[4] ?? "2026-09-01T00:00:00Z");
const END = Number.MAX_SAFE_INTEGER;
const champion = walkV4(matches, V4_BASELINE);
const scored = champion.filter(r => r.at >= WINDOW_FROM);
if (scored.length < 100) { console.error(`Amostra pontuável pequena demais (${scored.length}).`); process.exit(1); }
const [c60, c80] = chronoCuts(scored, [0.6, 0.8]) as [number, number];

const key = (p: V6Params) => `k${p.kMap}/tier${p.tierStep}/boost${p.provisionalBoost}/${p.availability}`;
const valLL = (rows: V4Row[]) => metricsV4(inRange(rows, c60, c80)).logLoss!;
const walks = V6_GRID.map(p => ({ p, rows: walkV6(matches, p) as V4Row[] }));
const chosen = walks.reduce((a, b) => (valLL(b.rows) < valLL(a.rows) - 1e-12 ? b : a));
const shadow = walkV6(matches, V6_SHADOW_PARAMS) as V4Row[];

// Ablation from the pre-declared shadow config: switch ONE idea off at a time.
const ablation: Record<string, V6Params> = {
  "sem tier": { ...V6_SHADOW_PARAMS, tierStep: 0 },
  "sem K provisório": { ...V6_SHADOW_PARAMS, provisionalBoost: 0 },
  "embargo 24h": { ...V6_SHADOW_PARAMS, availability: "embargo24h", leadMs: 0 },
  "tudo desligado (Elo por mapa)": V6_OFF,
};
const r4 = (x: number | null | undefined) => (x == null ? null : +x.toFixed(4));
const testOf = (rows: V4Row[]) => inRange(rows, c80, END);
const verdict = (d: ReturnType<typeof pairedDelta>) =>
  d.n < 30 ? "inconclusivo (amostra)" : d.logLoss!.lower > 0 ? "V6 melhor (IC95 > 0)" : d.logLoss!.upper < 0 ? "V6 pior (IC95 < 0)" : "inconclusivo (IC cruza 0)";
const deltaBy = (rows: V4Row[]) => Object.fromEntries((["ALL", "BO1", "BO3", "BO5"] as const).map(f => {
  const pick = (x: V4Row[]) => testOf(x).filter(r => f === "ALL" || r.format === f);
  const d = pairedDelta(pick(champion), pick(rows));
  return [f, { ...d, verdict: verdict(d) }];
}));

const finalists: Record<string, V4Row[]> = { champion, v6Chosen: chosen.rows, v6Shadow: shadow };
const scoredMatches = matches.filter(m => m.at >= WINDOW_FROM);
const out = {
  version: V6_VERSION,
  dataset: { input: file, rows: Array.isArray(raw) ? raw.length : 0, included: matches.length, excluded, hash,
    first: new Date(matches[0]!.at).toISOString(), last: new Date(matches.at(-1)!.at).toISOString(),
    tierCoverage: r4(scoredMatches.filter(m => m.tier !== null).length / Math.max(1, scoredMatches.length)) },
  periods: { warmupUntil: new Date(WINDOW_FROM).toISOString(), trainUntil: new Date(c60).toISOString(), validationUntil: new Date(c80).toISOString(),
    testStatus: "retrospectivo; o teste se sobrepõe a holdouts anteriores (V2–V5), não é virgem" },
  selection: { grid: V6_GRID.length, chosen: key(chosen.p), by: "menor log loss na validação",
    shadowParams: key(V6_SHADOW_PARAMS) + " (pré-declarado)" },
  validation: Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(inRange(rows, c60, c80))])),
  test: Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(testOf(rows))])),
  deltaVsChampion: { v6Chosen: deltaBy(chosen.rows), v6Shadow: deltaBy(shadow) },
  ablationTestLogLoss: Object.fromEntries(Object.entries(ablation).map(([k, p]) => [k, r4(metricsV4(testOf(walkV6(matches, p))).logLoss)])),
  selectiveTest: { champion: selectiveTable(testOf(champion)), v6Shadow: selectiveTable(testOf(shadow)) },
  note: "Retrospectivo. Promoção só com evidência prospectiva no shadow_forecasts (IC95 da diferença de log loss acima de zero).",
};
const json = JSON.stringify(out, (_k, v) => (typeof v === "number" ? +v.toFixed(6) : v), 1);
if (outFile) writeFileSync(outFile, json);
console.log(json);
