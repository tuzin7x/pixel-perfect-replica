import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ARENA_RULES_VERSION, AVATARS, STARTING_XP, arenaErrorMessage, validateNickname, type AvatarId } from "@/lib/arena/rules";

export type ArenaProfile = {
  nickname: string; avatarId: AvatarId; visibility: "private" | "members";
  rulesVersion: string; createdAt: string; nicknameChangedAt: string;
  /** Always 0 in v1: XP will only come from a verified ledger (future stage). */
  xp: number;
};

const toProfile = (r: any): ArenaProfile => ({
  nickname: r.nickname, avatarId: r.avatar_id, visibility: r.visibility,
  rulesVersion: r.rules_version, createdAt: r.created_at, nicknameChangedAt: r.nickname_changed_at,
  xp: STARTING_XP,
});

/** The caller's own arena profile (RLS: own row only), or null if not created yet. */
export const getMyArenaProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ profile: ArenaProfile | null; rulesVersion: string }> => {
    const { data, error } = await context.supabase.from("arena_profiles")
      .select("nickname,avatar_id,visibility,rules_version,created_at,nickname_changed_at")
      .eq("user_id", context.userId).maybeSingle();
    if (error) throw new Error("Não foi possível carregar seu perfil da Arena.");
    return { profile: data ? toProfile(data) : null, rulesVersion: ARENA_RULES_VERSION };
  });

/** Creates or updates ONLY the caller's row; the DB trigger re-validates everything. */
export const saveMyArenaProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { nickname: string; avatarId: string; visibility: string }) => {
    if (!i || typeof i.nickname !== "string" || typeof i.avatarId !== "string" || typeof i.visibility !== "string")
      throw new Error("Dados inválidos.");
    const nick = validateNickname(i.nickname);
    if (!nick.ok) throw new Error(nick.reason);
    if (!(AVATARS as readonly string[]).includes(i.avatarId)) throw new Error("Avatar desconhecido.");
    if (i.visibility !== "private" && i.visibility !== "members") throw new Error("Visibilidade inválida.");
    return { nickname: nick.value, avatarId: i.avatarId as AvatarId, visibility: i.visibility as "private" | "members" };
  })
  .handler(async ({ context, data }): Promise<ArenaProfile> => {
    const db = context.supabase;
    const row = { nickname: data.nickname, avatar_id: data.avatarId, visibility: data.visibility };
    const { data: existing, error: readError } = await db.from("arena_profiles")
      .select("user_id").eq("user_id", context.userId).maybeSingle();
    if (readError) throw new Error(arenaErrorMessage(readError));
    const res = existing
      ? await db.from("arena_profiles").update(row).eq("user_id", context.userId)
          .select("nickname,avatar_id,visibility,rules_version,created_at,nickname_changed_at").single()
      : await db.from("arena_profiles").insert({ ...row, user_id: context.userId })
          .select("nickname,avatar_id,visibility,rules_version,created_at,nickname_changed_at").single();
    if (res.error) throw new Error(arenaErrorMessage(res.error));
    return toProfile(res.data);
  });

/** Settings "Nome" (owner 2026-11-23): the name shown across the site is the profile nickname, so saving the
 * settings name also renames it (same validation and 7-day cooldown trigger); without a profile yet, one is
 * created private with the first avatar. Only the caller's own row. */
export const setMyNickname = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { nickname: string }) => {
    const nick = validateNickname(typeof i?.nickname === "string" ? i.nickname : "");
    if (!nick.ok) throw new Error(nick.reason);
    return { nickname: nick.value };
  })
  .handler(async ({ context, data }): Promise<{ nickname: string; changed: boolean }> => {
    const db = context.supabase;
    const { data: row, error } = await db.from("arena_profiles").select("nickname").eq("user_id", context.userId).maybeSingle();
    if (error) throw new Error(arenaErrorMessage(error));
    if (row?.nickname === data.nickname) return { nickname: data.nickname, changed: false };
    const res = row
      ? await db.from("arena_profiles").update({ nickname: data.nickname }).eq("user_id", context.userId)
      : await db.from("arena_profiles").insert({ user_id: context.userId, nickname: data.nickname, avatar_id: AVATARS[0], visibility: "private" });
    if (res.error) throw new Error(arenaErrorMessage(res.error));
    return { nickname: data.nickname, changed: true };
  });
