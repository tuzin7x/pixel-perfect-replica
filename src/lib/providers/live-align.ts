import type { NormalizedMatch } from "./types";

/**
 * Live refresh integrity (audit A1, 2026-11-13). PandaScore lists the opponents
 * in its own order, which can be the reverse of the slots stored in `matches`,
 * and a replaced opponent keeps the same fixture id. The score is therefore
 * attached by the PandaScore TEAM id of each stored slot, never by position:
 * - same pair, same order  -> scores as given;
 * - same pair, swapped     -> scores swapped back to the stored slots;
 * - any other pair         -> rejected (`team_mismatch`), the full sync owns identity changes;
 * - unknown identity with a score, a format change or a half score -> rejected.
 * `winner_team_id` is never written here: the `matches_derive_winner` trigger derives it.
 */
export type StoredLiveIdentity = {
  /** PandaScore external ids of the stored team in each slot (a team can have more than one). */
  team1: readonly string[] | null;
  team2: readonly string[] | null;
  format: string | null;
};

export type LiveAlignReject = "team_mismatch" | "identity_missing" | "format_changed" | "incomplete_score";

export type LiveAlignment =
  | { ok: true; swapped: boolean; team1Score: number | null; team2Score: number | null }
  | { ok: false; reason: LiveAlignReject };

type ProviderSide = Pick<NormalizedMatch, "team1" | "team2" | "format" | "team1Score" | "team2Score">;

const has = (ids: readonly string[] | null, id: string | undefined) => !!id && !!ids && ids.includes(id);

export function alignLiveScore(stored: StoredLiveIdentity, match: ProviderSide): LiveAlignment {
  if (stored.format && match.format && stored.format !== match.format) return { ok: false, reason: "format_changed" };
  const s1 = match.team1Score, s2 = match.team2Score;
  if ((s1 === null) !== (s2 === null)) return { ok: false, reason: "incomplete_score" };
  const p1 = match.team1?.externalId, p2 = match.team2?.externalId;
  const known = !!stored.team1?.length && !!stored.team2?.length && !!p1 && !!p2;
  if (!known) {
    // Without both identities a status/schedule change is still safe; a score is not.
    return s1 === null ? { ok: true, swapped: false, team1Score: null, team2Score: null }
      : { ok: false, reason: "identity_missing" };
  }
  if (has(stored.team1, p1) && has(stored.team2, p2)) return { ok: true, swapped: false, team1Score: s1, team2Score: s2 };
  if (has(stored.team1, p2) && has(stored.team2, p1)) return { ok: true, swapped: true, team1Score: s2, team2Score: s1 };
  return { ok: false, reason: "team_mismatch" };
}
