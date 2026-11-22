import {
  formatFromTitle,
  isSeriesWinnerMarket,
  labelKey,
  MAX_CLOSED_MARKET_CONDITIONS,
  normalizedTeam,
  parsePair,
  type GammaMarket,
} from "./polymarket/market-data";
import {
  loadClosedMarketsByCondition,
  loadPolymarketMarketById,
} from "./polymarket/market-data.server";
import { readConditionClaims, type Db } from "./pro-terminal-readers";
import { conditionKey, uniqueConditionLinks } from "./terminal-market-links";
import { terminalNumber } from "./pro-terminal-view";

type ArchiveFixture = {
  id: string;
  team1_id: string | null;
  team2_id: string | null;
  team1: { name: string } | null;
  team2: { name: string } | null;
  scheduled_at: string | null;
  format: string | null;
  status: string;
};

type KickoffSnapshot = {
  market_id: string;
  market_url: string | null;
  team1_id: string;
  team2_id: string;
  scheduled_at: string;
  observed_at: string;
  format: string;
};

const TIME_TOLERANCE = 15 * 60_000;
const nonNegative = (value: unknown) => {
  const number = terminalNumber(value);
  return number != null && number >= 0 ? number : null;
};

function compatibleSnapshot(fixture: ArchiveFixture, snapshot: KickoffSnapshot) {
  const kickoff = Date.parse(fixture.scheduled_at ?? "");
  const frozenKickoff = Date.parse(snapshot.scheduled_at);
  const observed = Date.parse(snapshot.observed_at);
  return (
    fixture.status === "finished" &&
    fixture.team1_id === snapshot.team1_id &&
    fixture.team2_id === snapshot.team2_id &&
    fixture.format === snapshot.format &&
    /^[1-9]\d{0,17}$/.test(snapshot.market_id) &&
    Math.abs(kickoff - frozenKickoff) <= TIME_TOLERANCE &&
    observed < Math.min(kickoff, frozenKickoff)
  );
}

/** Market-by-ID must independently confirm the frozen fixture and the canonical condition. */
export function verifyArchivedMarket(
  fixture: ArchiveFixture,
  snapshot: KickoffSnapshot,
  raw: unknown,
) {
  if (!compatibleSnapshot(fixture, snapshot) || !raw || typeof raw !== "object") return null;
  const market = raw as GammaMarket & {
    slug?: unknown;
    conditionId?: unknown;
    volumeNum?: unknown;
  };
  const t1 = normalizedTeam(fixture.team1?.name ?? "");
  const t2 = normalizedTeam(fixture.team2?.name ?? "");
  const rawLabels = parsePair(market.outcomes);
  const labels = rawLabels?.map((label) => labelKey(label));
  const kickoff = Date.parse(fixture.scheduled_at ?? "");
  const frozenKickoff = Date.parse(snapshot.scheduled_at);
  const gammaStart = Date.parse(
    typeof market.gameStartTime === "string" ? market.gameStartTime : "",
  );
  if (
    !t1 ||
    !t2 ||
    t1 === t2 ||
    !labels ||
    !rawLabels ||
    !labels.includes(t1) ||
    !labels.includes(t2) ||
    market.id !== snapshot.market_id ||
    market.closed !== true ||
    !isSeriesWinnerMarket(market) ||
    typeof market.question !== "string" ||
    fixture.format !== "BO" + formatFromTitle(market.question) ||
    !Number.isFinite(gammaStart) ||
    Date.parse(snapshot.observed_at) >= gammaStart ||
    Math.abs(kickoff - gammaStart) > TIME_TOLERANCE ||
    Math.abs(frozenKickoff - gammaStart) > TIME_TOLERANCE ||
    typeof market.slug !== "string" ||
    !/^cs2-[a-z0-9-]+$/.test(market.slug) ||
    typeof market.conditionId !== "string" ||
    !/^0x[0-9a-f]{64}$/i.test(market.conditionId)
  ) {
    return null;
  }
  const marketUrl = `https://polymarket.com/event/${market.slug}`;
  if (snapshot.market_url !== marketUrl) return null;
  return {
    marketId: snapshot.market_id,
    marketUrl,
    condition_id: conditionKey(market.conditionId),
    outcomes: [rawLabels[labels.indexOf(t1)]!, rawLabels[labels.indexOf(t2)]!] as const,
    quotesThrough: new Date(Math.min(kickoff, frozenKickoff, gammaStart) - 1).toISOString(),
    providerVolumeUsd: nonNegative(market.volumeNum),
  };
}

