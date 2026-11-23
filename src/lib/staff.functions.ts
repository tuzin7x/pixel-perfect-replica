import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMemberTitle, type MemberTitle } from "@/lib/staff";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { assertAdministrator } = await import("./pro-terminal-admin.server");
  await assertAdministrator(context);
}
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

/** Signed-in: who is the owner (admin role) and each member's cosmetic cargo. User ids only. */
export const getStaffDirectory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ ownerIds: string[]; titles: Record<string, MemberTitle> }> => {
    const db = await admin();
    const [{ data: roles }, { data: titles }] = await Promise.all([
      db.from("user_roles").select("user_id").eq("role", "owner"),
      db.from("member_titles").select("user_id,title"),
    ]);
    return {
      ownerIds: [...new Set<string>((roles ?? []).map((r: any) => r.user_id))],
      titles: Object.fromEntries((titles ?? []).filter((t: any) => isMemberTitle(t.title)).map((t: any) => [t.user_id, t.title])),
    };
  });

export type MemberRow = {
  userId: string; email: string | null; nickname: string | null; avatarId: string; avatarPath: string | null;
  createdAt: string | null; lastSignInAt: string | null; isOwner: boolean; title: MemberTitle | null;
  /** Staff access (2026-11-23): sees every staff area except Administração. */
  access: "admin" | "moderator" | null;
  coins: number; picks: number; wins: number; losses: number; pending: number;
};

/** Owner only: every account with its Arena numbers and cargo. */
export const listMembers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MemberRow[]> => {
    await assertAdmin(context);
    const db = await admin();
    const [{ data: users }, { data: profiles }, { data: arena }, { data: roles }, { data: titles }, { data: picks }] = await Promise.all([
      db.auth.admin.listUsers({ page: 1, perPage: 500 }),
      db.from("profiles").select("id,created_at").limit(1000),
      db.from("arena_profiles").select("user_id,nickname,avatar_id,avatar_path").limit(1000),
      db.from("user_roles").select("user_id,role").in("role", ["owner", "admin", "moderator"]),
      db.from("member_titles").select("user_id,title"),
      db.from("arena_picks").select("user_id,outcome").limit(50_000),
    ]);
    const authById = new Map<string, any>((users?.users ?? []).map((u: any) => [u.id, u]));
    const ar = new Map<string, any>((arena ?? []).map((a: any) => [a.user_id, a]));
    const owners = new Set<string>((roles ?? []).filter((r: any) => r.role === "owner").map((r: any) => r.user_id));
    const access = new Map<string, "admin" | "moderator">();
    for (const r of roles ?? []) if (r.role === "admin" || r.role === "moderator") access.set(r.user_id, access.get(r.user_id) === "admin" ? "admin" : r.role);
    const tt = new Map<string, string>((titles ?? []).map((t: any) => [t.user_id, t.title]));
    const ids = [...new Set<string>([...(profiles ?? []).map((p: any) => p.id), ...authById.keys()])];
    const balances = await Promise.all(ids.map(async (id) => Number((await db.rpc("arena_coin_balance", { _uid: id })).data ?? 0)));
    return ids.map((id, i) => {
      const u = authById.get(id), a = ar.get(id), mine = (picks ?? []).filter((p: any) => p.user_id === id);
      const t = tt.get(id);
      return {
        userId: id, email: u?.email ?? null, nickname: a?.nickname ?? null, avatarId: a?.avatar_id ?? "mira", avatarPath: a?.avatar_path ?? null,
        createdAt: u?.created_at ?? (profiles ?? []).find((p: any) => p.id === id)?.created_at ?? null, lastSignInAt: u?.last_sign_in_at ?? null,
        isOwner: owners.has(id), access: access.get(id) ?? null, title: isMemberTitle(t) ? t : null, coins: balances[i]!,
        picks: mine.length, wins: mine.filter((p: any) => p.outcome === "won").length, losses: mine.filter((p: any) => p.outcome === "lost").length,
        pending: mine.filter((p: any) => p.outcome === "pending").length,
      };
    }).sort((x, y) => Number(y.isOwner) - Number(x.isOwner) || (y.lastSignInAt ?? "").localeCompare(x.lastSignInAt ?? ""));
  });

export type MemberProfile = {
  picks: { id: string; outcome: string; stake: number | null; odds: number | null; at: string; match: string; picked: string }[];
  grants: { amount: number; note: string | null; at: string }[];
  lastClaim: string | null;
};

