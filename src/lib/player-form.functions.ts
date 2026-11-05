import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Signed-in read: current lineup of both teams with each player's latest
 * FACEIT snapshot (Elo, level, last-20 form) taken BEFORE kickoff. Verified
 * FACEIT identities only (external_ids); returns summary numbers only. */
export const getMatchPlayerForm = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: { matchId: string }) => {
    if (!input || !/^[0-9a-f-]{36}$/i.test(input.matchId)) throw new Error("Partida inválida.");
    return input;
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const { data: m } = await db.from("matches").select("id,scheduled_at,team1_id,team2_id").eq("id", data.matchId).maybeSingle();
    if (!m?.team1_id || !m?.team2_id) return { teams: [] };
    const asOf = Math.min(Date.now(), m.scheduled_at ? Date.parse(m.scheduled_at) : Date.now());
    const { data: roster } = await db.from("rosters").select("team_id,player_id,is_standin,player:players(nickname)")
      .in("team_id", [m.team1_id, m.team2_id]).is("left_at", null).limit(40);
    const ids = [...new Set((roster ?? []).map((r: any) => r.player_id))];
    const { data: snaps } = ids.length ? await db.from("faceit_player_snapshots").select("player_id,observed_at,elo,skill_level,metrics,source_url")
      .in("player_id", ids).lt("observed_at", new Date(asOf).toISOString()).order("observed_at", { ascending: false }).limit(400) : { data: [] };
    const latest = new Map<string, any>();
    for (const s of snaps ?? []) if (!latest.has(s.player_id)) latest.set(s.player_id, s);
    const team = (tid: string) => (roster ?? []).filter((r: any) => r.team_id === tid).map((r: any) => {
      const s = latest.get(r.player_id);
      const f = s?.metrics?.recent20 ?? null;
      return { nickname: r.player?.nickname ?? "?", standin: !!r.is_standin, elo: s?.elo ?? null, level: s?.skill_level ?? null,
        observedAt: s?.observed_at ?? null, sourceUrl: s?.source_url ?? null,
        recent: f ? { matches: f.matches, winRate: f.winRate, kd: f.kd, adr: f.adr, hs: f.hs } : null };
    }).sort((a: any, b: any) => (b.elo ?? 0) - (a.elo ?? 0));
    return { teams: [{ teamId: m.team1_id, players: team(m.team1_id) }, { teamId: m.team2_id, players: team(m.team2_id) }] };
  });
