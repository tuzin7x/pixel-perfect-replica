import postgres from "postgres";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const credential = process.env.CREDENTIALS_DIRECTORY;
if (!credential) throw new Error("Credencial do canal do 7x indisponível.");
const url = (await readFile(join(credential, "events-dsn"), "utf8")).trim();
const db = postgres(url, { max: 1, idle_timeout: 0, connect_timeout: 8, prepare: false });
const datasets = new Set(["matches", "match_maps", "liquipedia_map_results", "teams", "tournaments", "pregame_opinions", "predictions",
  "ml_model_versions", "ml_runs", "shadow_forecasts", "fix_snapshots", "fix_paper_entries", "wallet_addresses",
  "wallet_positions", "wallet_trades", "shared_cache", "cito_live_state", "cito_live_players",
  "cito_live_odds", "cito_team_rank", "cito_polymarket_scope", "cito_room_match_facts", "cito_game_events", "sevenx_bot_decisions", "elite_wallets"]);
const clients = new Set<{ push(value: string): void; close(): void }>();
const pending = new Set<string>();
const liveFixtures = new Set<string>();
const fixtureNotification = /^live:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/;
const encoder = new TextEncoder();
let flush: ReturnType<typeof setTimeout> | undefined;
let liveFlush: ReturnType<typeof setTimeout> | undefined;
let sendingLive = false;
let lastLiveError = 0;

function sendLiveSoon() {
  if (!sendingLive && !liveFlush) liveFlush = setTimeout(sendLive, 90);
}

async function sendLive() {
  liveFlush = undefined;
  if (!clients.size) { liveFixtures.clear(); return; }
  const ids = [...liveFixtures];
  liveFixtures.clear();
  sendingLive = true;
  try {
    const rows = await db<{ payload: string }[]>`
      SELECT payload::text FROM sevenx_live_feed.matches(${ids}::uuid[])
    `;
    const frames = rows.filter(row => row.payload.length <= 16_000)
      .map(row => `event: match\ndata: ${row.payload}\n\n`).join("");
    if (frames) for (const client of clients) client.push(frames);
  } catch {
    if (Date.now() - lastLiveError > 30_000) {
      lastLiveError = Date.now();
      console.warn("Placar direto indisponível no canal do 7x.");
    }
  } finally {
    sendingLive = false;
    if (liveFixtures.size) sendLiveSoon();
  }
}

await db.listen("sevenx_native_change", (dataset) => {
  const live = fixtureNotification.exec(dataset);
  if (live) {
    if (clients.size && liveFixtures.size < 60) {
      liveFixtures.add(live[1]);
      sendLiveSoon();
    }
    return;
  }
  if (!datasets.has(dataset)) return;
  pending.add(dataset);
  if (!flush) flush = setTimeout(() => {
    for (const client of clients) for (const name of pending) client.push(`event: change\ndata: ${name}\n\n`);
    pending.clear();
    flush = undefined;
  }, 330);
});

Bun.serve({
  hostname: "127.0.0.1",
  port: 17650,
  idleTimeout: 0,
  async fetch(request) {
    if (request.method !== "GET" || new URL(request.url).pathname !== "/events") return new Response(null, { status: 404 });
    const bearer = request.headers.get("Authorization");
    if (!bearer?.startsWith("Bearer ") || bearer.length > 8192) return new Response(null, { status: 401 });
    if (clients.size >= 40) return new Response(null, { status: 503 });
    try {
      const verified = await fetch("http://127.0.0.1:17300/account_approvals?select=status&limit=1", {
        headers: { Authorization: bearer }, signal: AbortSignal.timeout(3000),
      });
      if (!verified.ok) return new Response(null, { status: verified.status === 401 ? 401 : 403 });
      const records = await verified.json() as { status: string }[];
      if (!records.some(record => record.status === "approved")) return new Response(null, { status: 403 });
    } catch {
      return new Response(null, { status: 503 });
    }
    if (clients.size >= 40 || request.signal.aborted) return new Response(null, { status: 503 });
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const heartbeat = setInterval(() => client.push(": heartbeat\n\n"), 15_000);
        const deadline = setTimeout(() => client.close(), 180_000);
        cleanup = () => {
          clearInterval(heartbeat);
          clearTimeout(deadline);
          clients.delete(client);
          request.signal.removeEventListener("abort", cleanup);
        };
        const client = {
          push(value: string) {
            if ((controller.desiredSize ?? 0) < -24) { client.close(); return; }
            try { controller.enqueue(encoder.encode(value)); } catch { cleanup(); }
          },
          close() { cleanup(); try { controller.close(); } catch { /* Already disconnected. */ } },
        };
        request.signal.addEventListener("abort", cleanup, { once: true });
        clients.add(client);
        client.push('event: ready\ndata: {"matchDeltas":true}\n\n');
      },
      cancel() { cleanup(); },
    });
    return new Response(stream, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  },
});
