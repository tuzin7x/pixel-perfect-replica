import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type FaceitPlayerForm = { nickname: string; elo: number | null; level: number | null; matches: number; winRate: number | null; kd: number | null; adr: number | null; observedAt: string };
export type FaceitTeamForm = { teamId: string; players: FaceitPlayerForm[]; avgElo: number | null; avgKd: number | null; avgAdr: number | null };

/** Signed-in read: individual FACEIT form of each team's current roster
 * (latest snapshot of verified FACEIT links). FACEIT pugs/leagues are not
 * official pro matches: context only, never a model input or a pick. */
export const getFaceitForm = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: { team1Id: string | null; team2Id: string | null }) => {
    const ok = (x: unknown) => x === null || (typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x));
    if (!ok(d?.team1Id) || !ok(d?.team2Id)) throw new Error("Times inválidos.");
    return d;
  })
  .handler(async ({ data }): Promise<FaceitTeamForm[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db: any = supabaseAdmin;
    const teams = [data.team1Id, data.team2Id].filter((x): x is string => !!x);
    if (!teams.length) return [];
    const { data: ros } = await db.from("rosters").select("team_id,player_id,player:players(nickname)").in("team_id", teams).is("left_at", null).limit(40);
    const pids = [...new Set((ros ?? []).map((r: any) => r.player_id))];
    const latest = new Map<string, any>();
    if (pids.length) {
      const { data: snaps } = await db.from("faceit_player_snapshots").select("player_id,observed_at,elo,skill_level,metrics")
        .in("player_id", pids).order("observed_at", { ascending: false }).limit(400);
      for (const s of snaps ?? []) if (!latest.has(s.player_id)) latest.set(s.player_id, s);
    }
    const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; };
    return teams.map((teamId) => {
      const players: FaceitPlayerForm[] = (ros ?? []).filter((r: any) => r.team_id === teamId && latest.has(r.player_id)).map((r: any) => {
        const s = latest.get(r.player_id), rec = s.metrics?.recent20 ?? null;
        return { nickname: r.player?.nickname ?? "?", elo: s.elo ?? null, level: s.skill_level ?? null, matches: rec?.matches ?? 0,
          winRate: rec?.winRate ?? null, kd: rec?.kd ?? null, adr: rec?.adr ?? null, observedAt: s.observed_at };
      });
      return { teamId, players, avgElo: avg(players.map((p) => p.elo)), avgKd: avg(players.map((p) => p.kd)), avgAdr: avg(players.map((p) => p.adr)) };
    });
  });
