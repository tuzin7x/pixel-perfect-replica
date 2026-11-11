/**
 * Arena leaderboard: users AND the 7x Bot ranked by the SAME arena-xp-v1 rules
 * (win = 20 × odd, loss = 5 XP). Pure.
 * The bot's entries are its registered pre-game picks WITH a real recorded odd
 * (pregame_opinions.reference_odds), settled by the official result, never retroactive.
 * Owner, 2026-11-11: no odd is ever assumed in the profit. A member pick without a recorded odd
 * counts in V/D and WinRate but adds nothing to "Lucro" (XP keeps the arena-xp-v1 rule).
 */
import { progressionFor } from "@/lib/arena/progression";
import type { ArenaRank } from "@/lib/arena/progression";

export type LbPick = { outcome: string; odds: number | null; at: string | null };
export type LbEntry = {
  id: string; nickname: string; avatarId: string; avatarPath: string | null; isBot: boolean; isMe: boolean;
  xp: number; level: number; rank: ArenaRank; wins: number; losses: number; winRate: number | null;
  units: number; roi: number | null; streak: number; form: ("W" | "L")[];
  /** Cosmetic: owner (admin role) badge/frame and member cargo. Never affects ordering. */
  isOwner?: boolean; title?: string | null;
  /** Last heartbeat (server clock); null if never seen. The bot is always active. */
  lastSeenAt?: string | null;
};
/** Ranking order (owner-requested): by patente, or by WinRate. Never by raw XP. */
export type LbSort = "rank" | "winrate";
export const LB_MIN_WINRATE_PICKS = 5;

export function leaderboardEntry(base: { id: string; nickname: string; avatarId: string; avatarPath?: string | null; isBot?: boolean; isMe?: boolean },
  picks: readonly LbPick[], sinceMs: number | null = null): LbEntry {
  const scoped = picks.filter(p => (p.outcome === "won" || p.outcome === "lost" || p.outcome === "void") &&
    (sinceMs === null || (p.at !== null && Date.parse(p.at) >= sinceMs)))
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  const prog = progressionFor(scoped.map(p => ({ outcome: p.outcome as any, odds: p.odds })) as never);
  const res = scoped.filter(p => p.outcome === "won" || p.outcome === "lost");
  const wins = res.filter(p => p.outcome === "won").length, losses = res.length - wins;
  const priced = res.filter(p => typeof p.odds === "number" && p.odds > 1);
  const units = Math.round(priced.reduce((s, p) => s + (p.outcome === "won" ? p.odds! - 1 : -1), 0) * 100) / 100;
  let streak = 0;
  for (let i = res.length - 1; i >= 0; i--) { if (res[i]!.outcome === "won") streak++; else break; }
  return { id: base.id, nickname: base.nickname, avatarId: base.avatarId, avatarPath: base.avatarPath ?? null, isBot: !!base.isBot, isMe: !!base.isMe,
    xp: prog.xp, level: prog.level, rank: prog.rank, wins, losses, winRate: res.length ? wins / res.length : null,
    units, roi: priced.length ? Math.round((units / priced.length) * 1000) / 1000 : null, streak,
    form: res.slice(-10).map(p => (p.outcome === "won" ? "W" : "L")) };
}

export function sortLeaderboard(rows: readonly LbEntry[], by: LbSort): LbEntry[] {
  const n = (e: LbEntry) => e.wins + e.losses;
  const wr = (a: LbEntry, b: LbEntry) =>
    Number(n(b) >= LB_MIN_WINRATE_PICKS) - Number(n(a) >= LB_MIN_WINRATE_PICKS) || (b.winRate ?? -1) - (a.winRate ?? -1) || n(b) - n(a);
  const cmp: Record<LbSort, (a: LbEntry, b: LbEntry) => number> = {
    // Patente: the exclusive OWNER rank above every tier, then tier, then WinRate.
    rank: (a, b) => Number(!!b.isOwner) - Number(!!a.isOwner) || b.rank.tier - a.rank.tier || wr(a, b),
    winrate: wr,
  };
  return [...rows].sort((a, b) => cmp[by](a, b) || a.nickname.localeCompare(b.nickname));
}
