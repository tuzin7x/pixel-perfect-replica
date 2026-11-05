/** Community feed + leaderboard: pure rules shared by server functions and UI. */
import { progressionFor, type ArenaRank } from "@/lib/arena/progression";

export const POST_MAX = 500;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;

export function validatePostBody(raw: unknown): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof raw !== "string") return { ok: false, reason: "Texto inválido." };
  const v = raw.replace(/\r\n/g, "\n").trim();
  if (!v) return { ok: false, reason: "Escreva alguma coisa antes de publicar." };
  if (v.length > POST_MAX) return { ok: false, reason: `Máximo de ${POST_MAX} caracteres.` };
  return { ok: true, value: v };
}

export function communityErrorMessage(e: { message?: string } | null | undefined): string {
  const m = String(e?.message ?? "");
  if (m.includes("community_needs_profile")) return "Crie seu perfil na Arena (apelido) antes de publicar.";
  if (m.includes("community_too_fast")) return "Calma! Espere alguns segundos entre uma publicação e outra.";
  if (m.includes("community_daily_limit")) return "Você atingiu o limite de 30 publicações por dia.";
  if (m.includes("community_body_len")) return `O texto precisa ter entre 1 e ${POST_MAX} caracteres.`;
  return "Não foi possível publicar agora.";
}

/** Storage path for a new profile photo: "<uid>/<random>.<ext>" (matches the DB guard). */
export function avatarPathFor(userId: string, mime: string, random: string): string | null {
  const ext = (AVATAR_TYPES as Record<string, string>)[mime];
  const name = random.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64);
  if (!ext || name.length < 8 || !/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return `${userId}/${name}.${ext}`;
}

export function validAvatarPath(userId: string, path: string | null): boolean {
  if (path === null) return true;
  return new RegExp(`^${userId}/[a-z0-9-]{8,64}\\.(png|jpg|webp)$`).test(path);
}

export type LeaderEntry = {
  userId: string; nickname: string; avatarId: string; avatarPath: string | null;
  xp: number; level: number; rank: ArenaRank; wins: number; losses: number; winRate: number | null;
};

/** Ranks members by XP (then wins). XP/level/rank are derived from settled picks, never stored. */
export function buildLeaderboard(
  profiles: readonly { user_id: string; nickname: string; avatar_id: string; avatar_path?: string | null }[],
  picks: readonly { user_id: string; outcome: string; odds_decimal: number | string | null }[],
  limit = 20,
): LeaderEntry[] {
  const by = new Map<string, { outcome: string; odds: number | null }[]>();
  for (const p of picks) {
    const list = by.get(p.user_id) ?? [];
    list.push({ outcome: p.outcome, odds: p.odds_decimal === null ? null : Number(p.odds_decimal) });
    by.set(p.user_id, list);
  }
  return profiles.map((pr) => {
    const list = by.get(pr.user_id) ?? [];
    const prog = progressionFor(list as never);
    const wins = list.filter((x) => x.outcome === "won").length;
    const losses = list.filter((x) => x.outcome === "lost").length;
    return { userId: pr.user_id, nickname: pr.nickname, avatarId: pr.avatar_id, avatarPath: pr.avatar_path ?? null,
      xp: prog.xp, level: prog.level, rank: prog.rank, wins, losses,
      winRate: wins + losses ? wins / (wins + losses) : null };
  }).sort((a, b) => b.xp - a.xp || b.wins - a.wins || a.nickname.localeCompare(b.nickname)).slice(0, limit);
}
