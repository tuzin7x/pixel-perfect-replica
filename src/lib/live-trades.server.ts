/**
 * Live trade feed reader (owner 2026-11-23): on-chain fills from the collector (`live_fills`, ~1-3 s) merged with
 * the Data API trades (`wallet_trades`, fallback when the collector is down), aggregated per wallet per transaction,
 * US$ 100+ only (owner 2026-11-25), each with the wallet's position in that outcome before and after it. Staff only (both tables are admin-read). Display and alerting only, never a pick.
 */
import { aggregateFills, stampFromFills, type RawFill } from "./engine/live-trades";

type Db = any;
const WINDOW_MS = 3 * 3_600_000;

export async function readLiveTrades(db: Db, matchId: string | null, now = Date.now(), full = false) {
  const { listIntegrityMatches, readSuspiciousSets } = await import("./integrity-monitor.server");
  const rows = await listIntegrityMatches(db, now);
  const scope = matchId ? rows.filter((r) => r.matchId === matchId)
    : rows.filter((r) => r.status === "live" || (r.kickoffMs <= now + 3_600_000 && r.kickoffMs >= now - 4 * 3_600_000)).slice(0, 25);
  const ids = matchId ? [matchId] : scope.map((r) => r.matchId);
  const { readCollectorHeartbeat, COLLECTOR_STALE_MS } = await import("./live-fills.server");
  const beat = await readCollectorHeartbeat(db).catch(() => null);
  const collectorUp = beat === null ? null : now - beat < COLLECTOR_STALE_MS;
  if (!ids.length) return { trades: [], asOf: now, collectorUp, markets: [] as { condition: string; ended: boolean; winnerName: string | null; volumeUsd: number | null }[], partial: false };
  // One match: every trade of the match, ended markets included (owner 2026-11-24: "deixar registrado").
  const since = new Date(matchId ? 0 : now - WINDOW_MS).toISOString();
  const [{ data: lf }, { data: links }] = await Promise.all([
    import("./db-pages.server").then(({ fetchAllRows }) => fetchAllRows<any>((from, to) => db.from("live_fills").select("tx_hash,wallet,side,token_id,condition_id,outcome,size,usd,block_time,received_at,match_id")
      .in("match_id", ids).gte("received_at", since).order("received_at", { ascending: false }).order("log_index", { ascending: true }).range(from, to), matchId ? (full ? 500_000 : 3000) : 4000)),
    db.from("match_market_links").select("match_id,condition_id,market_name").in("match_id", ids).limit(500),
  ]);
  const condMatch = new Map<string, string>((links ?? []).map((l: any) => [String(l.condition_id).toLowerCase(), l.match_id]));
  const marketName = new Map<string, string>((links ?? []).map((l: any) => [String(l.condition_id).toLowerCase(), l.market_name ?? ""]));
  const fills: RawFill[] = (lf ?? []).map(liveRow);
  // Fallback source: the Data API trades of the same markets, skipping any (tx, wallet) the collector already has.
  const conds = [...new Set((links ?? []).map((l: any) => String(l.condition_id)))];
  if (conds.length) {
    const { fetchAllRows } = await import("./db-pages.server");
    const { data: wt } = await fetchAllRows<any>((from, to) => db.from("wallet_trades")
      .select("transaction_hash,side,outcome,size,price,value_usd,timestamp,token_id,condition_id,wallet:wallet_addresses(address)")
      .in("condition_id", conds).gte("timestamp", since).order("timestamp", { ascending: false }).order("id", { ascending: true }).range(from, to), matchId ? (full ? 500_000 : 2000) : 2000);
    mergeDataApi(fills, wt ?? [], condMatch);
  }
  const valid = fills.filter((x) => Number.isFinite(x.ts) && x.usd > 0);
  // First read of a match: its latest fills only (≈0,5 s); the whole match when the viewer asks for more.
  const trades = matchId ? aggregateFills(valid, undefined, full ? Number.MAX_SAFE_INTEGER : 300) : aggregateFills(valid);
  const partial = !!matchId && !full;
  // "Anterior no mercado" needs each shown wallet's whole history in these markets (the read above may be a window).
  if (trades.length && (partial || !matchId)) {
    const history = await walletHistory(db, ids, conds as string[], [...new Set(trades.map((t) => t.wallet))], condMatch).catch(() => null);
    if (history) stampFromFills(trades, history);
  }
  // Per market of one match: ended / winner (Gamma, shared 30 s) and the money that entered it (every buy, any size).
  let markets: { condition: string; ended: boolean; winnerName: string | null; volumeUsd: number | null }[] = [];
  if (matchId && conds.length) {
    const { marketStatuses } = await import("./integrity-monitor.server");
    const st = await marketStatuses(conds as string[]).catch(() => new Map());
    const vol = new Map<string, number>();
    for (const x of valid) if (x.side === "BUY") vol.set(x.condition, (vol.get(x.condition) ?? 0) + x.usd);
    markets = (conds as string[]).map((c) => { const k = c.toLowerCase(); const s: any = st.get(k); return { condition: k, ended: !!s?.ended, winnerName: s?.winnerName ?? null, volumeUsd: partial ? null : vol.get(k) ?? 0 }; });
  }
  const addrs = [...new Set(trades.map((t) => t.wallet))];
  // Every-match feed (source of the Windows notices, owner 2026-11-25): elite wallet / account age from the public
  // Polymarket profile (shared 6 h cache). Never waits more than ~1,5 s; the rest finishes in the background.
  const intel = !matchId && addrs.length ? await walletFlags(addrs) : new Map<string, { elite: boolean; joinedAt: number | null }>();
  const [{ data: ws }, sets] = await Promise.all([
    addrs.length ? db.from("wallet_addresses").select("address,alias").in("address", addrs) : Promise.resolve({ data: [] }),
    readSuspiciousSets(db),
  ]);
  const alias = new Map<string, string | null>((ws ?? []).map((w: any) => [w.address, w.alias ?? null]));
  const label = new Map(rows.map((r) => [r.matchId, `${r.teamA} x ${r.teamB}`]));
  return {
    asOf: now, collectorUp, markets, partial,
    trades: trades.map((t) => ({
      ...t, alias: alias.get(t.wallet) ?? null, market: marketName.get(t.condition) || null,
      match: t.matchId ? label.get(t.matchId) ?? null : null,
      marked: sets.marked.has(t.wallet) || sets.followed.has(t.wallet),
      elite: intel.get(t.wallet)?.elite ?? false, joinedAt: intel.get(t.wallet)?.joinedAt ?? null,
    })),
  };
}

