import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { QUOTE_STALE_MS } from "./polymarket/market-data";
import type { Db } from "./pro-terminal-readers";
import { readVerifiedTerminalLinks } from "./terminal-market-links.server";
import {
  buildInitialSignal,
  INITIAL_SIGNAL_VERSION,
  type InitialSignal,
  type InitialSignalDraft,
} from "@/features/terminal/lib/terminal-initial-signal";
import {
  evaluateTerminalSignals,
  type TerminalEvaluationFixture,
} from "./terminal-signal-evaluation";

// Temporary typed boundary for the development migration, until live types are regenerated.
type SignalDatabase = Database & {
  public: {
    Tables: {
      terminal_initial_signals: {
        Row: InitialSignal;
        Insert: InitialSignalDraft;
        Update: never;
        Relationships: [];
      };
    };
  };
};
const store = (db: Db) =>
  (db as unknown as SupabaseClient<SignalDatabase>).from("terminal_initial_signals");
const migrationPending = (error: { code: string }) =>
  error.code === "42P01" || error.code === "PGRST205";
// 7x NEXT seção 13 (dona, 2026-11-23): the Signal Center records by default (it never had a row because the
// env switch was never set). Set TERMINAL_SIGNALS_RECORDING_ENABLED=false to stop it. Rows stay append-only.
const captureEnabled = () => process.env.TERMINAL_SIGNALS_RECORDING_ENABLED !== "false";
const TICK =
  "id,match_id,market_id,source,source_id,scheduled_at,team1_id,team2_id,observed_at,fetched_at,tradeable,team1_bid,team1_ask,team2_bid,team2_ask";
const HISTORY_LIMIT = 50;
const TRADES_LIMIT = 100;
const QUOTES_LIMIT = 60;
const EVALUATION_LIMIT = 500;
export type TerminalEvaluationPeriod = 7 | 30 | 90;

export async function readTerminalSignals(db: Db) {
  const { data, error } = await store(db)
    .select("*")
    .order("observed_at", { ascending: false })
    .order("condition_id", { ascending: false })
    .limit(HISTORY_LIMIT + 1);
  if (error) {
    if (!migrationPending(error)) throw error;
    return { status: "unavailable" as const };
  }
  const rows = (data ?? []).slice(0, HISTORY_LIMIT);
  const fixtures = new Map<
    string,
    { team1: string | null; team2: string | null; status: string }
  >();
  if (rows.length > 0) {
    const { data: matches, error: matchesError } = await db
      .from("matches")
      .select(
        "id,status,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)",
      )
      .in("id", [...new Set(rows.map((row) => row.match_id))]);
    if (matchesError) throw matchesError;
    for (const row of matches ?? [])
      fixtures.set(row.id, {
        team1: row.team1?.name ?? null,
        team2: row.team2?.name ?? null,
        status: row.status,
      });
  }
  return {
    status: "ready" as const,
    captureEnabled: captureEnabled(),
    limited: (data?.length ?? 0) > HISTORY_LIMIT,
    signals: rows.map((signal) => ({ ...signal, fixture: fixtures.get(signal.match_id) ?? null })),
  };
}

/** Fixed cutoff, exhaustive within the selected range, with one batched read per 100 fixtures. */
export async function readTerminalSignalEvaluation(db: Db, period: TerminalEvaluationPeriod) {
  const asOf = Date.now();
  const through = new Date(asOf).toISOString();
  const from = new Date(asOf - period * 86_400_000).toISOString();
  const { data, error } = await store(db)
    .select("*")
    .eq("rule_version", INITIAL_SIGNAL_VERSION)
    .gte("recorded_at", from)
    .lte("recorded_at", through)
    .order("recorded_at")
    .order("condition_id")
    .limit(EVALUATION_LIMIT + 1);
  if (error) {
    if (!migrationPending(error)) throw error;
    return { status: "unavailable" as const };
  }
  const signals = data ?? [];
  if (signals.length > EVALUATION_LIMIT)
    return { status: "limit" as const, limit: EVALUATION_LIMIT };
  const ids = [...new Set(signals.map((signal) => signal.match_id))];
  const fixtures: TerminalEvaluationFixture[] = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { data: batch, error: matchError } = await db
      .from("matches")
      .select(
        "id,status,scheduled_at,updated_at,format,team1_id,team2_id,team1_score,team2_score,winner_team_id",
      )
      .in("id", ids.slice(offset, offset + 100));
    if (matchError) throw matchError;
    fixtures.push(...(batch ?? []));
  }
  return {
    status: "ready" as const,
    version: INITIAL_SIGNAL_VERSION,
    from,
    through,
    report: evaluateTerminalSignals(signals, fixtures, asOf),
  };
}

