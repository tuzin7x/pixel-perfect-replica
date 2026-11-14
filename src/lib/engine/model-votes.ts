/**
 * Pure (policy p7, R27): the model votes of one fixture from its recorded shadow rows, for the
 * "why this pick" panel (display only; it never chooses or changes a pick). First row per version,
 * recorded before kickoff. The market reference (odds) and the runner's research shadows never vote;
 * an ML version votes only when it is of the shown revision (`mlOk`); the slots are oriented to the
 * fixture as it is now (a swap of the same teams flips p1, any other identity is dropped).
 */
import { isMlVersion, modelLabel, type ModelVote } from "./model-agreement";
import { isMarketReference } from "./market-correction-shadow";
import { isResearchShadow } from "./research-shadows";

export type VoteRow = { model_version: string; team1_prob: unknown; team1_id: string | null; team2_id: string | null; created_at: string; scheduled_at: string };

export function votesFromRows(rows: readonly VoteRow[], m: { team1_id: string | null; team2_id: string | null }, mlOk: ReadonlySet<string>): ModelVote[] {
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    if (seen.has(r.model_version) || r.created_at >= r.scheduled_at || isMarketReference(r.model_version) || isResearchShadow(r.model_version)) return [];
    if (isMlVersion(r.model_version) && !mlOk.has(r.model_version)) return [];
    seen.add(r.model_version);
    const p = Number(r.team1_prob);
    const p1 = r.team1_id === m.team1_id && r.team2_id === m.team2_id ? p : r.team1_id === m.team2_id && r.team2_id === m.team1_id ? 1 - p : NaN;
    if (!Number.isFinite(p1)) return [];
    const l = modelLabel(r.model_version);
    return [{ version: r.model_version, label: l.label, research: l.research, p1, recordedAt: r.created_at ?? null }];
  });
}
