import {
  buildLabelAliases,
  formatFromTitle,
  isSeriesWinnerMarket,
  labelKey,
  MAX_CLOSED_MARKET_CONDITIONS,
  normalizedTeam,
  parsePair,
  type GammaMarket,
  type LabelAliases,
} from "./polymarket/market-data";
import {
  loadClosedCs2EventsById,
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
type ScheduleQuote = {
  id: number;
  match_id: string;
  market_id: string;
  team1_id: string;
  team2_id: string;
  scheduled_at: string;
  observed_at: string;
  fetched_at: string;
  source: string;
  source_url: string | null;
};
type ArchiveMarket = GammaMarket & {
  slug?: unknown;
  conditionId?: unknown;
  volumeNum?: unknown;
  events?: unknown;
};
type ArchiveCandidate = { id: string; condition: string; market: ArchiveMarket };
type ArchiveEvent = {
  id?: unknown;
  slug?: unknown;
  gameId?: unknown;
  seriesSlug?: unknown;
  closed?: unknown;
  markets?: unknown;
};
type ArchiveEvidence = { aliases?: LabelAliases; quotes?: ScheduleQuote[] };

const TIME_TOLERANCE = 15 * 60_000;
const MAX_RESCHEDULE = 6 * 60 * 60_000;
const nonNegative = (value: unknown) => {
  const number = terminalNumber(value);
  return number != null && number >= 0 ? number : null;
};
const numericId = (value: unknown) =>
  typeof value === "string" && /^[1-9]\d{0,17}$/.test(value) ? value : null;
function archivedIdentity(raw: unknown): ArchiveCandidate | null {
  if (!raw || typeof raw !== "object") return null;
  const market = raw as ArchiveMarket;
  const id = numericId(market.id);
  const condition = typeof market.conditionId === "string" ? conditionKey(market.conditionId) : "";
  return id && /^0x[0-9a-f]{64}$/.test(condition) ? { id, condition, market } : null;
}

function archivedMapEvent(market: ArchiveMarket) {
  if (
    market.closed !== true ||
    market.sportsMarketType !== "child_moneyline" ||
    !/^Map [1-5] Winner$/i.test(market.groupItemTitle ?? "") ||
    !Array.isArray(market.events) ||
    market.events.length !== 1
  )
    return null;
  const event = market.events[0] as ArchiveEvent | null;
  return event && event.seriesSlug === "counter-strike" && numericId(event.id) ? event : null;
}

/** Match the map to a verified series only via their common official Gamma event. */
function archivedMapParent(row: ArchiveCandidate, events: unknown[]) {
  const ref = archivedMapEvent(row.market);
  if (!ref) return null;
  const matches = events.filter(
    (event): event is ArchiveEvent =>
      !!event && typeof event === "object" && (event as ArchiveEvent).id === ref.id,
  );
  const event = matches[0];
  if (
    matches.length !== 1 ||
    !event ||
    event.closed !== true ||
    event.seriesSlug !== "counter-strike" ||
    event.slug !== ref.slug ||
    !numericId(String(event.gameId)) ||
    String(ref.gameId) !== String(event.gameId) ||
    !Array.isArray(event.markets) ||
    event.markets.length > 100
  )
    return null;
  const listedMap = event.markets.filter(
    (item: ArchiveMarket | null) =>
      item?.id === row.id ||
      (typeof item?.conditionId === "string" && conditionKey(item.conditionId) === row.condition),
  );
  const listed = archivedIdentity(listedMap[0]);
  if (
    listedMap.length !== 1 ||
    !listed ||
    listed.id !== row.id ||
    listed.condition !== row.condition ||
    listed.market.closed !== true ||
    listed.market.sportsMarketType !== "child_moneyline" ||
    listed.market.groupItemTitle !== row.market.groupItemTitle
  )
    return null;
  const winners = event.markets.filter(
    (item): item is ArchiveMarket =>
      !!item && typeof item === "object" && isSeriesWinnerMarket(item),
  );
  if (winners.length !== 1) return null;
  const parent = archivedIdentity(winners[0]);
  if (
    !parent ||
    parent.condition === row.condition ||
    parent.market.slug !== event.slug ||
    String(parent.market.gameId) !== String(event.gameId) ||
    !(Date.parse(row.market.gameStartTime ?? "") === Date.parse(parent.market.gameStartTime ?? ""))
  )
    return null;
  const labels = (market: ArchiveMarket) =>
    parsePair(market.outcomes)
      ?.map((label) => labelKey(label))
      .sort()
      .join("|");
  const parentLabels = labels(parent.market);
  const mapNumber = Number(row.market.groupItemTitle?.match(/\d/)?.[0]);
  return parentLabels &&
    labels(row.market) === parentLabels &&
    labels(listed.market) === parentLabels &&
    mapNumber <= Number(formatFromTitle(parent.market.question ?? ""))
    ? parent
    : null;
}

function hasSnapshotIdentity(fixture: ArchiveFixture, snapshot: KickoffSnapshot) {
  const kickoff = Date.parse(fixture.scheduled_at ?? "");
  const frozenKickoff = Date.parse(snapshot.scheduled_at);
  const observed = Date.parse(snapshot.observed_at);
  return (
    fixture.status === "finished" &&
    !!fixture.team1_id &&
    !!fixture.team2_id &&
    fixture.team1_id !== fixture.team2_id &&
    fixture.team1_id === snapshot.team1_id &&
    fixture.team2_id === snapshot.team2_id &&
    fixture.format === snapshot.format &&
    /^[1-9]\d{0,17}$/.test(snapshot.market_id) &&
    observed < Math.min(kickoff, frozenKickoff)
  );
}

/** Market-by-ID must independently confirm the frozen fixture and the canonical condition. */
export function verifyArchivedMarket(
  fixture: ArchiveFixture,
  snapshot: KickoffSnapshot,
  raw: unknown,
  evidence: ArchiveEvidence = {},
) {
  if (!hasSnapshotIdentity(fixture, snapshot) || !raw || typeof raw !== "object") return null;
  const market = raw as ArchiveMarket;
  const t1 = normalizedTeam(fixture.team1?.name ?? "");
  const t2 = normalizedTeam(fixture.team2?.name ?? "");
  const rawLabels = parsePair(market.outcomes);
  const labels = rawLabels?.map((label) => labelKey(label, evidence.aliases));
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
    typeof market.slug !== "string" ||
    !/^cs2-[a-z0-9-]+$/.test(market.slug) ||
    typeof market.conditionId !== "string" ||
    !/^0x[0-9a-f]{64}$/i.test(market.conditionId)
  ) {
    return null;
  }
  const marketUrl = `https://polymarket.com/event/${market.slug}`;
  if (snapshot.market_url !== marketUrl) return null;
  const unchanged =
    Math.abs(frozenKickoff - gammaStart) <= TIME_TOLERANCE &&
    Math.abs(frozenKickoff - kickoff) <= TIME_TOLERANCE;
  const quote = unchanged
    ? undefined
    : evidence.quotes?.find((tick) => {
        const scheduled = Date.parse(tick.scheduled_at);
        const observed = Date.parse(tick.observed_at);
        const known = Date.parse(tick.fetched_at);
        return (
          tick.match_id === fixture.id &&
          tick.market_id === snapshot.market_id &&
          tick.team1_id === snapshot.team1_id &&
          tick.team2_id === snapshot.team2_id &&
          tick.source === "polymarket" &&
          tick.source_url === marketUrl &&
          scheduled > frozenKickoff &&
          scheduled - frozenKickoff <= MAX_RESCHEDULE &&
          Math.abs(scheduled - gammaStart) <= TIME_TOLERANCE &&
          observed >= Date.parse(snapshot.observed_at) &&
          known >= observed &&
          known < Math.min(scheduled, gammaStart, kickoff)
        );
      });
  if (!unchanged && !quote) return null;
  return {
    marketId: snapshot.market_id,
    marketUrl,
    condition_id: conditionKey(market.conditionId),
    outcomes: [rawLabels[labels.indexOf(t1)]!, rawLabels[labels.indexOf(t2)]!] as const,
    outcomeIndices: [labels.indexOf(t1), labels.indexOf(t2)] as const,
    quotesThrough: new Date(Math.min(kickoff, frozenKickoff, gammaStart) - 1).toISOString(),
    providerVolumeUsd: nonNegative(market.volumeNum),
    ...(quote
      ? {
          scheduleProof: {
            tickId: quote.id,
            plannedAt: quote.scheduled_at,
            knownAt: quote.fetched_at,
          },
        }
      : {}),
  };
}

