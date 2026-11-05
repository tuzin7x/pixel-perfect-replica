/**
 * Prediction Arena progression v1 (pure, tested): XP, levels, ranks, Coins.
 * Everything is DERIVED from the user's own settled picks and daily claims —
 * never self-reported, never stored as an editable number.
 *
 * Coins mirror `arena_coin_balance()` (migrations 0016/0032): 50 initial, +5 per
 * daily claim, + admin grants, stake debited at pick time, won pays floor(stake × odd), void
 * refunds. When no market price was captured at pick time the Arena pays a
 * fixed 2,00× (an Arena game rule, labelled as such — not a market odd).
 */
export const PROGRESSION_VERSION = "arena-xp-v1";
export const COINS_START = 50;
export const DAILY_COINS = 5;
export const FIXED_ARENA_ODD = 2.0;

export type SettledPick = {
  outcome: "pending" | "won" | "lost" | "void";
  odds: number | null;
  stakeCoins: number | null;
};

const clampOdd = (o: number | null) => {
  const v = o !== null && Number.isFinite(o) && o > 1 ? o : FIXED_ARENA_ODD;
  return Math.min(10, Math.max(1.01, v));
};

/** XP for one pick: a win pays 20 × odd (odd 1,50 → 30; 2,00 → 40; 4,00 → 80; capped at odd 10 → 200).
 * A settled loss still gives 5 XP for participation; pending and void give 0. */
export function xpForPick(p: Pick<SettledPick, "outcome" | "odds">): number {
  if (p.outcome === "won") return Math.round(20 * clampOdd(p.odds));
  if (p.outcome === "lost") return 5;
  return 0;
}

/** XP needed to go from `level` to `level + 1`: 100, 125, 150, … (+25 per level). */
export const xpToNext = (level: number) => 100 + 25 * (Math.max(1, Math.floor(level)) - 1);

/** Cumulative XP at which `level` starts (level 1 = 0 XP). */
export function xpForLevel(level: number): number {
  let total = 0;
  for (let l = 1; l < Math.max(1, Math.floor(level)); l++) total += xpToNext(l);
  return total;
}

export function levelForXp(xp: number): {
  level: number;
  into: number;
  need: number;
  progress: number;
} {
  const v = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let level = 1,
    start = 0;
  while (level < 100 && v >= start + xpToNext(level)) {
    start += xpToNext(level);
    level++;
  }
  const need = xpToNext(level);
  return { level, into: v - start, need, progress: Math.min(1, (v - start) / need) };
}

export type ArenaRankId =
  | "unranked"
  | "bronze"
  | "prata"
  | "ouro"
  | "platina"
  | "diamante"
  | "esmeralda"
  | "mestre"
  | "grao-mestre"
  | "lendario"
  | "global-elite";
export type ArenaRank = { id: ArenaRankId; name: string; minLevel: number; tier: number };

/** Ranks by level. Nobody has a rank until their first pick is settled. */
export const LEVEL_RANKS: readonly ArenaRank[] = [
  { id: "bronze", name: "Bronze", minLevel: 1, tier: 1 },
  { id: "prata", name: "Prata", minLevel: 4, tier: 2 },
  { id: "ouro", name: "Ouro", minLevel: 8, tier: 3 },
  { id: "platina", name: "Platina", minLevel: 12, tier: 4 },
  { id: "diamante", name: "Diamante", minLevel: 16, tier: 5 },
  { id: "esmeralda", name: "Esmeralda", minLevel: 20, tier: 6 },
  { id: "mestre", name: "Mestre", minLevel: 25, tier: 7 },
  { id: "grao-mestre", name: "Grão-Mestre", minLevel: 30, tier: 8 },
  { id: "lendario", name: "Lendário", minLevel: 36, tier: 9 },
  { id: "global-elite", name: "Global Elite", minLevel: 45, tier: 10 },
];
export const UNRANKED: ArenaRank = { id: "unranked", name: "Sem rank", minLevel: 0, tier: 0 };

export function rankForLevel(
  level: number,
  settled: number,
): { rank: ArenaRank; next: ArenaRank | null } {
  if (settled <= 0) return { rank: UNRANKED, next: LEVEL_RANKS[0]! };
  let i = 0;
  for (let k = 0; k < LEVEL_RANKS.length; k++) if (level >= LEVEL_RANKS[k]!.minLevel) i = k;
  return { rank: LEVEL_RANKS[i]!, next: LEVEL_RANKS[i + 1] ?? null };
}

/** Coins returned when a pick is settled (stake already debited at pick time). */
export function payoutCoins(p: SettledPick): number {
  const stake = p.stakeCoins ?? 0;
  if (p.outcome === "won")
    return Math.floor(stake * (p.odds !== null && p.odds > 1 ? p.odds : FIXED_ARENA_ODD));
  if (p.outcome === "void") return stake;
  return 0;
}

export function coinBalance(picks: SettledPick[], claims: number, granted = 0): number {
  return (
    COINS_START +
    claims * DAILY_COINS +
    granted -
    picks.reduce((s, p) => s + (p.stakeCoins ?? 0), 0) +
    picks.reduce((s, p) => s + payoutCoins(p), 0)
  );
}

export type Progression = {
  xp: number;
  level: number;
  into: number;
  need: number;
  progress: number;
  settled: number;
  rank: ArenaRank;
  nextRank: ArenaRank | null;
};

export function progressionFor(picks: Pick<SettledPick, "outcome" | "odds">[]): Progression {
  const xp = picks.reduce((s, p) => s + xpForPick(p), 0);
  const settled = picks.filter((p) => p.outcome === "won" || p.outcome === "lost").length;
  const lv = levelForXp(xp);
  const r = rankForLevel(lv.level, settled);
  return { xp, ...lv, settled, rank: r.rank, nextRank: r.next };
}
