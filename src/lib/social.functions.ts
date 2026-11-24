import { createServerFn } from "@tanstack/react-start";
import { ownerMax } from "@/lib/staff";
import { requireSupabaseAuth } from "@/lib/approved-auth";
import { missingRelation, type NotificationRow } from "@/lib/social/notifications";
import { buildLeaderboard, communityErrorMessage, validAvatarPath, validatePostBody, type LeaderEntry } from "@/lib/social/community";

type Ctx = { supabase: any; userId: string };
const isAdmin = async (c: Ctx) => {
  const { data } = await c.supabase.rpc("has_role", { _user_id: c.userId, _role: "admin" });
  return data === true;
};

/* ----------------------------- Profile photo ----------------------------- */

/** Own profile header data (nickname, preset avatar, uploaded photo path). */
export const getMyProfileCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ nickname: string | null; avatarId: string; avatarPath: string | null; photoReady: boolean }> => {
    const first = await (context.supabase as any).from("arena_profiles").select("nickname,avatar_id,avatar_path").eq("user_id", context.userId).maybeSingle();
    if (first.error && /avatar_path/.test(String(first.error.message))) {
      // Migration 0022 not applied yet: still show nickname and preset avatar.
      const { data } = await (context.supabase as any).from("arena_profiles").select("nickname,avatar_id").eq("user_id", context.userId).maybeSingle();
      return { nickname: data?.nickname ?? null, avatarId: data?.avatar_id ?? "mira", avatarPath: null, photoReady: false };
    }
    if (first.error) throw new Error("Não foi possível carregar seu perfil.");
    const d = first.data as any;
    return { nickname: d?.nickname ?? null, avatarId: d?.avatar_id ?? "mira", avatarPath: d?.avatar_path ?? null, photoReady: true };
  });

/** Saves the uploaded photo path (or null to go back to the preset). The DB re-checks the path. */
export const setMyAvatarPath = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { path: string | null }) => {
    if (!i || (i.path !== null && typeof i.path !== "string")) throw new Error("Caminho inválido.");
    return { path: i.path };
  })
  .handler(async ({ context, data }) => {
    if (!validAvatarPath(context.userId, data.path)) throw new Error("Arquivo de foto inválido.");
    const { data: row, error } = await (context.supabase as any).from("arena_profiles")
      .update({ avatar_path: data.path }).eq("user_id", context.userId).select("user_id").maybeSingle();
    if (error) throw new Error(missingRelation(error) || /avatar_path/.test(String(error.message))
      ? "A foto de perfil ainda não está ativa neste servidor (migração 0022 pendente)." : "Não foi possível salvar sua foto.");
    if (!row) {
      // Every account, with or without a role (owner 2026-11-24): create the profile on the first photo.
      const { AVATARS, validateNickname, arenaErrorMessage } = await import("@/lib/arena/rules");
      const { data: p } = await (context.supabase as any).from("profiles").select("display_name").eq("id", context.userId).maybeSingle();
      const fromName = validateNickname(String(p?.display_name ?? "").trim());
      const nickname = fromName.ok ? fromName.value : `jogador${context.userId.replace(/-/g, "").slice(0, 6)}`;
      const ins = await (context.supabase as any).from("arena_profiles")
        .insert({ user_id: context.userId, nickname, avatar_id: AVATARS[0], visibility: "private", avatar_path: data.path });
      if (ins.error) throw new Error(arenaErrorMessage(ins.error));
    }
    return { ok: true };
  });

/* ----------------------------- Notifications ----------------------------- */

export const listMyNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ items: NotificationRow[]; available: boolean }> => {
    const { data, error } = await (context.supabase as any).from("notifications")
      .select("id,kind,title,body,link,created_at,read_at")
      .eq("user_id", context.userId).order("created_at", { ascending: false }).limit(50);
    if (error) {
      if (missingRelation(error)) return { items: [], available: false };
      throw new Error("Não foi possível carregar suas notificações.");
    }
    return { available: true, items: (data ?? []).map((r: any) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body,
      link: r.link, createdAt: r.created_at, readAt: r.read_at })) };
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { ids: string[] | "all" }) => {
    if (i?.ids !== "all" && !(Array.isArray(i?.ids) && i.ids.length <= 100 && i.ids.every((x) => typeof x === "string")))
      throw new Error("Dados inválidos.");
    return i;
  })
  .handler(async ({ context, data }) => {
    let q = (context.supabase as any).from("notifications").update({ read_at: new Date().toISOString() })
      .eq("user_id", context.userId).is("read_at", null);
    if (data.ids !== "all") q = q.in("id", data.ids);
    const { error } = await q;
    if (error && !missingRelation(error)) throw new Error("Não foi possível marcar como lidas.");
    return { ok: true };
  });

