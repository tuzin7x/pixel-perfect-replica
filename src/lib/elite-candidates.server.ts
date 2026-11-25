/**
 * Elite candidates reader (owner 2026-11-25): profile of the hand-picked elite wallets from their public Polymarket
 * trades, compared with the biggest CS bettors of the last 14 days. Suggestions only: nothing is ever added to the
 * elite list here. Public data, free Data API v2; each wallet profile is cached 12 h, the ranking 6 h.
 */
import { centroid, profileOf, rankCandidates, type PublicTrade, type WalletProfile } from "./engine/elite-candidates";

type Db = any;
const DATA = "https://data-api.polymarket.com/v2";

async function getJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { accept: "application/json" } });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/** Last 500 public trades + realized profit of one wallet, as a profile (null = too little data). */
export async function walletProfile(address: string): Promise<{ profile: WalletProfile | null; name: string | null }> {
  const a = address.toLowerCase();
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`wallet-profile-v1:${a}`, { ttlMs: 12 * 3_600_000, staleMs: 48 * 3_600_000 }, async () => {
    const [tr, st] = await Promise.all([getJson(`${DATA}/trades?user=${a}&limit=500`), getJson(`${DATA}/user-stats?user=${a}`)]);
    if (!tr?.data) throw new Error("trades_unavailable");
    const trades: PublicTrade[] = tr.data.map((t: any) => ({ title: String(t.title ?? ""), side: String(t.side ?? ""), size: Number(t.size) || 0, price: Number(t.price) || 0, timestamp: Number(t.timestamp) || 0 }));
    const p = st?.data?.all_time_pnl;
    const pnl = p ? (Number(p.realized_market_pnl) || 0) + (Number(p.realized_lp_pnl) || 0) + (Number(p.realized_combo_pnl) || 0) : null;
    const name = tr.data.find((t: any) => t.name)?.name ?? null;
    return { profile: profileOf(trades, pnl), name: name && !/^0x[0-9a-f]{40}/i.test(name) ? String(name) : null };
  }).catch(() => ({ profile: null, name: null }));
}

async function profilesOf(addresses: string[], concurrency = 6) {
  const out = new Map<string, { profile: WalletProfile | null; name: string | null }>();
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, addresses.length) }, async () => {
    while (i < addresses.length) { const a = addresses[i++]!; out.set(a, await walletProfile(a)); }
  }));
  return out;
}

export async function readEliteCandidates(db: Db, now = Date.now()) {
  const { readEliteSet } = await import("./elite-wallets.server");
  const eliteSet = await readEliteSet(db);
  if (!eliteSet.size) return { elite: null, eliteCount: 0, candidates: [], asOf: now };
  const eliteProfiles = await profilesOf([...eliteSet]);
  const ref = centroid([...eliteProfiles.values()].map((x) => x.profile).filter((p): p is WalletProfile => !!p));
  if (!ref) return { elite: null, eliteCount: eliteSet.size, candidates: [], asOf: now };
  const { data: pool, error } = await db.rpc("elite_candidate_pool", { p_since: new Date(now - 14 * 86_400_000).toISOString(), p_min_usd: 1000, p_min_matches: 2, p_limit: 120 });
  if (error) throw new Error("elite_candidate_pool: " + error.message);
  const top = (pool ?? []).filter((r: any) => !eliteSet.has(String(r.wallet).toLowerCase())).slice(0, 60);
  const profiles = await profilesOf(top.map((r: any) => String(r.wallet).toLowerCase()));
  const ranked = rankCandidates(top.map((r: any) => {
    const a = String(r.wallet).toLowerCase();
    return { address: a, profile: profiles.get(a)?.profile ?? null, csUsd14d: Number(r.usd) || 0, matches14d: Number(r.matches) || 0 };
  }), ref, eliteSet);
  return {
    elite: ref, eliteCount: eliteSet.size, asOf: now, compared: top.length,
    candidates: ranked.map((c) => ({ ...c, name: profiles.get(c.address)?.name ?? null })),
  };
}

export const CANDIDATES_CACHE = { ttlMs: 6 * 3_600_000, staleMs: 24 * 3_600_000 };
export function candidatesKey(eliteSet: Set<string>): string {
  const key = [...eliteSet].sort().join(",");
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return `elite-candidates-v1:${eliteSet.size}:${(h >>> 0).toString(36)}`;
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
