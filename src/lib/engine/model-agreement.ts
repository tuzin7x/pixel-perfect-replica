/**
 * "Why this pick" (pure): how many independently recorded models favour the
 * picked side, plus the factor list with real numbers. Display only; it never
 * chooses or changes a pick. Odds never enter.
 */
/** `recordedAt` = when the forecast was recorded (before kickoff), shown with the vote. */
export type ModelVote = { version: string; label: string; p1: number; research: boolean; recordedAt?: string | null };
export type Agreement = { side: "team1" | "team2"; agree: number; total: number; votes: (ModelVote & { agrees: boolean; pSide: number })[] };

const LABELS: [RegExp, string, boolean][] = [
  [/^elo-series-v1/, "Elo registrado", false],
  [/^v5/i, "V5 (forma ponderada)", true],
  [/^v6/i, "V6 (Elo por tier)", true],
  [/^v7/i, "V7 (elenco)", true],
  [/^map-v1/, "Mapas v1", true],
  [/^map-v2/, "Mapas v2", true],
  [/^glicko/, "Glicko (incerteza)", true],
  [/^ensemble/, "Ensemble calibrado", true],
  [/^market-correction/, "Mercado (referência, β = 0)", true],
  [/lgbm|logreg|ml-/i, "Machine Learning", true],
];
/** True for a forecast of the ML platform (any family), the same rule `modelLabel` uses. */
export function isMlVersion(version: string): boolean {
  return LABELS.find(([re]) => re.test(version))?.[1] === "Machine Learning";
}
export function modelLabel(version: string): { label: string; research: boolean } {
  const hit = LABELS.find(([re]) => re.test(version));
  return hit ? { label: hit[1], research: hit[2] } : { label: version, research: true };
}

export function modelAgreement(votes: readonly ModelVote[], side: "team1" | "team2"): Agreement {
  const valid = votes.filter((v) => Number.isFinite(v.p1) && v.p1 > 0 && v.p1 < 1 && v.p1 !== 0.5);
  const out = valid.map((v) => { const pSide = side === "team1" ? v.p1 : 1 - v.p1; return { ...v, pSide, agrees: pSide > 0.5 }; })
    .sort((a, b) => Number(a.research) - Number(b.research) || b.pSide - a.pSide);
  return { side, agree: out.filter((v) => v.agrees).length, total: out.length, votes: out };
}
