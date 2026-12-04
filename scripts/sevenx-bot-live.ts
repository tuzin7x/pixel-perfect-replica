import postgres from "postgres";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runSevenXSignals } from "./sevenx-bot-signal-runner.ts";

const credentials = process.env.CREDENTIALS_DIRECTORY;
if (!credentials) throw new Error("Credenciais do 7x indisponíveis");
const [dsn, key] = await Promise.all(["events-dsn", "jwt"].map(file =>
  readFile(join(credentials, file), "utf8").then(value => value.trim())));
const listener = postgres(dsn!, { max: 1, idle_timeout: 0, connect_timeout: 8, prepare: false });
const pending = new Set<string>();
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let lastError = 0;
let events = 0;
let batches = 0;
let changes = 0;
let elapsed = 0;
const signalQueue = new Set<string>();
let signaling = false;

async function signalSoon(ids: string[]) {
  for (const id of ids) if (signalQueue.size < 60) signalQueue.add(id);
  if (signaling) return;
  signaling = true;
  try {
    const batch = Array.from(signalQueue).slice(0, 24);
    for (const id of batch) signalQueue.delete(id);
    const result = await runSevenXSignals(batch);
    if (result.entries) console.log(JSON.stringify({ signalEntries: result.entries }));
  } catch (error) {
    if (Date.now() - lastError >= 30_000) {
      lastError = Date.now();
      console.warn(error instanceof Error ? error.message : "Avaliação de sinais indisponível");
    }
  } finally {
    signaling = false;
    if (signalQueue.size) setTimeout(() => void signalSoon([]), 1000);
  }
}

function latestJwt() {
  const parts = [{ alg: "HS256", typ: "JWT" },
    { role: "service_role", iss: "supabase", exp: Math.floor(Date.now() / 1000) + 60 }];
  const encoded = parts.map(part => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  return `${encoded}.${createHmac("sha256", key!).update(encoded).digest("base64url")}`;
}

async function refresh(ids: string[]) {
  const response = await fetch("http://127.0.0.1:17300/rpc/sevenx_bot_refresh_live", {
    method: "POST", headers: { Authorization: `Bearer ${latestJwt()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_ids: ids }), signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) throw new Error(`API interna respondeu HTTP ${response.status}`);
  return Number(await response.json());
}

function schedule(delay = 1000) {
  if (!running && !timer) timer = setTimeout(flush, delay);
}

function enqueue(id: string) {
  if (!uuid.test(id)) return;
  events++;
  if (pending.size >= 120 && !pending.has(id)) return;
  pending.add(id);
  schedule();
}

async function flush() {
  timer = undefined;
  running = true;
  const ids = Array.from(pending).slice(0, 24);
  for (const id of ids) pending.delete(id);
  let delay = 1000;
  try {
    if (ids.length) {
      const started = performance.now();
      const updated = await refresh(ids);
      changes += updated;
      if (updated) void signalSoon(ids);
      batches++;
      elapsed += performance.now() - started;
    }
  } catch (error) {
    for (const id of ids) if (pending.size < 120) pending.add(id);
    delay = 5000;
    if (Date.now() - lastError >= 30_000) {
      lastError = Date.now();
      console.warn(error instanceof Error ? error.message : "Canal interno indisponível");
    }
  } finally {
    running = false;
    if (pending.size) schedule(delay);
  }
}

await listener.listen("sevenx_native_change", payload => {
  if (payload.startsWith("live:")) enqueue(payload.slice(5));
});
await listener.listen("sevenx_bot_quote", enqueue);
await listener.listen("sevenx_fix_done", id => {if(uuid.test(id))void signalSoon([id]);});
await listener.listen("sevenx_fix_wallet_watch", id => {if(uuid.test(id))void signalSoon([id]);});
changes = await refresh([]);
console.log(JSON.stringify({ event: "canal_ativo", seeded: changes, cadenceMs: 1000 }));
setInterval(() => {
  console.log(JSON.stringify({ events, batches, changes, meanBatchMs: batches ? Math.round(elapsed / batches) : 0 }));
  events = batches = changes = elapsed = 0;
}, 30_000);
