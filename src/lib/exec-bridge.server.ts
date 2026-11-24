/**
 * Bridge to the owner's Stockholm executor (owner 2026-11-24: "copytrade ligado no servidor de Stockholm, sem
 * delay; a chave fica só no servidor"). The site never holds the key in this mode: it hands the executor its
 * configuration (switches, limits, followed wallets, queued manual orders) and records every order it sends.
 * Auth: the same bearer LIVE_INGEST_TOKEN as the collector (same server, same trust boundary).
 */
type Db = any;
export const EXEC_HEARTBEAT_KEY = "exec-heartbeat-v1";
export const EXEC_STALE_MS = 30_000;
const STATUSES = new Set(["discarded", "submitted", "partially_filled", "filled", "rejected", "failed", "cancelled"]);

export interface ExecHeartbeat {
  at: number;
  mode: "teste" | "real";
  keyOk: boolean;
  signer: string | null;
  funder: string | null;
  geo: { blocked: boolean | null; country: string | null; region: string | null };
  balanceUsd: number | null;
  version: string | null;
  feeds: Record<string, string | number | boolean | null> | null;
}

export async function readExecHeartbeat(db: Db): Promise<ExecHeartbeat | null> {
  const { data } = await db.from("shared_cache").select("payload,computed_at").eq("key", EXEC_HEARTBEAT_KEY).maybeSingle();
  if (!data?.payload) return null;
  return { ...(data.payload as ExecHeartbeat), at: Date.parse(data.computed_at) };
}
export const execAlive = (hb: ExecHeartbeat | null, now = Date.now()) => !!hb && now - hb.at < EXEC_STALE_MS;

const addr = (v: unknown) => (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) ? v.toLowerCase() : null);

/** Executor polls this every ~2 s: heartbeat in, configuration out. */
export async function execConfig(db: Db, body: any, now = Date.now()) {
  const g = body?.geo ?? {};
  const hb: Omit<ExecHeartbeat, "at"> = {
    mode: body?.mode === "real" ? "real" : "teste",
    keyOk: body?.keyOk === true,
    signer: addr(body?.signer), funder: addr(body?.funder),
    geo: { blocked: typeof g.blocked === "boolean" ? g.blocked : null, country: typeof g.country === "string" ? g.country.slice(0, 8) : null, region: typeof g.region === "string" ? g.region.slice(0, 40) : null },
    balanceUsd: Number.isFinite(Number(body?.balanceUsd)) ? Number(body.balanceUsd) : null,
    version: typeof body?.version === "string" ? body.version.slice(0, 40) : null,
    feeds: body?.feeds && typeof body.feeds === "object" ? body.feeds : null,
  };
  (hb as any).accounts = (Array.isArray(body?.accounts) ? body.accounts : []).slice(0, 20)
    .filter((x: any) => typeof x?.userId === "string" && /^[0-9a-f-]{36}$/i.test(x.userId))
    .map((x: any) => ({ userId: String(x.userId).toLowerCase(), name: typeof x.name === "string" ? x.name.slice(0, 40) : null, keyOk: x.keyOk === true,
      signer: addr(x.signer), funder: addr(x.funder), balanceUsd: Number.isFinite(Number(x.balanceUsd)) ? Number(x.balanceUsd) : null }));
  const rk = body?.robotKey;
  (hb as any).robotKey = rk && typeof rk.id === "string" && /^[0-9a-f]{16}$/.test(rk.id) && typeof rk.spki === "string" && /^[A-Za-z0-9+/=]{200,1200}$/.test(rk.spki)
    ? { id: rk.id, spki: rk.spki } : null;
  await db.from("shared_cache").upsert({ key: EXEC_HEARTBEAT_KEY, payload: hb, computed_at: new Date(now).toISOString() }, { onConflict: "key" });
  const { readFlags } = await import("./ops-control.server");
  const { readSettings, spentTodayCents } = await import("./trading.server");
  const [flags, settings, spent, follows, queued] = await Promise.all([
    readFlags(db), readSettings(db), spentTodayCents(db, now),
    db.from("wallet_addresses").select("address").eq("is_watched", true).limit(200),
    db.from("real_orders").select("id,token_id,side,limit_price,amount_cents,outcome,condition_id,created_at,requested_by")
      .eq("executor", "vps").eq("status", "eligible").eq("source", "manual")
      .gte("created_at", new Date(now - 120_000).toISOString()).order("created_at", { ascending: true }).limit(10),
  ]);
  const f: any = flags;
  return {
    status: "ok", at: now,
    switches: { realTrading: !!f.real_trading, copytradeReal: !!f.copytrade_real },
    settings, spentTodayCents: spent,
    follows: [...new Set((follows.data ?? []).map((w: any) => String(w.address).toLowerCase()).filter((a: string) => /^0x[0-9a-f]{40}$/.test(a)))],
    markets: settings.copyMarkets,
    queued: (queued.data ?? []).map((o: any) => ({ id: o.id, userId: o.requested_by ?? null, tokenId: o.token_id, side: o.side, limitPrice: Number(o.limit_price), amountCents: Number(o.amount_cents), outcome: o.outcome, conditionId: o.condition_id })),
    principalUserId: (await import("./real-account")).REAL_ACCOUNT_USER_ID,
    // Sealed keys of the other accounts (only the robot's private key opens them; the site cannot).
    accounts: ((await db.from("server_account_keys").select("user_id,sealed,robot_key_id,funder,signature_type,updated_at").limit(20)).data ?? [])
      .map((r: any) => ({ userId: r.user_id, sealed: r.sealed, keyId: r.robot_key_id, funder: r.funder, signatureType: Number(r.signature_type), updatedAt: r.updated_at })),
  };
}

