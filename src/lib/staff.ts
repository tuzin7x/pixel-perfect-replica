/**
 * Staff cosmetics (pure). The owner badge ("OWNER") comes only from the admin
 * role (`user_roles`); member cargos come from `member_titles` (migration 0031)
 * and are cosmetic: they never grant admin. Owner-requested (2026-11-05): the
 * owner sits outside the XP ladder — level ∞, exclusive OWNER rank, XP frozen
 * at a fixed top value (their picks give no XP) so they lead the XP ranking.
 * Wins, losses, Coins and WinRate stay real.
 */
import { LEVEL_RANKS, xpForLevel, type ArenaRank } from "@/lib/arena/progression";
export const OWNER_DISPLAY_LEVEL = 100;
export const MEMBER_TITLES = ["moderador", "vip", "analista", "membro"] as const;
export type MemberTitle = (typeof MEMBER_TITLES)[number];
export const TITLE_LABEL: Record<MemberTitle, string> = { moderador: "MOD", vip: "VIP", analista: "ANALISTA", membro: "MEMBRO" };
export const TITLE_NAME: Record<MemberTitle, string> = { moderador: "Moderador", vip: "VIP", analista: "Analista", membro: "Membro" };
export const isMemberTitle = (t: unknown): t is MemberTitle => typeof t === "string" && (MEMBER_TITLES as readonly string[]).includes(t);
export const displayLevel = (level: number, isOwner: boolean) => (isOwner ? OWNER_DISPLAY_LEVEL : level);
export const OWNER_MAX_XP = xpForLevel(OWNER_DISPLAY_LEVEL);
const TOP_RANK: ArenaRank = LEVEL_RANKS[LEVEL_RANKS.length - 1]!;

/** Owner progression: fixed top XP/level/rank regardless of picks. Other fields untouched. */
export function ownerMax<T extends { xp: number; level: number; rank: ArenaRank }>(p: T, isOwner: boolean): T {
  if (!isOwner) return p;
  return { ...p, xp: OWNER_MAX_XP, level: OWNER_DISPLAY_LEVEL, rank: TOP_RANK,
    ...("into" in p ? { into: 0, need: 0, progress: 1, nextRank: null } : {}) };
}
export const OWNER_LEVEL_LABEL = "∞";
export const OWNER_RANK_NAME = "OWNER";
