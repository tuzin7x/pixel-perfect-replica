/**
 * Staff cosmetics (pure). The owner badge ("DEV") comes only from the admin
 * role (`user_roles`); member cargos come from `member_titles` (migration 0031)
 * and are cosmetic: they never grant admin. The owner is shown at the max
 * level (cosmetic, owner-requested); ranking order still uses real XP.
 */
export const OWNER_DISPLAY_LEVEL = 100;
export const MEMBER_TITLES = ["moderador", "vip", "analista", "membro"] as const;
export type MemberTitle = (typeof MEMBER_TITLES)[number];
export const TITLE_LABEL: Record<MemberTitle, string> = { moderador: "MOD", vip: "VIP", analista: "ANALISTA", membro: "MEMBRO" };
export const TITLE_NAME: Record<MemberTitle, string> = { moderador: "Moderador", vip: "VIP", analista: "Analista", membro: "Membro" };
export const isMemberTitle = (t: unknown): t is MemberTitle => typeof t === "string" && (MEMBER_TITLES as readonly string[]).includes(t);
export const displayLevel = (level: number, isOwner: boolean) => (isOwner ? OWNER_DISPLAY_LEVEL : level);
