/** V7 research only: local exports, no API/DB writes or model promotion.
 * bun scripts/research/v7-study.ts <dataset.json> [out.json] [scoredFromIso]
 * Dataset object: { matches: V4Raw[], archive: V7ArchiveEntry[],
 *   teams: {id,name}[], observations: RosterObservation[] }
 * Export observations from pandascore_roster_observations, renaming team_id,
 * observed_at, player_ids, source_url to teamId,observedAt,playerIds,sourceUrl.
 * Archive = valve_ranking_entries (published_on,position,team_key,roster).
 * Archive editions reconstruct official publication +24h, not import time;
 * Panda snapshots exist only from their actual immutable observed_at onward.
 * 60/20/20 chronological; warm-up before scoredFrom; validation ONLY chooses
 * shrink. Lock the winner before walking/evaluating the test suffix once.
 * The predeclared prospective shrink is reported separately, never retuned.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { prepareMatches, walkV4, V4_BASELINE, chronoCuts, inRange, byFormat, pairedDelta, type V4Raw, type V4Row } from "../../src/lib/engine/ai-v4-lab";
import { v7RosterEvents, selectV7Shrink, walkV7, V7_VERSION, V7_GRID, V7_SHADOW_PARAMS, type V7Evidence, type V7Row } from "../../src/lib/engine/v7-lab";

const [file, outFile, fromIso = "2026-09-01T00:00:00Z"] = process.argv.slice(2);
if (!file) throw new Error("Uso: bun scripts/research/v7-study.ts <dataset.json> [out.json] [scoredFromIso]");
const raw = JSON.parse(readFileSync(file, "utf8")) as V7Evidence & { matches: V4Raw[] };
for (const key of ["matches", "archive", "teams", "observations"] as const)
  if (!Array.isArray(raw[key])) throw new Error(`Dataset V7 sem array ${key}.`);
const from = Date.parse(fromIso);
if (!Number.isFinite(from)) throw new Error("Data inicial inválida.");
const { matches, excluded } = prepareMatches(raw.matches);
const events = v7RosterEvents(raw);
const scored = matches.filter(m => m.at >= from);
if (scored.length < 100) throw new Error(`Amostra pontuável pequena demais (${scored.length}).`);
// Cuts depend only on fixture times, never outcomes or roster coverage.
const [c60, c80] = chronoCuts(scored.map(m => ({ ...m, p: 0.5, y: 0 as const, nA: 0, nB: 0 })), [0.6, 0.8]) as [number, number];
if (c60 <= from || c80 <= c60 || !scored.some(m => m.at >= c80)) throw new Error("Cortes cronológicos sem três janelas distintas.");
const chosen = selectV7Shrink(matches, events, c60, c80);
// No test-dependent candidate/ablation selection after this point.
const champion = walkV4(matches, V4_BASELINE);
const cache = new Map<number, V7Row[]>();
for (const p of [chosen.key, V7_SHADOW_PARAMS]) if (!cache.has(p.shrink)) cache.set(p.shrink, walkV7(matches, p, events));
const finalists = { champion, v7Chosen: cache.get(chosen.key.shrink)!, v7Shadow: cache.get(V7_SHADOW_PARAMS.shrink)! };
const testOf = (rows: readonly V4Row[]) => inRange(rows, c80, Infinity);
const test = Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, testOf(rows)]));
const coverage = (rows: readonly V7Row[]) => ({ fixtures: rows.length,
  bothRosterComparisons: rows.filter(r => r.rosterA?.changed != null && r.rosterB?.changed != null).length,
  anyShrinkApplied: rows.filter(r => r.shrinksA > 0 || r.shrinksB > 0).length });
const deltaBy = (rows: V4Row[]) => Object.fromEntries((["ALL", "BO1", "BO3", "BO5"] as const).map(f => {
  const pick = (x: V4Row[]) => x.filter(r => f === "ALL" || r.format === f);
  const d = pairedDelta(pick(test.champion!), pick(rows));
  return [f, { ...d, verdict: d.n < 30 ? "inconclusivo (amostra)" : d.logLoss!.lower > 0 ? "V7 melhor (IC95 > 0)" :
    d.logLoss!.upper < 0 ? "V7 pior (IC95 < 0)" : "inconclusivo (IC cruza 0)" }];
}));
const out = {
  version: V7_VERSION, mode: "research_shadow_only",
  dataset: { input: file, hash: createHash("sha256").update(JSON.stringify({ matches, evidence: raw })).digest("hex"),
    included: matches.length, excluded, editions: new Set(raw.archive.map(r => r.published_on)).size,
    observations: raw.observations.length, events: events.length,
    first: new Date(matches[0]!.at).toISOString(), last: new Date(matches.at(-1)!.at).toISOString() },
  periods: { scoredFrom: fromIso, trainUntil: new Date(c60).toISOString(), validationUntil: new Date(c80).toISOString(),
    counts: { train: scored.filter(m => m.at < c60).length, validation: scored.filter(m => m.at >= c60 && m.at < c80).length, test: test.champion!.length },
    testStatus: "retrospectivo; pode se sobrepor a holdouts anteriores, não comprova promoção" },
  selection: { grid: V7_GRID, chosen: chosen.key, validationLogLoss: chosen.logLoss,
    by: "menor log loss na validação; empate prefere menor shrink", shadowParams: V7_SHADOW_PARAMS },
  validation: Object.fromEntries(Object.entries(finalists).map(([k, rows]) => [k, byFormat(inRange(rows, c60, c80))])),
  test: Object.fromEntries(Object.entries(test).map(([k, rows]) => [k, byFormat(rows)])),
  deltaVsChampion: { v7Chosen: deltaBy(test.v7Chosen!), v7Shadow: deltaBy(test.v7Shadow!) },
  coverage: { validation: coverage(inRange(finalists.v7Shadow, c60, c80) as V7Row[]), test: coverage(test.v7Shadow! as V7Row[]) },
  note: "Todos os jogos permanecem na avaliação pareada, inclusive sem elenco utilizável. Sem promoção por código. PandaScore descreve elenco declarado, não escalação confirmada.",
};
const json = JSON.stringify(out, null, 2);
if (outFile) writeFileSync(outFile, json);
console.log(json);
