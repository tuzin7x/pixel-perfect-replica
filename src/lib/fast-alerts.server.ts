/**
 * Fast path of the alerts (owner 2026-11-24, "tem que ser instantâneo"): runs the moment the real-time collector's
 * fills are stored, on those fills only, before the full match recomputation (`detectWalletMatchEvents`) that still
 * runs after it and covers everything else (side switches, exits, wallets that only became suspicious later).
 * - a wallet already marked / followed / repeat offender buying US$ 50+: `wallet_match_events` at once;
 * - a buy of US$ 300+ by an elite wallet (the owner's hand-picked list, `elite_wallets`): `elite_entries` at once.
 * Same keys as the full path (event_key / entry_key), so nothing is recorded twice. Display/alerting only (R63-R65).
 */
type Db = any;
export interface StoredFill { tx_hash: string; wallet: string; side: string; condition_id: string; outcome: string | null; size: number; price: number; usd: number; match_id: string; block_time: string | null; fetched_at: string }

const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

/** Pure: one aggregated buy per (tx, wallet, market, outcome), oriented to the fixture's team 1 (A) / team 2 (B). */
export function aggregateBuys(fills: StoredFill[], teams: Map<string, { a: string; b: string }>) {
  const by = new Map<string, { key: string; tx: string; wallet: string; matchId: string; conditionId: string; outcome: string; usd: number; shares: number; ts: number; side: "A" | "B" }>();
  for (const f of fills) {
    if (f.side !== "BUY" || !(f.price > 0.03 && f.price < 0.97)) continue;
    const t = teams.get(f.match_id);
    const o = norm(f.outcome);
    const side = t && o ? (o === norm(t.a) ? "A" : o === norm(t.b) ? "B" : null) : null;
    if (!side) continue; // totals / handicap / unknown names: the full path decides
    const wallet = f.wallet.toLowerCase(), cond = f.condition_id.toLowerCase();
    const key = `${f.tx_hash}|${wallet}|${cond}`;
    const ts = Date.parse(f.block_time ?? f.fetched_at);
    const cur = by.get(key) ?? { key, tx: f.tx_hash, wallet, matchId: f.match_id, conditionId: cond, outcome: f.outcome ?? "", usd: 0, shares: 0, ts, side };
    cur.usd += Number(f.usd) || 0; cur.shares += Number(f.size) || 0; cur.ts = Math.max(cur.ts, ts);
    by.set(key, cur);
  }
  return [...by.values()];
}

let setsCache: { at: number; v: Awaited<ReturnType<typeof import("./integrity-monitor.server").readSuspiciousSets>> } | null = null;

export async function fastLiveAlerts(db: Db, fills: StoredFill[], now = Date.now()) {
  const ids = [...new Set(fills.map((f) => f.match_id).filter(Boolean))];
  if (!ids.length) return { events: 0, elite: 0 };
  const { data: ms } = await db.from("matches").select("id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", ids);
  const teams = new Map<string, { a: string; b: string }>((ms ?? []).map((m: any) => [m.id, { a: m.team1?.name ?? "", b: m.team2?.name ?? "" }]));
  const buys = aggregateBuys(fills, teams);
  if (!buys.length) return { events: 0, elite: 0 };
  const name = (b: (typeof buys)[number]) => (b.side === "A" ? teams.get(b.matchId)!.a : teams.get(b.matchId)!.b);
  const marketOf = new Map<string, string>();
  {
    const { data: links } = await db.from("match_market_links").select("condition_id,market_name").in("condition_id", [...new Set(buys.map((b) => b.conditionId))]);
    for (const l of links ?? []) {
      const n = String(l.market_name ?? "");
      const m = /Map\s*([1-5])\s*Winner/i.exec(n);
      marketOf.set(String(l.condition_id).toLowerCase(), m ? `Mapa ${m[1]}` : /\(BO\d\)/i.test(n) ? "Série (ML)" : n.replace(/^Counter-Strike:\s*/i, "").slice(0, 60));
    }
  }

  // 1. Known suspicious wallets (marked by the staff, followed, repeat offenders): no recomputation needed.
  if (!setsCache || now - setsCache.at > 30_000) {
    const { readSuspiciousSets } = await import("./integrity-monitor.server");
    setsCache = { at: now, v: await readSuspiciousSets(db) };
  }
  const sets = setsCache.v;
  const known = buys.filter((b) => b.usd >= 100 && (sets.marked.has(b.wallet) || sets.followed.has(b.wallet) || sets.repeat.has(b.wallet)));
  let events = 0;
  if (known.length) {
    const { data: before } = await db.from("live_fills").select("wallet,match_id,block_time")
      .in("match_id", [...new Set(known.map((b) => b.matchId))]).in("wallet", [...new Set(known.map((b) => b.wallet))]).limit(2000);
    const rows = known.map((b) => {
      const earlier = (before ?? []).some((r: any) => r.match_id === b.matchId && r.wallet === b.wallet && Date.parse(r.block_time ?? "") < b.ts);
      const kind = earlier ? "aumentou" : "entrou";
      const reasons = [...(sets.marked.has(b.wallet) ? ["marcada"] : []), ...(sets.repeat.has(b.wallet) ? ["reincidente"] : []), ...(sets.followed.has(b.wallet) ? ["seguida"] : [])];
      return { event_key: `${b.matchId}:${b.wallet}:${kind}:${b.ts}`, match_id: b.matchId, wallet: b.wallet, kind, side: b.side, team: name(b),
        market: marketOf.get(b.conditionId) ?? null, usd: Math.round(b.usd * 100) / 100, reasons, event_at: new Date(b.ts).toISOString() };
    });
    const { error } = await db.from("wallet_match_events").upsert(rows, { onConflict: "event_key", ignoreDuplicates: true });
    if (!error) events = rows.length;
  }

  // 2. Elite wallets buying US$ 300+ (the owner's hand-picked list).
  const big = buys.filter((b) => b.usd >= 300).slice(0, 10);
  let elite = 0;
  if (big.length) {
    const { walletIntelMany } = await import("./fix-context.server");
    const { readEliteSet } = await import("./elite-wallets.server");
    // Elite = the owner's hand-picked list only (2026-11-25).
    const eliteSet = await readEliteSet(db);
    const mine = big.filter((b) => eliteSet.has(b.wallet.toLowerCase()));
    const intel = mine.length ? await walletIntelMany(mine.map((b) => b.wallet), 5).catch(() => new Map()) : new Map();
    const rows = mine.map((b) => {
      const i = intel.get(b.wallet) ?? { username: null, pnl: null, rankPnl: null };
      const price = b.shares > 0 ? b.usd / b.shares : 0.5;
      return { entry_key: b.key, match_id: b.matchId, wallet: b.wallet, username: i.username, pnl: i.pnl, rank_pnl: i.rankPnl === null ? null : Math.round(i.rankPnl),
        condition_id: b.conditionId, market: marketOf.get(b.conditionId) ?? null, outcome: name(b), side: b.side, team: name(b), usd: Math.round(b.usd * 100) / 100,
        price: Math.min(0.999, Math.max(0.001, Math.round(price * 1000) / 1000)), entered_at: new Date(b.ts).toISOString(),
        source_url: `https://polymarket.com/profile/${b.wallet}`, fetched_at: new Date(now).toISOString() };
    });
    if (rows.length) {
      const { error } = await db.from("elite_entries").upsert(rows, { onConflict: "entry_key", ignoreDuplicates: true });
      if (!error) elite = rows.length;
    }
  }
  return { events, elite };
}
