import { readTerminalConditionTrades, type Db } from "./pro-terminal-readers";
import { readVerifiedTerminalLinks } from "./terminal-market-links.server";
import { readArchivedTerminalLink } from "./terminal-market-archive.server";
import { COMPOSITE_TRADE_WINDOW_MS, terminalCompositeScore } from "@/features/terminal/lib/terminal-composite-score";
import { terminalNumber } from "./pro-terminal-view";

const TICK_FIELDS =
  "observed_at,fetched_at,tradeable,team1_ask,team1_bid,team2_ask,team2_bid,team1_depth_1c,team2_depth_1c";
const mid = (ask: number | null, bid: number | null) =>
  ask != null && bid != null && 0 < bid && bid <= ask && ask < 1 ? (ask + bid) / 2 : null;
const spread = (ask: number | null, bid: number | null) =>
  ask != null && bid != null && 0 < bid && bid <= ask && ask < 1 ? ask - bid : null;

/** Only authenticated, uniquely matched markets. Quotes are fields of existing pre-game ticks. */
export async function readTerminalMarketEvidence(db: Db, admin: Db, matchId: string) {
  const asOf = Date.now();
  const { data: fixture, error } = await db
    .from("matches")
    .select(
      "id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)",
    )
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw error;
  if (!fixture?.team1_id || !fixture.team2_id) return { status: "unlinked" as const };
  const archived =
    fixture.status === "finished" ? await readArchivedTerminalLink(db, admin, fixture) : null;
  const link =
    fixture.status === "finished"
      ? archived
      : (await readVerifiedTerminalLinks(db)).links.find((row) => row.match_id === matchId);
  if (!link) return { status: "unlinked" as const };
  const asOfIso = new Date(asOf).toISOString();
  const scheduled = Date.parse(fixture.scheduled_at ?? "");
  const providerStart = "marketStartAt" in link ? Date.parse(link.marketStartAt) : NaN;
  const latestAllowed = Math.min(
    asOf,
    ...[Date.parse(archived?.quotesThrough ?? ""), scheduled - 1, providerStart - 1].filter(
      Number.isFinite,
    ),
  );
  const quotesThrough = new Date(latestAllowed).toISOString();
  const query = () =>
    admin
      .from("polymarket_odds_ticks")
      .select(TICK_FIELDS)
      .eq("match_id", matchId)
      .eq("market_id", link.marketId)
      .eq("source", "polymarket")
      .eq("team1_id", fixture.team1_id!)
      .eq("team2_id", fixture.team2_id!)
      .lte("observed_at", quotesThrough)
      .lte("fetched_at", asOfIso);
  const [opening, recent, trades] = await Promise.all([
    query().eq("tradeable", true).order("observed_at", { ascending: true }).limit(1),
    query().order("observed_at", { ascending: false }).limit(60),
    readTerminalConditionTrades(
      db,
      link.condition_id,
      new Date(asOf - COMPOSITE_TRADE_WINDOW_MS).toISOString(),
      asOfIso,
    ),
  ]);
  if (opening.error || recent.error)
    throw new Error("Não foi possível consultar a linha Polymarket registrada.");
  const history = (recent.data ?? []).map((row) => ({
    at: row.observed_at,
    knownAt: row.fetched_at,
    midpoint1: mid(row.team1_ask, row.team1_bid),
    midpoint2: mid(row.team2_ask, row.team2_bid),
    spread1: spread(row.team1_ask, row.team1_bid),
    spread2: spread(row.team2_ask, row.team2_bid),
    depth1: terminalNumber(row.team1_depth_1c),
    depth2: terminalNumber(row.team2_depth_1c),
    tradeable: row.tradeable,
  }));
  const first = opening.data?.[0];
  const first1 = first ? mid(first.team1_ask, first.team1_bid) : null;
  const first2 = first ? mid(first.team2_ask, first.team2_bid) : null;
  const latest = history.find(
    (tick) => tick.tradeable && tick.midpoint1 != null && tick.midpoint2 != null,
  );
  const assessment = terminalCompositeScore({
    asOf,
    trades,
    ...(first && first1 != null && first2 != null
      ? { opening: { observedAt: first.observed_at, mid1: first1, mid2: first2 } }
      : {}),
    ...(latest
      ? { latest: { observedAt: latest.at, mid1: latest.midpoint1!, mid2: latest.midpoint2! } }
      : {}),
  });
  return {
    status: "verified" as const,
    asOf: asOfIso,
    assessment,
    history,
    conditionId: link.condition_id,
    marketUrl: link.marketUrl,
    outcomes: link.outcomes,
    ...(link.outcomeIndices ? { outcomeIndices: link.outcomeIndices } : {}),
    teamIds: [fixture.team1_id, fixture.team2_id] as const,
    archive: archived ? { providerVolumeUsd: archived.providerVolumeUsd } : null,
  };
}
