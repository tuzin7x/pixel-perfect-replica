/**
 * Elite candidates (owner 2026-11-25): wallets that behave like the elite wallets chosen by hand. The elite list is the
 * reference; the bot only SUGGESTS candidates with the reasons, it never adds one to the list. Pure.
 *
 * A profile is built from a wallet's public Polymarket trades (Data API v2): where the money goes (CS share, map vs
 * series markets), how big a typical bet is, what prices it buys (favourite or underdog), how often it bets, plus its
 * public profit. Similarity = weighted closeness of each feature to the elite average.
 */
export interface PublicTrade { title: string; side: string; size: number; price: number; timestamp: number }

export interface WalletProfile {
  trades: number;
  /** Share of the money in Counter-Strike markets. */
  csShare: number;
  /** Share of the CS money in map / handicap / totals markets (the rest is the series winner). */
  mapShare: number;
  /** Median money per trade (US$). */
  medianStake: number;
  /** Average price paid on buys (0-1): low = underdogs, high = favourites. */
  avgBuyPrice: number;
  /** Bets per active day. */
  perDay: number;
  pnl: number | null;
}

const isCs = (t: string) => /^counter-strike|^cs2?\b/i.test(t.trim());
const isMapMarket = (t: string) => /map \d|game \d|handicap|total|o\/u|over|under/i.test(t);
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

export function profileOf(trades: PublicTrade[], pnl: number | null): WalletProfile | null {
  const ok = trades.filter((t) => t.size > 0 && t.price > 0 && t.price < 1);
  if (ok.length < 5) return null;
  const usd = (t: PublicTrade) => t.size * t.price;
  const total = ok.reduce((s, t) => s + usd(t), 0);
  const cs = ok.filter((t) => isCs(t.title));
  const csUsd = cs.reduce((s, t) => s + usd(t), 0);
  const buys = ok.filter((t) => t.side.toUpperCase() === "BUY");
  const days = new Set(ok.map((t) => Math.floor(t.timestamp / 86_400))).size;
  return {
    trades: ok.length,
    csShare: total > 0 ? csUsd / total : 0,
    mapShare: csUsd > 0 ? cs.filter((t) => isMapMarket(t.title)).reduce((s, t) => s + usd(t), 0) / csUsd : 0,
    medianStake: median(ok.map(usd)),
    avgBuyPrice: buys.length ? buys.reduce((s, t) => s + t.price, 0) / buys.length : 0.5,
    perDay: days ? ok.length / days : 0,
    pnl,
  };
}

export function centroid(ps: WalletProfile[]): WalletProfile | null {
  if (!ps.length) return null;
  const avg = (f: (p: WalletProfile) => number) => ps.reduce((s, p) => s + f(p), 0) / ps.length;
  const logAvg = (f: (p: WalletProfile) => number) => 10 ** avg((p) => Math.log10(Math.max(1, f(p))));
  return { trades: Math.round(avg((p) => p.trades)), csShare: avg((p) => p.csShare), mapShare: avg((p) => p.mapShare), medianStake: logAvg((p) => p.medianStake),
    avgBuyPrice: avg((p) => p.avgBuyPrice), perDay: logAvg((p) => p.perDay), pnl: null };
}

const pct = (x: number) => Math.round(x * 100) + "%";
const money = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const close = (diff: number, scale: number) => Math.max(0, 1 - Math.abs(diff) / scale);

/** 0-100 and the reasons in plain words (each feature that is close to the elite average). */
export function similarity(p: WalletProfile, e: WalletProfile): { score: number; reasons: string[] } {
  const parts = [
    { w: 2, c: close(p.csShare - e.csShare, 0.5), why: `${pct(p.csShare)} do dinheiro em CS (elite: ${pct(e.csShare)})` },
    { w: 1.5, c: close(Math.log10(Math.max(1, p.medianStake)) - Math.log10(Math.max(1, e.medianStake)), 1), why: `aposta típica de ${money(p.medianStake)} (elite: ${money(e.medianStake)})` },
    { w: 1, c: close(p.mapShare - e.mapShare, 0.5), why: `${pct(p.mapShare)} em mercados de mapa/handicap/total (elite: ${pct(e.mapShare)})` },
    { w: 1, c: close(p.avgBuyPrice - e.avgBuyPrice, 0.25), why: `compra em média a ${Math.round(p.avgBuyPrice * 100)}¢ (elite: ${Math.round(e.avgBuyPrice * 100)}¢)` },
    { w: 0.5, c: close(Math.log10(Math.max(0.1, p.perDay)) - Math.log10(Math.max(0.1, e.perDay)), 1), why: `${p.perDay.toFixed(1).replace(".", ",")} apostas por dia ativo (elite: ${e.perDay.toFixed(1).replace(".", ",")})` },
  ];
  const wsum = parts.reduce((s, x) => s + x.w, 0);
  const score = Math.round((parts.reduce((s, x) => s + x.w * x.c, 0) / wsum) * 100);
  return { score, reasons: parts.filter((x) => x.c >= 0.7).sort((a, b) => b.w * b.c - a.w * a.c).map((x) => x.why) };
}

export interface Candidate { address: string; score: number; reasons: string[]; profile: WalletProfile; csUsd14d: number; matches14d: number }

/**
 * Candidates: CS-active (20%+ of the money in CS), profitable on public data, 20+ trades, similarity 60+; the elite
 * themselves are never candidates. Best first, at most `limit`.
 */
export function rankCandidates(pool: { address: string; profile: WalletProfile | null; csUsd14d: number; matches14d: number }[], elite: WalletProfile, eliteSet: Set<string>, limit = 15): Candidate[] {
  const out: Candidate[] = [];
  for (const c of pool) {
    const p = c.profile;
    if (!p || eliteSet.has(c.address.toLowerCase()) || p.trades < 20 || p.csShare < 0.2 || !(p.pnl !== null && p.pnl > 0)) continue;
    const s = similarity(p, elite);
    if (s.score < 60) continue;
    out.push({ address: c.address.toLowerCase(), score: s.score, reasons: [...s.reasons, `lucro público de ${money(p.pnl)}`], profile: p, csUsd14d: c.csUsd14d, matches14d: c.matches14d });
  }
  return out.sort((a, b) => b.score - a.score || b.csUsd14d - a.csUsd14d).slice(0, limit);
}
