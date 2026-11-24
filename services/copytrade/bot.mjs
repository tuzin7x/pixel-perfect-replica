#!/usr/bin/env node
// 7x Intelligence · copytrade em tempo real (servidor do dono em Estocolmo, 2026-11-24).
// Vê a compra de uma carteira seguida no Bitcoin 5 minutos e manda a ordem na hora, com a chave que fica SÓ neste
// servidor (/etc/7x-copytrade.env). O site liga/desliga (Operações › Copytrade), escolhe as carteiras e os limites e
// mostra cada cópia; ele nunca recebe a chave. Duas fontes, a mais rápida vence:
//   1) canal de negociações em tempo real da Polymarket (RTDS), que publica o negócio no momento do casamento;
//   2) a blockchain Polygon (OrderFilled das bolsas CLOB V2), filtrada pelos endereços seguidos, como reserva.
// Modo TESTE por padrão (LIVE_MODE=test): decide tudo e registra no site como "teria comprado", sem mandar ordem.
// Ordem real só com LIVE_MODE=live no servidor E "Ordens reais" + "Copytrade real" ligados no site, dentro dos limites,
// e com a Polymarket dizendo que este servidor pode operar (geoblock). Nada disso é contornado.
import WebSocketPkg from "ws";

const VERSION = "copytrade-1.3.0";
const SITE = (process.env.SITE_URL || "https://screenshot-to-story-504.lovable.app").replace(/\/$/, "");
const TOKEN = process.env.LIVE_INGEST_TOKEN || "";
const RPC = process.env.POLYGON_RPC || "https://polygon-bor-rpc.publicnode.com";
const RTDS = process.env.RTDS_URL || "wss://ws-live-data.polymarket.com";
const LIVE = process.env.LIVE_MODE === "live";
const PK = (process.env.POLYMARKET_PRIVATE_KEY || "").trim();
const FUNDER = (process.env.POLYMARKET_FUNDER_ADDRESS || "").trim();
// 1 = e-mail/Google (proxy), 2 = MetaMask (safe), 3 = new Polymarket "deposit wallet" (POLY_1271).
let SIG_TYPE = Number(process.env.POLYMARKET_SIGNATURE_TYPE || 1);
const CLOB = "https://clob.polymarket.com";
const GAMMA = "https://gamma-api.polymarket.com";
const TOPIC = "0xd543adfd945773f1a62f74f0ee55a5e3b9b1a28262980ba90b1a89f2ea84d8ee";
const EXCHANGES = ["0xe111180000d2663c0091e4f400237545b87b996b", "0xe2222d279d744050d28e00520010520000310f59", "0xe3333700ca9d93003f00f0f71f8515005f6c00aa"];
const WS = globalThis.WebSocket ?? WebSocketPkg;

if (TOKEN.length < 24) { console.error("LIVE_INGEST_TOKEN ausente ou curto demais."); process.exit(1); }
const keyOk = /^(0x)?[0-9a-fA-F]{64}$/.test(PK) && /^0x[0-9a-fA-F]{40}$/.test(FUNDER);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const lc = (s) => String(s ?? "").toLowerCase();

