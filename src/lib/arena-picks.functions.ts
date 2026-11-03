import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { arenaPickErrorMessage, isValidIdempotencyKey, isValidStake, type ArenaOutcome } from "@/lib/arena/ledger-rules";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS = "id,match_id,picked_team_id,team1_id,team2_id,format,scheduled_at,stake_units,odds_status,created_at,outcome,settled_at,winner_team_id,settle_reason,rules_version";

export type ArenaPick = {
  id: string; matchId: string; pickedTeamId: string; team1Id: string; team2Id: string;
  format: string; scheduledAt: string; stakeUnits: number; oddsStatus: "sem_odds";
  createdAt: string; outcome: ArenaOutcome; settledAt: string | null; winnerTeamId: string | null;
  settleReason: string | null; rulesVersion: string;
};
export type ArenaPickRow = ArenaPick & {
  team1Name: string | null; team2Name: string | null; pickedName: string | null; tournamentName: string | null;
};

const toPick = (r: any): ArenaPick => ({
  id: r.id, matchId: r.match_id, pickedTeamId: r.picked_team_id, team1Id: r.team1_id, team2Id: r.team2_id,
  format: r.format, scheduledAt: r.scheduled_at, stakeUnits: r.stake_units, oddsStatus: r.odds_status,
  createdAt: r.created_at, outcome: r.outcome, settledAt: r.settled_at, winnerTeamId: r.winner_team_id,
  settleReason: r.settle_reason, rulesVersion: r.rules_version,
});

/**
 * Records ONE pick for the caller. The client never sends user_id, time,
 * odds, snapshot or outcome: user_id comes from the verified session and the
 * DB trigger fills/validates the rest (cutoff by server clock). A replay of
 * the same idempotency key returns the original row instead of a duplicate.
 */
export const placeArenaPick = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { matchId: string; pickedTeamId: string; stakeUnits: number; idempotencyKey: string }) => {
    if (!i || typeof i.matchId !== "string" || !UUID.test(i.matchId) || typeof i.pickedTeamId !== "string" || !UUID.test(i.pickedTeamId))
      throw new Error("Dados inválidos.");
    if (!isValidStake(i.stakeUnits)) throw new Error("Escolha de 1 a 5 unidades virtuais.");
    if (!isValidIdempotencyKey(i.idempotencyKey)) throw new Error("Chave de envio inválida.");
    return { matchId: i.matchId, pickedTeamId: i.pickedTeamId, stakeUnits: i.stakeUnits, idempotencyKey: i.idempotencyKey };
  })
  .handler(async ({ context, data }): Promise<{ pick: ArenaPick; replayed: boolean }> => {
    const db = context.supabase;
    const { data: row, error } = await db.from("arena_picks").insert({
      user_id: context.userId, match_id: data.matchId, picked_team_id: data.pickedTeamId,
      stake_units: data.stakeUnits, idempotency_key: data.idempotencyKey,
      // Placeholders: the trigger overwrites every snapshot field from `matches`.
      team1_id: data.pickedTeamId, team2_id: data.pickedTeamId, format: "BO1", scheduled_at: new Date().toISOString(),
    }).select(COLS).single();
    if (!error) return { pick: toPick(row), replayed: false };
    if (error.code === "23505") {
      // Same key = network retry: hand back the original. Same match with a
      // new key = second pick attempt: refused.
      const { data: same } = await db.from("arena_picks").select(COLS + ",idempotency_key")
        .eq("user_id", context.userId).eq("idempotency_key", data.idempotencyKey).maybeSingle();
      if (same && (same as any).match_id === data.matchId) return { pick: toPick(same), replayed: true };
      throw new Error(arenaPickErrorMessage({ message: "arena_picks_one_per_match" }));
    }
    throw new Error(arenaPickErrorMessage(error));
  });

/** The caller's pick for one fixture (RLS: own rows only), or null. */
export const getMyArenaPickForMatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { matchId: string }) => {
    if (!i || typeof i.matchId !== "string" || !UUID.test(i.matchId)) throw new Error("Dados inválidos.");
    return i;
  })
  .handler(async ({ context, data }): Promise<ArenaPick | null> => {
    const { data: row, error } = await context.supabase.from("arena_picks").select(COLS)
      .eq("user_id", context.userId).eq("match_id", data.matchId).maybeSingle();
    if (error) throw new Error("Não foi possível carregar seu palpite.");
    return row ? toPick(row) : null;
  });

/** The caller's own history, newest first, with team/tournament names. */
export const getMyArenaPicks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ picks: ArenaPickRow[]; counts: Record<ArenaOutcome, number>; stakedUnits: number }> => {
    const db = context.supabase;
    const { data, error } = await db.from("arena_picks").select(COLS + ",tournament_id")
      .eq("user_id", context.userId).order("created_at", { ascending: false }).limit(500);
    if (error) throw new Error("Não foi possível carregar seus palpites.");
    const rows = (data ?? []) as any[];
    const teamIds = [...new Set(rows.flatMap((r) => [r.team1_id, r.team2_id]))];
    const tourIds = [...new Set(rows.map((r) => r.tournament_id).filter(Boolean))];
    const [teams, tours] = await Promise.all([
      teamIds.length ? db.from("teams").select("id,name").in("id", teamIds) : Promise.resolve({ data: [] as any[] }),
      tourIds.length ? db.from("tournaments").select("id,name").in("id", tourIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    const tn = new Map<string, string>(((teams as any).data ?? []).map((t: any) => [t.id, t.name]));
    const tr = new Map<string, string>(((tours as any).data ?? []).map((t: any) => [t.id, t.name]));
    const counts: Record<ArenaOutcome, number> = { pending: 0, won: 0, lost: 0, void: 0 };
    let stakedUnits = 0;
    const picks = rows.map((r) => {
      counts[r.outcome as ArenaOutcome]++;
      if (r.outcome !== "void") stakedUnits += r.stake_units;
      return { ...toPick(r), team1Name: tn.get(r.team1_id) ?? null, team2Name: tn.get(r.team2_id) ?? null,
        pickedName: tn.get(r.picked_team_id) ?? null, tournamentName: r.tournament_id ? tr.get(r.tournament_id) ?? null : null };
    });
    return { picks, counts, stakedUnits };
  });
