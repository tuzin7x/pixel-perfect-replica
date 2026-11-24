/**
 * Context of the fix index v3 (owner 2026-11-23): public reputation of the wallets (Polymarket Data API v2,
 * leaderboard + user-stats, free, no key), the typical money of a match of the same tier and the team history
 * of suspicious matches (fix_snapshots, migration 0195). Display / alerting only; never a pick.
 */
import type { WalletIntel } from "./engine/fix-score";

type Db = any;
const DATA = "https://data-api.polymarket.com/v2";
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

async function getJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), headers: { accept: "application/json" } });
    if (!res.ok) return null;
    const j = await res.json();
    return j?.data ?? null;
  } catch { return null; }
}

/** One wallet's public reputation, shared cache 6 h (a failed read is not cached as a fact: null fields). */
export async function walletIntel(address: string): Promise<WalletIntel | null> {
  const a = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return null;
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`wallet-intel-v1:${a}`, { ttlMs: 6 * 3_600_000, staleMs: 24 * 3_600_000 }, async () => {
    const [lb, st] = await Promise.all([getJson(`${DATA}/leaderboard?user=${a}`), getJson(`${DATA}/user-stats?user=${a}`)]);
    if (!lb && !st) throw new Error("intel_unavailable");
    const joined = num(st?.join_date);
    return {
      username: typeof lb?.user_name === "string" && lb.user_name ? lb.user_name : null,
      pnl: num(lb?.pnl) ?? num(st?.all_time_pnl?.realized_pnl),
      volume: num(lb?.volume),
      rankPnl: num(lb?.rank_pnl),
      trades: num(st?.trades),
      joinedAt: joined !== null ? joined * 1000 : null,
    } satisfies WalletIntel;
  }).catch(() => null);
}

/** Reputation of several wallets, bounded concurrency. */
export async function walletIntelMany(addresses: string[], limit = 6): Promise<Map<string, WalletIntel>> {
  const list = [...new Set(addresses.map((x) => x.toLowerCase()))];
  const out = new Map<string, WalletIntel>();
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (i < list.length) { const a = list[i++]!; const r = await walletIntel(a); if (r) out.set(a, r); }
  }));
  return out;
}

/** Matches (30 days) that reached Suspeita/Suspeita alta, by team id. */
export async function suspiciousByTeam(db: Db, now = Date.now()): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
  const { data: snaps } = await db.from("fix_snapshots").select("match_id").in("level", ["suspeita", "alta"]).eq("model_version", FIX_MODEL_VERSION)
    .gte("as_of", new Date(now - 30 * 86_400_000).toISOString()).limit(5000);
  const ids = [...new Set((snaps ?? []).map((s: any) => s.match_id as string))];
  for (let k = 0; k < ids.length; k += 200) {
    const { data: ms } = await db.from("matches").select("id,team1_id,team2_id").in("id", ids.slice(k, k + 200));
    for (const m of ms ?? []) for (const t of [m.team1_id, m.team2_id]) if (t) { const s = out.get(t) ?? new Set<string>(); s.add(m.id); out.set(t, s); }
  }
  return out;
}
export function teamHistoryOf(byTeam: Map<string, Set<string>>, matchId: string, team1: string | null, team2: string | null): number {
  const s = new Set<string>();
  for (const t of [team1, team2]) for (const m of (t ? byTeam.get(t) : undefined) ?? []) if (m !== matchId) s.add(m);
  return s.size;
}

/** Typical money of a match per tier: median of the other FINISHED matches (complete volume; null below 3 samples). */
export function tierBaseline(rows: { matchId: string; tier: string | null; totalUsd: number; status?: string }[], matchId: string, tier: string | null): number | null {
  const xs = rows.filter((r) => r.matchId !== matchId && (r.status === undefined || r.status === "finished") && (r.tier ?? "?") === (tier ?? "?") && r.totalUsd > 0).map((r) => r.totalUsd).sort((a, b) => a - b);
  if (xs.length < 3) return null;
  const m = xs.length >> 1;
  return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2;
}

/** Wallets worth a reputation read: the biggest of the match with US$ 200+ (max 12). */
export function intelCandidates(bettors: { wallet: string; usd: number }[], max = 25): string[] {
  return bettors.filter((b) => b.usd >= 100).sort((a, b) => b.usd - a.usd).slice(0, max).map((b) => b.wallet);
}
