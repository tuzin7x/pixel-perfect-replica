import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ownerMax } from "@/lib/staff";
import { leaderboardEntry, sortLeaderboard, type LbPick, type LbSort } from "@/lib/social/leaderboard";

/** Signed-in: Arena leaderboard with every member profile (visibility
 * "members"), the viewer, and the 7x Bot scored by the same arena rules. */
export const getArenaLeaderboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { sort?: LbSort; period?: "all" | "30d" | "7d" }) => ({
    sort: (["xp", "winrate", "units"] as const).includes(i?.sort as any) ? i!.sort! : "xp",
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
        .not("picked_team_id", "is", null).in("outcome", ["won", "lost", "void"]).range(from, from + 999);
      for (const o of os ?? []) botPicks.push({ outcome: o.outcome, odds: o.reference_odds === null ? null : Number(o.reference_odds), at: o.settled_at ?? o.scheduled_at });
      if (!os || os.length < 1000) break;
    }
    const [{ data: roles }, { data: titles }] = await Promise.all([
      db.from("user_roles").select("user_id").eq("role", "admin"),
      db.from("member_titles").select("user_id,title"),
    ]);
    const owners = new Set<string>((roles ?? []).map((r: any) => r.user_id));
    const tt = new Map<string, string>((titles ?? []).map((t: any) => [t.user_id, t.title]));
    const rows = [
      leaderboardEntry({ id: "bot", nickname: "7x Bot", avatarId: "bot", isBot: true }, botPicks, since),
      ...shown.map((p: any) => leaderboardEntry({ id: p.user_id, nickname: p.nickname, avatarId: p.avatar_id, avatarPath: p.avatar_path,
        isMe: p.user_id === context.userId }, userPicks.get(p.user_id) ?? [], since)),
    ].map((e) => ownerMax({ ...e, isOwner: owners.has(e.id), title: tt.get(e.id) ?? null }, owners.has(e.id)));
    return { sort: data.sort, period: data.period, rows: sortLeaderboard(rows, data.sort), updatedAt: new Date().toISOString() };
  });
