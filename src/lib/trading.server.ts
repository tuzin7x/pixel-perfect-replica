/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows and SDK responses */
/**
 * Real orders on the owner's own Polymarket account (dona, 2026-11-23: conta na Colômbia, jurisdição liberada).
 * Server-only. The signing key lives ONLY in the server secret POLYMARKET_PRIVATE_KEY (exported by the owner from
 * Polymarket and saved by her in Lovable Cloud → Secrets); it is never sent to the browser, stored in the database,
 * logged or returned. POLYMARKET_FUNDER_ADDRESS is the public profile address (proxy wallet) that holds the funds.
 *
 * Every order: persisted idempotency key (no duplicate after retry/refresh), guards (`engine/trading-guards.ts`),
 * Polymarket's own geoblock check from where the server runs (never worked around), FAK market order capped at a
 * limit price, append-only state history. The official SDK signs (`@polymarket/clob-client-v2`), HTTP via fetch.
 */
import {
  dayStartUtc,
  guardOrder,
  statusFromResponse,
  type TradingSettings,
} from "./engine/trading-guards";

type Db = any;
const CLOB = "https://clob.polymarket.com";
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function secretsOk(): boolean {
  const pk = process.env["POLYMARKET_PRIVATE_KEY"]?.trim() ?? "";
  const funder = process.env["POLYMARKET_FUNDER_ADDRESS"]?.trim() ?? "";
  return /^(0x)?[0-9a-fA-F]{64}$/.test(pk) && ADDRESS_RE.test(funder);
}

