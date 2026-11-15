/**
 * The reads behind the first screen of the Painel and of the match page, written once and
 * called with whichever Supabase client is at hand: the browser's (signed-in session, RLS) or
 * the per-request server client that carries the visitor's own access token (RLS as well; see
 * `first-paint/snapshot.server.ts`). Same tables, columns, filters and order in both places,
 * so the server-rendered first paint can never show something the browser would not.
 * Nothing here uses the service role.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { FrozenBotOpinion } from "./frozen-bot-pick";

export type Db = SupabaseClient<Database>;

/** `matches.id` is a uuid; anything else in `/partidas/<id>` is a broken link. */
export const isMatchId = (id: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export const MATCH_SELECT =
  "*, tournament:tournaments(id,name,tier,is_lan), team1:teams!matches_team1_id_fkey(id,name,short_name,logo_url), team2:teams!matches_team2_id_fkey(id,name,short_name,logo_url)";

/** Open fixtures of the board (upcoming, live, postponed), oldest kickoff first. */
export async function readBoardMatches(db: Db, signal?: AbortSignal) {
  let q = db
    .from("matches")
    .select(MATCH_SELECT)
    // Historical imports must NOT crowd live/upcoming fixtures out of the dashboard.
    .in("status", ["upcoming", "live", "postponed"])
    .order("scheduled_at", { ascending: true })
    .limit(500);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

/** One fixture by id; a malformed id is "not found", never a request (bug hunt 2026-11-09). */
export async function readMatch(db: Db, id: string, signal?: AbortSignal) {
  if (!isMatchId(id)) return null;
  let q = db.from("matches").select(MATCH_SELECT).eq("id", id);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  return data;
}

export async function readDataSources(db: Db, signal?: AbortSignal) {
  let q = db.from("data_sources").select("*").order("priority");
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

/** Roles and profile of one user id. RLS returns only the caller's own rows. */
export async function readRolesAndProfile(db: Db, userId: string, signal?: AbortSignal) {
  let roles = db.from("user_roles").select("role").eq("user_id", userId);
  let profile = db.from("profiles").select("*").eq("id", userId);
  if (signal) { roles = roles.abortSignal(signal); profile = profile.abortSignal(signal); }
  const [r, p] = await Promise.all([roles, profile.maybeSingle()]);
  return { roles: r.data, rolesError: r.error, profile: p.data, profileError: p.error };
}

export const OPINION_SELECT =
  "match_id,team1_id,team2_id,picked_team_id,scheduled_at,recorded_at,kind,basis,outcome,probability1:inputs->probability1,consensusP1:inputs->consensusP1," +
  // Audit Z3: why a recorded abstention has no pick (p8 reason, p10 missing inputs). Never the
  // abstention's model side (`inputs.marketGate.side` is audit-only and is not selected).
  "gateReason:inputs->marketGate->>reason,unavailable:inputs->unavailable," +
  // p11 lean: whether its % may be shown (R15); fin-v1: the financial verdict frozen at recording (R53).
  // Without them the board and the match page hid the lean's % and showed the old market-EV chip.
  "leanShowPercent:inputs->leanShowPercent,financial:inputs->financial";

type OpinionRow = Omit<FrozenBotOpinion, "inputs"> & { probability1?: unknown; consensusP1?: unknown; gateReason?: unknown; unavailable?: unknown;
  leanShowPercent?: unknown; financial?: unknown };

const toOpinion = (row: OpinionRow): FrozenBotOpinion => {
  const { probability1, consensusP1, gateReason, unavailable, leanShowPercent, financial, ...rest } = row;
  return { ...rest, inputs: { probability1: probability1 ?? null, consensusP1: consensusP1 ?? null,
    gateReason: typeof gateReason === "string" ? gateReason : null, unavailable: Array.isArray(unavailable) ? unavailable : null,
    leanShowPercent: leanShowPercent === true, financial: financial ?? null } };
};

/** The ledger row of one fixture (`pregame_opinions.match_id` is unique), or null. */
export async function readMatchOpinion(db: Db, matchId: string, signal?: AbortSignal): Promise<FrozenBotOpinion | null> {
  if (!isMatchId(matchId)) return null;
  let q = db.from("pregame_opinions").select(OPINION_SELECT)
    .eq("match_id", matchId).order("recorded_at", { ascending: true }).limit(1);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw new Error("Falha ao consultar o palpite registrado.");
  const row = (data ?? [])[0] as OpinionRow | undefined;
  return row ? toOpinion(row) : null;
}

/** How far back an open fixture's kickoff can be (live series, late official results). */
export const OPEN_OPINIONS_BACK_MS = 36 * 3600_000;
/** Above this the board is not showing the fixture's pick on its first screen anyway. */
export const OPEN_OPINIONS_LIMIT = 500;

/**
 * Ledger rows still waiting for a result, by fixture id: the picks ALREADY recorded for the
 * open fixtures of the board (R18: rendered frozen, never re-derived). One indexed read
 * (`pregame_opinions_pending_idx`); a fixture missing here simply waits for its dossier.
 */
export async function readOpenOpinions(db: Db, nowMs: number, signal?: AbortSignal): Promise<Record<string, FrozenBotOpinion>> {
  let q = db.from("pregame_opinions").select(OPINION_SELECT)
    .eq("outcome", "pending")
    .gte("scheduled_at", new Date(nowMs - OPEN_OPINIONS_BACK_MS).toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(OPEN_OPINIONS_LIMIT);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw new Error("Falha ao consultar os palpites registrados.");
  const out: Record<string, FrozenBotOpinion> = {};
  for (const row of (data ?? []) as unknown as OpinionRow[]) out[row.match_id] = toOpinion(row);
  return out;
}