function liveRow(r: any): RawFill {
  return {
    tx: r.tx_hash, wallet: r.wallet, side: r.side, token: r.token_id, condition: String(r.condition_id).toLowerCase(), outcome: r.outcome,
    size: Number(r.size), usd: Number(r.usd), ts: Date.parse(r.block_time ?? r.received_at), matchId: r.match_id,
  };
}

/** Data API trades added to the on-chain fills, skipping any (tx, wallet) the collector already has. */
function mergeDataApi(fills: RawFill[], rows: any[], condMatch: Map<string, string>) {
  const seen = new Set(fills.map((x) => `${x.tx}|${x.wallet}`));
  for (const r of rows) {
    const wallet = String(r.wallet?.address ?? r.address ?? "").toLowerCase();
    const tx = String(r.transaction_hash ?? "").toLowerCase();
    if (!wallet || !tx || seen.has(`${tx}|${wallet}`)) continue;
    const cond = String(r.condition_id).toLowerCase();
    const size = Number(r.size), price = Number(r.price);
    fills.push({ tx, wallet, side: String(r.side).toUpperCase() === "SELL" ? "SELL" : "BUY", token: String(r.token_id ?? r.outcome), condition: cond, outcome: r.outcome ?? null,
      size, usd: Number(r.value_usd ?? size * price), ts: Date.parse(r.timestamp), matchId: condMatch.get(cond) ?? null });
  }
}

/** Every movement (any size, whole history) of these wallets in these matches' markets, both sources merged. */
async function walletHistory(db: Db, matchIds: string[], conds: string[], wallets: string[], condMatch: Map<string, string>): Promise<RawFill[]> {
  const { fetchAllRows } = await import("./db-pages.server");
  const out: RawFill[] = [];
  for (let i = 0; i < wallets.length; i += 150) {
    const chunk = wallets.slice(i, i + 150);
    const [{ data: lf, error }, { data: wa }] = await Promise.all([
      fetchAllRows<any>((from, to) => db.from("live_fills").select("tx_hash,wallet,side,token_id,condition_id,outcome,size,usd,block_time,received_at,match_id")
        .in("match_id", matchIds).in("wallet", chunk).order("block_time", { ascending: true }).order("log_index", { ascending: true }).range(from, to)),
      conds.length ? db.from("wallet_addresses").select("id,address").in("address", chunk) : Promise.resolve({ data: [] }),
    ]);
    if (error) throw new Error(error.message);
    const part = (lf ?? []).map(liveRow);
    const idTo = new Map<string, string>((wa ?? []).map((w: any) => [w.id, String(w.address).toLowerCase()]));
    if (idTo.size && conds.length) {
      const { data: wt } = await fetchAllRows<any>((from, to) => db.from("wallet_trades")
        .select("transaction_hash,side,outcome,size,price,value_usd,timestamp,token_id,condition_id,wallet_id")
        .in("condition_id", conds).in("wallet_id", [...idTo.keys()]).order("timestamp", { ascending: true }).order("id", { ascending: true }).range(from, to));
      mergeDataApi(part, (wt ?? []).map((r: any) => ({ ...r, address: idTo.get(r.wallet_id) })), condMatch);
    }
    out.push(...part);
  }
  return out.filter((x) => Number.isFinite(x.ts) && x.usd > 0);
}

/** Elite flag and join date of these wallets: whatever the shared cache / Polymarket answers within ~1,5 s. */
async function walletFlags(wallets: string[]): Promise<Map<string, { elite: boolean; joinedAt: number | null }>> {
  const { walletIntel } = await import("./fix-context.server");
  const { readEliteSet } = await import("./elite-wallets.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Elite = the owner's hand-picked list only (2026-11-25); the public profile gives the account age.
  const eliteSet = await readEliteSet(supabaseAdmin);
  const got = new Map<string, { elite: boolean; joinedAt: number | null }>(wallets.map((w) => [w, { elite: eliteSet.has(w.toLowerCase()), joinedAt: null }]));
  let i = 0;
  const run = Promise.all(Array.from({ length: Math.min(8, wallets.length) }, async () => {
    while (i < wallets.length) {
      const a = wallets[i++]!;
      const r = await walletIntel(a).catch(() => null);
      got.set(a, { elite: eliteSet.has(a.toLowerCase()), joinedAt: r?.joinedAt ?? null });
    }
  }));
  const done = await Promise.race([run.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 1500))]);
  if (!done) {
    const { responseWaitUntil } = await import("./shared-cache.server");
    const wu = await responseWaitUntil().catch(() => null);
    if (wu) wu(run);
  }
  return new Map(got);
}
