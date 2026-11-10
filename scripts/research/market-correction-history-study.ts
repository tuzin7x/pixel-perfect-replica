/**
 * Does the series Elo add information to the Polymarket close? (research only)
 * Pre-registered in docs/agents/diario-decisoes.md, 2026-11-10 (~12h40 UTC). Same protocol
 * as market-correction-study.ts (engine/market-correction.ts), on a larger sample:
 * Polymarket closes from scripts/research/polymarket-close-history.py joined to our
 * finished fixtures by team names and kickoff; model = walk-forward series Elo K24, 24h embargo.
 *
 * Usage: bunx tsx scripts/research/market-correction-history-study.ts <closes.csv> <finished.json> <teams.json>
 */
import { readFileSync } from "node:fs";
import { prepareMatches, walkV4, V4_BASELINE, type V4Raw } from "../../src/lib/engine/ai-v4-lab";
import {
  MARKET_CORRECTION_PARAMS as P, chronoSplit, correctedProbability, fitCorrection, gateBeta, logLoss, meanLogLoss,
  pairedBootstrap, selectLambda, type FitRow,
} from "../../src/lib/engine/market-correction";
import { normalizedTeam } from "../../src/lib/polymarket/market-data";

const [fCloses, fFinished, fTeams] = process.argv.slice(2);
if (!fCloses || !fFinished || !fTeams) throw new Error("usage: <closes.csv> <finished.json> <teams.json>");
const WINDOW = "60", MIN_TRADES = 3, MAX_GAP_MS = 6 * 3600_000;

const raw = JSON.parse(readFileSync(fFinished, "utf8")) as (V4Raw & { winner_team_id: string | null })[];
const teams = new Map((JSON.parse(readFileSync(fTeams, "utf8")) as { id: string; name: string }[]).map((t) => [t.id, normalizedTeam(t.name)]));
const { matches } = prepareMatches(raw);
const elo = new Map(walkV4(matches, V4_BASELINE).map((r) => [r.id, r]));
const byPair = new Map<string, typeof matches>();
for (const m of matches) {
  const a = teams.get(m.a), b = teams.get(m.b);
  if (!a || !b) continue;
  const key = [a, b].sort().join("|");
  (byPair.get(key) ?? byPair.set(key, []).get(key)!).push(m);
}

const lines = readFileSync(fCloses, "utf8").trim().split("\n");
const head = lines[0]!.split(",");
const col = (name: string) => head.indexOf(name);
// Minimal CSV reader: team names may be quoted with commas.
const parse = (line: string) => { const out: string[] = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; };

type Row = FitRow & { at: number };
const rows: Row[] = [];
const count = { markets: 0, noPrice: 0, noFixture: 0, ambiguous: 0, winnerMismatch: 0, joined: 0 };
for (const line of lines.slice(1)) {
  const c = parse(line);
  count.markets++;
  const p1 = Number(c[col("p" + WINDOW)]), n = Number(c[col("n" + WINDOW)]);
  if (!c[col("p" + WINDOW)] || n < MIN_TRADES) { count.noPrice++; continue; }
  const t1 = normalizedTeam(c[col("team1")]!), t2 = normalizedTeam(c[col("team2")]!);
  const start = Number(c[col("start")]) * 1000;
  const cand = (byPair.get([t1, t2].sort().join("|")) ?? []).filter((m) => Math.abs(m.at - start) <= MAX_GAP_MS);
  if (!cand.length) { count.noFixture++; continue; }
  if (cand.length > 1) { count.ambiguous++; continue; }
  const m = cand[0]!, e = elo.get(m.id);
  if (!e) { count.noFixture++; continue; }
  const sameOrder = teams.get(m.a) === t1;
  const y = (m.sa > m.sb ? 1 : 0) as 0 | 1;                 // our fixture's team A won
  const market = sameOrder ? p1 : 1 - p1;                  // P(team A) from Polymarket
  const pmWinA = (Number(c[col("win1")]) === 1) === sameOrder ? 1 : 0;
  if (pmWinA !== y) { count.winnerMismatch++; continue; }
  rows.push({ at: m.at, market, model: e.p, y });
  count.joined++;
}
rows.sort((a, b) => a.at - b.at);
console.log("ligação:", JSON.stringify(count));
const { train, validation, test } = chronoSplit(rows);
console.log(`n=${rows.length} treino=${train.length} validação=${validation.length} teste=${test.length}`);
const sel = selectLambda(train, validation);
const marketVal = validation.reduce((s, r) => s + logLoss(r.market, r.y), 0) / Math.max(1, validation.length);
const validationImproved = sel.best.validationLogLoss < marketVal;
const refit = fitCorrection([...train, ...validation], { lambda: sel.best.lambda });
const gate = gateBeta({ fit: refit, validationImproved });
console.log(`lambda=${sel.best.lambda} beta(treino)=${sel.best.fit.beta.toFixed(4)} validação: corrigido=${sel.best.validationLogLoss.toFixed(5)} mercado=${marketVal.toFixed(5)} melhorou=${validationImproved}`);
console.log(`beta(treino+validação)=${refit.beta.toFixed(4)} z=${refit.z === null ? "n/d" : refit.z.toFixed(2)} | gate: ${gate.kept ? "MANTIDO" : "beta = 0"} (${gate.reason})`);
const ll = (f: (r: Row) => number) => test.reduce((s, r) => s + logLoss(f(r), r.y), 0) / test.length;
const mkt = ll((r) => r.market), mdl = ll((r) => r.model);
const corr = (r: Row) => correctedProbability(r.market, r.model, { beta: refit.beta, intercept: refit.intercept });
const d = test.map((r) => logLoss(corr(r), r.y) - logLoss(r.market, r.y));
const boot = pairedBootstrap(d);
const dm = test.map((r) => logLoss(r.model, r.y) - logLoss(r.market, r.y));
const bootModel = pairedBootstrap(dm);
console.log(`TESTE (lido uma vez): log loss mercado=${mkt.toFixed(5)} Elo=${mdl.toFixed(5)} corrigido(beta ajustado, sem gate)=${ll(corr).toFixed(5)}`);
console.log(`delta corrigido - mercado = ${boot!.mean.toFixed(5)} IC95 [${boot!.lower.toFixed(5)}, ${boot!.upper.toFixed(5)}]`);
console.log(`delta Elo - mercado = ${bootModel!.mean.toFixed(5)} IC95 [${bootModel!.lower.toFixed(5)}, ${bootModel!.upper.toFixed(5)}]`);
console.log(gate.kept && boot!.upper < 0 ? "RESULTADO: PASSA" : "RESULTADO: não passa");
void meanLogLoss; void P;
