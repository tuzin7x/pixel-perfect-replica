import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  ARENA_LIVE_MIN_ODD,
  arenaPickErrorMessage,
  arenaMarketSnapshot,
  isValidIdempotencyKey,
  isValidStake,
  type ArenaOutcome,
} from "@/lib/arena/ledger-rules";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLS =
  "id,match_id,picked_team_id,team1_id,team2_id,format,scheduled_at,stake_units,stake_coins,odds_decimal,odds_status,created_at,outcome,settled_at,winner_team_id,settle_reason,rules_version";

export type ArenaPick = {
  id: string;
  matchId: string;
  pickedTeamId: string;
  team1Id: string;
  team2Id: string;
  format: string;
  scheduledAt: string;
  stakeUnits: number;
  stakeCoins: number | null;
  odds: number | null;
  oddsStatus: "sem_odds" | "polymarket_ref";
  createdAt: string;
  outcome: ArenaOutcome;
  settledAt: string | null;
  winnerTeamId: string | null;
  settleReason: string | null;
  rulesVersion: string;
};
export type ArenaPickRow = ArenaPick & {
  team1Name: string | null;
  team2Name: string | null;
  pickedName: string | null;
  tournamentName: string | null;
};

const toPick = (r: any): ArenaPick => ({
  id: r.id,
  matchId: r.match_id,
  pickedTeamId: r.picked_team_id,
  team1Id: r.team1_id,
  team2Id: r.team2_id,
  format: r.format,
  scheduledAt: r.scheduled_at,
  stakeUnits: r.stake_units,
  stakeCoins: r.stake_coins ?? null,
  odds: r.odds_decimal === null || r.odds_decimal === undefined ? null : Number(r.odds_decimal),
  oddsStatus: r.odds_status,
  createdAt: r.created_at,
  outcome: r.outcome,
  settledAt: r.settled_at,
  winnerTeamId: r.winner_team_id,
  settleReason: r.settle_reason,
  rulesVersion: r.rules_version,
});

/**
 * Records ONE pick for the caller. The client sends only fixture, side, stake
 * (Coins) and an idempotency key. The server reads the fixture, captures the
 * current Polymarket price of the chosen side itself (never from the client),
 * and inserts with user_id from the verified session. The DB trigger
 * re-validates cutoff, teams, format, Coin balance, and only accepts a price
 * from the backend captured in the last 3 minutes.
 */
