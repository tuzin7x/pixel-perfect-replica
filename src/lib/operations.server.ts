/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows and public JSON payloads */
/**
 * Operações (redesign 2026-11-23): read-only account view and the copytrade simulation.
 * - "Minha Polymarket" reads the PUBLIC Data API v2 of a wallet address the owner gives. No private key, API
 *   secret or signature is ever asked for, stored or sent: reading positions needs none.
 * - The copytrade simulation reads the fills the collector already stored (`wallet_trades`) for the wallets
 *   marked as followed (`wallet_addresses.is_watched`). Nothing is written.
 */
import { DEFAULT_COPY_RULES, simulateCopytrade, summarizeCopies, type CopyRules, type SourceFill } from "./engine/copytrade";
import { marketKindOf, resolveOutcomeSides } from "./integrity-monitor.server";

type Db = any;
const DATA = "https://data-api.polymarket.com/v2";
export const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

async function getJson(url: string, ms = 5000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json", "accept-encoding": "gzip" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export interface AccountPosition {
  title: string; outcome: string; status: string; size: number; avgPrice: number; currentPrice: number;
  costUsd: number; valueUsd: number; pnlUsd: number; redeemable: boolean; slug: string; conditionId: string; endDate: string | null;
}
export interface AccountActivity { at: number; type: string; side: string | null; title: string; outcome: string | null; usd: number; price: number | null; tx: string | null }

export function parsePositions(raw: any): AccountPosition[] {
  return (Array.isArray(raw?.data) ? raw.data : []).map((p: any) => ({
    title: String(p.title ?? "Mercado"), outcome: String(p.outcome ?? ""), status: String(p.status ?? ""),
    size: Number(p.current_size ?? p.total_size ?? 0), avgPrice: Number(p.avg_price ?? 0), currentPrice: Number(p.current_price ?? 0),
    costUsd: Number(p.total_cost_usdc ?? 0), valueUsd: Number(p.current_value ?? 0), pnlUsd: Number(p.total_pnl ?? 0),
    redeemable: !!p.redeemable, slug: String(p.event_slug ?? p.slug ?? ""), conditionId: String(p.condition_id ?? ""), endDate: p.end_date ?? null,
  }));
}

export function parseActivity(raw: any): AccountActivity[] {
  return (Array.isArray(raw?.data) ? raw.data : []).map((a: any) => ({
    at: Number(a.timestamp ?? 0) * 1000, type: String(a.type ?? ""), side: a.side ?? null, title: String(a.title ?? ""),
    outcome: a.outcome ?? null, usd: Number(a.usdc_size ?? 0), price: a.price == null ? null : Number(a.price), tx: a.transaction_hash ?? null,
  }));
}

export async function readMyPolymarket(address: string) {
  if (!ADDRESS_RE.test(address)) throw new Error("Endereço inválido.");
  const a = address.toLowerCase();
  const [value, open, closed, activity] = await Promise.allSettled([
    getJson(`${DATA}/value?user=${a}`),
    getJson(`${DATA}/positions?user=${a}&limit=100`),
    getJson(`${DATA}/positions?user=${a}&limit=50&status=CLOSED`),
    getJson(`${DATA}/activity?user=${a}&limit=50`),
  ]);
  const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  const errors = [value, open, closed, activity].filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason?.message ?? r));
  return {
    address: a,
    readAt: Date.now(),
    valueUsd: ok(value)?.data?.value != null ? Number(ok(value).data.value) : null,
    open: ok(open) ? parsePositions(ok(open)) : null,
    closed: ok(closed) ? parsePositions(ok(closed)) : null,
    activity: ok(activity) ? parseActivity(ok(activity)) : null,
    errors,
  };
}

