import type { Database } from "@/integrations/supabase/types";
import { QUOTE_STALE_MS } from "@/lib/polymarket/market-data";
import type { VerifiedConditionLink } from "@/lib/terminal-market-links";

export const INITIAL_SIGNAL_VERSION = "initial-price-v1";
export const INITIAL_SIGNAL_MIN_MOVE = 0.07;
const MAX_START_DRIFT_MS = 15 * 60_000;
const NANO = 1_000_000_000;

type Tables = Database["public"]["Tables"];
export type SignalFixture = Pick<
  Tables["matches"]["Row"],
  "id" | "status" | "scheduled_at" | "format" | "team1_id" | "team2_id"
>;
export type SignalTick = Pick<
  Tables["polymarket_odds_ticks"]["Row"],
  | "id"
  | "match_id"
  | "market_id"
  | "source"
  | "source_id"
  | "scheduled_at"
  | "team1_id"
  | "team2_id"
  | "observed_at"
  | "fetched_at"
  | "tradeable"
  | "team1_bid"
  | "team1_ask"
  | "team2_bid"
  | "team2_ask"
>;

export type InitialSignalDraft = {
  condition_id: string;
  match_id: string;
  market_id: string;
  scheduled_at: string;
  market_start_at: string;
  format: "BO1" | "BO3" | "BO5";
  team1_id: string;
  team2_id: string;
  selected_team_id: string;
  outcome: string;
  book_price: number;
  score: number;
  rule_version: typeof INITIAL_SIGNAL_VERSION;
  observed_at: string;
  opening_tick_id: number;
  quote_tick_id: number;
  opening_team1_mid: number;
  opening_team2_mid: number;
  quote_team1_mid: number;
  quote_team2_mid: number;
  source_id: "polymarket";
  source_url: string;
  fetched_at: string;
};
export type InitialSignal = InitialSignalDraft & { recorded_at: string };

const time = (value: string | null) => Date.parse(value ?? "");
const midpoint = (bid: number | null, ask: number | null) =>
  bid != null && ask != null && 0 < bid && bid <= ask && ask < 1 ? (bid + ask) / 2 : null;

/** A two-sided observed price move, isolated from the bot and the composite Radar score. */
export function buildInitialSignal(input: {
  fixture: SignalFixture;
  link: VerifiedConditionLink;
  opening: SignalTick;
  quote: SignalTick;
  now: number;
}): InitialSignalDraft | null {
  const { fixture, link, opening, quote, now } = input;
  const { format, team1_id, team2_id, scheduled_at } = fixture;
  const kickoff = time(scheduled_at);
  const marketStart = time(link.marketStartAt);
  if (
    fixture.status !== "upcoming" ||
    fixture.id !== link.match_id ||
    !team1_id ||
    !team2_id ||
    team1_id === team2_id ||
    !scheduled_at ||
    (format !== "BO1" && format !== "BO3" && format !== "BO5") ||
    ![now, kickoff, marketStart].every(Number.isFinite) ||
    now >= Math.min(kickoff, marketStart) ||
    Math.abs(kickoff - marketStart) > MAX_START_DRIFT_MS ||
    !/^0x[0-9a-f]{64}$/.test(link.condition_id) ||
    !/^[1-9][0-9]{0,17}$/.test(link.marketId) ||
    !/^https:\/\/polymarket\.com\/event\/cs2-[a-z0-9-]+$/.test(link.marketUrl) ||
    link.marketUrl.length > 240 ||
    link.outcomes.some((name) => !name.trim() || name.trim().length > 140)
  )
    return null;

  const validTick = (tick: SignalTick) => {
    const from = time(tick.observed_at);
    const fetched = time(tick.fetched_at);
    return (
      Number.isSafeInteger(tick.id) &&
      tick.id > 0 &&
      tick.tradeable &&
      tick.source === "polymarket" &&
      tick.source_id === "polymarket" &&
      tick.match_id === fixture.id &&
      tick.market_id === link.marketId &&
      time(tick.scheduled_at) === kickoff &&
      tick.team1_id === team1_id &&
      tick.team2_id === team2_id &&
      from <= fetched &&
      fetched <= now
    );
  };
  const quoteAt = time(quote.observed_at);
  if (
    !validTick(opening) ||
    !validTick(quote) ||
    opening.id === quote.id ||
    time(opening.observed_at) >= quoteAt ||
    now - quoteAt > QUOTE_STALE_MS
  )
    return null;

  const old1 = midpoint(opening.team1_bid, opening.team1_ask);
  const old2 = midpoint(opening.team2_bid, opening.team2_ask);
  const current1 = midpoint(quote.team1_bid, quote.team1_ask);
  const current2 = midpoint(quote.team2_bid, quote.team2_ask);
  if (old1 == null || old2 == null || current1 == null || current2 == null) return null;
  const delta1 = current1 - old1;
  const delta2 = current2 - old2;
  const moves = [Math.min(delta1, -delta2), Math.min(delta2, -delta1)] as const;
  const side = moves[0] >= moves[1] ? 0 : 1;
  const move = Math.round(moves[side] * NANO);
  const price = side === 0 ? quote.team1_ask : quote.team2_ask;
  if (move < Math.round(INITIAL_SIGNAL_MIN_MOVE * NANO) - 1 || price == null) return null;
  return {
    condition_id: link.condition_id,
    match_id: fixture.id,
    market_id: link.marketId,
    scheduled_at,
    market_start_at: link.marketStartAt,
    format,
    team1_id,
    team2_id,
    selected_team_id: side === 0 ? team1_id : team2_id,
    outcome: link.outcomes[side].trim(),
    book_price: price,
    score: Math.min(100, Math.round(move / (NANO / 1000))),
    rule_version: INITIAL_SIGNAL_VERSION,
    observed_at: new Date(now).toISOString(),
    opening_tick_id: opening.id,
    quote_tick_id: quote.id,
    opening_team1_mid: old1,
    opening_team2_mid: old2,
    quote_team1_mid: current1,
    quote_team2_mid: current2,
    source_id: "polymarket",
    source_url: link.marketUrl,
    fetched_at: quote.fetched_at,
  };
}
