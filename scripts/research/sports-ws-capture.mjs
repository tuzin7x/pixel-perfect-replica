#!/usr/bin/env node
/**
 * Read-only capture of Polymarket's public Sports channel (wss://sports-api.polymarket.com/ws), to
 * confirm the REAL CS2 message contract and the broadcast volume before relying on it (R52;
 * docs/research/live-log-fontes-2026-11-14.md). No key, no subscription message (the channel is a
 * broadcast), answers the server's "ping" with "pong". Keeps every message that looks like CS2
 * (score "<r>-<r>|<m>-<m>|Bo<N>" or a cs2/csgo league), the per-minute volume of everything, how
 * often each field and league appears, and a few messages of other sports for the shape.
 * Usage (Node 22+ or Bun): node scripts/research/sports-ws-capture.mjs [seconds=180] > sports-ws-cs2.json
 * (also run by cs2-ml.yml job=sports-capture on the owner's runner).
 */
const seconds = Math.min(Math.max(Number(process.argv[2]) || 180, 10), 1800);
const CS2_SCORE = /^\d{1,3}-\d{1,3}\|\d-\d\|Bo[135]$/;
const started = Date.now();
const minutes = new Map();
const fields = new Map();
const leagues = new Map();
const cs2 = [];
const others = [];
let total = 0, done = false;
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
const ws = new WebSocket("wss://sports-api.polymarket.com/ws");
const finish = (why) => {
  if (done) return;
  done = true;
  try { ws.close(); } catch { /* already closed */ }
  process.stdout.write(JSON.stringify({ capturedAt: new Date(started).toISOString(), seconds, stoppedBy: why, totalFrames: total,
    perMinute: [...minutes.entries()].map(([m, v]) => ({ minute: m, frames: v.frames, bytes: v.bytes })),
    fields: Object.fromEntries([...fields.entries()].sort((a, b) => b[1] - a[1])),
    leagues: Object.fromEntries([...leagues.entries()].sort((a, b) => b[1] - a[1])),
    cs2Messages: cs2, otherSamples: others }, null, 1) + "\n", () => process.exit(0));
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
    for (const k of Object.keys(one)) bump(fields, k);
    const league = String(one.leagueAbbreviation ?? "").toLowerCase();
    bump(leagues, league || "(sem liga)");
    if (CS2_SCORE.test(String(one.score ?? "")) || league === "cs2" || league === "csgo") {
      if (cs2.length < 3000) cs2.push({ receivedAt: new Date().toISOString(), message: one });
    } else if (others.length < 12) others.push(one);
  }
};
ws.onerror = () => finish("error");
ws.onclose = () => finish("closed_by_server");
setTimeout(() => finish("time"), seconds * 1000);