/**
 * Long-poll (owner 2026-11-24, "o mais rápido possível"): the robot keeps one request open; the moment a manual order
 * it can send is queued, it is claimed here (eligible -> submitted, once) and returned in the same answer, so no
 * polling gap and no separate claim round trip. `principalReady` / `readyUsers` say which accounts the robot can send
 * for right now (key read, real mode, Polymarket not blocking it); other orders stay queued for the site to explain.
 */
export const EXEC_WAIT_MAX_MS = 20_000;
export async function execWait(db: Db, body: any, now = () => Date.now(), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))) {
  const { REAL_ACCOUNT_USER_ID } = await import("./real-account");
  const ready = new Set<string>((Array.isArray(body?.readyUsers) ? body.readyUsers : []).filter((u: unknown) => typeof u === "string" && /^[0-9a-f-]{36}$/i.test(u)).map((u: string) => u.toLowerCase()));
  if (body?.principalReady === true) ready.add(REAL_ACCOUNT_USER_ID.toLowerCase());
  const hold = Math.min(EXEC_WAIT_MAX_MS, Math.max(0, Number(body?.holdMs) || EXEC_WAIT_MAX_MS));
  const end = now() + hold;
  if (!ready.size) { await sleep(Math.min(hold, 5_000)); return { order: null }; }
  for (;;) {
    const t = now();
    const { data: rows } = await db.from("real_orders").select("id,token_id,side,limit_price,amount_cents,outcome,condition_id,requested_by")
      .eq("executor", "vps").eq("status", "eligible").eq("source", "manual")
      .gte("created_at", new Date(t - 120_000).toISOString()).order("created_at", { ascending: true }).limit(5);
    for (const o of rows ?? []) {
      const owner = String(o.requested_by ?? REAL_ACCOUNT_USER_ID).toLowerCase();
      if (!ready.has(owner)) continue;
      if (!(await execClaim(db, o.id, t))) continue; // another executor took it
      return { order: { id: o.id, userId: o.requested_by ?? null, tokenId: o.token_id, side: o.side, limitPrice: Number(o.limit_price), amountCents: Number(o.amount_cents), outcome: o.outcome, conditionId: o.condition_id } };
    }
    if (now() + 300 > end) return { order: null };
    await sleep(300);
  }
}