async function verifyWithArchiveEvidence(
  db: Db,
  fixture: ArchiveFixture,
  snapshot: KickoffSnapshot,
  raw: unknown,
) {
  const strict = verifyArchivedMarket(fixture, snapshot, raw);
  if (strict || !raw || typeof raw !== "object" || !hasSnapshotIdentity(fixture, snapshot))
    return strict;
  const market = raw as ArchiveMarket;
  const labels = parsePair(market.outcomes);
  const kickoff = Date.parse(fixture.scheduled_at ?? "");
  const frozen = Date.parse(snapshot.scheduled_at);
  const gammaStart = Date.parse(market.gameStartTime ?? "");
  if (
    !labels ||
    market.id !== snapshot.market_id ||
    market.closed !== true ||
    !isSeriesWinnerMarket(market) ||
    !(Math.abs(kickoff - gammaStart) <= TIME_TOLERANCE) ||
    `https://polymarket.com/event/${String(market.slug)}` !== snapshot.market_url
  )
    return null;
  const directKeys = new Set(labels.map((label) => labelKey(label)));
  const needsAliases = [fixture.team1?.name, fixture.team2?.name].some(
    (name) => !name || !directKeys.has(normalizedTeam(name)),
  );
  const needsQuotes =
    Math.abs(frozen - gammaStart) > TIME_TOLERANCE || Math.abs(frozen - kickoff) > TIME_TOLERANCE;
  const iso = (time: number) => new Date(time).toISOString();
  const [aliasRead, tickRead] = await Promise.all([
    needsAliases
      ? db
          .from("team_aliases")
          .select("alias,team:teams(name)")
          .eq("source", "polymarket")
          .in("alias", labels)
          .limit(3)
      : null,
    needsQuotes
      ? db
          .from("polymarket_odds_ticks")
          .select(
            "id,match_id,market_id,team1_id,team2_id,scheduled_at,observed_at,fetched_at,source,source_url",
          )
          .eq("match_id", fixture.id)
          .eq("market_id", snapshot.market_id)
          .eq("source", "polymarket")
          .gte("scheduled_at", iso(gammaStart - TIME_TOLERANCE))
          .lte("scheduled_at", iso(gammaStart + TIME_TOLERANCE))
          .lt("fetched_at", iso(Math.min(kickoff, gammaStart)))
          .order("fetched_at", { ascending: false })
          .limit(40)
      : null,
  ]);
  if (aliasRead?.error || tickRead?.error)
    throw new Error("Não foi possível consultar as evidências históricas de horário e equipe.");
  const aliases = buildLabelAliases(
    (aliasRead?.data ?? []).map((row) => ({
      alias: row.alias,
      teamName: row.team?.name,
    })),
  );
  return verifyArchivedMarket(fixture, snapshot, market, { aliases, quotes: tickRead?.data ?? [] });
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
  if (!snapshot || !hasSnapshotIdentity(fixture, snapshot)) return null;
  const { data: matchClaims, error: claimsError } = await admin
    .from("market_kickoff_snapshots")
    .select("match_id")
    .eq("market_id", snapshot.market_id)
    .eq("source", "polymarket")
    .limit(2);
  if (claimsError) throw new Error("Não foi possível verificar o uso do mercado no histórico.");
  if (matchClaims?.length !== 1 || matchClaims[0]?.match_id !== fixture.id) return null;
  const link = await verifyWithArchiveEvidence(
    db,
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
  const distinct = markets.flatMap((row) => {
    const id = row.id;
    if (
      !id ||
      markets.filter((other) => other.condition === row.condition || other.id === id).length !== 1
    )
      return [];
    return [{ ...row, id }];
  });
  const eventIds = [
    ...new Set(
      distinct.flatMap(({ market }) => {
        const event = archivedMapEvent(market);
        return event ? [String(event.id)] : [];
      }),
    ),
  ];
  const events = eventIds.length ? await loadClosedCs2EventsById(eventIds) : [];
  const requestedSeries = distinct.filter(({ market }) => isSeriesWinnerMarket(market));
  const requestedSeriesConditions = new Set(requestedSeries.map(({ condition }) => condition));
  const parents = new Map(
    requestedSeries.map((row) => [row.id, { ...row, children: [] as ArchiveCandidate[] }]),
  );
  for (const row of distinct) {
    const parent = archivedMapParent(row, events);
    if (!parent) continue;
    const existing = parents.get(parent.id);
    if (
      !existing &&
      markets.some((item) => item.id === parent.id || item.condition === parent.condition)
    )
      continue;
    if (existing && existing.condition !== parent.condition) continue;
    if (existing) existing.children.push(row);
    else parents.set(parent.id, { ...parent, children: [row] });
  }
  const series = [...parents.values()];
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
      series.flatMap(({ condition, children }) => [
        condition,
        ...children.map((child) => child.condition),
      ]),
    ),
  ]);
  if (fixtures.error || !fixtures.data)
    throw new Error("Não foi possível verificar as partidas dos mercados encerrados.");
  const fixtureById = new Map(fixtures.data.map((fixture) => [fixture.id, fixture]));
  const snapshotByMarket = new Map(
    uniqueSnapshots.map((snapshot) => [snapshot.market_id, snapshot]),
  );
  const owners = uniqueConditionLinks(claims);
  const results = await Promise.all(
    series.map(async ({ id, condition, market, children }) => {
      const snapshot = snapshotByMarket.get(id);
      const fixture = snapshot && fixtureById.get(snapshot.match_id);
      if (!snapshot || !fixture || (owners.has(condition) && owners.get(condition) !== fixture.id))
        return [];
      const link = await verifyWithArchiveEvidence(db, fixture, snapshot, market);
      if (!link) return [];
      const linked = [
        ...(requestedSeriesConditions.has(condition) ? [condition] : []),
        ...children
          .filter(
            (child) => !owners.has(child.condition) || owners.get(child.condition) === fixture.id,
          )
          .map((child) => child.condition),
      ];
      return linked.map((conditionId) => ({
        condition_id: conditionId,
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
      }));
    }),
  );
  const links = results.flat();
  return { checkedConditions: conditions, links };
}
