import {
  isSeriesWinnerMarket,
  linkFixturesToMarkets,
  parsePair,
  type GammaEvent,
  type LabelAliases,
  type LocalFixture,
} from "./polymarket/market-data";

export function conditionKey(value: string) {
  return /^0x[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : value;
}

export type ConditionLink = {
  condition_id: string;
  match_id: string;
  /** Exact market question as recorded from Gamma at verification, if saved. */
  market_name?: string | null;
  outcome_0_condition?: string | null;
  outcome_1_condition?: string | null;
};
export type VerifiedConditionLink = ConditionLink & {
  marketId: string;
  eventId: string;
  marketUrl: string;
  marketStartAt: string;
  outcomes: readonly [string, string];
  outcomeIndices?: readonly [number, number];
  match: { id: string; team1_name: string; team2_name: string };
};

/** Values with conflicting claims are never displayed as a linked fixture. */
export function uniqueConditionLinks(links: readonly ConditionLink[]) {
  const owners = new Map<string, string | null>();
  for (const link of links) {
    const key = conditionKey(link.condition_id);
    const previous = owners.get(key);
    owners.set(key, previous === undefined || previous === link.match_id ? link.match_id : null);
  }
  return owners;
}

/** Only names from the persisted, uniquely owned condition claim can label a
 * wallet's market. If two saved records disagree, refuse to display a label.
 * This is not inferred from match title or trade outcome text.
 */
export function verifiedConditionMarketLabels(
  saved: readonly ConditionLink[],
  owners: ReadonlyMap<string, string | null>,
): Map<string, { name: string; outcomes: readonly [string, string] | null }> {
  const names = new Map<string, { name: string; outcomes: readonly [string, string] | null } | null>();
  for (const link of saved) {
    const condition = conditionKey(link.condition_id);
    if (!/^0x[0-9a-f]{64}$/.test(condition) ||
        owners.get(condition) !== link.match_id ||
        typeof link.market_name !== "string" || link.market_name.length > 240 ||
        !link.market_name.trim()) continue;
    const outcomes: readonly [string, string] | null =
      typeof link.outcome_0_condition === "string" && link.outcome_0_condition.trim() &&
      typeof link.outcome_1_condition === "string" && link.outcome_1_condition.trim() &&
      link.outcome_0_condition.length <= 140 && link.outcome_1_condition.length <= 140 &&
      link.outcome_0_condition.trim() !== link.outcome_1_condition.trim()
        ? [link.outcome_0_condition, link.outcome_1_condition] : null;
    const value = { name: link.market_name.trim(), outcomes };
    const previous = names.get(condition);
    if (previous === null) continue;
    if (previous && (previous.name !== value.name ||
        JSON.stringify(previous.outcomes) !== JSON.stringify(value.outcomes))) {
      names.set(condition, null);
      continue;
    }
    names.set(condition, value);
  }
  return new Map([...names].filter(
    (entry): entry is [string, {name: string; outcomes: readonly [string, string] | null}] => entry[1] != null,
  ));
}

export function verifyTerminalMarketLinks(
  events: GammaEvent[],
  fixtures: LocalFixture[],
  saved: ConditionLink[],
  now: number,
  aliases?: LabelAliases,
) {
  const report = linkFixturesToMarkets(events, fixtures, now, aliases);
  const markets = events.flatMap((event) =>
    (event.markets ?? []).map((market) => ({
      event,
      market,
      condition: (market as { conditionId?: unknown }).conditionId,
    })),
  );
  const savedOwners = uniqueConditionLinks(saved);
  const projected: VerifiedConditionLink[] = [];
  for (const link of report.links) {
    // A Gamma market ID identifies the object, never the on-chain condition.
    const matches = markets.filter((row) => row.market.id === link.marketId);
    if (matches.length !== 1) continue;
    const row = matches[0]!;
    if (
      row.event.id !== link.eventId ||
      row.market.active === false ||
      !isSeriesWinnerMarket(row.market) ||
      typeof row.condition !== "string" ||
      !/^0x[0-9a-f]{64}$/i.test(row.condition)
    )
      continue;
    const condition = conditionKey(row.condition);
    if (
      markets.filter(
        (item) => typeof item.condition === "string" && conditionKey(item.condition) === condition,
      ).length !== 1
    )
      continue;
    // Use a narrower time match for associating wallet trades. Leave delayed or
    // changed starts for explicit review, even when the odds linker accepts them.
    const fixture = fixtures.find((item) => item.id === link.fixtureId);
    const offset = Math.abs(
      Date.parse(fixture?.scheduledAt ?? "") - Date.parse(link.gameStartTime),
    );
    if (!fixture || !Number.isFinite(offset) || offset > 15 * 60_000) continue;
    if (savedOwners.has(condition) && savedOwners.get(condition) !== link.fixtureId) continue;
    const labels = parsePair(row.market.outcomes);
    const first = labels?.indexOf(link.outcome1) ?? -1;
    const second = labels?.indexOf(link.outcome2) ?? -1;
    if (first < 0 || second < 0 || first === second) continue;
    projected.push({
      match_id: link.fixtureId,
      condition_id: condition,
      marketId: link.marketId,
      eventId: link.eventId,
      marketUrl: `https://polymarket.com/event/${link.slug}`,
      marketStartAt: link.gameStartTime,
      outcomes: [link.outcome1, link.outcome2],
      outcomeIndices: [first, second],
      match: { id: fixture.id, team1_name: fixture.team1Name, team2_name: fixture.team2Name },
    });
  }
  return {
    links: projected,
    checkedFixtures: fixtures.length,
    ambiguous: report.ambiguousFixtureIds.length,
    refused: report.links.length - projected.length,
  };
}
