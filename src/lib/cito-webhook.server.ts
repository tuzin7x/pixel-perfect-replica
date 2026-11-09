/**
 * CitoAPI webhook storage. One append-only row per Cito event id
 * (`cito_webhook_events`, migration 0100, admin-only); the only later write is the
 * fill-once processing result (link to our fixture through `external_ids`, source
 * 'cito'). Never touches predictions, picks, odds ledgers, stakes or matches.
 */
import type { ParsedCitoEvent } from "./cito-webhook";

type Db = any;
export type CitoRecordResult = { status: "duplicate" } | { status: "recorded"; rowId: number };

export class CitoWebhookStoreError extends Error {
  constructor(public readonly code: "not_migrated" | "store_failed") { super(code); }
}

/** Durable receipt BEFORE answering 2xx (Cito does not retry a 2xx): unique event id = idempotency. */
export async function recordCitoWebhook(ev: ParsedCitoEvent, attempt: number | null, db?: Db): Promise<CitoRecordResult> {
  const client = db ?? (await import("@/integrations/supabase/client.server")).supabaseAdmin;
  const { data, error } = await client.from("cito_webhook_events").insert({
    event_id: ev.eventId, event: ev.event, cito_match_id: ev.citoMatchId, cito_map_id: ev.citoMapId,
    map_number: ev.mapNumber, map_name: ev.mapName, team1_score: ev.team1Score, team2_score: ev.team2Score,
    winner_cito_team_id: ev.winnerTeamId, ends_at: ev.endsAt, event_timestamp: ev.timestamp,
    delivery_attempt: attempt, is_test: ev.isTest, is_replay: ev.isReplay, is_catch_up: ev.isCatchUp,
  }).select("id").maybeSingle();
  if (error) {
    if (error.code === "23505") return { status: "duplicate" };
    if (error.code === "42P01" || error.code === "PGRST205") throw new CitoWebhookStoreError("not_migrated");
    throw new CitoWebhookStoreError("store_failed");
  }
  return { status: "recorded", rowId: data?.id };
}

/** Runs in waitUntil after the 202: links the receipt to our fixture when the Cito id is already mapped. */
export async function processCitoWebhook(rowId: number, ev: ParsedCitoEvent, db?: Db): Promise<"test" | "linked" | "unlinked" | "error"> {
  if (ev.isTest) return "test";
  const client = db ?? (await import("@/integrations/supabase/client.server")).supabaseAdmin;
  let linked: string | null = null;
  let status: "linked" | "unlinked" | "error" = "unlinked";
  let code: string | null = null;
  if (ev.citoMatchId) {
    const { data, error } = await client.from("external_ids").select("entity_id").eq("source_id", "cito")
      .eq("entity_type", "match").eq("external_id", ev.citoMatchId).maybeSingle();
    if (error) { status = "error"; code = "lookup_" + String(error.code ?? "failed").slice(0, 40); }
    else if (data?.entity_id) { linked = data.entity_id; status = "linked"; }
  }
  const { error: upErr } = await client.from("cito_webhook_events")
    .update({ processing_status: status, linked_match_id: linked, error_code: code })
    .eq("id", rowId).eq("processing_status", "received");
  return upErr ? "error" : status;
}
