import { normalizedTeam } from "@/lib/polymarket/market-data";

/** Proof is built from the exact on-chain condition, a single Gamma CS2
 * event, verified fixture teams, format, and a <=15-minute kickoff offset.
 * Merely sharing a team name or an event title is NOT sufficient.
 */
export type ObservedMarketFixture = {
  id: string;
  status: string;
  scheduledAt: string;
  format: string;
  team1Name: string;
  team2Name: string;
};

export type VerifiedObservedMarketLink = {
  condition_id: string;
  match_id: string;
  outcome_0_condition: string;
  outcome_1_condition: string;
  market_name: string;
  marketId: string;
  marketKind: "series" | "map" | "handicap" | "total";
  eventSlug: string;
  gameStartAt: string;
};

export type ObservedMarketLinkReport = {
  links: VerifiedObservedMarketLink[];
  unmatchedConditions: string[];
  ambiguousConditions: string[];
  unsupportedConditions: string[];
};

const CONDITION = /^0x[0-9a-f]{64}$/;
const MARKET_ID = /^[1-9][0-9]{0,17}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TITLE = /^Counter-Strike:\s*(.+?)\s+vs\s+(.+?)\s+\(BO([135])\)\s+-\s+(.+)$/i;
const TIME_MARGIN = 15 * 60_000;

function validPair(input: unknown): [string, string] | null {
  let value: unknown = input;
  if (typeof input === "string") {
    try { value = JSON.parse(input); } catch { return null; }
  }
  if (!Array.isArray(value) || value.length !== 2 ||
      !value.every(v => typeof v === "string" && v.trim().length > 0 && v.length <= 140) ||
      value[0].trim().toLowerCase() === value[1].trim().toLowerCase()) return null;
  return [value[0].trim(), value[1].trim()];
}

function marketKind(group: unknown, type: unknown): VerifiedObservedMarketLink["marketKind"] | null {
  if (group === "Match Winner" && type === "moneyline") return "series";
  if (typeof group !== "string") return null;
  if (/^Map [1-5] Winner$/.test(group) && type === "child_moneyline") return "map";
  if (/^Map Handicap: .{5,140}$/.test(group) && type === "map_handicap") return "handicap";
  if (/^O\/U [0-9]+(?:\.[05])? Games$/.test(group) && type === "totals") return "total";
  return null;
}

function gammaParts(raw: unknown): {
  condition: string; marketId: string; eventSlug: string; eventTitle: string;
  outcomes: [string,string]; kind: VerifiedObservedMarketLink["marketKind"];
  question: string; time: number; names: [string,string]; format: string;
} | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const condition = typeof item.conditionId === "string" ? item.conditionId.toLowerCase() : "";
  const marketId = typeof item.id === "number" && Number.isSafeInteger(item.id)
    ? String(item.id) : item.id;
  if (!CONDITION.test(condition) || typeof marketId !== "string" || !MARKET_ID.test(marketId)) return null;
  const event = Array.isArray(item.events) && item.events.length === 1 ? item.events[0] : null;
  if (!event || typeof event !== "object" || Array.isArray(event)) return null;
  const e = event as Record<string, unknown>;
  const title = typeof e.title === "string" ? e.title : "";
  const slug = typeof e.slug === "string" ? e.slug : "";
  const named = TITLE.exec(title);
  if (!named || !/^cs2-[a-z0-9-]{1,195}$/.test(slug)) return null;
  const names: [string,string] = [named[1]!.trim(), named[2]!.trim()];
  if (names.some(name => name.length > 140 || !normalizedTeam(name)) ||
      normalizedTeam(names[0]) === normalizedTeam(names[1])) return null;
  const kind = marketKind(item.groupItemTitle, item.sportsMarketType);
  const outcomes = validPair(item.outcomes);
  if (!kind || !outcomes) return null;
  const mapped = outcomes.map(normalizedTeam);
  const teams = names.map(normalizedTeam);
  if (kind === "total") {
    if (!((mapped[0] === "over" && mapped[1] === "under") ||
          (mapped[1] === "over" && mapped[0] === "under"))) return null;
  } else if (!((mapped[0] === teams[0] && mapped[1] === teams[1]) ||
               (mapped[0] === teams[1] && mapped[1] === teams[0]))) return null;
  const question = typeof item.question === "string" ? item.question.trim() : "";
  if (!question || question.length > 240) return null;
  const time = typeof item.gameStartTime === "string" ? Date.parse(item.gameStartTime) : NaN;
  if (!Number.isFinite(time)) return null;
  return {
    condition, marketId, eventSlug: slug, eventTitle: title,
    outcomes, kind, question, time, names, format: "BO" + named[3]!,
  };
}

