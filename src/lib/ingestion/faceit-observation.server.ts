/**
 * Stores what FACEIT shows for one official match (lineups, picked maps) as a dated,
 * append-only observation (migration 0160). Called from the organizer webhook after the
 * receipt is stored; best effort, never fails the webhook. Evaluation only.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildFaceitObservation, linkFaceitObservation, observationCanonical, FACEIT_LINK_WINDOW_MS, type LinkFixture } from "./faceit-observation";

type Db = SupabaseClient<Database>;
const API = "https://open.faceit.com/data/v4";

export async function captureFaceitObservation(db: Db, faceitMatchId: string, fetchMatch: (id: string) => Promise<unknown>,
  now = Date.now()): Promise<"stored" | "duplicate" | "not_a_match" | "error"> {
  let raw: unknown;
  try { raw = await fetchMatch(faceitMatchId); } catch { return "error"; }
  const o = buildFaceitObservation(raw, faceitMatchId);
  if (!o) return "not_a_match";
  const at = o.startedAt ? Date.parse(o.startedAt) : o.scheduledAt ? Date.parse(o.scheduledAt) : now;
  let link: { matchId: string; method: string } | null = null;
  try {
    const { data: rows } = await db.from("matches")
      .select("id,scheduled_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .gte("scheduled_at", new Date(at - FACEIT_LINK_WINDOW_MS).toISOString()).lte("scheduled_at", new Date(at + FACEIT_LINK_WINDOW_MS).toISOString())
      .not("team1_id", "is", null).not("team2_id", "is", null).neq("status", "cancelled").limit(400);
    const fixtures: LinkFixture[] = (rows ?? []).map((m) => ({ id: m.id, scheduledAt: m.scheduled_at, team1Id: m.team1_id, team2Id: m.team2_id,
      team1Name: m.team1?.name ?? "", team2Name: m.team2?.name ?? "" }));
    const teamOfPlayer = new Map<string, string>();
    const faceitIds = [...o.roster1, ...o.roster2].map((p) => p.id);
    if (faceitIds.length) {
      const { data: ids } = await db.from("external_ids").select("external_id,entity_id").eq("source_id", "faceit").eq("entity_type", "player").in("external_id", faceitIds);
      const playerOf = new Map<string, string>((ids ?? []).map((r) => [r.entity_id, r.external_id]));
      if (playerOf.size) {
        const { data: ros } = await db.from("rosters").select("player_id,team_id").in("player_id", [...playerOf.keys()]).is("left_at", null);
        for (const r of ros ?? []) { const f = playerOf.get(r.player_id); if (f && r.team_id && !teamOfPlayer.has(f)) teamOfPlayer.set(f, r.team_id); }
      }
    }
    link = linkFaceitObservation(o, fixtures, teamOfPlayer, at);
  } catch { link = null; }
  const { data, error } = await db.from("faceit_match_observations").upsert({
    faceit_match_id: o.faceitMatchId, match_id: link?.matchId ?? null, link_method: link?.method ?? null, status: o.status,
    competition_id: o.competitionId, competition_name: o.competitionName, organizer_id: o.organizerId, best_of: o.bestOf,
    team1_name: o.team1Name, team2_name: o.team2Name, roster1: o.roster1, roster2: o.roster2, maps_picked: o.mapsPicked,
    faceit_scheduled_at: o.scheduledAt, faceit_configured_at: o.configuredAt, faceit_started_at: o.startedAt,
    obs_hash: createHash("sha256").update(observationCanonical(o)).digest("hex"),
    source_url: API + "/matches/" + encodeURIComponent(o.faceitMatchId),
  }, { onConflict: "faceit_match_id,obs_hash", ignoreDuplicates: true }).select("id");
  if (error) return "error";
  return data?.length ? "stored" : "duplicate";
}
