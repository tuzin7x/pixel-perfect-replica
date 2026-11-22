import { conditionKey, uniqueConditionLinks, type ConditionLink } from "@/lib/terminal-market-links";

export const anomalyLabels: Record<string, string> = {
  large_trade: "Operação grande",
  repeated_activity: "Atividade repetida",
  position_change: "Mudança de posição",
  price_deviation: "Desvio de preço",
  timing_suspicion: "Concentração temporal",
};

/** Keep alert headings specific without treating a reported outcome as proof
 * of insider activity. Names are from persisted provider evidence, not guesses.
 */
export function terminalAlertTitle(alert: { anomaly_type: string; details?: unknown }): string {
  const fallback = anomalyLabels[alert.anomaly_type] ?? "Atividade atípica";
  if (alert.anomaly_type !== "position_change" || !alert.details ||
      typeof alert.details !== "object" || Array.isArray(alert.details)) return fallback;
  const fields = alert.details as Record<string, unknown>;
  if (fields.movementKind !== "side-switch") return fallback;
  const outcome = (raw: unknown) =>
    typeof raw === "string" && raw.trim().length > 0 && raw.trim().length <= 80
      ? raw.trim() : null;
  const before = outcome(fields.soldOutcome), after = outcome(fields.boughtOutcome);
  return before && after && before !== after
    ? `Vendeu ${before} → comprou ${after}`
    : "Venda seguida de compra do outro resultado";
}

export function anomalyMatchId(
  row: { condition_id: string; match_id: string | null },
  owners: Map<string, string | null>,
) {
  const key = conditionKey(row.condition_id);
  if (!owners.has(key)) return row.match_id;
  const owner = owners.get(key);
  return owner && (!row.match_id || row.match_id === owner) ? owner : null;
}

/** Rank by the strongest recorded alert. Windows can overlap, so never sum trade counts or scores. */
export function aggregateTerminalAnomalies(
  rows: readonly {
    id: string;
    condition_id: string;
    match_id: string | null;
    wallet_id: string | null;
    score: number;
    detected_at: string;
    anomaly_type: string;
  }[],
  links: readonly ConditionLink[],
) {
  const owners = uniqueConditionLinks(links);
  const groups = new Map<
    string,
    { score: number; alerts: Set<string>; wallets: Set<string>; types: Set<string>; latest: string }
  >();
  for (const row of rows) {
    const id = anomalyMatchId(row, owners);
    if (!id || !Number.isFinite(Number(row.score))) continue;
    const group = groups.get(id) ?? {
      score: 0,
      alerts: new Set(),
      wallets: new Set(),
      types: new Set(),
      latest: row.detected_at,
    };
    group.score = Math.max(group.score, Number(row.score));
    group.alerts.add(row.id);
    if (row.wallet_id) group.wallets.add(row.wallet_id);
    group.types.add(row.anomaly_type);
    if (Date.parse(row.detected_at) > Date.parse(group.latest)) group.latest = row.detected_at;
    groups.set(id, group);
  }
  return [...groups]
    .map(([match_id, group]) => ({
      match_id,
      score: group.score,
      alert_count: group.alerts.size,
      wallet_count: group.wallets.size,
      anomaly_types: [...group.types],
      calculated_at: group.latest,
    }))
    .sort((a, b) => b.score - a.score || a.match_id.localeCompare(b.match_id));
}
