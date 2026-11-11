/**
 * Population disclosure (auditor review 2026-11-09, round 2; reworded 2026-11-11 when the
 * WinRate became "only picks with a real odd"): the public WinRate used to
 * count EVERY pregame pick ever shown, including the preliminary form/ranking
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
  // Since 2026-11-11 (owner) the WinRate counts only picks recorded with a real Polymarket odd.
  const head = `O WinRate conta só palpites gravados com odd real da Polymarket: ${plural(c.decided, "resolvido", "resolvidos")}` +
    (c.preliminaryDecided > 0
      ? `, incluindo ${plural(c.preliminaryDecided, "preliminar", "preliminares")} de ${daysLabel(c.preliminaryDays)} (forma/ranking, antes do modelo gravado).`
      : ".");
  const market = typeof marketN === "number"
    ? ` O placar contra o mercado usa outro critério: palpites de modelo com preço de fechamento da Polymarket (${plural(marketN, "jogo", "jogos")}), mesmo sem odd no momento do registro.`
    : " O placar contra o mercado usa outro critério: palpites de modelo com preço de fechamento da Polymarket, mesmo sem odd no momento do registro.";
  return head + market + " São populações diferentes.";
}