/** A fixture must be unique in the entire supplied relevant time span,
 * including finished games. We don't guess a match for unlisted teams.
 */
export function verifyObservedMarketLinks(
  rawMarkets: readonly unknown[], fixtures: readonly ObservedMarketFixture[],
  requestedConditions: readonly string[],
): ObservedMarketLinkReport {
  if (rawMarkets.length > 200 || fixtures.length > 2500 || requestedConditions.length > 200)
    throw new RangeError("wallet_market_link_scope_exceeded");
  const requested = new Set(requestedConditions.map(x => x.toLowerCase()).filter(x => CONDITION.test(x)));
  const rows = rawMarkets.map(gammaParts).filter((x): x is NonNullable<typeof x> => !!x &&
    requested.has(x.condition));
  // Count *all* raw claims for a requested on-chain condition, including
  // malformed objects. Otherwise one valid Gamma record plus a conflicting
  // invalid record could be incorrectly presented as unambiguous proof.
  const rawClaims = new Map<string, number>();
  for (const raw of rawMarkets) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const id = (raw as Record<string, unknown>).conditionId;
    const condition = typeof id === "string" ? id.toLowerCase() : "";
    if (requested.has(condition)) rawClaims.set(condition, (rawClaims.get(condition) ?? 0) + 1);
  }
  const counts = new Map<string, number>();
  const marketCounts = new Map<string, number>();
  for (const m of rows) {
    counts.set(m.condition, (counts.get(m.condition) ?? 0) + 1);
    marketCounts.set(m.marketId, (marketCounts.get(m.marketId) ?? 0) + 1);
  }
  const links: VerifiedObservedMarketLink[] = [];
  const ambiguousConditions: string[] = [];
  const unmatchedConditions: string[] = [];
  const unsupportedConditions: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.condition)) continue;
    seen.add(row.condition);
    if ((rawClaims.get(row.condition) ?? 0) !== 1 ||
        (counts.get(row.condition) ?? 0) !== 1 || (marketCounts.get(row.marketId) ?? 0) !== 1) {
      ambiguousConditions.push(row.condition);
      continue;
    }
    const candidates = fixtures.filter(f => UUID.test(f.id) &&
      !["cancelled", "postponed"].includes(f.status) &&
      f.format === row.format &&
      Number.isFinite(Date.parse(f.scheduledAt)) &&
      Math.abs(Date.parse(f.scheduledAt) - row.time) <= TIME_MARGIN &&
      ((normalizedTeam(f.team1Name) === normalizedTeam(row.names[0]) &&
        normalizedTeam(f.team2Name) === normalizedTeam(row.names[1])) ||
       (normalizedTeam(f.team1Name) === normalizedTeam(row.names[1]) &&
        normalizedTeam(f.team2Name) === normalizedTeam(row.names[0]))));
    if (candidates.length > 1) {
      ambiguousConditions.push(row.condition);
      continue;
    }
    if (!candidates.length) {
      unmatchedConditions.push(row.condition);
      continue;
    }
    links.push({
      condition_id: row.condition, match_id: candidates[0]!.id,
      outcome_0_condition: row.outcomes[0],
      outcome_1_condition: row.outcomes[1],
      market_name: row.question,
      marketId: row.marketId, marketKind: row.kind,
      eventSlug: row.eventSlug, gameStartAt: new Date(row.time).toISOString(),
    });
  }
  for (const condition of requested)
    if (!seen.has(condition)) unsupportedConditions.push(condition);
  return { links, unmatchedConditions, ambiguousConditions, unsupportedConditions };
}
