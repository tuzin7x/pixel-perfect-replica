/**
 * Elite candidates reader v2 (owner 2026-11-25: "números parecidos não significam perfis parecidos"). The hand-picked
 * elite wallets are the only reference: their public Polymarket trades say WHICH matches, tiers, tournaments and market
 * kinds they bet on. The pool is the wallets that bought (US$ 100+) in those same markets — lower tiers first, tier S
 * last — and each one is compared by operational profile (`opSimilarity`), never by volume, profit or ROI.
 * Suggestions only: nothing is ever added to the elite list here. Public data, free Data API v2; each wallet's trades
 * cached 12 h, the ranking 6 h.
 */
import { eliteReference, opProfile, pairKey, parseCsTitle, rankCandidates, referenceLine, type MatchInfo, type MatchLookup, type OpProfile, type PublicTrade } from "./engine/elite-candidates";

type Db = any;
const DATA = "https://data-api.polymarket.com/v2";

async function getJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { accept: "application/json" } });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

const tradeOf = (t: any): PublicTrade => ({
  title: String(t.title ?? ""), side: String(t.side ?? ""), size: Number(t.size) || 0, price: Number(t.price) || 0,
  timestamp: Number(t.timestamp) || 0, conditionId: t.condition_id ? String(t.condition_id).toLowerCase() : undefined,
});

/** Last 500 public trades, realized profit and public name of one wallet (12 h cache). */
export async function walletPublic(address: string): Promise<{ trades: PublicTrade[]; pnl: number | null; name: string | null }> {
  const a = address.toLowerCase();
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`wallet-public-v2:${a}`, { ttlMs: 12 * 3_600_000, staleMs: 48 * 3_600_000 }, async () => {
    const [tr, st] = await Promise.all([getJson(`${DATA}/trades?user=${a}&limit=500`), getJson(`${DATA}/user-stats?user=${a}`)]);
    if (!tr?.data) throw new Error("trades_unavailable");
    const p = st?.data?.all_time_pnl;
    const pnl = p ? (Number(p.realized_market_pnl) || 0) + (Number(p.realized_lp_pnl) || 0) + (Number(p.realized_combo_pnl) || 0) : null;
    const name = tr.data.find((t: any) => t.name)?.name ?? null;
    return { trades: tr.data.map(tradeOf), pnl, name: name && !/^0x[0-9a-f]{3,}/i.test(name) ? String(name) : null };
  }).catch(() => ({ trades: [], pnl: null, name: null }));
}

async function pooled<T, R>(xs: T[], f: (x: T) => Promise<R>, concurrency = 6): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, xs.length) }, async () => {
    while (i < xs.length) { const k = i++; out[k] = await f(xs[k]!); }
  }));
  return out;
}

/** Our matches of the last 150 days by team pair (any order) and by linked Polymarket market. */
async function matchLookup(db: Db, now: number): Promise<MatchLookup> {
  const byPair = new Map<string, { at: number; info: MatchInfo }[]>();
  const byId = new Map<string, MatchInfo>();
  const since = new Date(now - 150 * 86_400_000).toISOString();
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from("matches")
      .select("id,scheduled_at,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name,tier)")
      .gte("scheduled_at", since).order("scheduled_at", { ascending: true }).range(from, from + 999);
    if (error) throw new Error("matches: " + error.message);
    for (const m of data ?? []) {
      const info: MatchInfo = { matchId: String(m.id), tier: m.tournament?.tier ?? null, tournament: m.tournament?.name ?? null };
      byId.set(info.matchId, info);
      if (!m.team1?.name || !m.team2?.name) continue;
      const k = pairKey(m.team1.name, m.team2.name);
      const list = byPair.get(k) ?? [];
      list.push({ at: Date.parse(m.scheduled_at), info });
      byPair.set(k, list);
    }
    if ((data ?? []).length < 1000) break;
  }
  const byCond = new Map<string, MatchInfo>();
  const { data: links } = await db.from("match_market_links").select("match_id,condition_id").limit(5000);
  for (const l of links ?? []) { const info = byId.get(String(l.match_id)); if (info && l.condition_id) byCond.set(String(l.condition_id).toLowerCase(), info); }
  return (pair, ts, conditionId) => {
    const c = conditionId ? byCond.get(conditionId) : undefined;
    if (c) return c;
    if (!pair) return null;
    let best: { d: number; info: MatchInfo } | null = null;
    for (const x of byPair.get(pair) ?? []) { const d = Math.abs(x.at - ts); if (d <= 3 * 86_400_000 && (!best || d < best.d)) best = { d, info: x.info }; }
    return best?.info ?? null;
  };
}

