/** Read-only scoring of frozen Elo forecasts. Both signed-in dashboard and
 * server prediction recording use the same independent prospective rubric.
 * No changes to old predictions, winners, odds, stakes or model weights.
 */
import { evaluateProspectiveElo, type EloProspectiveRow, type EloProspectiveMetrics } from "./engine/elo-prospective";
import { ELO_VERSION } from "./engine/elo";

type Db = any;
const PAGE_SIZE = 500;
const MAX_ROWS = 10_000;

export type EloProspectiveResult = { metrics: EloProspectiveMetrics; truncated: boolean };

export async function loadProspectiveElo(db: Db, asOf = Date.now()): Promise<EloProspectiveResult> {
  if (!Number.isFinite(asOf)) throw new Error("Instante prospectivo inválido.");
  const rows: EloProspectiveRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    const { data, error } = await db.from("predictions")
      .select("id,match_id,model_version_id,is_pre_match,created_at,resolved_at,team1_win_prob,actual_winner_team_id,inputs_snapshot,match:matches(format,stage)")
      .eq("model_version_id", ELO_VERSION).eq("is_pre_match", true)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error("Não foi possível verificar previsões históricas do Elo.");
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }
  const truncated = rows.length >= MAX_ROWS;
  const metrics = evaluateProspectiveElo(rows, asOf);
  if (truncated) return {
    truncated,
    metrics: { ...metrics, eligible: false,
      reason: "Arquivo prospectivo maior que o limite de leitura; revisão administrativa necessária." },
  };
  return { metrics, truncated: false };
}
