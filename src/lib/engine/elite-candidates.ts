/**
 * Elite candidates by OPERATIONAL profile (owner 2026-11-25: "números parecidos não significam perfis parecidos; quero
 * carteiras que apostem nos mesmos tipos de jogos e mercados que as minhas Elite"; v2). The hand-picked elite wallets
 * are 100% of the reference. A profile says WHERE a wallet bets — tiers of the matches, tournaments, the very matches,
 * market kinds (series, map, handicap, totals) — plus how it buys (price style). Volume, profit, ROI and stake size are
 * NOT part of the similarity. Wallets concentrated in tier S beyond the elite are pushed down. Suggestions only: the bot
 * never adds a wallet to the elite list. Pure.
 */
export interface PublicTrade { title: string; side: string; size: number; price: number; timestamp: number; conditionId?: string | undefined }

export type TierKey = "s" | "a" | "b" | "c" | "d" | "?";
export type MarketKind = "serie" | "mapa" | "handicap" | "total";
export interface MatchInfo { matchId: string; tier: string | null; tournament: string | null }
/** Finds our match of a CS trade: by its market (condition id) or by the two team names (any order) near the trade time. */
export type MatchLookup = (pairKey: string | null, ts: number, conditionId?: string) => MatchInfo | null;

export interface OpProfile {
  trades: number;
  csUsd: number;
  /** Share of the money in Counter-Strike. */
  csShare: number;
  /** Money share by tier (over the CS money whose match was identified). */
  tiers: Record<TierKey, number>;
  /** Share of the CS money identified with a match (tier, tournament). */
  identified: number;
  /** Money share by tournament (identified money). */
  tournaments: Record<string, number>;
  /** Money share by market kind (CS money). */
  kinds: Record<MarketKind, number>;
  /** Our match ids it bet on, with the money. */
  matches: Record<string, number>;
  /** Average price paid on buys (0-1). */
  avgBuyPrice: number;
}

const TIERS: TierKey[] = ["s", "a", "b", "c", "d", "?"];
const KINDS: MarketKind[] = ["serie", "mapa", "handicap", "total"];
export const TIER_LABEL: Record<TierKey, string> = { s: "Tier S", a: "Tier 1", b: "Tier 2", c: "Tier 3", d: "Tier 4", "?": "sem tier" };
const KIND_LABEL: Record<MarketKind, string> = { serie: "série", mapa: "mapas", handicap: "handicap", total: "totais" };
export const normTeam = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "")
  .replace(/^team(?=.{3,})/, "").replace(/^(.{3,}?)(esports?|gaming|club)$/, "$1");
export const pairKey = (a: string, b: string) => [normTeam(a), normTeam(b)].sort().join("|");

/** A Polymarket CS title: is it CS, which market kind, which two teams. */
export function parseCsTitle(title: string): { cs: boolean; kind: MarketKind; pair: string | null } {
  const t = title.trim();
  const m = /counter-strike:\s*(.+?)\s+vs\.?\s+(.+?)(?:\s*\((?:bo\d)\))?(?:\s+-\s+.*)?$/i.exec(t);
  const cs = /counter-strike|^cs2?\b/i.test(t);
  const kind: MarketKind = /spread|handicap|\(-?\d+(?:\.\d+)?\)/i.test(t) ? "handicap" : /o\/u|over|under|total/i.test(t) ? "total" : /map \d|game \d/i.test(t) ? "mapa" : "serie";
  return { cs, kind, pair: m ? pairKey(m[1]!, m[2]!) : null };
}

const zero = <K extends string>(ks: K[]) => Object.fromEntries(ks.map((k) => [k, 0])) as Record<K, number>;
const norm = <K extends string>(r: Record<K, number>) => { const s = Object.values<number>(r).reduce((a, b) => a + b, 0); if (s > 0) for (const k in r) r[k] = r[k] / s; return r; };

