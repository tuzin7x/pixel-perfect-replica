import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ownerMax } from "@/lib/staff";
import { leaderboardEntry, sortLeaderboard, type LbPick, type LbSort } from "@/lib/social/leaderboard";

/** Signed-in: Arena leaderboard with every member profile (visibility
 * "members"), the viewer, and the 7x Bot scored by the same arena rules. */
export const getArenaLeaderboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { sort?: LbSort; period?: "all" | "30d" | "7d" }) => ({
    sort: (["rank", "winrate"] as const).includes(i?.sort as any) ? i!.sort! : "rank",
    period: (["all", "30d", "7d"] as const).includes(i?.period as any) ? i!.period! : "all",
  }))
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const since = data.period === "all" ? null : Date.now() - (data.period === "30d" ? 30 : 7) * 86400_000;
    const { data: profiles } = await db.from("arena_profiles").select("user_id,nickname,avatar_id,avatar_path,visibility").limit(500);
    const shown = (profiles ?? []).filter((p: any) => p.visibility === "members" || p.user_id === context.userId);
    const ids = shown.map((p: any) => p.user_id);
    const userPicks = new Map<string, LbPick[]>();
    for (let from = 0; ids.length && from < 50_000; from += 1000) {
      const { data: ps } = await db.from("arena_picks").select("user_id,outcome,odds_decimal,settled_at,scheduled_at")
        .in("user_id", ids).in("outcome", ["won", "lost", "void"]).range(from, from + 999);
      for (const p of ps ?? []) userPicks.set(p.user_id, [...(userPicks.get(p.user_id) ?? []),
        { outcome: p.outcome, odds: p.odds_decimal === null ? null : Number(p.odds_decimal), at: p.settled_at ?? p.scheduled_at }]);
      if (!ps || ps.length < 1000) break;
    }
    const botPicks: LbPick[] = [];
    for (let from = 0; from < 50_000; from += 1000) {
      const { data: os } = await db.from("pregame_opinions").select("outcome,reference_odds,settled_at,scheduled_at,picked_team_id")
        .not("picked_team_id", "is", null).gt("reference_odds", 1).in("outcome", ["won", "lost", "void"]).range(from, from + 999);
      for (const o of os ?? []) botPicks.push({ outcome: o.outcome, odds: o.reference_odds === null ? null : Number(o.reference_odds), at: o.settled_at ?? o.scheduled_at });
      if (!os || os.length < 1000) break;
    }
    const [{ data: roles }, { data: titles }, { data: seen }] = await Promise.all([
      db.from("user_roles").select("user_id").eq("role", "admin"),
      db.from("member_titles").select("user_id,title"),
      ids.length ? db.from("user_presence").select("user_id,last_seen_at").in("user_id", ids) : Promise.resolve({ data: [] }),
    ]);
    const lastSeen = new Map<string, string>((seen ?? []).map((r: any) => [r.user_id, r.last_seen_at]));
    const owners = new Set<string>((roles ?? []).map((r: any) => r.user_id));
    const tt = new Map<string, string>((titles ?? []).map((t: any) => [t.user_id, t.title]));
    const rows = [
      leaderboardEntry({ id: "bot", nickname: "7x", avatarId: "bot", isBot: true }, botPicks, since),
      ...shown.map((p: any) => leaderboardEntry({ id: p.user_id, nickname: p.nickname, avatarId: p.avatar_id, avatarPath: p.avatar_path,
        isMe: p.user_id === context.userId }, userPicks.get(p.user_id) ?? [], since)),
    ].map((e) => ownerMax({ ...e, isOwner: owners.has(e.id), title: tt.get(e.id) ?? null,
      lastSeenAt: e.isMe ? new Date().toISOString() : lastSeen.get(e.id) ?? null }, owners.has(e.id)));
    return { sort: data.sort, period: data.period, rows: sortLeaderboard(rows, data.sort), updatedAt: new Date().toISOString() };
  });

export type PlayerBet = { id: string; at: string; match: string; picked: string; outcome: string; stake: number | null; odds: number | null };

/** Signed-in: a leaderboard player's recent picks. Only members with a visible
 * profile (or the viewer); picks for fixtures that have not started yet are
 * hidden so nobody can copy them. "bot" returns the 7x Bot's recorded picks. */
export const getPlayerHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { userId: string }) => {
    if (!i || typeof i.userId !== "string" || !(i.userId === "bot" || /^[0-9a-f-]{36}$/i.test(i.userId))) throw new Error("Jogador inválido.");
    return i;
  })
  .handler(async ({ context, data }): Promise<{ bets: PlayerBet[]; hiddenUpcoming: number }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const nowIso = new Date().toISOString();
    let rows: any[] = [];
    if (data.userId === "bot") {
      const { data: os } = await db.from("pregame_opinions")
        .select("id,team1_id,team2_id,picked_team_id,outcome,reference_odds,scheduled_at")
        .not("picked_team_id", "is", null).gt("reference_odds", 1).lte("scheduled_at", nowIso).order("scheduled_at", { ascending: false }).limit(20);
      rows = (os ?? []).map((o: any) => ({ ...o, stake_coins: null, odds_decimal: o.reference_odds }));
      return { bets: await named(db, rows), hiddenUpcoming: 0 };
    }
    if (data.userId !== context.userId) {
      const { data: prof } = await db.from("arena_profiles").select("visibility").eq("user_id", data.userId).maybeSingle();
      if (prof?.visibility !== "members") throw new Error("Este perfil é privado.");
    }
    const [{ data: ps }, { count }] = await Promise.all([
      db.from("arena_picks").select("id,team1_id,team2_id,picked_team_id,outcome,stake_coins,odds_decimal,scheduled_at")
        .eq("user_id", data.userId).lte("scheduled_at", nowIso).order("scheduled_at", { ascending: false }).limit(20),
      db.from("arena_picks").select("id", { count: "exact", head: true }).eq("user_id", data.userId).gt("scheduled_at", nowIso),
    ]);
    rows = ps ?? [];
    return { bets: await named(db, rows), hiddenUpcoming: data.userId === context.userId ? 0 : count ?? 0 };
  });

async function named(db: any, rows: any[]): Promise<PlayerBet[]> {
  const ids = [...new Set<string>(rows.flatMap((r) => [r.team1_id, r.team2_id]).filter(Boolean))];
  const { data: teams } = ids.length ? await db.from("teams").select("id,name").in("id", ids) : { data: [] };
  const n = new Map<string, string>((teams ?? []).map((t: any) => [t.id, t.name]));
  return rows.map((r) => ({
    id: r.id, at: r.scheduled_at, match: `${n.get(r.team1_id) ?? "?"} vs ${n.get(r.team2_id) ?? "?"}`,
    picked: n.get(r.picked_team_id) ?? "—", outcome: r.outcome ?? "pending",
    stake: r.stake_coins ?? null, odds: r.odds_decimal === null || r.odds_decimal === undefined ? null : Number(r.odds_decimal),
  }));
}