/* ------------------------------- Community ------------------------------- */

export type CommunityPost = {
  id: string; body: string; createdAt: string; hidden: boolean; mine: boolean;
  author: { nickname: string; avatarId: string; avatarPath: string | null; isOwner?: boolean; title?: string | null };
};

/** Feed + leaderboard. Author identity = Arena nickname only; profiles marked
 * "private" appear in the feed under their nickname (they chose to post) but
 * never in the leaderboard. Reads other users' rows with the service role. */
export const getCommunity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ available: boolean; posts: CommunityPost[]; leaders: (LeaderEntry & { isOwner?: boolean; title?: string | null })[]; isAdmin: boolean }> => {
    const admin = await isAdmin(context);
    const { data: posts, error } = await (context.supabase as any).from("community_posts")
      .select("id,user_id,body,created_at,hidden_at").order("created_at", { ascending: false }).limit(60);
    if (error) {
      if (missingRelation(error)) return { available: false, posts: [], leaders: [], isAdmin: admin };
      throw new Error("Não foi possível carregar a comunidade.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const authorIds = [...new Set((posts ?? []).map((p: any) => p.user_id))];
    const [{ data: authors }, { data: members }] = await Promise.all([
      authorIds.length ? db.from("arena_profiles").select("user_id,nickname,avatar_id,avatar_path").in("user_id", authorIds) : Promise.resolve({ data: [] }),
      db.from("arena_profiles").select("user_id,nickname,avatar_id,avatar_path").eq("visibility", "members").limit(500),
    ]);
    const memberIds = (members ?? []).map((m: any) => m.user_id);
    const { data: picks } = memberIds.length
      ? await db.from("arena_picks").select("user_id,outcome,odds_decimal").in("user_id", memberIds).in("outcome", ["won", "lost", "void"]).limit(20000)
      : { data: [] };
    const who = new Map<string, any>((authors ?? []).map((a: any) => [a.user_id, a]));
    const [{ data: roles }, { data: titles }] = await Promise.all([
      db.from("user_roles").select("user_id").eq("role", "owner"),
      db.from("member_titles").select("user_id,title"),
    ]);
    const owners = new Set<string>((roles ?? []).map((r: any) => r.user_id));
    const tt = new Map<string, string>((titles ?? []).map((t: any) => [t.user_id, t.title]));
    return {
      available: true, isAdmin: admin,
      posts: (posts ?? []).map((p: any) => {
        const a = who.get(p.user_id);
        return { id: p.id, body: p.body, createdAt: p.created_at, hidden: !!p.hidden_at, mine: p.user_id === context.userId,
          author: { nickname: a?.nickname ?? "jogador", avatarId: a?.avatar_id ?? "mira", avatarPath: a?.avatar_path ?? null,
            isOwner: owners.has(p.user_id), title: tt.get(p.user_id) ?? null } };
      }),
      leaders: buildLeaderboard(members ?? [], picks ?? [], 500)
        .map((l) => ownerMax({ ...l, isOwner: owners.has(l.userId), title: tt.get(l.userId) ?? null }, owners.has(l.userId)))
        .sort((a, b) => Number(!!b.isOwner) - Number(!!a.isOwner) || b.rank.tier - a.rank.tier ||
          (b.winRate ?? -1) - (a.winRate ?? -1) || b.wins - a.wins).slice(0, 20),
    };
  });

export const createCommunityPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { body: string }) => {
    const v = validatePostBody(i?.body);
    if (!v.ok) throw new Error(v.reason);
    return { body: v.value };
  })
  .handler(async ({ context, data }) => {
    const { error } = await (context.supabase as any).from("community_posts").insert({ user_id: context.userId, body: data.body });
    if (error) throw new Error(communityErrorMessage(error));
    return { ok: true };
  });

export const deleteCommunityPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { id: string }) => {
    if (typeof i?.id !== "string") throw new Error("Dados inválidos.");
    return i;
  })
  .handler(async ({ context, data }) => {
    const { error } = await (context.supabase as any).from("community_posts").delete().eq("id", data.id).eq("user_id", context.userId);
    if (error) throw new Error("Não foi possível apagar.");
    return { ok: true };
  });

/** Admin moderation: hide / unhide a post (service role, after the role check). */
export const moderateCommunityPost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { id: string; hidden: boolean }) => {
    if (typeof i?.id !== "string" || typeof i?.hidden !== "boolean") throw new Error("Dados inválidos.");
    return i;
  })
  .handler(async ({ context, data }) => {
    if (!(await isAdmin(context))) throw new Error("Apenas administradores.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any).from("community_posts")
      .update({ hidden_at: data.hidden ? new Date().toISOString() : null }).eq("id", data.id);
    if (error) throw new Error("Não foi possível moderar.");
    return { ok: true };
  });