export const placeArenaPick = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (i: { matchId: string; pickedTeamId: string; stakeCoins: number; idempotencyKey: string }) => {
      if (
        !i ||
        typeof i.matchId !== "string" ||
        !UUID.test(i.matchId) ||
        typeof i.pickedTeamId !== "string" ||
        !UUID.test(i.pickedTeamId)
      )
        throw new Error("Dados inválidos.");
      if (!isValidStake(i.stakeCoins)) throw new Error("Aposte um número inteiro de Coins (mínimo 1).");
      if (!isValidIdempotencyKey(i.idempotencyKey)) throw new Error("Chave de envio inválida.");
      return {
        matchId: i.matchId,
        pickedTeamId: i.pickedTeamId,
        stakeCoins: i.stakeCoins,
        idempotencyKey: i.idempotencyKey,
      };
    },
  )
  .handler(async ({ context, data }): Promise<{ pick: ArenaPick; replayed: boolean }> => {
    const db = context.supabase;
    const { data: same } = await db
      .from("arena_picks")
      .select(COLS)
      .eq("user_id", context.userId)
      .eq("idempotency_key", data.idempotencyKey)
      .maybeSingle();
    if (same) {
      if ((same as any).match_id === data.matchId) return { pick: toPick(same), replayed: true };
      throw new Error("Chave de envio já usada.");
    }
    const { data: m, error: mErr } = await db
      .from("matches")
      .select(
        "id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)",
      )
      .eq("id", data.matchId)
      .maybeSingle();
    if (mErr || !m) throw new Error(arenaPickErrorMessage({ message: "arena_match_unknown" }));
    if (data.pickedTeamId !== m.team1_id && data.pickedTeamId !== m.team2_id)
      throw new Error(arenaPickErrorMessage({ message: "arena_team_not_in_match" }));

    // Market price of the chosen side, read by the server right now.
    let odds: number | null = null;
    let priceCapturedAt: string | null = null;
    try {
      const { getPolymarketQuotesForFixtures } =
        await import("@/lib/polymarket/market-data.server");
      const res = await Promise.race([
        getPolymarketQuotesForFixtures([
          {
            id: m.id,
            status: m.status === "live" ? "live" : "upcoming",
            scheduledAt: m.scheduled_at,
            format: m.format,
            team1Name: (m as any).team1?.name ?? "",
            team2Name: (m as any).team2?.name ?? "",
          },
        ]),
        new Promise<null>((r) => setTimeout(() => r(null), 4500)),
      ]);
      const captured = arenaMarketSnapshot(
        res?.quotes[m.id], m.id, data.pickedTeamId, m.team1_id, m.team2_id, Date.now(),
      );
      odds = captured.odds;
      priceCapturedAt = captured.capturedAt;
    } catch {
      odds = null;
      priceCapturedAt = null;
    }
    // Ledger v3 (owner, 2026-11-11): no real odd = no pick; a live pick is refused when the
    // market already treats the series as decided. The trigger `guard_arena_pick` repeats both.
    if (!odds) throw new Error(arenaPickErrorMessage({ message: "arena_no_odds" }));
    const live = m.status === "live" || (m.scheduled_at !== null && Date.parse(m.scheduled_at) <= Date.now());
    if (live && odds < ARENA_LIVE_MIN_ODD) throw new Error(arenaPickErrorMessage({ message: "arena_market_decided" }));

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("arena_picks")
      .insert({
        user_id: context.userId,
        match_id: data.matchId,
        picked_team_id: data.pickedTeamId,
        stake_coins: data.stakeCoins,
        stake_units: 1,
        idempotency_key: data.idempotencyKey,
        odds_decimal: odds,
        odds_source: odds ? "polymarket" : null,
        odds_captured_at: priceCapturedAt,
        // Placeholders: the trigger overwrites every snapshot field from `matches`.
        team1_id: data.pickedTeamId,
        team2_id: data.pickedTeamId,
        format: "BO1",
        scheduled_at: new Date().toISOString(),
      })
      .select(COLS)
      .single();
    if (!error) return { pick: toPick(row), replayed: false };
    if (error.code === "23505") {
      const { data: again } = await db
        .from("arena_picks")
        .select(COLS)
        .eq("user_id", context.userId)
        .eq("idempotency_key", data.idempotencyKey)
        .maybeSingle();
      if (again && (again as any).match_id === data.matchId)
        return { pick: toPick(again), replayed: true };
      throw new Error(arenaPickErrorMessage({ message: "arena_picks_one_per_match" }));
    }
    throw new Error(arenaPickErrorMessage(error));
  });

/** Caller's Coins, XP, level and rank — all derived on the server from their own rows. */
export const getMyArenaStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase;
    const [
      { data: bal, error: bErr },
      { data: picks, error: pErr },
      { data: claims, error: cErr },
    ] = await Promise.all([
      db.rpc("arena_coin_balance", { _uid: context.userId }),
      db
        .from("arena_picks")
        .select("outcome,odds_decimal,stake_coins")
        .eq("user_id", context.userId)
        .limit(5000),
      db
        .from("arena_coin_claims")
        .select("claim_day")
        .eq("user_id", context.userId)
        .order("claim_day", { ascending: false })
        .limit(14),
    ]);
    if (bErr || pErr || cErr) throw new Error("Não foi possível carregar seu saldo e nível.");
    const { progressionFor } = await import("@/lib/arena/progression");
    const prog = progressionFor(
      (picks ?? []).map((p: any) => ({
        outcome: p.outcome,
        odds: p.odds_decimal === null ? null : Number(p.odds_decimal),
      })),
    );
    const { data: isOwner } = await db.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    const { ownerMax } = await import("@/lib/staff");
    const shown = ownerMax(prog, isOwner === true);
    const { dayKey } = await import("@/lib/format");
    const today = dayKey(new Date(), "America/Sao_Paulo");
    const days = (claims ?? []).map((c: any) => String(c.claim_day));
    return {
      coins: Number(bal ?? 0),
      claimedToday: days.includes(today),
      claimDays: days,
      today,
      ...shown,
      owner: isOwner === true,
    };
  });