export function opProfile(trades: PublicTrade[], lookup: MatchLookup): OpProfile | null {
  const ok = trades.filter((t) => t.size > 0 && t.price > 0 && t.price < 1);
  if (ok.length < 5) return null;
  const usd = (t: PublicTrade) => t.size * t.price;
  const total = ok.reduce((s, t) => s + usd(t), 0);
  const tiers = zero(TIERS), kinds = zero(KINDS);
  const tournaments: Record<string, number> = {}, matches: Record<string, number> = {};
  let csUsd = 0, idUsd = 0;
  for (const t of ok) {
    const p = parseCsTitle(t.title);
    if (!p.cs) continue;
    const u = usd(t);
    csUsd += u;
    kinds[p.kind] += u;
    const info = lookup(p.pair, t.timestamp * (t.timestamp < 1e12 ? 1000 : 1), t.conditionId);
    if (!info) { tiers["?"] += u; continue; }
    idUsd += u;
    const tk = (info.tier ?? "?").toLowerCase() as TierKey;
    tiers[TIERS.includes(tk) ? tk : "?"] += u;
    if (info.tournament) tournaments[info.tournament] = (tournaments[info.tournament] ?? 0) + u;
    matches[info.matchId] = (matches[info.matchId] ?? 0) + u;
  }
  if (csUsd <= 0) return { trades: ok.length, csUsd: 0, csShare: 0, tiers: zero(TIERS), identified: 0, tournaments: {}, kinds: zero(KINDS), matches: {}, avgBuyPrice: 0.5 };
  const known = { ...tiers, "?": 0 };
  const buys = ok.filter((t) => t.side.toUpperCase() === "BUY" && parseCsTitle(t.title).cs);
  return {
    trades: ok.length, csUsd, csShare: csUsd / total,
    tiers: idUsd > 0 ? norm(known) : { ...zero(TIERS), "?": 1 }, identified: idUsd / csUsd,
    tournaments: norm(tournaments), kinds: norm(kinds), matches,
    avgBuyPrice: buys.length ? buys.reduce((s, t) => s + t.price, 0) / buys.length : 0.5,
  };
}

/** The elite reference: every elite wallet counts the same (each one's shares averaged), matches pooled. */
export function eliteReference(ps: OpProfile[]): OpProfile | null {
  const xs = ps.filter((p) => p.csUsd > 0);
  if (!xs.length) return null;
  const avgRec = <K extends string>(f: (p: OpProfile) => Record<K, number>, ks?: K[]) => {
    const out: Record<string, number> = {};
    for (const p of xs) for (const [k, v] of Object.entries<number>(f(p))) out[k] = (out[k] ?? 0) + v / xs.length;
    if (ks) for (const k of ks) out[k] ??= 0;
    return out as Record<K, number>;
  };
  const withTier = xs.filter((p) => p.identified > 0);
  const matches: Record<string, number> = {};
  for (const p of xs) for (const [k, v] of Object.entries(p.matches)) matches[k] = (matches[k] ?? 0) + v;
  return {
    trades: Math.round(xs.reduce((s, p) => s + p.trades, 0) / xs.length), csUsd: xs.reduce((s, p) => s + p.csUsd, 0) / xs.length,
    csShare: xs.reduce((s, p) => s + p.csShare, 0) / xs.length,
    tiers: withTier.length ? (() => { const o = zero(TIERS); for (const p of withTier) for (const k of TIERS) o[k] += p.tiers[k] / withTier.length; return o; })() : { ...zero(TIERS), "?": 1 },
    identified: xs.reduce((s, p) => s + p.identified, 0) / xs.length,
    tournaments: avgRec((p) => p.tournaments), kinds: avgRec((p) => p.kinds, KINDS), matches,
    avgBuyPrice: xs.reduce((s, p) => s + p.avgBuyPrice, 0) / xs.length,
  };
}

const pct = (x: number) => Math.round(x * 100) + "%";
const overlap = (a: Record<string, number>, b: Record<string, number>) => Object.keys(a).reduce((s, k) => s + Math.min(a[k] ?? 0, b[k] ?? 0), 0);
/** Lower tiers together (2, 3, 4): the elite's usual ground. */
const low = (t: Record<TierKey, number>) => t.b + t.c + t.d;

export interface OpSimilarity { score: number; reasons: string[]; tierSHeavy: boolean; sharedMatches: number }

