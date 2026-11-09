/**
 * The pick of a FINISHED or CANCELLED fixture on the match page (bug hunt
 * 2026-11-09). The pre-game dossier (`getPregameInsights`) only covers
 * upcoming/postponed/live fixtures, so a closed game had no insight and the box
 * fell back to "Skippar" even when the ledger had a counted pick (e.g. basis
 * ensemble, outcome won). Here the box reads the ONE recorded pick of the
 * fixture from `pregame_opinions` (signed-in readable, append-only) through the
 * same `frozenBotPickFromOpinion` + `ledgerPickVisual` the live board uses; it
 * never recomputes a pick, and a closed game without a counted pick says so
 * explicitly instead of "Skippar".
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { frozenBotPickFromOpinion, type FrozenBotOpinion, type FrozenFixture } from "./frozen-bot-pick";
import { ledgerPickVisual, type BotPickVisual } from "./bot-pick-presentation";

export type ClosedMatchPick = {
  /** The recorded pick, rendered exactly as frozen; null when none counts. */
  visual: BotPickVisual | null;
  /** Text shown instead of a pick (never "Skippar" for a closed game). */
  label: string;
  /** Short line under the pick: the ledger result. */
  note: string | null;
};

export const NO_RECORDED_PICK = "Sem palpite registrado";
export const PICK_VOIDED = "Palpite anulado";
export const PICK_ABSTAINED = "Sem palpite (o bot se absteve)";

export const isClosedFixture = (status: string | null | undefined): boolean =>
  status === "finished" || status === "cancelled";

const RESULT_NOTE: Record<string, string> = {
  won: "Registrado antes do jogo · acertou",
  lost: "Registrado antes do jogo · errou",
  pending: "Registrado antes do jogo · aguardando liquidação",
};

/** Pure: what the box of a closed fixture shows for its ledger row (or none). */
export function closedMatchPick(o: FrozenBotOpinion | null | undefined, match: FrozenFixture,
  team1: string, team2: string, now: number): ClosedMatchPick {
  if (!o) return { visual: null, label: NO_RECORDED_PICK, note: null };
  if (o.outcome === "void") return { visual: null, label: PICK_VOIDED, note: null };
  if (o.outcome === "abstained" || !o.picked_team_id) return { visual: null, label: PICK_ABSTAINED, note: null };
  const frozen = frozenBotPickFromOpinion(o, match, now);
  // Only ledger tiers render as the 7x pick (same rule as `botPickVisual`); legacy
  // preliminary/form opinions and integrity failures are not shown as a pick.
  if (!frozen?.basis) return { visual: null, label: NO_RECORDED_PICK, note: null };
  return { visual: ledgerPickVisual(frozen, team1, team2), label: NO_RECORDED_PICK, note: RESULT_NOTE[o.outcome] ?? null };
}

/** The ledger pick of one closed fixture (one indexed row, RLS-readable). */
export function useClosedMatchPick(match: FrozenFixture & { status: string | null }, team1: string, team2: string) {
  const enabled = isClosedFixture(match.status);
  return useQuery({
    queryKey: ["closed_match_pick_v1", match.id, match.team1_id, match.team2_id],
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<ClosedMatchPick> => {
      const { data, error } = await supabase.from("pregame_opinions")
        .select("match_id,team1_id,team2_id,picked_team_id,scheduled_at,recorded_at,kind,basis,outcome,probability1:inputs->probability1,consensusP1:inputs->consensusP1")
        .eq("match_id", match.id).order("recorded_at", { ascending: true }).limit(1);
      if (error) throw new Error("Falha ao consultar o palpite registrado.");
      const row = (data ?? [])[0] as (Omit<FrozenBotOpinion, "inputs"> & { probability1?: unknown; consensusP1?: unknown }) | undefined;
      const opinion: FrozenBotOpinion | null = row
        ? { ...row, inputs: { probability1: row.probability1 ?? null, consensusP1: row.consensusP1 ?? null } }
        : null;
      return closedMatchPick(opinion, match, team1, team2, Date.now());
    },
  });
}
