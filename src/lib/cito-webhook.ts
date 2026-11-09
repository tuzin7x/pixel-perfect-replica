/**
 * Pure CitoAPI webhook rules (no I/O). Documented contract (read 2026-11-09,
 * https://citoapi.com/docs/webhooks/ and https://citoapi.com/docs/api/cs2/webhooks/):
 *  - POST, JSON body; `X-Cito-Signature` = lowercase hex HMAC-SHA256 of the RAW body
 *    keyed with the webhook secret (no prefix); `X-Cito-Event`, `X-Cito-Event-Id`
 *    (= body `id`), `X-Cito-Timestamp`, `X-Cito-Delivery-Attempt` (1..3), `X-Cito-Test`;
 *  - envelope {event, id, timestamp, event_type, match_id, previous_state, data};
 *    `id` is identical on every retry, replay and catch-up (the idempotency key);
 *    test deliveries carry `test: true`, replays `data.replayed`, catch-ups `data.catch_up`;
 *  - success = any 2xx within 10 s; 5xx/408/429/timeouts are retried (3 attempts,
 *    1 s and 2 s apart); other 4xx are not; 3 failed events in a row pause the hook.
 * Only the signed body is trusted: the replay window uses the body `timestamp`
 * (inside the HMAC), never the unsigned `X-Cito-Timestamp` header.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { CITO_MAP_ID, CITO_MATCH_ID, CITO_TEAM_ID } from "./engine/cito-pro";

export const CITO_SIGNATURE_HEADER = "x-cito-signature";
export const CITO_ATTEMPT_HEADER = "x-cito-delivery-attempt";
export const CITO_WEBHOOK_MAX_BYTES = 256_000;
export const CITO_SECRET_MIN_LENGTH = 16;
/** A normal delivery is sent within seconds of the event (median ~0.3 s); allow clock skew and the 3 retries. */
export const CITO_FRESH_WINDOW_MS = 10 * 60_000;
/** Catch-up re-sends up to 24h back automatically and the catch-up route up to 7 days; both are flagged in the signed body. */
export const CITO_CATCHUP_WINDOW_MS = 7 * 24 * 3600_000;
export const CITO_FUTURE_SKEW_MS = 5 * 60_000;

/** Events we store (match/map results and "map known"); live ticks are acknowledged and dropped. */
export const CITO_STORED_EVENTS = [
  "cs2.match.started", "cs2.match.live_started", "cs2.match.live_ended", "cs2.match.completed",
  "cs2.map.started", "cs2.map.completed",
] as const;
export type CitoStoredEvent = typeof CITO_STORED_EVENTS[number];
/** What the owner subscribes to (docs/integrations/cito-pro.md). */
export const CITO_SUBSCRIBE_EVENTS: readonly CitoStoredEvent[] = ["cs2.match.started", "cs2.map.started", "cs2.map.completed", "cs2.match.completed"];

/** Constant-time check of the hex HMAC-SHA256 of the exact raw bytes. */
export function citoSignatureValid(raw: string, header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < CITO_SECRET_MIN_LENGTH || !header) return false;
  const got = header.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(got)) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest();
  return timingSafeEqual(expected, Buffer.from(got, "hex"));
}

export interface ParsedCitoEvent {
  eventId: string;
  event: string;
  stored: boolean;
  isTest: boolean;
  isReplay: boolean;
  isCatchUp: boolean;
  timestamp: string;
  citoMatchId: string | null;
  citoMapId: string | null;
  mapNumber: number | null;
  mapName: string | null;
  team1Score: number | null;
  team2Score: number | null;
  winnerTeamId: string | null;
  endsAt: string | null;
}
export type CitoParseResult =
  | { ok: true; value: ParsedCitoEvent }
  | { ok: false; reason: "invalid_shape" | "invalid_id" | "invalid_event" | "invalid_timestamp" | "stale" | "future" };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1000 ? v : null);
const match = (v: unknown, re: RegExp) => { const s = str(v, 64); return s && re.test(s) ? s : null; };
const iso = (v: unknown) => { const s = str(v, 40); if (!s) return null; const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Validate a SIGNED body. Never call before `citoSignatureValid`. */
export function parseCitoWebhook(body: unknown, now = Date.now()): CitoParseResult {
  const root = obj(body);
  if (!root) return { ok: false, reason: "invalid_shape" };
  const data = obj(root["data"]) ?? {};
  const eventId = str(root["id"], 128);
  if (!eventId || !/^[A-Za-z0-9_.:-]+$/.test(eventId)) return { ok: false, reason: "invalid_id" };
  const event = str(root["event"] ?? root["event_type"], 80);
  if (!event || !/^[a-z0-9]+(\.[a-z0-9_]+)+$/.test(event)) return { ok: false, reason: "invalid_event" };
  const timestamp = iso(root["timestamp"]);
  if (!timestamp) return { ok: false, reason: "invalid_timestamp" };
  const isReplay = data["replayed"] === true, isCatchUp = data["catch_up"] === true;
  const isTest = root["test"] === true || data["test"] === true;
  const t = Date.parse(timestamp);
  if (t - now > CITO_FUTURE_SKEW_MS) return { ok: false, reason: "future" };
  if (now - t > (isReplay || isCatchUp ? CITO_CATCHUP_WINDOW_MS : CITO_FRESH_WINDOW_MS)) return { ok: false, reason: "stale" };
  const stored = (CITO_STORED_EVENTS as readonly string[]).includes(event);
  const mapName = str(data["mapName"], 40);
  return { ok: true, value: {
    eventId, event, stored, isTest, isReplay, isCatchUp, timestamp,
    citoMatchId: match(root["match_id"], CITO_MATCH_ID) ?? match(data["matchId"], CITO_MATCH_ID),
    citoMapId: match(data["mapId"], CITO_MAP_ID),
    mapNumber: int(data["mapNumber"]),
    // "TBA"/"Default" mean the map is not known yet (documented placeholder).
    mapName: mapName && !/^(tba|default|unknown)$/i.test(mapName) ? mapName.toLowerCase().replace(/^de_/, "") : null,
    team1Score: int(data["team1Score"]), team2Score: int(data["team2Score"]),
    winnerTeamId: match(data["winnerTeamId"], CITO_TEAM_ID),
    endsAt: iso(data["endsAt"]),
  } };
}

/** Delivery attempt header (1..3), recorded for diagnostics only. */
export function deliveryAttempt(header: string | null): number | null {
  const n = Number(header);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
}
