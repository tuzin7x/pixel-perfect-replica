#!/usr/bin/env node
// 7x Intelligence · coletor em tempo real (servidor do dono, 2026-11-23).
// Lê da blockchain Polygon os eventos OrderFilled das bolsas CLOB V2 da Polymarket, filtra os tokens dos jogos de
// CS2 que o 7x acompanha e envia os eventos brutos ao site. O site decodifica e valida tudo de novo.
// Sem dependências: Node 18+ (fetch nativo). Não guarda nenhuma chave de banco; só LIVE_INGEST_TOKEN.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const SITE = (process.env.SITE_URL || "https://screenshot-to-story-504.lovable.app").replace(/\/$/, "");
const RPC = process.env.POLYGON_RPC || "https://polygon-bor-rpc.publicnode.com";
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
    log(`enviados ${batch.length} · gravados ${j.stored} · jogos ${j.matches?.length ?? 0} · atraso ${newest ? ((Date.now() - newest) / 1000).toFixed(1) + " s" : "?"}`);
  }
}

function tokenOf(l) {
  const d = l.data || "0x";
  return d.length >= 2 + 128 ? BigInt("0x" + d.slice(2 + 64, 2 + 128)).toString() : "";
}

let last = Number(readFileSafe() || 0);
function readFileSafe() { try { return readFileSync(STATE, "utf8").trim(); } catch { return ""; } }

async function main() {
  log(`coletor 7x iniciado · site ${SITE} · rpc ${RPC}`);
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
        for (const l of logs) if (DRY || tokens.has(tokenOf(l))) pending.push({ address: l.address, topics: l.topics, data: l.data,
          transactionHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, blockTimestamp: l.blockTimestamp });
        if (pending.length) await flush();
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