export function sanitizeRules(raw: Partial<CopyRules> | undefined): CopyRules {
  const r = { ...DEFAULT_COPY_RULES, ...(raw ?? {}) };
  const num = (x: unknown, lo: number, hi: number, d: number) => (typeof x === "number" && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  return {
    minSourceUsd: num(r.minSourceUsd, 1, 1_000_000, DEFAULT_COPY_RULES.minSourceUsd),
    stakeUsd: num(r.stakeUsd, 1, 10_000, DEFAULT_COPY_RULES.stakeUsd),
    maxPrice: num(r.maxPrice, 0.02, 0.99, DEFAULT_COPY_RULES.maxPrice),
    minPrice: num(r.minPrice, 0.01, 0.98, DEFAULT_COPY_RULES.minPrice),
    maxPriceDiff: num(r.maxPriceDiff, 0, 0.5, DEFAULT_COPY_RULES.maxPriceDiff),
    maxSignalAgeSec: num(r.maxSignalAgeSec, 5, 3600, DEFAULT_COPY_RULES.maxSignalAgeSec),
    maxPerMatchUsd: num(r.maxPerMatchUsd, 1, 100_000, DEFAULT_COPY_RULES.maxPerMatchUsd),
    maxPerDayUsd: num(r.maxPerDayUsd, 1, 1_000_000, DEFAULT_COPY_RULES.maxPerDayUsd),
    copySells: typeof r.copySells === "boolean" ? r.copySells : DEFAULT_COPY_RULES.copySells,
  };
}

export async function readCopytrade(db: Db, rulesRaw: Partial<CopyRules> | undefined, days = 7, now = Date.now()) {
  const rules = sanitizeRules(rulesRaw);
  const since = new Date(now - Math.min(30, Math.max(1, days)) * 86_400_000).toISOString();
  const { data: ws, error: we } = await db.from("wallet_addresses").select("id,address,alias,last_activity_at").eq("is_watched", true).limit(200);
  if (we) throw new Error("wallet_addresses: " + we.message);
  const followed = (ws ?? []) as { id: string; address: string; alias: string | null; last_activity_at: string | null }[];
  if (!followed.length) return { rules, days, followed: [], decisions: [], summary: summarizeCopies([]), gaps: ["Nenhuma carteira seguida ainda. Abra uma carteira e marque “Seguir”."] };
  const ids = followed.map((w) => w.id);
  const { data: src, error: se } = await db.from("wallet_trades")
    .select("id,wallet_id,condition_id,side,outcome,outcome_index,size,price,timestamp,received_at,transaction_hash")
    .in("wallet_id", ids).gte("timestamp", since).order("timestamp", { ascending: true }).limit(3000);
  if (se) throw new Error("wallet_trades: " + se.message);
  const conds = [...new Set((src ?? []).map((r: any) => r.condition_id as string))];
  const gaps: string[] = [];
  let market: any[] = [];
  if (conds.length) {
    const { data, error } = await db.from("wallet_trades").select("id,wallet_id,condition_id,side,outcome,outcome_index,size,price,timestamp,received_at")
      .in("condition_id", conds.slice(0, 100)).gte("timestamp", since).order("timestamp", { ascending: true }).limit(20_000);
    if (error) gaps.push("Preços de mercado indisponíveis: " + error.message);
    else market = data ?? [];
    if (conds.length > 100) gaps.push(`Leitura limitada a 100 dos ${conds.length} mercados.`);
  }
  const { data: links } = conds.length
    ? await db.from("match_market_links").select("match_id,condition_id,market_name").in("condition_id", conds.slice(0, 300))
    : { data: [] };
  const linkBy = new Map<string, { match_id: string; market_name: string }>((links ?? []).map((l: any) => [l.condition_id, l]));
  // Official series results: the fixture winner mapped to the outcome by name (never by position).
  const matchIds = [...new Set((links ?? []).map((l: any) => l.match_id as string))];
  const official: Record<string, "won" | "lost"> = {};
  if (matchIds.length) {
    const { data: ms } = await db.from("matches").select("id,winner_team_id,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", matchIds.slice(0, 300));
    const byId = new Map<string, any>((ms ?? []).map((m: any) => [m.id, m]));
    for (const [cond, l] of linkBy) {
      const m = byId.get(l.match_id);
      if (!m?.winner_team_id || marketKindOf(l.market_name ?? "").kind !== "series") continue;
      const outs = new Map<number, string>();
      for (const r of market) if (r.condition_id === cond && r.outcome != null) outs.set(r.outcome_index, r.outcome);
      const sides = resolveOutcomeSides([...outs].map(([index, name]) => ({ index, name })), m.team1?.name ?? "", m.team2?.name ?? "");
      const winSide = m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null;
      if (!winSide || !sides[0]) continue;
      official[cond + "|0"] = sides[0] === winSide ? "won" : "lost";
      official[cond + "|1"] = sides[1] === winSide ? "won" : "lost";
    }
  }
  const addr = new Map(followed.map((w) => [w.id, w.address]));
  const toFill = (r: any): SourceFill => ({
    id: r.id, wallet: addr.get(r.wallet_id) ?? r.wallet_id, conditionId: r.condition_id, outcomeIndex: Number(r.outcome_index ?? 0),
    outcome: String(r.outcome ?? ""), side: r.side === "SELL" ? "SELL" : "BUY", size: Number(r.size), price: Number(r.price),
    ts: Date.parse(r.timestamp), receivedAt: Date.parse(r.received_at ?? r.timestamp),
    marketLabel: (linkBy.get(r.condition_id)?.market_name ?? r.condition_id).replace(/^Counter-Strike:\s*/i, ""),
    matchId: linkBy.get(r.condition_id)?.match_id ?? null, txHash: r.transaction_hash ?? null,
  });
  const followedFills = (src ?? []).map(toFill);
  const marketFills = market.map(toFill);
  const decisions = simulateCopytrade(followedFills, rules, { marketFills, official });
  return {
    rules, days,
    followed: followed.map((w) => ({ address: w.address, alias: w.alias, lastActivityAt: w.last_activity_at })),
    decisions: decisions.slice(-150).reverse(),
    summary: summarizeCopies(decisions),
    gaps,
  };
}