/** Owner only: one member's recent Arena picks and Coins received. */
export const getMemberProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { userId: string }) => { if (!i || !UUID.test(i.userId)) throw new Error("Usuário inválido."); return i; })
  .handler(async ({ context, data }): Promise<MemberProfile> => {
    await assertAdmin(context);
    const db = await admin();
    const [{ data: picks }, { data: grants }, { data: claims }] = await Promise.all([
      db.from("arena_picks").select("id,outcome,stake_coins,odds_decimal,created_at,scheduled_at,team1_id,team2_id,picked_team_id")
        .eq("user_id", data.userId).order("created_at", { ascending: false }).limit(30),
      db.from("arena_coin_grants").select("amount,note,created_at").eq("user_id", data.userId).order("created_at", { ascending: false }).limit(20),
      db.from("arena_coin_claims").select("claim_day").eq("user_id", data.userId).order("claim_day", { ascending: false }).limit(1),
    ]);
    const teamIds = [...new Set<string>((picks ?? []).flatMap((p: any) => [p.team1_id, p.team2_id]).filter(Boolean))];
    const { data: teams } = teamIds.length ? await db.from("teams").select("id,name").in("id", teamIds) : { data: [] };
    const name = new Map<string, string>((teams ?? []).map((t: any) => [t.id, t.name]));
    return {
      picks: (picks ?? []).map((p: any) => ({
        id: p.id as string, outcome: p.outcome as string, stake: p.stake_coins as number | null,
        odds: p.odds_decimal === null ? null : Number(p.odds_decimal), at: (p.scheduled_at ?? p.created_at) as string,
        match: `${name.get(p.team1_id) ?? "?"} vs ${name.get(p.team2_id) ?? "?"}`, picked: name.get(p.picked_team_id) ?? "—",
      })),
      grants: (grants ?? []).map((g: any) => ({ amount: g.amount as number, note: g.note as string | null, at: g.created_at as string })),
      lastClaim: (claims?.[0]?.claim_day as string | undefined) ?? null,
    };
  });

/** Owner only: set or clear a cosmetic cargo. Admin is never assignable here. */
export const setMemberTitle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { userId: string; title: string | null }) => {
    if (!i || !UUID.test(i.userId) || (i.title !== null && !isMemberTitle(i.title))) throw new Error("Cargo inválido.");
    return i as { userId: string; title: MemberTitle | null };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const db = await admin();
    const { error } = data.title === null
      ? await db.from("member_titles").delete().eq("user_id", data.userId)
      : await db.from("member_titles").upsert({ user_id: data.userId, title: data.title, granted_by: context.userId, granted_at: new Date().toISOString() });
    if (error) throw new Error("Não foi possível salvar o cargo.");
    return { ok: true };
  });

/** Owner only: send virtual Coins to a member (append-only grant, RPC re-checks admin). */
export const grantMemberCoins = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { userId: string; amount: number; note?: string }) => {
    if (!i || !UUID.test(i.userId) || !Number.isInteger(i.amount) || i.amount < 1 || i.amount > 1_000_000)
      throw new Error("Valor inválido (1 a 1.000.000 Coins).");
    return { userId: i.userId, amount: i.amount, note: typeof i.note === "string" ? i.note.slice(0, 140) : null };
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    const { data: r, error } = await (context.supabase as any).rpc("admin_grant_coins", { _to: data.userId, _amount: data.amount, _note: data.note });
    if (error) throw new Error(/profile_missing/.test(error.message) ? "Esse usuário ainda não tem perfil." : "Não foi possível enviar as Coins.");
    return { balance: Number((r as any)?.balance ?? 0) };
  });


/**
 * Owner and admins (2026-11-23): staff access; admins grant only moderator. "admin" and "moderator" see every staff area (Fixers, Operações, wallets)
 * except Administração; real-money actions stay with the owner. The owner role itself is never assignable here.
 */
export const setMemberAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { userId: string; access: "admin" | "moderator" | null }) => {
    if (!i || !UUID.test(i.userId) || !(i.access === null || i.access === "admin" || i.access === "moderator")) throw new Error("Acesso inválido.");
    return i;
  })
  .handler(async ({ context, data }) => {
    await assertAdmin(context);
    if (data.userId === context.userId) throw new Error("Você não pode mudar o próprio acesso.");
    const { administratorRoles } = await import("./pro-terminal-admin.server");
    const me = await administratorRoles(context.userId);
    const target = await administratorRoles(data.userId);
    // Owner: grants admin or moderator. Admin: only moderator, and never touches the owner or another admin.
    if (!me.owner && (data.access === "admin" || target.admin)) throw new Error("Só o dono dá ou tira o cargo de admin.");
    const db = await admin();
    const { error: delErr } = await db.from("user_roles").delete().eq("user_id", data.userId).in("role", ["admin", "moderator"]);
    if (delErr) throw new Error("Não foi possível salvar o acesso.");
    if (data.access) {
      const { error } = await db.from("user_roles").insert({ user_id: data.userId, role: data.access });
      if (error) throw new Error("Não foi possível salvar o acesso.");
    }
    return { ok: true };
  });
