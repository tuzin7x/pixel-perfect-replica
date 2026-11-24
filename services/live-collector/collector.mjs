#!/usr/bin/env node
// 7x Intelligence · coletor em tempo real (servidor do dono, 2026-11-23).
// Lê da blockchain Polygon os eventos OrderFilled das bolsas CLOB V2 da Polymarket, filtra os tokens dos jogos de
// CS2 que o 7x acompanha e envia os eventos brutos ao site. O site decodifica e valida tudo de novo.
// Sem dependências: Node 18+ (fetch nativo). Não guarda nenhuma chave de banco; só LIVE_INGEST_TOKEN.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const SITE = (process.env.SITE_URL || "https://screenshot-to-story-504.lovable.app").replace(/\/$/, "");
const RPC = process.env.POLYGON_RPC || "https://polygon-bor-rpc.publicnode.com";
// Push subscription (2026-11-24, "instantâneo"): the node sends each OrderFilled log the moment its block is out,
// instead of the collector asking every 1.5 s. The polling loop below stays as the backup (same logs are skipped).
const WS_RPC = process.env.POLYGON_WS || "wss://polygon-bor-rpc.publicnode.com";
const VERSION = "coletor-2.0.0";
const TOKEN = process.env.LIVE_INGEST_TOKEN || "";
const STATE_DIR = process.env.STATE_DIRECTORY || "/var/lib/7x-live";
const STATE = `${STATE_DIR}/last-block`;
const POLL_MS = Number(process.env.POLL_MS || 1500);
const MAX_RANGE = 10;
const TOPIC = "0xd543adfd945773f1a62f74f0ee55a5e3b9b1a28262980ba90b1a89f2ea84d8ee";
const EXCHANGES = [
  "0xe111180000d2663c0091e4f400237545b87b996b",
  "0xe2222d279d744050d28e00520010520000310f59",
  "0xe3333700ca9d93003f00f0f71f8515005f6c00aa",
];

const DRY = process.env.DRY_RUN === "1"; // test: watch every token and print instead of sending
if (!DRY && TOKEN.length < 24) { console.error("LIVE_INGEST_TOKEN ausente ou curto demais."); process.exit(1); }
mkdirSync(STATE_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
let rpcId = 0;
async function rpc(method, params) {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }), signal: AbortSignal.timeout(10_000) });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

let tokens = new Set();
let tokensAt = 0;
async function refreshTokens() {
  if (DRY) { tokensAt = Date.now(); return; }
  const res = await fetch(`${SITE}/api/public/live/tokens`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`tokens HTTP ${res.status}`);
  const j = await res.json();
  tokens = new Set(j.tokens || []);
  tokensAt = Date.now();
  log(`mercados acompanhados: ${tokens.size} tokens`);
}

const pending = [];
// Logs already sent (tx:logIndex), so the push and the backup polling never post the same log twice.
const sent = new Map();
const idOf = (l) => `${l.transactionHash}:${l.logIndex}`;
function remember(l) { sent.set(idOf(l), Date.now()); if (sent.size > 50_000) { const cut = Date.now() - 600_000; for (const [k, t] of sent) if (t < cut) sent.delete(k); } }
function take(l) {
  if (l.removed || sent.has(idOf(l)) || !(DRY || tokens.has(tokenOf(l)))) return false;
  remember(l);
  pending.push({ address: l.address, topics: l.topics, data: l.data, transactionHash: l.transactionHash, logIndex: l.logIndex,
    blockNumber: l.blockNumber, blockTimestamp: l.blockTimestamp });
  return true;
}
let flushing = null;
function flushSoon() {
  // One post at a time; logs arriving meanwhile go in the next post (a few ms later).
  if (flushing) return;
  flushing = (async () => { try { while (pending.length) await flush(); } catch (e) { log("envio:", e.message); } finally { flushing = null; } })();
}