export async function readEliteCandidates(db: Db, now = Date.now()) {
  const { readEliteSet } = await import("./elite-wallets.server");
  const eliteSet = await readEliteSet(db);
  if (!eliteSet.size) return { elite: null, eliteCount: 0, candidates: [], asOf: now };
  const lookup = await matchLookup(db, now);
  const eliteAddr = [...eliteSet];
  const elitePub = await pooled(eliteAddr, walletPublic);
  const ref = eliteReference(elitePub.map((x) => opProfile(x.trades, lookup)).filter((p): p is OpProfile => !!p));
  if (!ref) return { elite: null, eliteCount: eliteSet.size, candidates: [], asOf: now };

  // Markets the elite traded in CS, by money; tier S markets go last (owner: lower tiers are the elite's ground).
  const markets = new Map<string, { usd: number; tierS: boolean }>();
  for (const x of elitePub) for (const t of x.trades) {
    if (!t.conditionId || !parseCsTitle(t.title).cs) continue;
    const info = lookup(parseCsTitle(t.title).pair, t.timestamp * (t.timestamp < 1e12 ? 1000 : 1), t.conditionId);
    const m = markets.get(t.conditionId) ?? { usd: 0, tierS: (info?.tier ?? "").toLowerCase() === "s" };
    m.usd += t.size * t.price;
    markets.set(t.conditionId, m);
  }
  const chosen = [...markets.entries()].sort((a, b) => Number(a[1].tierS) - Number(b[1].tierS) || b[1].usd - a[1].usd).slice(0, 25).map(([k]) => k);
  const seen = new Map<string, { markets: Set<string>; usd: number }>();
  const books = await pooled(chosen, (c) => getJson(`${DATA}/trades?condition_id=${c}&limit=500`), 5);
  books.forEach((b, i) => {
    for (const t of b?.data ?? []) {
      const w = String(t.proxy_wallet ?? "").toLowerCase();
      const u = (Number(t.size) || 0) * (Number(t.price) || 0);
      if (!/^0x[0-9a-f]{40}$/.test(w) || eliteSet.has(w) || String(t.side).toUpperCase() !== "BUY" || u < 100) continue;
      const s = seen.get(w) ?? { markets: new Set<string>(), usd: 0 };
      s.markets.add(chosen[i]!); s.usd += u;
      seen.set(w, s);
    }
  });
  const top = [...seen.entries()].sort((a, b) => b[1].markets.size - a[1].markets.size || b[1].usd - a[1].usd).slice(0, 60);
  const pub = await pooled(top.map(([a]) => a), walletPublic);
  const ranked = rankCandidates(top.map(([a, s], i) => ({ address: a, profile: opProfile(pub[i]!.trades, lookup), sharedMarkets: s.markets.size })), ref, eliteSet);
  const byAddr = new Map(top.map(([a], i) => [a, pub[i]!]));
  return {
    elite: { line: referenceLine(ref), wallets: elitePub.filter((x) => x.trades.length).length, markets: markets.size, identified: ref.identified },
    eliteCount: eliteSet.size, asOf: now, compared: top.length, marketsRead: chosen.length,
    candidates: ranked.map((c) => ({
      address: c.address, score: c.score, reasons: c.reasons, sharedMarkets: c.sharedMarkets, tierSHeavy: c.tierSHeavy,
      name: byAddr.get(c.address)?.name ?? null, pnl: byAddr.get(c.address)?.pnl ?? null,
    })),
  };
}

export const CANDIDATES_CACHE = { ttlMs: 6 * 3_600_000, staleMs: 24 * 3_600_000 };
export function candidatesKey(eliteSet: Set<string>): string {
  const key = [...eliteSet].sort().join(",");
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return `elite-candidates-v2:${eliteSet.size}:${(h >>> 0).toString(36)}`;
}

/**
 * Wallets that bet like the elite (similarity score by address), read ONLY from the cached ranking: never computes it
 * (the "Para seguir" page does), so the match analysis never waits for the public API.
 */
export async function peekEliteLike(db: Db): Promise<Record<string, number>> {
  const { readEliteSet } = await import("./elite-wallets.server");
  const eliteSet = await readEliteSet(db);
  if (!eliteSet.size) return {};
  const { sharedCached } = await import("./shared-cache.server");
  const r: any = await sharedCached(candidatesKey(eliteSet), CANDIDATES_CACHE, async () => { throw new Error("not_ready"); }).catch(() => null);
  const out: Record<string, number> = {};
  for (const c of r?.candidates ?? []) out[String(c.address).toLowerCase()] = Number(c.score) || 0;
  return out;
}
