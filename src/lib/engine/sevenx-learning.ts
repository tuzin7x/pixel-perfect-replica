import { fitLogistic, predictLogistic, type EnsembleModel } from "./ensemble.ts";
import type { SevenXMode } from "./sevenx-signal.ts";

const DAY = 86_400_000;
const MIN_TRAIN = 150;
const MIN_HOLDOUT = 150;
export const SEVENX_FEATURE_VERSION = "sevenx-features-v1";

export type SportingFeatures = {
  prior: number;
  recentForm: number | null;
  mapForm: number | null;
  rosterContinuity: number | null;
  rank: number | null;
  seriesScore: number | null;
  roundScore: number | null;
  playersAlive: number | null;
  equipment: number | null;
  advantageUpsets: number | null;
  moneyShare: number | null;
  eliteFlow: number | null;
  similarFlow: number | null;
  sideSwitches: number | null;
};

const preKeys = ["prior", "recentForm", "mapForm", "rosterContinuity", "rank"] as const;
const liveKeys = ["seriesScore", "roundScore", "playersAlive", "equipment", "advantageUpsets"] as const;
const flowKeys = ["moneyShare", "eliteFlow", "similarFlow", "sideSwitches"] as const;

function featureKeys(mode: SevenXMode) {
  if (mode === "pre_match") return [...preKeys];
  if (mode === "live") return [...preKeys, ...liveKeys];
  return [...preKeys, ...liveKeys, ...flowKeys];
}

/** Every signed feature favors team 1 when positive, and is stored before the result. */
function encode(mode: SevenXMode, x: SportingFeatures) {
  return featureKeys(mode).map(key => {
    const v = x[key];
    if (v == null || !Number.isFinite(v)) return 0;
    return Math.max(-1, Math.min(1, key === "prior" ? (v - 0.5) * 2 : v));
  });
}

export type LearningExample = {
  matchId: string;
  team1Id: string;
  team2Id: string;
  mode: SevenXMode;
  phase: "upcoming" | "live";
  features: SportingFeatures;
  featureVersion: string;
  capturedAt: number;
  kickoffAt: number;
  resultObservedAt: number;
  winnerTeamId: string;
};

function isEligible(row: LearningExample, mode: SevenXMode, trainAt: number) {
  const { team1Id, team2Id, capturedAt, kickoffAt, resultObservedAt, features, winnerTeamId, phase } = row;
  return row.mode === mode && row.featureVersion === SEVENX_FEATURE_VERSION &&
    row.matchId && team1Id && team2Id && team1Id !== team2Id &&
    (winnerTeamId === team1Id || winnerTeamId === team2Id) &&
    [capturedAt, kickoffAt, resultObservedAt].every(Number.isFinite) &&
    resultObservedAt > Math.max(capturedAt, kickoffAt) && resultObservedAt <= trainAt - DAY &&
    features.prior > 0 && features.prior < 1 &&
    (phase === "upcoming" ? capturedAt < kickoffAt : capturedAt >= kickoffAt) &&
    (mode === "fix" || (mode === "pre_match" ? phase === "upcoming" : phase === "live"));
}

function logLoss(p: number, won: boolean) {
  return -Math.log(Math.max(0.01, Math.min(0.99, won ? p : 1 - p)));
}

/** A distinct challenger per mode. Signal publication is decided outside training. */
export function trainSevenXChallenger(rows: readonly LearningExample[], mode: SevenXMode, trainAt: number) {
  if (!Number.isFinite(trainAt)) throw new Error("Horário de treinamento inválido");
  const chronological = rows.filter(row => isEligible(row, mode, trainAt))
    .sort((a, b) => a.capturedAt - b.capturedAt || a.matchId.localeCompare(b.matchId));
  const unique = new Map<string, LearningExample>();
  for (const example of chronological) {
    if (!unique.has(example.matchId)) unique.set(example.matchId, example);
  }
  const records = Array.from(unique.values());
  if (records.length < MIN_TRAIN + MIN_HOLDOUT) {
    return { status: "coletando", samples: records.length } as const;
  }

  const validation = records.slice(-MIN_HOLDOUT);
  const training = records.slice(0, -MIN_HOLDOUT)
    .filter(row => row.resultObservedAt <= validation[0]!.capturedAt - DAY);
  if (training.length < MIN_TRAIN) return { status: "coletando", samples: records.length } as const;

  const x = training.map(row => encode(mode, row.features));
  const y = training.map(row => Number(row.winnerTeamId === row.team1Id));
  const model = fitLogistic(x, y, featureKeys(mode), 4, 300, 0.5, false);
  const preds: number[] = [];
  const deltas: number[] = [];
  let challengerSum = 0;
  let priorSum = 0;
  for (const row of validation) {
    const won = row.winnerTeamId === row.team1Id;
    const p = predictLogistic(model, encode(mode, row.features));
    preds.push(p);
    const lCh = logLoss(p, won);
    const lPr = logLoss(row.features.prior, won);
    challengerSum += lCh;
    priorSum += lPr;
    deltas.push(lCh - lPr);
  }
  const nVal = validation.length;
  const meanPred = preds.reduce((a, b) => a + b, 0) / nVal;
  const stdPred = Math.sqrt(preds.reduce((a, b) => a + (b - meanPred) ** 2, 0) / nVal);
  const extremeRate = preds.filter(p => p > 0.95 || p < 0.05).length / nVal;
  const sanityPassed = stdPred >= 0.04 && meanPred >= 0.35 && meanPred <= 0.65 && extremeRate <= 0.2;

  const meanDelta = deltas.reduce((a, b) => a + b, 0) / nVal;
  const seDelta = Math.sqrt(deltas.reduce((a, b) => a + (b - meanDelta) ** 2, 0) / Math.max(1, nVal * (nVal - 1)));
  const ic95Upper = meanDelta + 1.96 * seDelta;
  const marginPassed = meanDelta <= -0.005 && ic95Upper < 0;

  return { status: "desafiante", featureVersion: SEVENX_FEATURE_VERSION, mode, model,
    trainingSize: training.length, validationSize: nVal,
    challengerLogLoss: challengerSum / nVal, priorLogLoss: priorSum / nVal,
    deltaLogLoss: meanDelta, ic95Upper, sanityPassed, marginPassed } as const;
}

export function predictSevenXChallenger(model: EnsembleModel, mode: SevenXMode, value: SportingFeatures) {
  if (model.names.join(",") !== featureKeys(mode).join(",")) throw new Error("Modelo incompatível com o modo");
  return predictLogistic(model, encode(mode, value));
}