/** +5 Coins once per day (São Paulo). Server function → SECURITY DEFINER RPC for the caller only. */
export const claimDailyCoins = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ claimed: boolean; balance: number }> => {
    const { data, error } = await context.supabase.rpc("claim_daily_coins");
    if (error) throw new Error("Não foi possível resgatar a recompensa agora.");
    const r = data as { claimed: boolean; balance: number };
    return { claimed: Boolean(r?.claimed), balance: Number(r?.balance ?? 0) };
  });

/** The caller's pick for one fixture (RLS: own rows only), or null. */
export const getMyArenaPickForMatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId: string }) => {
    if (!i || typeof i.matchId !== "string" || !UUID.test(i.matchId))
      throw new Error("Dados inválidos.");
    return i;
  })
  .handler(async ({ context, data }): Promise<ArenaPick | null> => {
    const { data: row, error } = await context.supabase
      .from("arena_picks")
      .select(COLS)
      .eq("user_id", context.userId)
      .eq("match_id", data.matchId)
      .maybeSingle();
    if (error) throw new Error("Não foi possível carregar seu palpite.");
    return row ? toPick(row) : null;
  });

export type ArenaPickDetail = ArenaPickRow & {
  matchStatus: string | null;
  team1Score: number | null;
  team2Score: number | null;
  winnerName: string | null;
};

const PAGE = 1000,
  MAX_ROWS = 5000;

/** The caller's own full history (paged, RLS + explicit user filter), newest
 * first, with names and the official score so each result is verifiable. */
export const getMyArenaPicks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ picks: ArenaPickDetail[]; truncated: boolean }> => {
    const db = context.supabase;
    const rows: any[] = [];
    for (let from = 0; from < MAX_ROWS; from += PAGE) {
      const { data, error } = await db
        .from("arena_picks")
        .select(COLS + ",tournament_id")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error("Não foi possível carregar seus palpites.");
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    const uniq = <T>(xs: T[]) => [...new Set(xs)];
    const teamIds = uniq(rows.flatMap((r) => [r.team1_id, r.team2_id]));
    const tourIds = uniq(rows.map((r) => r.tournament_id).filter(Boolean));
    const matchIds = uniq(rows.map((r) => r.match_id));
    const chunks = (ids: string[]) =>
      Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) =>
        ids.slice(i * 200, i * 200 + 200),
      );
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
      fetchAll("teams", "id,name", teamIds),
      fetchAll("tournaments", "id,name", tourIds),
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
      return {
        ...toPick(r),
        team1Name: tn.get(r.team1_id) ?? null,
        team2Name: tn.get(r.team2_id) ?? null,
        pickedName: tn.get(r.picked_team_id) ?? null,
        tournamentName: r.tournament_id ? (tr.get(r.tournament_id) ?? null) : null,
        matchStatus: m?.status ?? null,
        team1Score: same ? (m.team1_score ?? null) : null,
        team2Score: same ? (m.team2_score ?? null) : null,
        winnerName: r.winner_team_id ? (tn.get(r.winner_team_id) ?? null) : null,
      };
    });
    return { picks, truncated: rows.length >= MAX_ROWS };
  });
