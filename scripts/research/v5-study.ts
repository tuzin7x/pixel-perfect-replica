/**
 * 7x Bot V5 shadow study — research only. Reads JSON exports, never the
 * ledger, never writes the DB. Odds are read from a SEPARATE file and joined
 * only after every prediction is computed (diagnostic, never a feature).
 * Usage: bun scripts/research/v5-study.ts <finished.json> [odds.json] [out.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { walkV4, byFormat, chronoCuts, inRange, metricsV4, pairedDelta, V4_BASELINE, type V4Row } from "../../src/lib/engine/ai-v4-lab";
import {
  prepareV5, walkV5, eventProgression, oddsBucketDiagnostic, v5LowConfidenceReasons, V5_DEFAULT, V5_FEATURES, V5_VERSION,
  type V5Params, type V5Row,
} from "../../src/lib/engine/v5-lab";

const [file, oddsFile, outFile] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(file!, "utf8"));
const { matches, excluded } = prepareV5(raw);
const hash = createHash("sha256").update(matches.map(m => `${m.id}:${m.sa}-${m.sb}`).join(",")).digest("hex").slice(0, 16);

// Same protocol as V4: sparse pre-Sep rows are warm-up only.
const WINDOW_FROM = Date.parse("2026-09-01T00:00:00Z");
const END = Number.MAX_SAFE_INTEGER;
const champion = walkV4(matches, V4_BASELINE); // production elo-series-v1, K=24
const scored = champion.filter(r => r.at >= WINDOW_FROM);
const [c60, c80] = chronoCuts(scored, [0.6, 0.8]) as [number, number];

// Small pre-declared grid; chosen on validation log loss only.
const GRID: V5Params[] = [14, 30].flatMap(formHalfLifeDays => [3, 10, 30].map(lambda => ({ ...V5_DEFAULT, formHalfLifeDays, lambda })));
const key = (p: V5Params) => `hl${p.formHalfLifeDays}/lambda${p.lambda}`;
const walks = GRID.map(p => ({ p, w: walkV5(matches, p) }));
const valLL = (rows: V4Row[]) => metricsV4(inRange(rows, c60, c80)).logLoss!;
const chosen = walks.reduce((a, b) => (valLL(b.w.rows) < valLL(a.w.rows) - 1e-12 ? b : a));
const eloMap = walkV5(matches, chosen.p, { fixedPrior: true }).rows; // V5 without the logistic layer

const finalists: Record<string, V4Row[]> = { champion, eloMap, v5: chosen.w.rows };
const r4 = (x: number | null | undefined) => (x == null ? null : +x.toFixed(4));
const validation = Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(inRange(rows, c60, c80))]));
const test = Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(inRange(rows, c80, END))]));
const MIN_FMT = 30;
const delta = Object.fromEntries((["ALL", "BO1", "BO3", "BO5"] as const).map(f => {
  const pick = (rows: V4Row[]) => inRange(rows, c80, END).filter(r => f === "ALL" || r.format === f);
  const d = pairedDelta(pick(champion), pick(chosen.w.rows));
  const verdict = d.n < MIN_FMT ? "inconclusivo (amostra)" : d.logLoss!.lower > 0 ? "V5 melhor (IC95 > 0)" : d.logLoss!.upper < 0 ? "V5 pior (IC95 < 0)" : "inconclusivo (IC cruza 0)";
  return [f, { ...d, verdict }];
}));

// Rolling origin over train+validation with the CHOSEN config fixed (no re-tuning per block).
const blocks = chronoCuts(inRange(scored, 0, c80), [0, 0.25, 0.5, 0.75]).concat(c80);
const rolling = blocks.slice(1).map((to, i) => {
  const from = blocks[i]!;
  const b = metricsV4(inRange(champion, from, to)), c = metricsV4(inRange(chosen.w.rows, from, to));
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), n: b.n,
    championLogLoss: r4(b.logLoss), v5LogLoss: r4(c.logLoss), championAcc: r4(b.accuracy), v5Acc: r4(c.accuracy) };
});

// Missingness in the scored window.
const v5Scored = (chosen.w.rows as V5Row[]).filter(r => r.at >= WINDOW_FROM);
const miss = (k: keyof V5Row["missing"]) => r4(v5Scored.filter(r => r.missing[k]).length / v5Scored.length);
const reasonsCount: Record<string, number> = {};
for (const r of inRange(v5Scored, c80, END) as V5Row[]) for (const x of v5LowConfidenceReasons(r)) reasonsCount[x] = (reasonsCount[x] ?? 0) + 1;

// Tournament progression (descriptive, on the champion's walk-forward residuals).
const progression = eventProgression(matches.filter(m => m.at >= WINDOW_FROM), champion);

// Odds diagnostic: joined only now, from the separate export.
let oddsDiag: unknown = { status: "sem arquivo de odds" };
if (oddsFile) {
  const odds = JSON.parse(readFileSync(oddsFile, "utf8")) as { match_id: string; picked_team_id: string; reference_odds: number }[];
  const byId = new Map(chosen.w.rows.map(r => [r.id, r]));
  const mById = new Map(matches.map(m => [m.id, m]));
  const items = odds.flatMap(o => {
    const r = byId.get(o.match_id), m = mById.get(o.match_id);
    if (!r || !m || !(o.reference_odds > 1) || r.at < c80) return [];
    const pickedA = o.picked_team_id === m.a;
    if (!pickedA && o.picked_team_id !== m.b) return [];
    return [{ odd: o.reference_odds, modelP: pickedA ? r.p : 1 - r.p, won: pickedA ? r.y === 1 : r.y === 0 }];
  });
  oddsDiag = { nWithPregameOdds: odds.length, nInTest: items.length, buckets: oddsBucketDiagnostic(items),
    note: "Diagnóstico separado. Odds nunca entram nas features; uma odd alta (ex.: 4,76) só indicaria valor se a probabilidade própria calibrada superasse 1/odd com amostra suficiente — aqui não há amostra." };
}

const last = chosen.w.refits.at(-1);
const testAll = delta.ALL as { n: number; verdict: string };
const out = {
  version: V5_VERSION,
  dataset: { input: file, rows: raw.length, included: matches.length, excluded, hash,
    first: new Date(matches[0]!.at).toISOString(), last: new Date(matches.at(-1)!.at).toISOString(),
    stage: Object.fromEntries(["playoff", "group", "unknown"].map(s => [s, matches.filter(m => m.stage === s).length])) },
  periods: { warmupUntil: new Date(WINDOW_FROM).toISOString(), trainUntil: new Date(c60).toISOString(), validationUntil: new Date(c80).toISOString(),
    testStatus: "retrospectivo reutilizado (sobrepõe holdouts V2/V3/V4); não é virgem" },
  features: V5_FEATURES, excludedFeatures: {
    mapas: "match_maps = 0 linhas", roster: "sem escalações datadas (joined_at ausente)", tier_lan: "não preenchidos", odds: "proibido por regra",
  },
  selection: { grid: GRID.map(key), chosen: key(chosen.p), by: "menor log loss na validação", validationLogLoss: Object.fromEntries(walks.map(x => [key(x.p), r4(valLL(x.w.rows))])) },
  coefficients: last ? { at: new Date(last.at).toISOString(), trainN: last.n, beta: Object.fromEntries(V5_FEATURES.map((f, i) => [f, r4(last.beta[i]!)])) } : null,
  missingness: { form: miss("form"), event: miss("event"), rest: miss("rest"), stage: miss("stage"), newTeam: miss("newTeam"), unfitted: r4(v5Scored.filter(r => !r.fitted).length / v5Scored.length) },
  validation, test, deltaVsChampion: delta, rolling, progression, oddsDiagnostic: oddsDiag, lowConfidenceReasonsInTest: reasonsCount,
  decision: { status: "shadow", promoted: false,
    reason: testAll.verdict.startsWith("V5 melhor") ? "Melhora retrospectiva, mas o teste é reutilizado: exige validação prospectiva antes de qualquer promoção." : `Sem superioridade fora da amostra (${testAll.verdict}); permanece em shadow.` },
};
const json = JSON.stringify(out, (_k, v) => (typeof v === "number" ? +v.toFixed(6) : v), 1);
if (outFile) writeFileSync(outFile, json);
console.log(json);