/** 0-100 similarity of where and how a wallet bets with the elite; numbers (volume, profit, ROI) are not used. */
export function opSimilarity(p: OpProfile, e: OpProfile): OpSimilarity {
  const tierKnown = p.identified >= 0.25 && e.identified > 0;
  const tierSim = tierKnown ? overlap(p.tiers, e.tiers) : 0.5;
  const tourSim = Math.min(1, overlap(p.tournaments, e.tournaments) * 1.5);
  const shared = Object.keys(p.matches).filter((k) => e.matches[k]);
  const sharedMoney = Object.entries(p.matches).filter(([k]) => e.matches[k]).reduce((s, [, v]) => s + v, 0);
  const gameSim = p.csUsd > 0 ? Math.min(1, (sharedMoney / p.csUsd) * 1.5) : 0;
  const kindSim = overlap(p.kinds, e.kinds);
  const priceSim = Math.max(0, 1 - Math.abs(p.avgBuyPrice - e.avgBuyPrice) / 0.25);
  const parts = [{ w: 3, c: tierSim }, { w: 2.5, c: tourSim }, { w: 2.5, c: gameSim }, { w: 1.5, c: kindSim }, { w: 0.5, c: priceSim }];
  let score = (parts.reduce((s, x) => s + x.w * x.c, 0) / parts.reduce((s, x) => s + x.w, 0)) * 100;
  // Tier S heavy beyond the elite: pushed down (owner: "não quero apostadores que concentram em Tier S").
  const tierSHeavy = tierKnown && p.tiers.s >= 0.5 && p.tiers.s - e.tiers.s >= 0.25;
  if (tierSHeavy) score *= 0.5;
  const reasons: string[] = [];
  if (shared.length) reasons.push(`${shared.length} jogo(s) em comum com as elite`);
  if (tierKnown) reasons.push(tierSHeavy ? `concentra ${pct(p.tiers.s)} em Tier S (elite: ${pct(e.tiers.s)})` : `${pct(low(p.tiers))} em Tier 2/3/4 (elite: ${pct(low(e.tiers))})`);
  const topTours = Object.keys(p.tournaments).filter((k) => e.tournaments[k]).sort((a, b) => (p.tournaments[b] ?? 0) - (p.tournaments[a] ?? 0)).slice(0, 2);
  if (topTours.length) reasons.push(`mesmos campeonatos: ${topTours.join(", ")}`);
  const topKind = KINDS.reduce((a, b) => (p.kinds[a] >= p.kinds[b] ? a : b));
  if (kindSim >= 0.6) reasons.push(`${pct(p.kinds[topKind])} em ${KIND_LABEL[topKind]} (elite: ${pct(e.kinds[topKind])})`);
  return { score: Math.round(score), reasons, tierSHeavy, sharedMatches: shared.length };
}

export interface Candidate { address: string; score: number; reasons: string[]; profile: OpProfile; sharedMarkets: number; tierSHeavy: boolean }

/**
 * Candidates: 15+ public trades, 30%+ of the money in CS, similarity 50+ by operational profile; the elite themselves are
 * never candidates. Tier-S-heavy wallets stay only if still similar after the cut. Best first.
 */
export function rankCandidates(pool: { address: string; profile: OpProfile | null; sharedMarkets: number }[], elite: OpProfile, eliteSet: Set<string>, limit = 15): Candidate[] {
  const out: Candidate[] = [];
  for (const c of pool) {
    const p = c.profile;
    if (!p || eliteSet.has(c.address.toLowerCase()) || p.trades < 15 || p.csShare < 0.3) continue;
    const s = opSimilarity(p, elite);
    if (s.score < 50) continue;
    out.push({ address: c.address.toLowerCase(), score: s.score, reasons: s.reasons, profile: p, sharedMarkets: c.sharedMarkets, tierSHeavy: s.tierSHeavy });
  }
  return out.sort((a, b) => b.score - a.score || b.sharedMarkets - a.sharedMarkets).slice(0, limit);
}

/** The elite profile in one plain line for the page. */
export function referenceLine(e: OpProfile): string {
  const tiers = TIERS.filter((k) => k !== "?" && e.tiers[k] >= 0.05).sort((a, b) => e.tiers[b] - e.tiers[a]).map((k) => `${TIER_LABEL[k]} ${pct(e.tiers[k])}`);
  const tours = Object.keys(e.tournaments).sort((a, b) => (e.tournaments[b] ?? 0) - (e.tournaments[a] ?? 0)).slice(0, 3);
  const kinds = KINDS.filter((k) => e.kinds[k] >= 0.05).sort((a, b) => e.kinds[b] - e.kinds[a]).map((k) => `${KIND_LABEL[k]} ${pct(e.kinds[k])}`);
  return [tiers.length ? `Tiers: ${tiers.join(", ")}` : null, tours.length ? `Campeonatos: ${tours.join(", ")}` : null, kinds.length ? `Mercados: ${kinds.join(", ")}` : null]
    .filter(Boolean).join(" · ");
}