/** Claim a queued manual order (eligible -> submitted) so it is sent once, even with two executors. */
export async function execClaim(db: Db, id: string, now = Date.now()) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db.from("real_orders").update({ status: "submitted", sent_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() })
    .eq("id", id).eq("executor", "vps").eq("status", "eligible").select("id").maybeSingle();
  if (data) await db.from("real_order_events").insert({ order_id: id, status: "submitted", detail: { by: "vps" } });
  return data;
}

const clean = (r: any) => r && typeof r === "object" ? {
  success: r.success ?? null, status: r.status ?? null, orderID: r.orderID ?? null, errorMsg: r.errorMsg ?? r.error ?? null,
  makingAmount: r.makingAmount ?? null, takingAmount: r.takingAmount ?? null, transactionsHashes: r.transactionsHashes ?? null,
  latencyMs: r.latencyMs ?? null, source: r.source ?? null,
} : null;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** Result of a claimed manual order, or a copy the executor decided and sent by itself. Never silent (R49/R20). */
export async function execReport(db: Db, b: any, now = Date.now()) {
  const status = String(b?.status ?? "");
  if (!STATUSES.has(status)) throw new Error("status inválido");
  if (b?.kind === "result") {
    const id = String(b.id ?? "");
    const { data, error } = await db.from("real_orders").update({
      status, reason: b.reason ? String(b.reason).slice(0, 300) : null, clob_order_id: b.clobOrderId ?? null,
      filled_size: num(b.filledSize), avg_price: num(b.avgPrice), response: clean(b.response), updated_at: new Date(now).toISOString(),
    }).eq("id", id).eq("executor", "vps").eq("status", "submitted").select("id").maybeSingle();
    if (error) throw new Error("real_orders: " + error.message);
    if (data) await db.from("real_order_events").insert({ order_id: id, status, detail: { response: clean(b.response) } });
    return { ok: !!data };
  }
  if (b?.kind !== "copy") throw new Error("kind inválido");
  const key = String(b.idempotencyKey ?? "");
  if (!/^[\w:.-]{8,200}$/.test(key) || !/^\d{10,90}$/.test(String(b.tokenId ?? ""))) throw new Error("cópia inválida");
  const row = {
    idempotency_key: key, executor: "vps", source: "copytrade", source_ref: b.sourceRef ? String(b.sourceRef).slice(0, 200) : null,
    condition_id: b.conditionId ?? null, token_id: String(b.tokenId), outcome: b.outcome ? String(b.outcome).slice(0, 80) : null,
    side: b.side === "SELL" ? "SELL" : "BUY", limit_price: Math.min(0.999, Math.max(0.001, Number(b.limitPrice) || 0.5)),
    amount_cents: Math.max(1, Math.round(Number(b.amountCents) || 1)), status, reason: b.reason ? String(b.reason).slice(0, 300) : null,
    clob_order_id: b.clobOrderId ?? null, filled_size: num(b.filledSize), avg_price: num(b.avgPrice), geoblock: b.geo ?? null,
    response: clean(b.response), market_slug: b.marketSlug ? String(b.marketSlug).slice(0, 120) : null,
    detected_at: Number.isFinite(Number(b.detectedAt)) ? new Date(Number(b.detectedAt)).toISOString() : null,
    sent_at: Number.isFinite(Number(b.sentAt)) ? new Date(Number(b.sentAt)).toISOString() : null,
  };
  const { data, error } = await db.from("real_orders").upsert(row, { onConflict: "idempotency_key", ignoreDuplicates: true }).select("id");
  if (error) throw new Error("real_orders: " + error.message);
  const id = data?.[0]?.id;
  if (id) await db.from("real_order_events").insert({ order_id: id, status, detail: { response: clean(b.response), by: "vps" } });
  return { ok: true, id: id ?? null, duplicate: !id };
}
