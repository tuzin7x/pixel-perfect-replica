/**
 * AI V4 study — research only. Reads a JSON export of finished matches,
 * never the ledger (predictions, picks, opinions) and never writes the DB.
 * Usage: bun scripts/research/v4-study.ts <finished.json> [out.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  prepareMatches, walkV4, ensembleRows, byFormat, chronoCuts, inRange, selectOnValidation, pairedDelta,
  pickThreshold, applyThreshold, metricsV4, V4_BASELINE, V4_GRID, V4_GLICKO_GRID, type V4Params, type V4Row,
} from "../../src/lib/engine/ai-v4-lab";
import { compareChronologicalElo } from "../../src/lib/engine/elo-challenger";

const [file, outFile] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(file!, "utf8"));
const { matches, excluded } = prepareMatches(raw);
const hash = createHash("sha256").update(matches.map(m => `${m.id}:${m.sa}-${m.sb}`).join(",")).digest("hex").slice(0, 16);

// Older rows are sparse (~70 series over 2021–2026): warm-up only, never scored.
const WINDOW_FROM = Date.parse("2026-09-01T00:00:00Z");
const scoredOf = (rows: V4Row[]) => rows.filter(r => r.at >= WINDOW_FROM);
const baseRows = walkV4(matches, V4_BASELINE);
const [c60, c80] = chronoCuts(scoredOf(baseRows), [0.6, 0.8]) as [number, number];
const END = Number.MAX_SAFE_INTEGER;

const key = (p: V4Params) => `${p.family}/${p.unit}/k${p.k}/hl${p.halfLifeDays}/slot${p.slot}/t${p.temp}`;
const walks = new Map<string, V4Row[]>();
const walk = (p: V4Params) => walks.get(key(p)) ?? walks.set(key(p), walkV4(matches, p)).get(key(p))!;
const cands = (g: V4Params[]) => g.map(p => ({ key: p, rows: walk(p) }));

// 1) Selection on validation only.
const bestElo = selectOnValidation(cands(V4_GRID), c60, c80);
const bestGlicko = selectOnValidation(cands(V4_GLICKO_GRID), c60, c80);
const ens = ensembleRows(walk(bestElo.key), walk(bestGlicko.key));
const finalists: Record<string, V4Row[]> = {
  baseline: baseRows, elo: walk(bestElo.key), glicko: walk(bestGlicko.key), ensemble: ens,
};
const val = (rows: V4Row[]) => metricsV4(inRange(rows, c60, c80)).logLoss!;
const champion = (["elo", "glicko", "ensemble"] as const).reduce((a, b) => val(finalists[b]!) < val(finalists[a]!) ? b : a);

// 2) Ablation: descriptive only. The test column is NEVER used to pick or
// change a candidate; a variant that only looks better on test becomes a new
// hypothesis to be evaluated prospectively, not a recommendation.
const abl = (name: string, p: V4Params) => ({ name, params: key(p),
  validationLogLoss: +val(walk(p)).toFixed(4), testLogLoss: +metricsV4(inRange(walk(p), c80, END)).logLoss!.toFixed(4) });
const e = bestElo.key;
const ablation = [
  abl("escolhido", e),
  abl("sem mapas→série (unidade série)", { ...e, unit: "series", k: e.unit === "map" ? e.k * 2 : e.k }),
  abl("com mapas→série (unidade mapa)", { ...e, unit: "map", k: e.unit === "series" ? e.k / 2 : e.k }),
  abl("sem recência", { ...e, halfLifeDays: 0 }), abl("com recência 45d", { ...e, halfLifeDays: 45 }),
  abl("sem ordem de listagem", { ...e, slot: 0 }), abl("com ordem de listagem +30", { ...e, slot: 30 }),
  abl("sem calibração", { ...e, temp: 1 }), abl("calibração 0,85", { ...e, temp: 0.85 }),
];
// The only pre-specified candidate is the validation champion, unchanged.
const preSpecified = { model: champion, params: champion === "elo" ? key(bestElo.key) : champion === "glicko" ? key(bestGlicko.key) : `ensemble(${key(bestElo.key)} + ${key(bestGlicko.key)})`,
  chosenBy: "menor log loss na validação", testUsedForChoice: false };
const variantsPostHoc = ablation.filter(a => a.name !== "escolhido" && a.params !== key(e) && a.testLogLoss < ablation[0]!.testLogLoss && a.validationLogLoss > ablation[0]!.validationLogLoss)
  .map(a => ({ ...a, status: "nova hipótese não validada — só avaliação prospectiva; sem alegação de superioridade" }));

// 3) Single read of the locked test.
const test = Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(inRange(rows, c80, END))]));
const validation = Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(inRange(rows, c60, c80))]));
const deltaTest = Object.fromEntries((["elo", "glicko", "ensemble"] as const).map(k => [k,
  Object.fromEntries((["ALL", "BO1", "BO3", "BO5"] as const).map(f => {
    const pick = (rows: V4Row[]) => inRange(rows, c80, END).filter(r => f === "ALL" || r.format === f);
    return [f, pairedDelta(pick(baseRows), pick(finalists[k]!))];
  }))]));

// 4) Rolling origin inside train+validation: choose on block i-1, score block i.
const scored = scoredOf(baseRows);
const blocksAt = chronoCuts(inRange(scored, 0, c80), [0, 0.2, 0.4, 0.6, 0.8]).concat(c80);
const grid = [...V4_GRID, ...V4_GLICKO_GRID];
const rolling = [];
for (let i = 2; i < blocksAt.length; i++) {
  const sel = selectOnValidation(cands(grid), blocksAt[i - 2]!, blocksAt[i - 1]!);
  const b = metricsV4(inRange(baseRows, blocksAt[i - 1]!, blocksAt[i]!)), c = metricsV4(inRange(walk(sel.key), blocksAt[i - 1]!, blocksAt[i]!));
  rolling.push({ from: new Date(blocksAt[i - 1]!).toISOString(), to: new Date(blocksAt[i]!).toISOString(), selected: key(sel.key),
    n: b.n, baselineLogLoss: +b.logLoss!.toFixed(4), candidateLogLoss: +c.logLoss!.toFixed(4), baselineAcc: +b.accuracy!.toFixed(4), candidateAcc: +c.accuracy!.toFixed(4) });
}

// 5) Selective 65% policy: threshold picked on validation, test read once.
const champRows = finalists[champion]!;
const threshold = pickThreshold(inRange(champRows, c60, c80));
const selective = threshold === null ? null : Object.fromEntries((["ALL", "BO1", "BO3", "BO5"] as const).map(f =>
  [f, applyThreshold(inRange(champRows, c80, END).filter(r => f === "ALL" || r.format === f), threshold)]));

// 6) Replay of the old challenger and the "established teams only" subset.
const fixtures = raw.map((r: any) => ({ id: r.id, team1Id: r.team1_id, team2Id: r.team2_id, team1Score: r.team1_score,
  team2Score: r.team2_score, scheduledAt: r.scheduled_at, status: r.status, format: r.format }));
const legacy = compareChronologicalElo(fixtures, Date.parse("2026-11-03T10:00:00Z"));
const establishedTest = byFormat(inRange(baseRows, c80, END).filter(r => r.nA >= 5 && r.nB >= 5));

const counts = (rows: V4Row[]) => ({ ALL: rows.length, BO1: rows.filter(r => r.format === "BO1").length,
  BO3: rows.filter(r => r.format === "BO3").length, BO5: rows.filter(r => r.format === "BO5").length });
const out = {
  dataset: { input: file, rows: raw.length, included: matches.length, excluded, hash,
    first: new Date(matches[0]!.at).toISOString(), last: new Date(matches.at(-1)!.at).toISOString(),
    team1WinRate: matches.filter(m => m.sa > m.sb).length / matches.length },
  periods: { warmupUntil: new Date(WINDOW_FROM).toISOString(), trainUntil: new Date(c60).toISOString(), validationUntil: new Date(c80).toISOString(),
    counts: { train: counts(inRange(scored, 0, c60)), validation: counts(inRange(scored, c60, c80)), test: counts(inRange(scored, c80, END)) } },
  selection: { elo: key(bestElo.key), glicko: key(bestGlicko.key), champion, gridSize: grid.length,
    validationLogLoss: Object.fromEntries(Object.entries(finalists).map(([k, r]) => [k, +val(r).toFixed(4)])), preSpecified },
  testWindow: { status: "retrospectivo reutilizado", note: "Sobrepõe-se a holdouts dos estudos V2/V3; não é virgem nem lacrado intocado. Lido uma vez nesta etapa, depois da escolha na validação." },
  metricsNote: "accuracy = escore descritivo (50% exato = meio acerto, todos os jogos). wilson95 só sobre decidedCorrect/decided (palpites binários efetivos, p≠50%); coinFlips = abstenções; coverage = decided/n. Brier/logLoss/ECE sobre todos os jogos.",
  ablation, variantsPostHoc, validation, test, deltaTest, rolling, selective: { threshold, test: selective },
  legacy: { ...legacy, note: "Réplica de compareChronologicalElo (60/20/20 por índice, só equipes com ≥5 jogos, empate 50% → time 1)." },
  establishedTest,
};
const json = JSON.stringify(out, (_k, v) => typeof v === "number" ? +v.toFixed(6) : v, 1);
if (outFile) writeFileSync(outFile, json);
console.log(json);