/** Explicit manual capture. Enabling the recorder is a separate deployment decision. */
export async function captureTerminalInitialSignal(db: Db, admin: Db, matchId: string) {
  if (!captureEnabled()) return { status: "disabled" as const };
  const { data: fixture, error } = await db
    .from("matches")
    .select("id,status,scheduled_at,format,team1_id,team2_id")
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw error;
  if (
    !fixture?.scheduled_at ||
    !fixture.team1_id ||
    !fixture.team2_id ||
    fixture.status !== "upcoming" ||
    Date.parse(fixture.scheduled_at) <= Date.now()
  )
    return { status: "ineligible" as const };
  const verified = await readVerifiedTerminalLinks(db);
  const link = verified.links.find((row) => row.match_id === matchId);
  if (!link) return { status: "unlinked" as const };
  const current = () =>
    store(db).select("match_id").eq("condition_id", link.condition_id).maybeSingle();
  const existing = await current();
  if (existing.error) {
    if (!migrationPending(existing.error)) throw existing.error;
    return { status: "unavailable" as const };
  }
  if (existing.data)
    return {
      status:
        existing.data.match_id === matchId ? ("already_recorded" as const) : ("conflict" as const),
    };

  const now = Date.now();
  const through = new Date(now).toISOString();
  const ticks = () =>
    admin
      .from("polymarket_odds_ticks")
      .select(TICK)
      .eq("match_id", fixture.id)
      .eq("market_id", link.marketId)
      .eq("scheduled_at", fixture.scheduled_at!)
      .eq("team1_id", fixture.team1_id!)
      .eq("team2_id", fixture.team2_id!)
      .eq("source", "polymarket")
      .lte("observed_at", through)
      .lte("fetched_at", through);
  const [opening, latest] = await Promise.all([
    ticks().eq("tradeable", true).order("observed_at").order("id").limit(1),
    ticks().order("observed_at", { ascending: false }).order("id", { ascending: false }).limit(1),
  ]);
  if (opening.error || latest.error)
    throw new Error("Não foi possível confirmar as cotações do sinal.");
  const openingTick = opening.data?.[0];
  const quote = latest.data?.[0];
  if (!openingTick || !quote) return { status: "unobserved" as const };
  const draft = buildInitialSignal({ fixture, link, opening: openingTick, quote, now });
  if (
    !draft ||
    Date.now() - Date.parse(quote.observed_at) > QUOTE_STALE_MS ||
    Date.now() >= Math.min(Date.parse(draft.scheduled_at), Date.parse(draft.market_start_at))
  )
    return { status: "unobserved" as const };

  const inserted = await store(admin)
    .upsert(draft, { onConflict: "condition_id", ignoreDuplicates: true })
    .select("condition_id");
  if (inserted.error) {
    if (migrationPending(inserted.error)) return { status: "unavailable" as const };
    if (inserted.error.code === "23514") return { status: "refused" as const };
    throw inserted.error;
  }
  if (inserted.data?.length) return { status: "recorded" as const };
  const concurrent = await current();
  if (concurrent.error) throw concurrent.error;
  return {
    status:
      concurrent.data?.match_id === matchId ? ("already_recorded" as const) : ("conflict" as const),
  };
}

/** Immutable underlying trades and line observations after a stored signal. */
export async function readTerminalMoneyMove(db: Db, admin: Db, condition: string) {
  const { data: signal, error } = await store(db)
    .select("match_id,market_id,scheduled_at,market_start_at,team1_id,team2_id,recorded_at")
    .eq("condition_id", condition)
    .maybeSingle();
  if (error) {
    if (!migrationPending(error)) throw error;
    return { status: "unavailable" as const };
  }
  if (!signal) return { status: "not_found" as const };
  const now = new Date().toISOString();
  const kickoff = new Date(
    Math.min(Date.parse(signal.scheduled_at), Date.parse(signal.market_start_at)),
  ).toISOString();
  const [trades, quotes] = await Promise.all([
    db
      .from("wallet_trades")
      .select("id,timestamp,received_at,side,outcome,value_usd")
      .ilike("condition_id", condition)
      .gt("timestamp", signal.recorded_at)
      .lte("timestamp", now)
      .lte("received_at", now)
      .lte("created_at", now)
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .limit(TRADES_LIMIT + 1),
    admin
      .from("polymarket_odds_ticks")
      .select("id,observed_at,team1_ask,team2_ask,tradeable")
      .eq("match_id", signal.match_id)
      .eq("market_id", signal.market_id)
      .eq("scheduled_at", signal.scheduled_at)
      .eq("team1_id", signal.team1_id)
      .eq("team2_id", signal.team2_id)
      .eq("source", "polymarket")
      .gt("observed_at", signal.recorded_at)
      .lt("observed_at", kickoff)
      .lte("observed_at", now)
      .lte("fetched_at", now)
      .order("observed_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(QUOTES_LIMIT + 1),
  ]);
  if (trades.error || quotes.error)
    throw new Error("Não foi possível ler as movimentações do sinal.");
  return {
    status: "ready" as const,
    trades: (trades.data ?? []).slice(0, TRADES_LIMIT),
    quotes: (quotes.data ?? []).slice(0, QUOTES_LIMIT),
    limited: (trades.data?.length ?? 0) > TRADES_LIMIT || (quotes.data?.length ?? 0) > QUOTES_LIMIT,
  };
}


/** Scheduled capture: the first prospective signal of every linked fixture starting in the next 48 h. */
export async function captureUpcomingInitialSignals(admin: Db, deadline: number) {
  const now = Date.now();
  const { data: links } = await (await import("@/lib/db-pages.server")).fetchAllRows<any>((from, to) => admin.from("match_market_links").select("match_id").order("id", { ascending: true }).range(from, to));
  const ids = [...new Set(((links ?? []) as { match_id: string }[]).map((l) => l.match_id))];
  if (!ids.length) return { checked: 0, recorded: 0 };
  const { data: ms } = await admin.from("matches").select("id").in("id", ids.slice(0, 500)).eq("status", "upcoming")
    .gte("scheduled_at", new Date(now).toISOString()).lte("scheduled_at", new Date(now + 48 * 3_600_000).toISOString());
  let checked = 0, recorded = 0;
  for (const m of (ms ?? []) as { id: string }[]) {
    if (Date.now() > deadline - 2_000) break;
    checked++;
    try {
      const r = await captureTerminalInitialSignal(admin, admin, m.id);
      if (r.status === "recorded") recorded++;
    } catch { /* one fixture never blocks the others */ }
  }
  return { checked, recorded };
}
