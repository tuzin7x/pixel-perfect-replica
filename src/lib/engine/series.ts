/**
 * Série BO1 / BO3 / BO5 a partir de probabilidades por mapa.
 * Funções puras, sem dependência de UI ou banco — base do motor de previsão.
 *
 * Cada valor em `mapProbs` é a probabilidade da equipe A vencer aquele mapa,
 * na ordem em que os mapas seriam jogados (vetos confirmados ou projetados).
 */

export type SeriesFormat = "BO1" | "BO3" | "BO5";

/** Validate map wins, never round scores or the provider's status alone.
 * Older history without a recorded format keeps its decisive integer result;
 * when a format is recorded, both scores must describe a possible final.
 * Callers that infer completion from a live score must require a known format.
 */
export function isCompleteSeriesScore(match: {
  format?: string | null | undefined;
  team1_score?: number | null | undefined;
  team2_score?: number | null | undefined;
}): boolean {
  const a = match.team1_score, b = match.team2_score;
  if (typeof a !== "number" || typeof b !== "number" ||
      !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a === b) return false;
  if (match.format == null) return true;
  const format = match.format.toUpperCase();
  if (format !== "BO1" && format !== "BO3" && format !== "BO5") return false;
  const target = mapsToWin(format);
  return (a === target && b < target) || (b === target && a < target);
}

export interface ScoreOutcome {
  /** Placar final, ex.: "2-1" (equipe A primeiro). */
  score: string;
  winsA: number;
  winsB: number;
  winner: "A" | "B";
  probability: number;
}

export interface SeriesProjection {
  format: SeriesFormat;
  probA: number;
  probB: number;
  outcomes: ScoreOutcome[];
}

export function mapsToWin(format: SeriesFormat): number {
  return format === "BO1" ? 1 : format === "BO3" ? 2 : 3;
}

export function maxMaps(format: SeriesFormat): number {
  return mapsToWin(format) * 2 - 1;
}

function assertProb(p: number) {
  if (!Number.isFinite(p) || p < 0 || p > 1) {
    throw new RangeError(`Probabilidade inválida: ${p}`);
  }
}

/**
 * Distribuição exata de placares. A série termina quando uma equipe atinge
 * `mapsToWin` vitórias; mapas não jogados não entram na conta.
 */
export function projectSeries(format: SeriesFormat, mapProbs: number[]): SeriesProjection {
  const need = mapsToWin(format);
  const total = maxMaps(format);
  if (mapProbs.length < total) {
    throw new RangeError(`${format} exige ${total} probabilidades de mapa (recebidas ${mapProbs.length}).`);
  }
  mapProbs.slice(0, total).forEach(assertProb);

  const outcomes = new Map<string, ScoreOutcome>();

  const walk = (index: number, a: number, b: number, prob: number) => {
    if (prob === 0) return;
    if (a === need || b === need) {
      const key = `${a}-${b}`;
      const existing = outcomes.get(key);
      if (existing) existing.probability += prob;
      else outcomes.set(key, { score: key, winsA: a, winsB: b, winner: a === need ? "A" : "B", probability: prob });
      return;
    }
    const p = mapProbs[index] ?? 0.5;
    walk(index + 1, a + 1, b, prob * p);
    walk(index + 1, a, b + 1, prob * (1 - p));
  };
  walk(0, 0, 0, 1);

  // Garante todos os placares possíveis, mesmo com probabilidade 0.
  for (let loser = 0; loser < need; loser++) {
    for (const winner of ["A", "B"] as const) {
      const a = winner === "A" ? need : loser;
      const b = winner === "A" ? loser : need;
      const key = `${a}-${b}`;
      if (!outcomes.has(key)) outcomes.set(key, { score: key, winsA: a, winsB: b, winner, probability: 0 });
    }
  }

  // Ordem: vitórias de A (2-0, 2-1...), depois vitórias de B (0-2, 1-2...).
  const list = [...outcomes.values()].sort((x, y) => {
    if (x.winner !== y.winner) return x.winner === "A" ? -1 : 1;
    return x.winner === "A" ? x.winsB - y.winsB : x.winsA - y.winsA;
  });
  const probA = list.filter((o) => o.winner === "A").reduce((s, o) => s + o.probability, 0);
  return { format, probA, probB: 1 - probA, outcomes: list };
}
