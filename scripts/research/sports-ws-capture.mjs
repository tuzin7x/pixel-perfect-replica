#!/usr/bin/env node
/**
 * Read-only capture of Polymarket's public Sports channel (wss://sports-api.polymarket.com/ws), to
 * confirm the REAL CS2 message contract and the broadcast volume before relying on it (R52;
 * docs/research/live-log-fontes-2026-11-14.md). No key, no subscription message (the channel is a
 * broadcast), answers the server's "ping" with "pong". Keeps only messages that look like CS2
 * (score "<r>-<r>|<m>-<m>|Bo<N>" or a cs2/csgo league) plus the per-minute volume of everything.
 * Usage (Node 22+, on your own computer): node scripts/research/sports-ws-capture.mjs [seconds=180] > sports-ws-cs2.json
 */
const seconds = Math.min(Math.max(Number(process.argv[2]) || 180, 10), 1800);
const CS2_SCORE = /^\d{1,3}-\d{1,3}\|\d-\d\|Bo[135]$/;
const started = Date.now();
const minutes = new Map();
const cs2 = [];
let total = 0;
const ws = new WebSocket("wss://sports-api.polymarket.com/ws");
const finish = (why) => {
  try { ws.close(); } catch { /* closed */ }
  process.stdout.write(JSON.stringify({ capturedAt: new Date(started).toISOString(), seconds, stoppedBy: why, totalFrames: total,
    perMinute: [...minutes.entries()].map(([m, v]) => ({ minute: m, frames: v.frames, bytes: v.bytes })), cs2Messages: cs2 }, null, 1) + "\n");
  process.exit(0);
};
ws.onmessage = (e) => {
  const data = typeof e.data === "string" ? e.data : "";
  total++;
  const m = Math.floor((Date.now() - started) / 60_000);
  const v = minutes.get(m) ?? { frames: 0, bytes: 0 };
  v.frames++; v.bytes += data.length; minutes.set(m, v);
  if (data === "ping") { ws.send("pong"); return; }
  let msg;
  try { msg = JSON.parse(data); } catch { return; }
  for (const one of Array.isArray(msg) ? msg : [msg]) {
    if (!one || typeof one !== "object") continue;
    const league = String(one.leagueAbbreviation ?? "").toLowerCase();
    if (CS2_SCORE.test(String(one.score ?? "")) || league === "cs2" || league === "csgo")
      if (cs2.length < 2000) cs2.push({ receivedAt: new Date().toISOString(), message: one });
  }
};
ws.onerror = () => finish("error");
ws.onclose = () => finish("closed_by_server");
setTimeout(() => finish("time"), seconds * 1000);
