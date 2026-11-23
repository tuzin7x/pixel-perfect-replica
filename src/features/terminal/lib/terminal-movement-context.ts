import { conditionKey } from "@/lib/terminal-market-links";
import type { LargeMovementContext, LargeWalletTrade } from "@/features/terminal/lib/terminal-large-movements";

type MarketEvidence = {
  conditionId: string;
  outcomes?: readonly [string, string];
  outcomeIndices?: readonly [number, number];
  teamIds?: readonly [string, string];
  history: readonly {
    at: string;
    knownAt?: string;
    tradeable: boolean;
    midpoint1: number | null;
    midpoint2: number | null;
  }[];
};
type SportsEvidence = {
  status?: string;
  scheduled_at?: string | null;
  source_id?: string | null;
  team1_id?: string | null;
  team2_id?: string | null;
  live_updated_at?: string | null;
  team1_score?: number | null;
  team2_score?: number | null;
};

const key = (label: string | null | undefined) => label?.trim().normalize("NFKC").toLowerCase();

/** Use the outcome labels from the verified market to transfer fixture orientation to the trade indices. */
export function movementContext(
  market: MarketEvidence | null,
  trades: readonly LargeWalletTrade[],
  match: SportsEvidence,
): LargeMovementContext[] {
  if (
    !market?.outcomes ||
    !market.teamIds ||
    market.teamIds[0] !== match.team1_id ||
    market.teamIds[1] !== match.team2_id
  )
    return [];
  const conditionId = conditionKey(market.conditionId);
  const labels = [key(market.outcomes[0]), key(market.outcomes[1])] as const;
  if (!labels[0] || !labels[1] || labels[0] === labels[1]) return [];
  const indices = [new Set<number>(), new Set<number>()];
  for (const trade of trades) {
    if (
      conditionKey(trade.condition_id) !== conditionId ||
      (trade.outcome_index !== 0 && trade.outcome_index !== 1)
    )
      continue;
    const side = labels.indexOf(key(trade.outcome));
    if (side >= 0) indices[side]?.add(trade.outcome_index);
  }
  const first =
    market.outcomeIndices?.[0] ?? (indices[0]?.size === 1 ? [...indices[0]][0] : undefined);
  const second =
    market.outcomeIndices?.[1] ?? (indices[1]?.size === 1 ? [...indices[1]][0] : undefined);
  if (
    (first !== 0 && first !== 1) ||
    (second !== 0 && second !== 1) ||
    first === second ||
    [...indices[0]!].some((index) => index !== first) ||
    [...indices[1]!].some((index) => index !== second)
  )
    return [];

  const context: LargeMovementContext[] = [];
  for (const tick of market.history) {
    if (!tick.tradeable || !tick.knownAt) continue;
    const base = {
      conditionId,
      at: tick.at,
      knownAt: tick.knownAt,
      kind: "price" as const,
      source: "Polymarket",
    };
    if (tick.midpoint1 != null)
      context.push({ ...base, outcomeIndex: first, midpoint: tick.midpoint1 });
    if (tick.midpoint2 != null)
      context.push({ ...base, outcomeIndex: second, midpoint: tick.midpoint2 });
  }
  const { team1_score: a, team2_score: b, live_updated_at: at } = match;
  if (
    match.status === "live" &&
    match.source_id === "pandascore" &&
    at &&
    match.scheduled_at &&
    Date.parse(at) >= Date.parse(match.scheduled_at) &&
    typeof a === "number" &&
    typeof b === "number" &&
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    a >= 0 &&
    b >= 0
  ) {
    const base = {
      conditionId,
      at,
      knownAt: at,
      kind: "sports" as const,
      changed: false,
      source: "PandaScore",
    };
    context.push({
      ...base,
      outcomeIndex: first,
      state: a < b ? "trailing" : a > b ? "leading" : "tied",
    });
    context.push({
      ...base,
      outcomeIndex: second,
      state: b < a ? "trailing" : b > a ? "leading" : "tied",
    });
  }
  return context;
}
