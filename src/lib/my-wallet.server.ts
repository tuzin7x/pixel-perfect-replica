/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows (migration 0190) */
/**
 * Per-user wallet vault and copytrade (dona 2026-11-23, opção B). Every function is scoped to the caller's own
 * user id. The vault is ciphertext only (encrypted in the browser); the server never sees the key, never signs and
 * never sends an order: orders leave the user's own browser. The server keeps the order log, enforces the
 * per-order and per-day limits a second time and lists copy signals of the wallets the user follows.
 */
import { dayStartUtc } from "./engine/trading-guards";

type Db = any;
const ADDR = /^0x[0-9a-f]{40}$/;
const B64 = /^[A-Za-z0-9+/=]+$/;

export const DEFAULT_COPY = { enabled: false, follows: [] as string[], max_order_cents: 1000, max_day_cents: 5000, max_price: 0.9, max_signal_age_s: 600, min_source_usd: 1000, max_drift: 0.03 };

export async function readMyWallet(db: Db, userId: string, now = Date.now()) {
  const [v, s, o, spent] = await Promise.all([
    db.from("user_wallet_vaults").select("signer_address,funder_address,signature_type,ciphertext,iv,salt,iterations,updated_at").eq("user_id", userId).maybeSingle(),
    db.from("user_copy_settings").select("*").eq("user_id", userId).maybeSingle(),
    db.from("user_real_orders").select("id,created_at,source,side,outcome,limit_price,amount_cents,status,reason,clob_order_id").eq("user_id", userId).order("created_at", { ascending: false }).limit(30),
    spentToday(db, userId, now),
  ]);
  return { vault: v.data ?? null, copy: { ...DEFAULT_COPY, ...(s.data ?? {}) }, orders: o.data ?? [], spentTodayCents: spent };
}

export async function spentToday(db: Db, userId: string, now = Date.now()) {
  const { data } = await db.from("user_real_orders").select("amount_cents,status,created_at").eq("user_id", userId).eq("source", "copytrade")
    .gte("created_at", new Date(dayStartUtc(now)).toISOString()).in("status", ["detected", "submitted", "partially_filled", "filled"]);
  // A reservation ("detected") counts for 2 minutes, so two tabs cannot both spend the same budget.
  return (data ?? []).filter((r: any) => r.status !== "detected" || now - Date.parse(r.created_at) < 120_000)
    .reduce((s: number, r: any) => s + (Number(r.amount_cents) || 0), 0);
}

export interface VaultInput { signerAddress: string; funderAddress: string; signatureType: number; ciphertext: string; iv: string; salt: string; iterations: number }
export function validateVault(v: VaultInput): VaultInput {
  const signer = String(v?.signerAddress ?? "").toLowerCase(), funder = String(v?.funderAddress ?? "").toLowerCase();
  if (!ADDR.test(signer) || !ADDR.test(funder)) throw new Error("Endereço inválido.");
  if (![0, 1, 2, 3].includes(Number(v.signatureType))) throw new Error("Tipo de conta inválido.");
  for (const k of ["ciphertext", "iv", "salt"] as const) if (typeof v[k] !== "string" || !B64.test(v[k]) || v[k].length > 400) throw new Error("Cofre inválido.");
  if (!(Number(v.iterations) >= 100_000)) throw new Error("Cofre inválido.");
  // Defense in depth: refuse anything that looks like a raw private key (the browser must send ciphertext only).
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(v.ciphertext)) throw new Error("Recusado: parece uma chave sem criptografia.");
  return { ...v, signerAddress: signer, funderAddress: funder, signatureType: Number(v.signatureType), iterations: Number(v.iterations) };
}