/** Polymarket's own geoblock answer for the server's location. */
export async function serverGeoblock(): Promise<{
  blocked: boolean | null;
  country: string | null;
  region: string | null;
}> {
  try {
    const res = await fetch("https://polymarket.com/api/geoblock", {
      signal: AbortSignal.timeout(5000),
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { blocked: null, country: null, region: null };
    const j: any = await res.json();
    return {
      blocked: typeof j.blocked === "boolean" ? j.blocked : null,
      country: j.country ?? null,
      region: j.region ?? null,
    };
  } catch {
    return { blocked: null, country: null, region: null };
  }
}

let cached: { client: any; signer: string } | null = null;
async function client() {
  if (cached) return cached;
  if (!secretsOk()) throw new Error("Carteira não configurada no servidor.");
  const axios = (await import("axios")).default;
  axios.defaults.adapter = "fetch"; // Cloudflare Workers: no node http adapter
  const { ClobClient } = await import("@polymarket/clob-client-v2");
  const { createWalletClient, http } = await import("viem");
  const { privateKeyToAccount } = await import("viem/accounts");
  const { polygon } = await import("viem/chains");
  const raw = process.env["POLYMARKET_PRIVATE_KEY"]!.trim();
  const account = privateKeyToAccount((raw.startsWith("0x") ? raw : "0x" + raw) as `0x${string}`);
  const signer = createWalletClient({ account, chain: polygon, transport: http() });
  const funderAddress = process.env["POLYMARKET_FUNDER_ADDRESS"]!.trim();
  const signatureType = Number(process.env["POLYMARKET_SIGNATURE_TYPE"] ?? 1); // 1 = e-mail/Google (proxy wallet)
  const l1 = new ClobClient({ host: CLOB, chain: 137, signer, signatureType, funderAddress });
  const creds = await l1.createOrDeriveApiKey();
  const c = new ClobClient({ host: CLOB, chain: 137, signer, creds, signatureType, funderAddress });
  cached = { client: c, signer: account.address };
  return cached;
}

export type ServerTradingSettings = TradingSettings & { executor: "site" | "vps"; copyMarkets: string[] };
export async function readSettings(db: Db): Promise<ServerTradingSettings> {
  const { data } = await db.from("trading_settings").select("*").eq("id", true).maybeSingle();
  const s = data ?? {};
  return {
    maxOrderCents: Number(s.max_order_cents ?? 1000),
    maxDayCents: Number(s.max_day_cents ?? 5000),
    maxPrice: Number(s.max_price ?? 0.9),
    maxSignalAgeS: Number(s.max_signal_age_s ?? 600),
    copyMinSourceUsd: Number(s.copy_min_source_usd ?? 1000),
    maxPriceDrift: Number(s.max_price_drift ?? 0.03),
    // Owner 2026-11-24: orders run on the Stockholm server by default (the key lives only there).
    executor: s.executor === "site" ? "site" : "vps",
    copyMarkets: Array.isArray(s.copy_markets) ? s.copy_markets.map(String) : ["btc5m"],
  };
}

/** Is the wallet able to send right now? Site secrets, or the Stockholm executor alive with its key. */
export async function walletReady(db: Db, settings: ServerTradingSettings) {
  if (settings.executor === "site") return { ok: secretsOk(), geo: await serverGeoblock(), hb: null };
  const { readExecHeartbeat, execAlive } = await import("./exec-bridge.server");
  const hb = await readExecHeartbeat(db);
  const alive = execAlive(hb);
  return { ok: alive && !!hb?.keyOk, geo: alive && hb ? { blocked: hb.geo.blocked, country: hb.geo.country, region: hb.geo.region } : { blocked: null, country: null, region: null }, hb };
}

export async function spentTodayCents(db: Db, now = Date.now()): Promise<number> {
  const { data } = await db
    .from("real_orders")
    .select("amount_cents,status")
    .gte("created_at", new Date(dayStartUtc(now)).toISOString())
    .eq("source", "copytrade") // the day budget binds copies only; manual bets have no limit (owner 2026-11-24)
    .in("status", ["eligible", "submitted", "partially_filled", "filled"]);
  return (data ?? []).reduce((s: number, r: any) => s + (Number(r.amount_cents) || 0), 0);
}

async function bestPrice(tokenId: string, side: "BUY" | "SELL"): Promise<number | null> {
  const res = await fetch(`${CLOB}/book?token_id=${tokenId}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const b: any = await res.json();
  const asks = (b.asks ?? [])
    .map((l: any) => Number(l.price))
    .filter((p: number) => p > 0 && p < 1);
  const bids = (b.bids ?? [])
    .map((l: any) => Number(l.price))
    .filter((p: number) => p > 0 && p < 1);
  return side === "BUY"
    ? asks.length
      ? Math.min(...asks)
      : null
    : bids.length
      ? Math.max(...bids)
      : null;
}

async function event(
  db: Db,
  orderId: string,
  status: string,
  detail: Record<string, unknown> = {},
) {
  await db.from("real_order_events").insert({ order_id: orderId, status, detail });
}

export interface PlaceArgs {
  tokenId: string;
  conditionId?: string | null;
  outcome?: string | null;
  side: "BUY" | "SELL";
  amountUsd: number;
  limitPrice: number;
  source: "manual" | "copytrade";
  sourceRef?: string | null;
  idempotencyKey: string;
  signalAgeS?: number | null;
  sourcePrice?: number | null;
  sourceUsd?: number | null;
}

/** A non-principal account on the Stockholm robot (owner 2026-11-24, server-accounts.server.ts): its own switch and key. */
export interface AccountOverride { realTrading: boolean; ok: boolean; geo: { blocked: boolean | null; country: string | null; region?: string | null }; mode: string | null }

export async function placeRealOrder(
  db: Db,
  userId: string | null,
  a: PlaceArgs,
  now = Date.now(),
  account: AccountOverride | null = null,
) {
  if (!/^\d{10,90}$/.test(a.tokenId)) throw new Error("Token inválido.");
  if (!/^[\w:.-]{8,200}$/.test(a.idempotencyKey))
    throw new Error("Chave de idempotência inválida.");
  const { data: existing } = await db
    .from("real_orders")
    .select("*")
    .eq("idempotency_key", a.idempotencyKey)
    .maybeSingle();
  if (existing) return { order: existing, duplicate: true };
  const { readFlags } = await import("./ops-control.server");
  const [flags, settings, spent, best] = await Promise.all([
    readFlags(db),
    readSettings(db),
    spentTodayCents(db, now),
    bestPrice(a.tokenId, a.side),
  ]);
  const ready = account
    ? { ok: account.ok, geo: account.geo, hb: { mode: account.mode } as any }
    : await walletReady(db, settings);
  const geo = ready.geo;
  // Another account's bet always goes through the robot, whatever the principal's executor setting.
  const vps = account ? true : settings.executor === "vps";
  // Stockholm in test mode sends nothing: a manual order is refused with that reason instead of waiting forever.
  const testMode = vps && ready.hb && ready.hb.mode !== "real";
  const amountCents = Math.round(a.amountUsd * 100);
  const g = guardOrder({
    realTrading: account ? account.realTrading : flags.real_trading,
    copytradeReal: (flags as any).copytrade_real ?? false,
    secretsOk: ready.ok && !testMode,
    geo,
    settings,
    spentTodayCents: spent,
    amountCents,
    side: a.side,
    limitPrice: a.limitPrice,
    bestPrice: best,
    source: a.source,
    signalAgeS: a.signalAgeS ?? null,
    sourcePrice: a.sourcePrice ?? null,
    sourceUsd: a.sourceUsd ?? null,
  });
  const row = {
    idempotency_key: a.idempotencyKey,
    source: a.source,
    source_ref: a.sourceRef ?? null,
    requested_by: userId,
    condition_id: a.conditionId ?? null,
    token_id: a.tokenId,
    outcome: a.outcome ?? null,
    side: a.side,
    limit_price: a.limitPrice,
    amount_cents: Math.max(1, amountCents),
    status: g.ok ? "eligible" : "discarded",
    reason: g.ok ? null : (vps && !ready.ok ? "Servidor de Estocolmo desligado ou sem a chave. " : testMode ? "Servidor de Estocolmo em modo teste (LIVE_MODE=test): nenhuma ordem sai. " : "") + g.reasons.join(" "),
    geoblock: geo,
    executor: account ? "vps" : settings.executor,
  };
  const { data: ins, error } = await db.from("real_orders").insert(row).select("*").single();
  if (error) {
    // Unique idempotency key raced: return the stored one, never send twice.
    const { data: again } = await db
      .from("real_orders")
      .select("*")
      .eq("idempotency_key", a.idempotencyKey)
      .maybeSingle();
    if (again) return { order: again, duplicate: true };
    throw new Error("Não foi possível registrar a ordem.");
  }
  await event(db, ins.id, ins.status, {
    reasons: g.reasons,
    bestPrice: best,
    spentTodayCents: spent,
  });
  if (userId)
    await db.from("operations_audit_log").insert({
      user_id: userId,
      action: "real_order",
      details: { id: ins.id, status: ins.status, source: a.source },
    });
  if (!g.ok) return { order: ins, duplicate: false };
  // Stockholm executor: the order waits in the queue; the server claims and sends it within ~1 s.
  if (vps) return { order: ins, duplicate: false, queued: true };

  // Send: FAK market order (fills what it can up to the limit price, cancels the rest).
  let res: any;
  try {
    const { client: c } = await client();
    const { OrderType, Side } = await import("@polymarket/clob-client-v2");
    const [tickSize, negRisk] = await Promise.all([
      c.getTickSize(a.tokenId),
      c.getNegRisk(a.tokenId),
    ]);
    const amount =
      a.side === "BUY"
        ? amountCents / 100
        : Math.floor((amountCents / 100 / a.limitPrice) * 100) / 100;
    res = await c.createAndPostMarketOrder(
      {
        tokenID: a.tokenId,
        price: a.limitPrice,
        amount,
        side: a.side === "BUY" ? Side.BUY : Side.SELL,
        orderType: OrderType.FAK,
      },
      { tickSize, negRisk },
      OrderType.FAK,
    );
  } catch (e) {
    res = { error: e instanceof Error ? e.message : String(e) };
  }
  let status = statusFromResponse(res);
  const making = Number(res?.makingAmount ?? NaN),
    taking = Number(res?.takingAmount ?? NaN);
  if (
    status === "filled" &&
    a.side === "BUY" &&
    Number.isFinite(making) &&
    making < amountCents / 100 - 0.01
  )
    status = "partially_filled";
  const filledSize =
    a.side === "BUY"
      ? Number.isFinite(taking)
        ? taking
        : null
      : Number.isFinite(making)
        ? making
        : null;
  const avg =
    a.side === "BUY" && Number.isFinite(making) && Number.isFinite(taking) && taking > 0
      ? making / taking
      : null;
  const safeRes = res
    ? {
        success: res.success ?? null,
        status: res.status ?? null,
        orderID: res.orderID ?? null,
        errorMsg: res.errorMsg ?? res.error ?? null,
        makingAmount: res.makingAmount ?? null,
        takingAmount: res.takingAmount ?? null,
        transactionsHashes: res.transactionsHashes ?? null,
      }
    : null;
  const { data: upd } = await db
    .from("real_orders")
    .update({
      status:
        status === "rejected" &&
        safeRes?.errorMsg &&
        /fetch|network|timeout/i.test(String(safeRes.errorMsg))
          ? "failed"
          : status,
      clob_order_id: res?.orderID ?? null,
      filled_size: filledSize,
      avg_price: avg,
      response: safeRes,
      updated_at: new Date().toISOString(),
      reason: safeRes?.errorMsg ?? null,
    })
    .eq("id", ins.id)
    .select("*")
    .single();
  await event(db, ins.id, upd?.status ?? status, { response: safeRes });
  return { order: upd ?? ins, duplicate: false };
}

export async function cancelRealOrder(db: Db, orderId: string) {
  const { data: o } = await db.from("real_orders").select("*").eq("id", orderId).maybeSingle();
  if (!o?.clob_order_id) throw new Error("Ordem sem identificador na Polymarket.");
  const { client: c } = await client();
  const res = await c.cancelOrder({ orderID: o.clob_order_id });
  await db
    .from("real_orders")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", orderId);
  await event(db, orderId, "cancelled", { response: res ?? null });
  return { ok: true };
}

/** Status for the screens: never returns a secret, only whether it exists and public addresses. */
export async function readTradingStatus(db: Db, now = Date.now()) {
  const { readFlags } = await import("./ops-control.server");
  const [flags, settings, spent, orders] = await Promise.all([
    readFlags(db),
    readSettings(db),
    spentTodayCents(db, now),
    db
      .from("real_orders")
      .select(
        "id,created_at,source,side,outcome,limit_price,amount_cents,status,reason,clob_order_id,filled_size,avg_price,condition_id,executor,market_slug,detected_at,sent_at,response",
      )
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  const ready = await walletReady(db, settings);
  const geo = ready.geo;
  const ok = ready.ok;
  let account: any = null;
  if (ready.hb) account = { signer: ready.hb.signer, funder: ready.hb.funder, balanceUsd: ready.hb.balanceUsd };
  if (settings.executor === "site" && ok) {
    try {
      const { client: c, signer } = await client();
      const bal = await c.getBalanceAllowance({ asset_type: "COLLATERAL" });
      account = {
        signer,
        funder: process.env["POLYMARKET_FUNDER_ADDRESS"]!.trim(),
        balanceUsd: bal?.balance != null ? Number(bal.balance) / 1e6 : null,
      };
    } catch (e) {
      account = { error: e instanceof Error ? e.message.slice(0, 200) : "erro" };
    }
  }
  return {
    flags: { real: flags.real_trading, copy: (flags as any).copytrade_real ?? false },
    settings,
    spentTodayCents: spent,
    geo,
    secretsOk: ok,
    executor: settings.executor,
    vps: ready.hb ? { at: ready.hb.at, mode: ready.hb.mode, keyOk: ready.hb.keyOk, alive: Date.now() - ready.hb.at < 30_000, feeds: ready.hb.feeds, version: ready.hb.version } : null,
    account,
    orders: orders.data ?? [],
  };
}

export async function saveTradingSettings(db: Db, userId: string, s: Partial<TradingSettings>) {
  const patch: Record<string, unknown> = {
    updated_by: userId,
    updated_at: new Date().toISOString(),
  };
  if (s.maxOrderCents != null) patch.max_order_cents = Math.round(s.maxOrderCents);
  if (s.maxDayCents != null) patch.max_day_cents = Math.round(s.maxDayCents);
  if (s.maxPrice != null) patch.max_price = s.maxPrice;
  if (s.maxSignalAgeS != null) patch.max_signal_age_s = Math.round(s.maxSignalAgeS);
  if (s.copyMinSourceUsd != null) patch.copy_min_source_usd = Math.round(s.copyMinSourceUsd);
  if (s.maxPriceDrift != null) patch.max_price_drift = s.maxPriceDrift;
  const { error } = await db.from("trading_settings").update(patch).eq("id", true);
  if (error) throw new Error("Limites inválidos: " + error.message);
  await db
    .from("operations_audit_log")
    .insert({ user_id: userId, action: "limits_changed", details: patch });
  return { ok: true };
}

/**
 * Automatic real copytrade (dona: automático dentro dos limites). New BUY fills of followed wallets, fresh and large
 * enough, are copied with a fixed stake (never the source size). Idempotency key `copy:<trade id>`.
 */
export async function runRealCopytrade(db: Db, now = Date.now()) {
  const { readFlags } = await import("./ops-control.server");
  const flags: any = await readFlags(db);
  if (!flags.real_trading || !flags.copytrade_real || !secretsOk())
    return { checked: 0, placed: 0, skipped: "desligado" };
  const settings = await readSettings(db);
  // The Stockholm executor copies on its own, in real time; this 1-minute path stays off then (no double copy).
  if (settings.executor === "vps") return { checked: 0, placed: 0, skipped: "executor_vps" };
  const { data: ws } = await db
    .from("wallet_addresses")
    .select("id,address")
    .eq("is_watched", true)
    .limit(200);
  const ids = (ws ?? []).map((w: any) => w.id);
  if (!ids.length) return { checked: 0, placed: 0 };
  const since = new Date(now - settings.maxSignalAgeS * 1000).toISOString();
  const { data: fills } = await db
    .from("wallet_trades")
    .select("id,wallet_id,condition_id,token_id,side,outcome,size,price,timestamp")
    .in("wallet_id", ids)
    .eq("side", "BUY")
    .gte("timestamp", since)
    .order("timestamp", { ascending: true })
    .limit(50);
  let placed = 0,
    checked = 0,
    queued = 0;
  // Where the automatic run executes, Polymarket may see a close-only country (e.g. a US data center).
  // Never worked around: the copy waits for the owner's approval from her own connection.
  const geo = await serverGeoblock();
  for (const f of fills ?? []) {
    const usd = Number(f.size) * Number(f.price);
    if (!f.token_id || !(usd >= settings.copyMinSourceUsd)) continue;
    checked++;
    const limit = Math.min(
      settings.maxPrice,
      Math.round((Number(f.price) + settings.maxPriceDrift) * 100) / 100,
    );
    if (geo.blocked !== false) {
      const { error } = await db.from("real_orders").insert({
        idempotency_key: `copy:${f.id}`,
        source: "copytrade",
        source_ref: f.id,
        condition_id: f.condition_id,
        token_id: String(f.token_id),
        outcome: f.outcome,
        side: "BUY",
        limit_price: limit,
        amount_cents: settings.maxOrderCents,
        status: "detected",
        geoblock: geo,
        reason: `Aguardando sua aprovação: a Polymarket vê o servidor automático como ${geo.country ?? "país não confirmado"}.`,
        response: { sourceTs: f.timestamp, sourcePrice: Number(f.price), sourceUsd: usd },
      });
      if (!error) queued++;
      continue;
    }
    const r = await placeRealOrder(
      db,
      null,
      {
        tokenId: String(f.token_id),
        conditionId: f.condition_id,
        outcome: f.outcome,
        side: "BUY",
        amountUsd: settings.maxOrderCents / 100,
        limitPrice: limit,
        source: "copytrade",
        sourceRef: f.id,
        idempotencyKey: `copy:${f.id}`,
        signalAgeS: Math.round((now - Date.parse(f.timestamp)) / 1000),
        sourcePrice: Number(f.price),
        sourceUsd: usd,
      },
      now,
    ).catch(() => null);
    if (r && !r.duplicate && ["filled", "partially_filled", "submitted"].includes(r.order.status))
      placed++;
  }
  return { checked, placed, queued };
}

/** Approve a copy that waited because the automatic server was geoblocked; sent from the owner's own request. */
export async function approveCopy(db: Db, userId: string, id: string, now = Date.now()) {
  const { data: o } = await db.from("real_orders").select("*").eq("id", id).maybeSingle();
  if (!o || o.status !== "detected") throw new Error("Cópia não está aguardando aprovação.");
  const src = o.response ?? {};
  const r = await placeRealOrder(
    db,
    userId,
    {
      tokenId: o.token_id,
      conditionId: o.condition_id,
      outcome: o.outcome,
      side: "BUY",
      amountUsd: o.amount_cents / 100,
      limitPrice: Number(o.limit_price),
      source: "copytrade",
      sourceRef: o.source_ref,
      idempotencyKey: `approve:${o.id}`,
      signalAgeS: src.sourceTs ? Math.round((now - Date.parse(src.sourceTs)) / 1000) : null,
      sourcePrice: src.sourcePrice ?? null,
      sourceUsd: src.sourceUsd ?? null,
    },
    now,
  );
  await db
    .from("real_orders")
    .update({
      status: "discarded",
      reason: `Aprovada: ${r.order.status}.`,
      updated_at: new Date().toISOString(),
    })
    .eq("id", o.id);
  await event(db, o.id, "discarded", { approvedAs: r.order.id });
  return r;
}