function subscribe() {
  if (typeof WebSocket === "undefined") { log("WebSocket indisponível neste Node: só a consulta periódica"); return; }
  let ws;
  try { ws = new WebSocket(WS_RPC); } catch (e) { log("assinatura:", e.message); setTimeout(subscribe, 3000); return; }
  let alive = Date.now();
  const watchdog = setInterval(() => { if (Date.now() - alive > 30_000) { try { ws.close(); } catch { /* reopen below */ } } }, 5000);
  ws.onopen = () => {
    ws.send(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_subscribe", params: ["logs", { address: EXCHANGES, topics: [TOPIC] }] }));
    ws.send(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "eth_subscribe", params: ["newHeads"] }));
    log("assinatura em tempo real ligada");
  };
  ws.onmessage = (ev) => {
    alive = Date.now();
    let m; try { m = JSON.parse(typeof ev.data === "string" ? ev.data : ev.data.toString()); } catch { return; }
    const r = m?.params?.result;
    if (!r || !r.transactionHash) return; // heads only keep the watchdog alive
    if (take(r)) flushSoon();
  };
  ws.onclose = () => { clearInterval(watchdog); log("assinatura caiu; reconectando"); setTimeout(subscribe, 2000); };
  ws.onerror = () => { try { ws.close(); } catch { /* onclose reconnects */ } };
}

async function flush() {
  if (DRY) {
    const newest = Math.max(...pending.map((l) => Number(BigInt(l.blockTimestamp || "0x0")) * 1000));
    log(`[teste] ${pending.length} apostas lidas da blockchain · atraso ${((Date.now() - newest) / 1000).toFixed(1)} s`);
    pending.length = 0;
    return;
  }
  while (pending.length) {
    const batch = pending.slice(0, 500);
    const res = await fetch(`${SITE}/api/public/live/fills`, { method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ logs: batch }), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`fills HTTP ${res.status}`);
    const j = await res.json();
    pending.splice(0, batch.length);
    const newest = Math.max(...batch.map((l) => Number(BigInt(l.blockTimestamp || "0x0")) * 1000));
    log(`enviados ${batch.length} · gravados ${j.stored} · jogos ${j.matches?.length ?? 0} · atraso ${newest ? ((Date.now() - newest) / 1000).toFixed(1) + " s" : "<1 s (bloco sem horário)"}`);
  }
}

function tokenOf(l) {
  const d = l.data || "0x";
  return d.length >= 2 + 128 ? BigInt("0x" + d.slice(2 + 64, 2 + 128)).toString() : "";
}

let last = Number(readFileSafe() || 0);
function readFileSafe() { try { return readFileSync(STATE, "utf8").trim(); } catch { return ""; } }

async function main() {
  log(`coletor 7x ${VERSION} iniciado · site ${SITE} · rpc ${RPC} · push ${WS_RPC}`);
  try { await refreshTokens(); } catch (e) { log("tokens:", e.message); }
  subscribe();
  for (;;) {
    try {
      if (Date.now() - tokensAt > 60_000) await refreshTokens();
      // One block behind the reported head: the public RPC is load-balanced and a lagging node answers
      // "invalid block range" for the newest block (~2 s of margin, no retry pause).
      const head = Number(BigInt(await rpc("eth_blockNumber", []))) - 1;
      if (!last || head - last > 600) last = head - 2; // first run or long outage: start near the head (the 1-min collector covers the gap)
      if (head > last) {
        const from = last + 1, to = Math.min(head, last + MAX_RANGE);
        const logs = await rpc("eth_getLogs", [{ fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16), address: EXCHANGES, topics: [TOPIC] }]);
        for (const l of logs) take(l);
        if (pending.length) { flushSoon(); await flushing; }
        last = to;
        writeFileSync(STATE, String(last));
        if (to < head) continue; // catching up: no pause
      }
    } catch (e) {
      const transient = /invalid block range|header not found/i.test(e.message);
      if (!transient) log("erro:", e.message, "· tentando de novo");
      await sleep(transient ? 400 : 3000);
    }
    await sleep(POLL_MS);
  }
}
main();