export async function saveMyVault(db: Db, userId: string, v: VaultInput) {
  const x = validateVault(v);
  const { error } = await db.from("user_wallet_vaults").upsert({
    user_id: userId, signer_address: x.signerAddress, funder_address: x.funderAddress, signature_type: x.signatureType,
    ciphertext: x.ciphertext, iv: x.iv, salt: x.salt, iterations: x.iterations, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error("Não foi possível salvar o cofre.");
  return { ok: true };
}

export async function deleteMyVault(db: Db, userId: string) {
  const { error } = await db.from("user_wallet_vaults").delete().eq("user_id", userId);
  if (error) throw new Error("Não foi possível apagar o cofre.");
  await db.from("user_copy_settings").update({ enabled: false }).eq("user_id", userId);
  return { ok: true };
}

export async function saveMyCopy(db: Db, userId: string, c: Partial<typeof DEFAULT_COPY>) {
  const follows = [...new Set((c.follows ?? []).map((a) => String(a).trim().toLowerCase()).filter((a) => ADDR.test(a)))].slice(0, 50);
  const row = { ...DEFAULT_COPY, ...c, follows, user_id: userId, updated_at: new Date().toISOString() };
  const { error } = await db.from("user_copy_settings").upsert(row, { onConflict: "user_id" });
  if (error) throw new Error("Regras inválidas: " + error.message);
  return { ok: true };
}

/** Recent BUY fills of the wallets this user follows (collector data), big enough and fresh enough to copy. */
export async function readMyCopySignals(db: Db, userId: string, now = Date.now()) {
  const { data: s } = await db.from("user_copy_settings").select("*").eq("user_id", userId).maybeSingle();
  const c = { ...DEFAULT_COPY, ...(s ?? {}) };
  if (!c.follows.length) return { signals: [], followsTracked: 0 };
  const { data: ws } = await db.from("wallet_addresses").select("id,address,alias").in("address", c.follows);
  const byId = new Map<string, any>((ws ?? []).map((w: any) => [w.id, w]));
  if (!byId.size) return { signals: [], followsTracked: 0 };
  const { data: fills } = await db.from("wallet_trades").select("id,wallet_id,condition_id,token_id,outcome,size,price,timestamp")
    .in("wallet_id", [...byId.keys()]).eq("side", "BUY").gte("timestamp", new Date(now - c.max_signal_age_s * 1000).toISOString())
    .order("timestamp", { ascending: true }).limit(100);
  const signals = (fills ?? []).map((f: any) => ({
    id: f.id as string, wallet: byId.get(f.wallet_id)?.address as string, alias: byId.get(f.wallet_id)?.alias ?? null,
    conditionId: f.condition_id as string, tokenId: f.token_id ? String(f.token_id) : null, outcome: f.outcome as string | null,
    price: Number(f.price), usd: Number(f.size) * Number(f.price), ts: Date.parse(f.timestamp),
  })).filter((x: any) => x.tokenId && x.usd >= c.min_source_usd);
  return { signals, followsTracked: byId.size };
}

export interface ReserveInput { idempotencyKey: string; source: "manual" | "copytrade"; sourceRef?: string | null; tokenId: string; conditionId?: string | null; outcome?: string | null; side: "BUY" | "SELL"; limitPrice: number; amountCents: number; geoblock?: unknown }

/** Reserve before sending: unique key per user (no duplicate across retries or tabs) + server-side limits. */
export async function reserveMyOrder(db: Db, userId: string, r: ReserveInput, now = Date.now()) {
  const { data: existing } = await db.from("user_real_orders").select("id,status").eq("user_id", userId).eq("idempotency_key", r.idempotencyKey).maybeSingle();
  if (existing) return { ok: false as const, duplicate: true, id: existing.id, reason: "Já registrada." };
  const { data: s } = await db.from("user_copy_settings").select("max_order_cents,max_day_cents,max_price").eq("user_id", userId).maybeSingle();
  const lim = { ...DEFAULT_COPY, ...(s ?? {}) };
  const spent = await spentToday(db, userId, now);
  const reasons: string[] = [];
  // Limits bind the automatic copies only; a manual bet is the user's own decision (owner 2026-11-24).
  if (r.source === "copytrade" && r.amountCents > lim.max_order_cents) reasons.push(`Acima do seu limite por ordem (US$ ${(lim.max_order_cents / 100).toFixed(2)}).`);
  if (r.source === "copytrade" && spent + r.amountCents > lim.max_day_cents) reasons.push(`Passaria do seu limite do dia (US$ ${(lim.max_day_cents / 100).toFixed(2)}).`);
  if (r.source === "copytrade" && r.side === "BUY" && r.limitPrice > Number(lim.max_price)) reasons.push(`Preço acima do seu máximo (${Math.round(Number(lim.max_price) * 100)}¢).`);
  const row = {
    user_id: userId, idempotency_key: r.idempotencyKey, source: r.source, source_ref: r.sourceRef ?? null, condition_id: r.conditionId ?? null,
    token_id: r.tokenId, outcome: r.outcome ?? null, side: r.side, limit_price: r.limitPrice, amount_cents: r.amountCents,
    status: reasons.length ? "discarded" : "detected", reason: reasons.join(" ") || null, geoblock: r.geoblock ?? null,
  };
  const { data, error } = await db.from("user_real_orders").insert(row).select("id").single();
  if (error) return { ok: false as const, duplicate: true, id: null, reason: "Já registrada." };
  return reasons.length ? { ok: false as const, duplicate: false, id: data.id, reason: reasons.join(" ") } : { ok: true as const, id: data.id as string };
}

export async function finishMyOrder(db: Db, userId: string, id: string, u: { status: string; reason?: string | null; clobOrderId?: string | null; response?: unknown }) {
  const allowed = ["discarded", "submitted", "partially_filled", "filled", "rejected", "cancelled", "failed"];
  if (!allowed.includes(u.status)) throw new Error("Estado inválido.");
  const { error } = await db.from("user_real_orders").update({
    status: u.status, reason: u.reason ?? null, clob_order_id: u.clobOrderId ?? null, response: u.response ?? null, updated_at: new Date().toISOString(),
  }).eq("id", id).eq("user_id", userId).eq("status", "detected");
  if (error) throw new Error("Não foi possível atualizar a ordem.");
  return { ok: true };
}
