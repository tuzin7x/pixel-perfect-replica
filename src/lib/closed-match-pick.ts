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
import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { matchOpinionQuery } from "./queries";
import { frozenBotPickFromOpinion, type FrozenBotOpinion, type FrozenFixture } from "./frozen-bot-pick";
import { ledgerPickVisual, type BotPickVisual } from "./bot-pick-presentation";
import { ledgerReading, type LedgerReading } from "./recorded-insights";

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

/** The ledger pick of one closed fixture (one indexed row, RLS-readable; `matchOpinionQuery`,
 * the same row the open box reads, so the page asks for it once and the server-rendered first
 * paint can hand it over). */
export function useClosedMatchPick(match: FrozenFixture & { status: string | null }, team1: string, team2: string) {
  const enabled = isClosedFixture(match.status);
  const { id, team1_id, team2_id } = match;
  const select = useCallback((o: FrozenBotOpinion | null): ClosedMatchPick =>
    closedMatchPick(o, { id, team1_id, team2_id }, team1, team2, Date.now()), [id, team1_id, team2_id, team1, team2]);
  return useQuery({ ...matchOpinionQuery(id), enabled, staleTime: 5 * 60_000, retry: 1, select });
}

/** Pure: the pick already recorded for an OPEN fixture (upcoming, postponed, live), shown
 * while the dossier loads; null when nothing counted is recorded yet (the box then waits
 * for the dossier as before). Same frozen rendering as the dossier's own (R18). */
export function recordedOpenPick(o: FrozenBotOpinion | null | undefined, match: FrozenFixture,
  team1: string, team2: string, now: number): BotPickVisual | null {
  const frozen = ledgerReading(o, match, now)?.frozen;
  return frozen ? ledgerPickVisual(frozen, team1, team2) : null;
}

/** Performance v1 (2026-11-10): the match page showed its pick only after the whole dossier
 * (~5 s on a phone). The recorded pick is one indexed ledger row, so it is read at once and
 * shown until the dossier, which renders the same frozen pick, arrives. */
export function useRecordedOpenLedger(match: FrozenFixture & { status: string | null }, enabled: boolean) {
  const { id, team1_id, team2_id } = match;
  // Audit Z2: the reading (ledger pick validated now + identity), grafted into the dossier by
  // `withLedgerPick`, so a dossier cached before the recording never erases the recorded pick.
  const select = useCallback((o: FrozenBotOpinion | null): LedgerReading | null =>
    ledgerReading(o, { id, team1_id, team2_id }, Date.now()), [id, team1_id, team2_id]);
  return useQuery({ ...matchOpinionQuery(id), enabled: enabled && !isClosedFixture(match.status), staleTime: 60_000, retry: 0, select });
}