/** Called after the fixture was read under the caller's session. Never returns raw snapshots. */
export async function readArchivedTerminalLink(db: Db, admin: Db, fixture: ArchiveFixture) {
  if (fixture.status !== "finished") return null;
  const { data: snapshot, error } = await admin
    .from("market_kickoff_snapshots")
    .select("market_id,market_url,team1_id,team2_id,scheduled_at,observed_at,format")
    .eq("match_id", fixture.id)
    .eq("source", "polymarket")
    .maybeSingle();
  if (error) throw new Error("Não foi possível consultar o vínculo histórico registrado.");
  if (!snapshot || !compatibleSnapshot(fixture, snapshot)) return null;
  const { data: matchClaims, error: claimsError } = await admin
    .from("market_kickoff_snapshots")
    .select("match_id")
    .eq("market_id", snapshot.market_id)
    .eq("source", "polymarket")
    .limit(2);
  if (claimsError) throw new Error("Não foi possível verificar o uso do mercado no histórico.");
  if (matchClaims?.length !== 1 || matchClaims[0]?.match_id !== fixture.id) return null;
  const link = verifyArchivedMarket(
    fixture,
    snapshot,
    await loadPolymarketMarketById(snapshot.market_id),
  );
  if (!link) return null;
  const claims = uniqueConditionLinks(await readConditionClaims(db, [link.condition_id]));
  if (claims.has(link.condition_id) && claims.get(link.condition_id) !== fixture.id) return null;
  return link;
}

/** Find finished fixtures starting from observed conditions, using the same archived proof. */
export async function readArchivedTerminalLinks(db: Db, conditions: string[]) {
  const requested = new Set(conditions);
  const raw = await loadClosedMarketsByCondition(conditions);
  const markets = raw.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const market = row as GammaMarket & { conditionId?: unknown };
    const id =
      typeof market.id === "string" && /^[1-9]\d{0,17}$/.test(market.id) ? market.id : null;
    const condition =
      typeof market.conditionId === "string" ? conditionKey(market.conditionId) : "";
    if (!requested.has(condition)) return [];
    return [{ id, condition, market }];
  });
  // Count duplicate claims before checking the market type or choosing a fixture.
  const series = markets.flatMap((row) => {
    const id = row.id;
    if (
      !id ||
      markets.filter((other) => other.condition === row.condition || other.id === id).length !==
        1 ||
      !isSeriesWinnerMarket(row.market)
    )
      return [];
    return [{ ...row, id }];
  });
  if (!series.length) return { checkedConditions: conditions, links: [] };

  const maxSnapshots = 2 * MAX_CLOSED_MARKET_CONDITIONS;
  const { data: snapshots, error } = await db
    .from("market_kickoff_snapshots")
    .select("match_id,market_id,market_url,team1_id,team2_id,scheduled_at,observed_at,format")
    .eq("source", "polymarket")
    .in(
      "market_id",
      series.map(({ id }) => id),
    )
    .limit(maxSnapshots + 1);
  if (error || !snapshots || snapshots.length > maxSnapshots)
    throw new Error("Não foi possível verificar os registros históricos de mercado.");
  if (!snapshots.length) return { checkedConditions: conditions, links: [] };
  const uniqueSnapshots = snapshots.filter(
    (snapshot) => snapshots.filter((other) => other.market_id === snapshot.market_id).length === 1,
  );
  const matchIds = [...new Set(uniqueSnapshots.map((row) => row.match_id))];
  if (!matchIds.length) return { checkedConditions: conditions, links: [] };
  const [fixtures, claims] = await Promise.all([
    db
      .from("matches")
      .select(
        "id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)",
      )
      .in("id", matchIds)
      .limit(matchIds.length + 1),
    readConditionClaims(
      db,
      series.map(({ condition }) => condition),
    ),
  ]);
  if (fixtures.error || !fixtures.data)
    throw new Error("Não foi possível verificar as partidas dos mercados encerrados.");
  const fixtureById = new Map(fixtures.data.map((fixture) => [fixture.id, fixture]));
  const snapshotByMarket = new Map(
    uniqueSnapshots.map((snapshot) => [snapshot.market_id, snapshot]),
  );
  const owners = uniqueConditionLinks(claims);
  const links = series.flatMap(({ id, condition, market }) => {
    const snapshot = snapshotByMarket.get(id);
    const fixture = snapshot && fixtureById.get(snapshot.match_id);
    if (!snapshot || !fixture || (owners.has(condition) && owners.get(condition) !== fixture.id))
      return [];
    const link = verifyArchivedMarket(fixture, snapshot, market);
    if (!link) return [];
    return [
      {
        condition_id: condition,
        match_id: fixture.id,
        marketUrl: link.marketUrl,
        match: {
          id: fixture.id,
          team1_name: fixture.team1?.name ?? "",
          team2_name: fixture.team2?.name ?? "",
          status: fixture.status,
          scheduled_at: fixture.scheduled_at,
          format: fixture.format,
        },
      },
    ];
  });
  return { checkedConditions: conditions, links };
}
