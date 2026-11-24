/**
 * Real-time fills (owner 2026-11-23): the owner's collector server reads Polymarket OrderFilled logs on Polygon and
 * posts them here. The server keeps the trust: it decodes the raw logs itself (`polymarket/live-fill-decode.ts`),
 * keeps only tokens of CS2 markets linked to a live or upcoming fixture, and writes `live_fills` (append-only,
 * migration 0193). The collector holds no database key, only LIVE_INGEST_TOKEN.
 */
import { decodeOrderFilled, type RawLog } from "./polymarket/live-fill-decode";

type Db = any;
export interface LiveToken { tokenId: string; conditionId: string; outcomeIndex: number; outcome: string | null; matchId: string }

/** Constant-time check of `Authorization: Bearer <LIVE_INGEST_TOKEN>`; null = allowed. */
export async function authLiveIngest(request: Request): Promise<Response | null> {
  const secret = process.env.LIVE_INGEST_TOKEN;
  if (!secret || secret.length < 24) return Response.json({ status: "disabled", reason: "LIVE_INGEST_TOKEN ausente" }, { status: 503 });
  const got = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { createHash, timingSafeEqual } = await import("node:crypto");
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(got), h(secret)) ? null : Response.json({ status: "unauthorized" }, { status: 401 });
}

/** Tokens of the CS2 markets linked to fixtures that are live, start within 24 h or ended in the last 3 h. */
export async function liveTokenMap(db: Db, now = Date.now()): Promise<LiveToken[]> {
  const { listIntegrityMatches } = await import("./integrity-monitor.server");
  const rows = (await listIntegrityMatches(db, now)).filter((r) =>
    r.status === "live" || (r.kickoffMs <= now + 24 * 3_600_000 && r.kickoffMs >= now - 6 * 3_600_000));
  const ids = rows.map((r) => r.matchId);
  if (!ids.length) return [];
  const { data: links } = await db.from("match_market_links").select("match_id,condition_id").in("match_id", ids).limit(1000);
  const byCond = new Map<string, string>((links ?? []).map((l: any) => [String(l.condition_id).toLowerCase(), l.match_id as string]));
  const conds = [...byCond.keys()];
  const { fetchTerminalMarketIdentities } = await import("./terminal-market-identity.server");
  const out: LiveToken[] = [];
  for (let i = 0; i < conds.length; i += 20) {
    const ids20 = await fetchTerminalMarketIdentities(conds.slice(i, i + 20), now).catch(() => []);
    for (const m of ids20) {
      m.clobTokenIds.forEach((t, k) => out.push({ tokenId: t, conditionId: m.conditionId.toLowerCase(), outcomeIndex: k, outcome: m.outcomes[k] ?? null, matchId: byCond.get(m.conditionId.toLowerCase())! }));
    }
  }
  return out;
}

export async function liveTokenMapCached(db: Db) {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached("live-token-map-v1", { ttlMs: 60_000, staleMs: 10 * 60_000 }, () => liveTokenMap(db));
}

export const MAX_LOGS_PER_POST = 2000;

/** Decode, keep linked CS2 tokens, store once. Returns the fixtures that received new fills. */
export async function ingestLiveLogs(db: Db, logs: RawLog[], now = Date.now()) {
  const tokens = await liveTokenMapCached(db);
  const byToken = new Map(tokens.map((t) => [t.tokenId, t]));
  const rows = [];
  let decoded = 0;
  for (const log of logs.slice(0, MAX_LOGS_PER_POST)) {
    const f = decodeOrderFilled(log);
    if (!f) continue;
    decoded++;
    const t = byToken.get(f.tokenId);
    if (!t) continue;
    rows.push({
      tx_hash: f.txHash, log_index: f.logIndex, block_number: f.blockNumber,
      block_time: f.blockTime ? new Date(f.blockTime).toISOString() : null,
      exchange: f.exchange, wallet: f.wallet, side: f.side, token_id: f.tokenId,
      condition_id: t.conditionId, outcome_index: t.outcomeIndex, outcome: t.outcome,
      size: f.size, price: Math.min(1, f.price), usd: f.usd, fee_usd: f.feeUsd, match_id: t.matchId,
      source_url: `https://polygonscan.com/tx/${f.txHash}`, fetched_at: new Date(now).toISOString(),
    });
  }
  if (!rows.length) return { received: logs.length, decoded, stored: 0, matches: [] as string[], rows };
  const { error } = await db.from("live_fills").upsert(rows, { onConflict: "tx_hash,log_index", ignoreDuplicates: true });
  if (error) throw new Error("live_fills: " + error.message);
  return { received: logs.length, decoded, stored: rows.length, matches: [...new Set(rows.map((r) => r.match_id as string))], rows };
}

/**
 * Collector heartbeat (owner 2026-11-24): the collector asks for its token list every minute even when no one is
 * betting, so that request is its sign of life. One row of `shared_cache` (a cache, not a ledger) holds the last call.
 */
export const COLLECTOR_HEARTBEAT_KEY = "collector-heartbeat-v1";
export const COLLECTOR_STALE_MS = 5 * 60_000;
export async function noteCollectorHeartbeat(db: Db, tokens: number, now = Date.now()) {
  await db.from("shared_cache").upsert({ key: COLLECTOR_HEARTBEAT_KEY, payload: { tokens }, computed_at: new Date(now).toISOString() }, { onConflict: "key" });
}
export async function readCollectorHeartbeat(db: Db): Promise<number | null> {
  const { data } = await db.from("shared_cache").select("computed_at").eq("key", COLLECTOR_HEARTBEAT_KEY).maybeSingle();
  return data?.computed_at ? Date.parse(data.computed_at) : null;
}

/** Collector health for the admin screen: last fill received and the delay from block to storage. */
export async function readLiveHealth(db: Db) {
  const { data } = await db.from("live_fills").select("block_time,received_at").order("received_at", { ascending: false }).limit(200);
  const rows = (data ?? []).filter((r: any) => r.block_time);
  const delays = rows.map((r: any) => (Date.parse(r.received_at) - Date.parse(r.block_time)) / 1000).sort((a: number, b: number) => a - b);
  const beat = await readCollectorHeartbeat(db).catch(() => null);
  return {
    lastHeartbeatAt: beat !== null ? new Date(beat).toISOString() : null,
    collectorUp: beat !== null && Date.now() - beat < COLLECTOR_STALE_MS,
    lastReceivedAt: data?.[0]?.received_at ?? null,
    medianDelayS: delays.length ? Math.round(delays[Math.floor(delays.length / 2)]!) : null,
    samples: delays.length,
  };
}
