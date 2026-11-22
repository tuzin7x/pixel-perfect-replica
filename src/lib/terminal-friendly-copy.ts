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
