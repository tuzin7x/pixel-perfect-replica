/**
 * Population disclosure (auditor review 2026-11-09, round 2): the public WinRate
 * counts EVERY pregame pick ever shown, including the preliminary form/ranking
 * picks of the first day (kind != recorded_model), while the scoreboard against
 * the market (MarketRealityBanner) counts only recorded-model picks with a
 * Polymarket price before kickoff. Two different populations: always say so,
 * with the n of each. Pure, display only.
 */
export type PopulationCounts = {
  /** Decided (won + lost) picks in the public WinRate. */
  decided: number;
  /** Of those, decided preliminary picks (not a recorded model). */
  preliminaryDecided: number;
  /** UTC days (YYYY-MM-DD) on which those preliminary picks were recorded. */
  preliminaryDays: string[];
  /** Decided recorded-model picks (the population the market scoreboard draws from). */
  modelDecided: number;
};

const ddmm = (day: string) => {
  const [, m, d] = day.split("-");
  return d && m ? `${d}/${m}` : day;
};

/** "03/11", "03/11 e 04/11", "03/11, 04/11 e 05/11". */
export function daysLabel(days: readonly string[]): string {
  const xs = [...new Set(days)].sort().map(ddmm);
  if (xs.length <= 1) return xs[0] ?? "";
  return xs.slice(0, -1).join(", ") + " e " + xs[xs.length - 1];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Short pt-BR disclosure; `marketN` = fixtures in the market scoreboard when known (members only). */
export function populationNote(c: PopulationCounts | null | undefined, marketN?: number | null): string | null {
  if (!c || c.decided <= 0) return null;
  const head = c.preliminaryDecided > 0
    ? `O WinRate público soma ${plural(c.decided, "palpite resolvido", "palpites resolvidos")}, incluindo ${plural(c.preliminaryDecided, "palpite preliminar", "palpites preliminares")} de ${daysLabel(c.preliminaryDays)} (forma/ranking, antes do modelo gravado).`
    : `O WinRate público soma ${plural(c.decided, "palpite resolvido", "palpites resolvidos")}.`;
  const market = typeof marketN === "number"
    ? ` O placar contra o mercado conta só palpites de modelo gravado com odd da Polymarket antes do jogo: ${plural(marketN, "jogo", "jogos")}, de ${c.modelDecided} resolvidos de modelo gravado.`
    : ` O placar contra o mercado conta só palpites de modelo gravado com odd da Polymarket antes do jogo (de ${c.modelDecided} resolvidos de modelo gravado).`;
  return head + market + " São populações diferentes.";
}
