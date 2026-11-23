/** Human copy built ONLY from the evidence actually available. No synthetic
 * probability, performance, or transaction history is introduced here.
 */
export type TerminalDirection = "BUY" | "SELL" | string;

export function recordedAction(side: TerminalDirection, outcome: string | null | undefined) {
  const choice = typeof outcome === "string" && outcome.trim().length > 0
    ? outcome.trim() : null;
  if (side === "BUY") return choice ? `Comprou cotas de ${choice}` : "Compra registrada, resultado não identificado";
  if (side === "SELL") return choice ? `Vendeu cotas de ${choice}` : "Venda registrada, resultado não identificado";
  return "Operação registrada, direção não verificada";
}

export function recordedActionExplanation(side: TerminalDirection) {
  if (side === "BUY") return "Uma compra desse resultado foi observada. Não comprova o saldo total da carteira.";
  if (side === "SELL") return "Uma venda desse resultado foi observada. Não comprova que a posição foi encerrada.";
  return "A operação existe no registro, mas sua direção não foi validada.";
}

export function recordedMarketKind(question: string | null | undefined) {
  if (!question?.trim()) return "Tipo de mercado não identificado";
  if (/map\s*[1-5]\s*(?:winner|vencedor)/i.test(question)) return "Vencedor do mapa";
  if (/(?:handicap|spread)/i.test(question)) return "Handicap";
  if (/(?:o\/u|over\/under|total|mais de|menos de)/i.test(question)) return "Total de mapas";
  if (/(?:bo[135]|match winner|vencedor da série)/i.test(question)) return "Vencedor da série";
  return "Mercado verificado";
}

export type MovementKind =
  "large-buy" | "large-sell" | "accumulated-entry" | "side-switch" |
  "burst" | "correlated" | "exposure-change" | string;

export function movementHumanTitle(kind: MovementKind, outcome?: string | null) {
  const name = typeof outcome === "string" && outcome.trim() ? outcome.trim() : null;
  switch (kind) {
    case "large-buy": return name ? `Compra grande em ${name}` : "Compra grande identificada";
    case "large-sell": return name ? `Venda grande de ${name}` : "Venda grande identificada";
    case "accumulated-entry": return name ? `Compras acumuladas em ${name}` : "Compras acumuladas no mesmo mercado";
    case "side-switch": return "Vendeu um resultado e comprou o oposto";
    case "correlated": return "Carteiras diferentes agiram no mesmo mercado";
    case "burst": return "Várias operações em pouco tempo";
    case "exposure-change": return "Mudança nas operações observadas";
    default: return "Movimento relevante no mercado";
  }
}

export function movementHumanExplanation(kind: MovementKind) {
  switch (kind) {
    case "large-buy": return "Uma compra ultrapassou o limite configurado. Isso não prova informação privilegiada.";
    case "large-sell": return "Uma venda ultrapassou o limite configurado. O histórico pode não mostrar toda a posição.";
    case "accumulated-entry": return "Várias compras atingiram juntas o limite de relevância neste mercado.";
    case "side-switch": return "Há venda de um lado seguida de compra do oposto. Não prova encerramento completo nem intenção.";
    case "correlated": return "Mais de uma carteira atuou no mesmo intervalo. Coincidência não prova coordenação.";
    case "burst": return "Atividade concentrada no tempo foi observada. Pode resultar de execução normal de ordens.";
    case "exposure-change": return "O registro mostra uma variação, não o inventário completo da carteira.";
    default: return "Movimentação acima do critério da análise no recorte disponível.";
  }
}

export function scoreIntensity(score: number | null | undefined) {
  if (score == null || !Number.isFinite(score) || score < 0 || score > 100)
    return { label: "Intensidade não verificada", description: "Sem pontuação válida.", tone: "neutral" as const };
  if (score >= 85) return { label: "Intensidade muito alta", description: "Maior pontuação de desvio no modelo, não probabilidade de fraude.", tone: "attention" as const };
  if (score >= 65) return { label: "Intensidade alta", description: "Pontuação elevada no modelo, não probabilidade de fraude.", tone: "attention" as const };
  if (score >= 35) return { label: "Intensidade moderada", description: "Anomalia intermediária segundo os critérios registrados.", tone: "neutral" as const };
  return { label: "Intensidade baixa", description: "Desvio reduzido segundo os critérios registrados.", tone: "neutral" as const };
}

/** Short market chip for cards: "SÉRIE", "MAPA 1", "HANDICAP -1.5", "TOTAL DE MAPAS". */
export function marketChip(question: string | null | undefined): string {
  const q = question ?? "";
  const map = /map\s*([1-5])/i.exec(q);
  if (map && /winner|vencedor/i.test(q)) return `MAPA ${map[1]}`;
  const h = /(?:handicap|spread)[:\s]*([^\s)]+)?/i.exec(q);
  if (h) return `HANDICAP${h[1] && /[-+]?\d/.test(h[1]) ? " " + h[1] : ""}`;
  if (/(?:o\/u|over\/under|total)/i.test(q)) return "TOTAL DE MAPAS";
  if (map) return `MAPA ${map[1]}`;
  if (q.trim()) return "SÉRIE";
  return "MERCADO";
}

/** "Counter-Strike: A vs B (BO3) - Torneio" -> { match: "A x B (BO3)", tournament: "Torneio" }. */
export function splitEventTitle(title: string | null | undefined): { match: string | null; tournament: string | null } {
  if (!title?.trim()) return { match: null, tournament: null };
  const t = title.replace(/^\s*(?:counter-strike|cs2?)\s*:\s*/i, "").trim();
  const i = t.indexOf(" - ");
  const head = (i > 0 ? t.slice(0, i) : t).replace(/\s+vs\.?\s+/i, " x ").replace(/\s*-\s*map\s*[1-5].*$/i, "").trim();
  return { match: head || null, tournament: i > 0 ? t.slice(i + 3).trim() || null : null };
}
