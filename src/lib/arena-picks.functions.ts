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
  .validator((i: { matchId: string; pickedTeamId: string; stakeUnits: number; idempotencyKey: string }) => {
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
  .validator((i: { matchId: string }) => {
    if (!i || typeof i.matchId !== "string" || !UUID.test(i.matchId)) throw new Error("Dados inválidos.");
    return i;
  })
  .handler(async ({ context, data }): Promise<ArenaPick | null> => {
    const { data: row, error } = await context.supabase.from("arena_picks").select(COLS)
      .eq("user_id", context.userId).eq("match_id", data.matchId).maybeSingle();
    if (error) throw new Error("Não foi possível carregar seu palpite.");
    return row ? toPick(row) : null;
  });

export type ArenaPickDetail = ArenaPickRow & {
  matchStatus: string | null; team1Score: number | null; team2Score: number | null; winnerName: string | null;
};

const PAGE = 1000, MAX_ROWS = 5000;

/** The caller's own full history (paged, RLS + explicit user filter), newest
 * first, with names and the official score so each result is verifiable. */
export const getMyArenaPicks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ picks: ArenaPickDetail[]; truncated: boolean }> => {
    const db = context.supabase;
    const rows: any[] = [];
    for (let from = 0; from < MAX_ROWS; from += PAGE) {
      const { data, error } = await db.from("arena_picks").select(COLS + ",tournament_id")
        .eq("user_id", context.userId).order("created_at", { ascending: false }).order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error("Não foi possível carregar seus palpites.");
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    const uniq = <T,>(xs: T[]) => [...new Set(xs)];
    const teamIds = uniq(rows.flatMap((r) => [r.team1_id, r.team2_id]));
    const tourIds = uniq(rows.map((r) => r.tournament_id).filter(Boolean));
    const matchIds = uniq(rows.map((r) => r.match_id));
    const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => ids.slice(i * 200, i * 200 + 200));
    const fetchAll = async (table: string, cols: string, ids: string[]) => {
      const out: any[] = [];
      for (const c of chunks(ids)) {
        const { data, error } = await (db.from as any)(table).select(cols).in("id", c);
        if (error) throw new Error("Não foi possível carregar os detalhes das partidas.");
        out.push(...(data ?? []));
      }
      return out;
    };
    const [teams, tours, matches] = await Promise.all([
      fetchAll("teams", "id,name", teamIds), fetchAll("tournaments", "id,name", tourIds),
      fetchAll("matches", "id,status,team1_id,team2_id,team1_score,team2_score", matchIds),
    ]);
    const tn = new Map<string, string>(teams.map((t) => [t.id, t.name]));
    const tr = new Map<string, string>(tours.map((t) => [t.id, t.name]));
    const mm = new Map<string, any>(matches.map((m) => [m.id, m]));
    const picks = rows.map((r): ArenaPickDetail => {
      const m = mm.get(r.match_id);
      // Score is shown oriented to the pick's frozen snapshot (team1 vs team2);
      // a re-paired fixture (voided) shows no score.
      const same = m && m.team1_id === r.team1_id && m.team2_id === r.team2_id;
      return { ...toPick(r), team1Name: tn.get(r.team1_id) ?? null, team2Name: tn.get(r.team2_id) ?? null,
        pickedName: tn.get(r.picked_team_id) ?? null, tournamentName: r.tournament_id ? tr.get(r.tournament_id) ?? null : null,
        matchStatus: m?.status ?? null,
        team1Score: same ? m.team1_score ?? null : null, team2Score: same ? m.team2_score ?? null : null,
        winnerName: r.winner_team_id ? tn.get(r.winner_team_id) ?? null : null };
    });
    return { picks, truncated: rows.length >= MAX_ROWS };
  });