// ---------- site ----------
async function site(path, body, timeoutMs = 8000) {
  const res = await fetch(`${SITE}/api/public/exec/${path}`, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(timeoutMs) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} HTTP ${res.status} ${j.reason ?? ""}`);
  return j;
}

// ---------- wallet (key only here) ----------
let clob = null, signer = null;
async function client() {
  if (clob) return clob;
  if (!keyOk) throw new Error("chave não configurada neste servidor");
  const { ClobClient } = await import("@polymarket/clob-client-v2");
  const { createWalletClient, http } = await import("viem");
  const { privateKeyToAccount } = await import("viem/accounts");
  const { polygon } = await import("viem/chains");
  const account = privateKeyToAccount((PK.startsWith("0x") ? PK : "0x" + PK));
  const wallet = createWalletClient({ account, chain: polygon, transport: http() });
  const l1 = new ClobClient({ host: CLOB, chain: 137, signer: wallet, signatureType: SIG_TYPE, funderAddress: FUNDER });
  const creds = await l1.createOrDeriveApiKey();
  clob = new ClobClient({ host: CLOB, chain: 137, signer: wallet, creds, signatureType: SIG_TYPE, funderAddress: FUNDER });
  signer = account.address;
  return clob;
}
// ---------- other accounts on this robot (owner 2026-11-24) ----------
// Each user pastes the key once on the site; the browser seals it with THIS robot's public key, so only this server
// can open it. The private half of the robot key never leaves this machine (/var/lib/7x-copytrade, root only).
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, constants as cryptoConstants } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const ROBOT_DIR = process.env.ROBOT_KEY_DIR || "/var/lib/7x-copytrade";
let robotPriv = null, robotPub = null;
// Accounts Polymarket asked to sign as "deposit wallet" (type 3), kept on disk so a restart never repeats the refused
// first attempt (each one costs a refused order, a new API key and a resend: ~10 s on the first sale).
const DEPOSIT_FILE = `${ROBOT_DIR}/deposit-wallets.json`;
function depositSet() { try { return new Set(JSON.parse(readFileSync(DEPOSIT_FILE, "utf8"))); } catch { return new Set(); } }
function rememberDeposit(funder) {
  try { const s = depositSet(); s.add(lc(funder)); mkdirSync(ROBOT_DIR, { recursive: true, mode: 0o700 }); writeFileSync(DEPOSIT_FILE, JSON.stringify([...s]), { mode: 0o600 }); } catch { /* next time */ }
}
function robotKeys() {
  if (robotPriv) return { id: robotPub.id, spki: robotPub.spki };
  const file = `${ROBOT_DIR}/robot-key.pem`;
  mkdirSync(ROBOT_DIR, { recursive: true, mode: 0o700 });
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
    writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  }
  robotPriv = createPrivateKey(readFileSync(file));
  const pubDer = createPublicKey(robotPriv).export({ type: "spki", format: "der" });
  robotPub = { spki: Buffer.from(pubDer).toString("base64"), id: createHash("sha256").update(pubDer).digest("hex").slice(0, 16) };
  return { id: robotPub.id, spki: robotPub.spki };
}

const others = new Map(); // userId -> { stamp, pk, funder, sig, clob, signer, keyOk, balanceUsd }
function openSealed(b64) {
  const raw = privateDecrypt({ key: robotPriv, padding: cryptoConstants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(b64, "base64"));
  return JSON.parse(raw.toString("utf8"));
}
function syncAccounts(list) {
  const seen = new Set();
  for (const a of Array.isArray(list) ? list : []) {
    if (!a?.userId) continue;
    seen.add(a.userId);
    const cur = others.get(a.userId);
    if (cur && cur.stamp === a.updatedAt) continue;
    let pk = "", funder = String(a.funder || ""), sig = Number(a.signatureType ?? 1), ok = false;
    try {
      if (a.keyId === robotKeys().id) { const o = openSealed(a.sealed); pk = String(o.k || "").trim(); funder = String(o.f || funder).trim(); sig = Number(o.s ?? sig); }
      ok = /^(0x)?[0-9a-fA-F]{64}$/.test(pk) && /^0x[0-9a-fA-F]{40}$/.test(funder);
    } catch { ok = false; }
    if (ok && depositSet().has(lc(funder))) sig = 3;
    others.set(a.userId, { stamp: a.updatedAt, pk, funder, sig, clob: null, signer: null, keyOk: ok, balanceUsd: null });
    log(`conta ${a.userId.slice(0, 8)}…: ${ok ? "chave lida" : "chave NÃO lida (peça para colar de novo no site)"}`);
  }
  for (const id of [...others.keys()]) if (!seen.has(id)) { others.delete(id); log(`conta ${id.slice(0, 8)}… removida`); }
}
async function clientOf(acc) {
  if (acc.clob) return acc.clob;
  const { ClobClient } = await import("@polymarket/clob-client-v2");
  const { createWalletClient, http } = await import("viem");
  const { privateKeyToAccount } = await import("viem/accounts");
  const { polygon } = await import("viem/chains");
  const account = privateKeyToAccount(acc.pk.startsWith("0x") ? acc.pk : "0x" + acc.pk);
  const wallet = createWalletClient({ account, chain: polygon, transport: http() });
  const l1 = new ClobClient({ host: CLOB, chain: 137, signer: wallet, signatureType: acc.sig, funderAddress: acc.funder });
  const creds = await l1.createOrDeriveApiKey();
  acc.clob = new ClobClient({ host: CLOB, chain: 137, signer: wallet, creds, signatureType: acc.sig, funderAddress: acc.funder });
  acc.signer = account.address;
  return acc.clob;
}

const tickCache = new Map();
// Polymarket refuses older account types for deposit-wallet accounts ("maker address not allowed, please use the
// deposit wallet flow"): switch that account to type 3 (POLY_1271) once and resend the same order.
const wantsDepositWallet = (x) => /deposit wallet/i.test(String(x?.error ?? x?.errorMsg ?? x?.message ?? x ?? ""));
async function sendFak(tokenId, side, amountUsd, limitPrice, acc = null) {
  const cur = acc ? acc.sig : SIG_TYPE;
  let res;
  try { res = await sendFakOnce(tokenId, side, amountUsd, limitPrice, acc); } catch (e) { if (!wantsDepositWallet(e) || cur === 3) throw e; res = { error: e.message }; }
  if (!wantsDepositWallet(res) || cur === 3) return res;
  log(`conta ${acc ? "extra" : "principal"}: Polymarket pediu "deposit wallet"; mudando para o tipo 3 e reenviando`);
  if (acc) { acc.sig = 3; acc.clob = null; } else { SIG_TYPE = 3; clob = null; }
  rememberDeposit(acc ? acc.funder : FUNDER);
  return sendFakOnce(tokenId, side, amountUsd, limitPrice, acc);
}
async function sendFakOnce(tokenId, side, amountUsd, limitPrice, acc = null) {
  const c = acc ? await clientOf(acc) : await client();
  const { OrderType, Side } = await import("@polymarket/clob-client-v2");
  let meta = tickCache.get(tokenId);
  if (!meta) { meta = await Promise.all([c.getTickSize(tokenId), c.getNegRisk(tokenId)]); tickCache.set(tokenId, meta); }
  const amount = side === "BUY" ? amountUsd : Math.floor((amountUsd / limitPrice) * 100) / 100;
  return c.createAndPostMarketOrder({ tokenID: tokenId, price: limitPrice, amount, side: side === "BUY" ? Side.BUY : Side.SELL, orderType: OrderType.FAK },
    { tickSize: meta[0], negRisk: meta[1] }, OrderType.FAK);
}
function statusOf(res) {
  if (!res || res.error || res.success === false || (res.errorMsg && String(res.errorMsg).length)) return "rejected";
  const st = lc(res.status);
  if (st === "matched") return "filled";
  if (st === "unmatched") return "cancelled";
  return "submitted";
}
const fills = (res, side) => {
  const making = Number(res?.makingAmount), taking = Number(res?.takingAmount);
  return { filledSize: side === "BUY" ? (Number.isFinite(taking) ? taking : null) : (Number.isFinite(making) ? making : null),
    avgPrice: side === "BUY" && making > 0 && taking > 0 ? making / taking : null };
};

// ---------- state from the site ----------
let cfg = null, cfgAt = 0, spentLocal = 0;
let geo = { blocked: null, country: null, region: null }, balanceUsd = null;
const feeds = { rtds: "conectando", chain: "conectando", rtdsLastMsg: 0, copies: 0, lastLatencyMs: null };
async function refreshGeo() {
  try { const r = await fetch("https://polymarket.com/api/geoblock", { signal: AbortSignal.timeout(5000) }); const j = await r.json(); geo = { blocked: typeof j.blocked === "boolean" ? j.blocked : null, country: j.country ?? null, region: j.region ?? null }; }
  catch { geo = { blocked: null, country: null, region: null }; }
  if (keyOk) {
    // The CLOB caches the balance/allowance: ask it to re-read the chain first, or a fresh deposit shows 0.
    try { const c = await client(); await c.updateBalanceAllowance({ asset_type: "COLLATERAL" }).catch(() => undefined); const b = await c.getBalanceAllowance({ asset_type: "COLLATERAL" }); balanceUsd = b?.balance != null ? Number(b.balance) / 1e6 : null; } catch { /* next round */ }
    // Fallback: the collateral (pUSD) held by the funder on Polygon, read from the chain.
    if (!(balanceUsd > 0)) {
      try {
        const { getContractConfig } = await import("@polymarket/clob-client-v2");
        const token = getContractConfig(137).collateral;
        const raw = await rpc("eth_call", [{ to: token, data: "0x70a08231" + FUNDER.slice(2).toLowerCase().padStart(64, "0") }, "latest"]);
        const v = Number(BigInt(raw)) / 1e6;
        if (Number.isFinite(v)) balanceUsd = v;
      } catch { /* next round */ }
    }
  }
}
async function balanceOf(c, funder) {
  let v = null;
  try { await c.updateBalanceAllowance({ asset_type: "COLLATERAL" }).catch(() => undefined); const b = await c.getBalanceAllowance({ asset_type: "COLLATERAL" }); v = b?.balance != null ? Number(b.balance) / 1e6 : null; } catch { /* below */ }
  if (!(v > 0)) {
    try {
      const { getContractConfig } = await import("@polymarket/clob-client-v2");
      const raw = await rpc("eth_call", [{ to: getContractConfig(137).collateral, data: "0x70a08231" + funder.slice(2).toLowerCase().padStart(64, "0") }, "latest"]);
      const x = Number(BigInt(raw)) / 1e6;
      if (Number.isFinite(x)) v = x;
    } catch { /* next round */ }
  }
  return v;
}
async function refreshOthers() {
  for (const acc of others.values()) if (acc.keyOk) { try { acc.balanceUsd = await balanceOf(await clientOf(acc), acc.funder); } catch { /* next round */ } }
}
async function pullConfig() {
  const next = await site("config", { mode: LIVE ? "real" : "teste", keyOk, signer, funder: keyOk ? FUNDER : null, geo, balanceUsd, version: VERSION,
    feeds: { rtds: feeds.rtds, chain: feeds.chain, copies: feeds.copies, lastLatencyMs: feeds.lastLatencyMs, btcTokens: btc.size },
    robotKey: robotKeys(),
    accounts: [...others.entries()].map(([userId, a]) => ({ userId, keyOk: a.keyOk, signer: a.signer, funder: a.keyOk ? a.funder : null, balanceUsd: a.balanceUsd })) });
  cfg = next; cfgAt = Date.now(); spentLocal = 0;
  syncAccounts(cfg.accounts);
  follows = new Set(cfg.follows ?? []);
  for (const q of cfg.queued ?? []) void manual(q);
}

// ---------- Bitcoin 5-minute markets (they roll every 300 s) ----------
const btc = new Map(); // tokenId -> { slug, outcome, conditionId }
async function refreshBtc() {
  const now = Math.floor(Date.now() / 1000), base = now - (now % 300);
  for (const ts of [base - 300, base, base + 300, base + 600]) {
    const slug = `btc-updown-5m-${ts}`;
    if ([...btc.values()].some((m) => m.slug === slug)) continue;
    try {
      const r = await fetch(`${GAMMA}/events?slug=${slug}`, { signal: AbortSignal.timeout(6000) });
      const ev = (await r.json())?.[0];
      const m = ev?.markets?.[0];
      if (!m) continue;
      const tokens = JSON.parse(m.clobTokenIds ?? "[]"), outcomes = JSON.parse(m.outcomes ?? "[]");
      tokens.forEach((t, i) => btc.set(String(t), { slug, outcome: outcomes[i] ?? null, conditionId: lc(m.conditionId), endTs: ts + 300 }));
    } catch { /* retry next round */ }
  }
  for (const [t, m] of btc) if (m.endTs < now - 600) btc.delete(t);
}

// ---------- copy decision ----------
let follows = new Set();
const seen = new Map(); // dedupe across both feeds
async function onTrade(t) {
  // t: { wallet, tokenId, side, price, usd, tx, ts, source }
  if (t.side !== "BUY" || !follows.has(t.wallet)) return;
  const mkt = btc.get(t.tokenId);
  const markets = cfg?.markets ?? ["btc5m"];
  if (!mkt || !markets.includes("btc5m")) return;
  const key = `${t.tx}|${t.wallet}|${t.tokenId}`;
  if (seen.has(key)) return;
  seen.set(key, Date.now());
  const detectedAt = Date.now();
  const s = cfg?.settings;
  if (!s || Date.now() - cfgAt > 15_000) return log("sem configuração recente do site; cópia ignorada", key);
  const reasons = [];
  if (!cfg.switches.realTrading) reasons.push("Ordens reais desligadas no site.");
  if (!cfg.switches.copytradeReal) reasons.push("Copytrade real desligado no site.");
  if (!keyOk) reasons.push("Chave não configurada no servidor.");
  if (geo.blocked !== false) reasons.push(geo.blocked ? `A Polymarket bloqueia ordens a partir deste servidor (${geo.country}).` : "País não confirmado pela Polymarket.");
  if (t.usd < s.copyMinSourceUsd) return; // too small to copy: not even recorded
  const ageS = Math.round((Date.now() - t.ts) / 1000);
  if (ageS > s.maxSignalAgeS) reasons.push(`Sinal velho demais (${ageS} s).`);
  const left = s.maxDayCents - cfg.spentTodayCents - spentLocal;
  const amountCents = Math.min(s.maxOrderCents, left);
  if (amountCents < 100) reasons.push("Limite do dia atingido.");
  const limit = Math.min(s.maxPrice, Math.round((t.price + s.maxPriceDrift) * 100) / 100);
  if (!(limit > 0 && limit < 1) || t.price > s.maxPrice) reasons.push(`Preço acima do máximo (${Math.round(s.maxPrice * 100)}¢).`);
  const base = { kind: "copy", idempotencyKey: `vps:${t.tx}:${t.wallet}:${t.tokenId}`.slice(0, 200), sourceRef: `${t.wallet}@${t.tx}`, tokenId: t.tokenId,
    conditionId: mkt.conditionId, outcome: mkt.outcome, side: "BUY", limitPrice: limit, amountCents: Math.max(1, amountCents), marketSlug: mkt.slug,
    detectedAt, geo };
  if (reasons.length || !LIVE) {
    const why = reasons.length ? reasons.join(" ") : `Modo teste: teria comprado ${mkt.outcome} por US$ ${(amountCents / 100).toFixed(2)} até ${Math.round(limit * 100)}¢.`;
    log("não enviada:", why, `(${t.source}, ${Date.now() - t.ts} ms após o negócio)`);
    return site("report", { ...base, status: "discarded", reason: why, response: { latencyMs: Date.now() - t.ts, source: t.source } }).catch((e) => log("relato falhou:", e.message));
  }
  spentLocal += amountCents;
  let res;
  const sentAt = Date.now();
  try { res = await sendFak(t.tokenId, "BUY", amountCents / 100, limit); } catch (e) { res = { error: e.message }; }
  const status = statusOf(res);
  if (status === "rejected" || status === "cancelled") spentLocal -= amountCents;
  feeds.copies++; feeds.lastLatencyMs = sentAt - t.ts;
  log(`CÓPIA ${status}: ${mkt.outcome} US$ ${(amountCents / 100).toFixed(2)} até ${Math.round(limit * 100)}¢ · ${sentAt - t.ts} ms após o negócio (${t.source})`, res?.errorMsg || res?.error || "");
  await site("report", { ...base, status, sentAt, clobOrderId: res?.orderID ?? null, ...fills(res, "BUY"), reason: res?.errorMsg || res?.error || null,
    response: { ...res, latencyMs: sentAt - t.ts, source: t.source } }).catch((e) => log("relato falhou:", e.message));
}

// ---------- manual orders queued on the site ----------
const claiming = new Set();
// ---------- instant manual orders (long-poll, 1.3.0) ----------
// One request always open on the site: an order is handed over (already claimed) the moment it is queued.
async function waitLoop() {
  for (;;) {
    const principalReady = LIVE && keyOk && geo.blocked === false;
    const readyUsers = LIVE && geo.blocked === false ? [...others.entries()].filter(([, a]) => a.keyOk).map(([u]) => u) : [];
    try {
      const r = await site("wait", { principalReady, readyUsers, holdMs: 20_000 }, 25_000);
      if (r.order) void execute(r.order, Date.now());
      else if (!principalReady && !readyUsers.length) await sleep(2000);
    } catch (e) { log("espera:", e.message); await sleep(1500); }
  }
}
async function execute(q, t0) {
  const principal = !q.userId || q.userId === cfg?.principalUserId;
  const acc = principal ? null : others.get(q.userId);
  let res;
  try { res = await sendFak(q.tokenId, q.side, q.amountCents / 100, q.limitPrice, acc); } catch (e) { res = { error: e.message }; }
  const status = statusOf(res);
  log(`MANUAL ${status}: ${q.outcome ?? q.tokenId} US$ ${(q.amountCents / 100).toFixed(2)} em ${Date.now() - t0} ms`, res?.errorMsg || res?.error || "");
  try { await site("report", { kind: "result", id: q.id, status, clobOrderId: res?.orderID ?? null, ...fills(res, q.side), reason: res?.errorMsg || res?.error || null, response: res }); }
  catch (e) { log("relato da ordem falhou:", e.message); }
}

async function manual(q) {
  if (claiming.has(q.id)) return;
  claiming.add(q.id);
  try {
    // Whose order: the principal (this server's .env) or another account opened from its sealed key.
    const principal = !q.userId || q.userId === cfg?.principalUserId;
    const acc = principal ? null : others.get(q.userId);
    if (!LIVE || geo.blocked !== false || (principal ? !keyOk : !acc?.keyOk)) return; // stays queued; the site shows why
    const t0 = Date.now();
    const c = await site("claim", { id: q.id });
    if (!c.claimed) return;
    let res;
    try { res = await sendFak(q.tokenId, q.side, q.amountCents / 100, q.limitPrice, acc); } catch (e) { res = { error: e.message }; }
    const status = statusOf(res);
    log(`MANUAL ${status}: ${q.outcome ?? q.tokenId} US$ ${(q.amountCents / 100).toFixed(2)} em ${Date.now() - t0} ms`, res?.errorMsg || res?.error || "");
    await site("report", { kind: "result", id: q.id, status, clobOrderId: res?.orderID ?? null, ...fills(res, q.side), reason: res?.errorMsg || res?.error || null, response: res });
  } catch (e) { log("ordem manual falhou:", e.message); } finally { setTimeout(() => claiming.delete(q.id), 60_000); }
}

// ---------- feed 1: RTDS (real-time trades) ----------
function rtds() {
  let ws, ping, watchdog;
  const open = () => {
    try { ws = new WS(RTDS); } catch (e) { feeds.rtds = "erro"; return setTimeout(open, 3000); }
    ws.onopen = () => {
      feeds.rtds = "conectado"; feeds.rtdsLastMsg = Date.now();
      ws.send(JSON.stringify({ action: "subscribe", subscriptions: [{ topic: "activity", type: "trades" }] }));
      ping = setInterval(() => { try { ws.send("PING"); } catch { /* reconnect below */ } }, 5000);
      watchdog = setInterval(() => { if (Date.now() - feeds.rtdsLastMsg > 30_000) { try { ws.close(); } catch { /* */ } } }, 5000);
    };
    ws.onmessage = (ev) => {
      feeds.rtdsLastMsg = Date.now();
      const raw = typeof ev.data === "string" ? ev.data : ev.data?.toString?.() ?? "";
      if (!raw || raw[0] !== "{") return;
      let m; try { m = JSON.parse(raw); } catch { return; }
      const p = m.payload ?? m;
      const wallet = lc(p.proxyWallet ?? p.user ?? p.wallet);
      const tokenId = String(p.asset ?? p.asset_id ?? p.tokenId ?? "");
      if (!wallet || !tokenId || !follows.has(wallet)) return;
      const price = Number(p.price), size = Number(p.size);
      if (!(price > 0 && price < 1 && size > 0)) return;
      let ts = Number(p.timestamp ?? m.timestamp ?? Date.now()); if (ts < 1e12) ts *= 1000;
      void onTrade({ wallet, tokenId, side: String(p.side).toUpperCase() === "SELL" ? "SELL" : "BUY", price, usd: price * size, tx: lc(p.transactionHash ?? p.transaction_hash ?? `rtds-${ts}`), ts, source: "tempo real" });
    };
    ws.onclose = () => { feeds.rtds = "reconectando"; clearInterval(ping); clearInterval(watchdog); setTimeout(open, 1500); };
    ws.onerror = () => { try { ws.close(); } catch { /* */ } };
  };
  open();
}

// ---------- feed 2: Polygon logs filtered by followed makers ----------
let rpcId = 0;
async function rpc(method, params) {
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }), signal: AbortSignal.timeout(8000) });
  const j = await res.json(); if (j.error) throw new Error(`${method}: ${j.error.message}`); return j.result;
}
function decode(l) {
  const d = l.data || "0x"; if (d.length < 2 + 64 * 5) return null;
  const w = (i) => BigInt("0x" + d.slice(2 + i * 64, 2 + (i + 1) * 64));
  const side = w(0) === 0n ? "BUY" : "SELL", token = w(1).toString(), makerAmt = Number(w(2)) / 1e6, takerAmt = Number(w(3)) / 1e6;
  const tokens = side === "BUY" ? takerAmt : makerAmt, usd = side === "BUY" ? makerAmt : takerAmt;
  if (!(tokens > 0 && usd > 0)) return null;
  return { wallet: "0x" + String(l.topics[2]).slice(-40).toLowerCase(), tokenId: token, side, price: usd / tokens, usd, tx: lc(l.transactionHash),
    ts: l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) * 1000 : Date.now(), source: "blockchain" };
}
async function chain() {
  let last = 0;
  for (;;) {
    try {
      const head = Number(BigInt(await rpc("eth_blockNumber", []))) - 1;
      if (!last || head - last > 300) last = head - 2;
      const list = [...follows];
      if (head > last && list.length) {
        const to = Math.min(head, last + 10);
        const logs = await rpc("eth_getLogs", [{ fromBlock: "0x" + (last + 1).toString(16), toBlock: "0x" + to.toString(16), address: EXCHANGES,
          topics: [TOPIC, null, list.map((a) => "0x" + a.slice(2).padStart(64, "0"))] }]);
        for (const l of logs) { const t = decode(l); if (t) void onTrade(t); }
        last = to; feeds.chain = "conectado";
      } else if (!list.length) last = head;
    } catch (e) { if (!/invalid block range|header not found/i.test(e.message)) { feeds.chain = "erro"; log("blockchain:", e.message); } }
    await sleep(800);
  }
}

// ---------- main ----------
async function main() {
  // A "deposit wallet" learned earlier signs as type 3 from the start (the client below is built once, at boot).
  if (keyOk && depositSet().has(lc(FUNDER))) SIG_TYPE = 3;
  log(`copytrade 7x ${VERSION} · ${LIVE ? "MODO REAL" : "modo teste (nenhuma ordem é enviada)"} · site ${SITE}`);
  if (keyOk) { try { await client(); log(`carteira: assinante ${signer} · fundos em ${FUNDER}`); } catch (e) { log("carteira:", e.message); } }
  else log("sem chave: só observa e registra o que faria");
  await refreshGeo(); log(`Polymarket vê este servidor como ${geo.country ?? "?"} · ${geo.blocked === false ? "liberado" : geo.blocked ? "BLOQUEADO (nenhuma ordem sai)" : "não confirmado"}`);
  await refreshBtc();
  rtds(); void chain();
  setInterval(() => void refreshBtc(), 20_000);
  setInterval(() => void refreshGeo(), 60_000);
  setInterval(() => void refreshOthers(), 60_000);
  setInterval(() => { const cut = Date.now() - 3_600_000; for (const [k, at] of seen) if (at < cut) seen.delete(k); }, 600_000);
  void waitLoop();
  // Heartbeat, switches, follows and the queued-order fallback; orders themselves arrive by the long-poll.
  for (;;) {
    try { await pullConfig(); } catch (e) { log("site:", e.message); }
    await sleep(10_000);
  }
}
main();
