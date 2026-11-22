/** Gamma market labels for the Terminal Pro. These are metadata snapshots,
 * never proof of a CS2 fixture link, executed trade or historic odds.
 * Fetches on the server; never sends auth or service-role secrets to Gamma.
 */
export type TerminalMarketIdentity = {
  conditionId: string;
  question: string | null;
  eventTitle: string | null;
  eventSlug: string | null;
  marketType: string | null;
  outcomes: string[];
  clobTokenIds: string[];
  snapshotPrices: Array<number | null>;
  closed: boolean | null;
  fetchedAt: string;
  source: "gamma";
};
const validCondition = (value: string) => /^0x[0-9a-f]{64}$/.test(value);
const safeSlug = (value: unknown): string | null =>
  typeof value === "string" && /^[a-z0-9](?:[a-z0-9-]{0,198}[a-z0-9])?$/.test(value)
    ? value : null;
const safeText = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 300
    ? value.trim() : null;

function stringArray(value: unknown): string[] {
  let input: unknown = value;
  if (typeof input === "string") {
    try { input = JSON.parse(input); } catch { return []; }
  }
  return Array.isArray(input) && input.length <= 12 &&
    input.every((item) => typeof item === "string" && item.length <= 150)
    ? input : [];
}

function priceArray(value: unknown, length: number): Array<number | null> {
  let input: unknown = value;
  if (typeof input === "string") {
    try { input = JSON.parse(input); } catch { return []; }
  }
  return Array.isArray(input) && input.length === length
    ? input.map((value) => {
        const number = typeof value === "string" || typeof value === "number"
          ? Number(value) : NaN;
        return Number.isFinite(number) && number >= 0 && number <= 1
          ? number : null;
      })
    : [];
}

type GammaRow = Record<string, unknown>;
export function parseTerminalGammaMarket(row: unknown, requested: Set<string>, fetchedAt: string):
  TerminalMarketIdentity | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const item = row as GammaRow;
  const conditionId = typeof item.conditionId === "string" ? item.conditionId.toLowerCase() : "";
  if (!validCondition(conditionId) || !requested.has(conditionId)) return null;
  const outcomes = stringArray(item.outcomes);
  const tokens = stringArray(item.clobTokenIds);
  const clobTokenIds = tokens.length === outcomes.length &&
    tokens.every((token) => /^(?:[0-9]{1,100}|0x[0-9a-f]{64})$/i.test(token))
    ? tokens : [];
  const prices = priceArray(item.outcomePrices, outcomes.length);
  const event = Array.isArray(item.events) && item.events.length === 1
    && item.events[0] && typeof item.events[0] === "object"
    ? item.events[0] as Record<string, unknown> : null;
  const eventSlug = safeSlug(event?.slug);
  return {
    conditionId,
    question: safeText(item.question),
    eventTitle: safeText(event?.title),
    eventSlug,
    marketType: safeText(item.sportsMarketType) ?? safeText(item.marketType),
    outcomes,
    clobTokenIds,
    snapshotPrices: prices,
    closed: typeof item.closed === "boolean" ? item.closed : null,
    fetchedAt,
    source: "gamma",
  };
}

export function validateTerminalMarketIdentityRequest(input: { conditionIds: string[] }) {
  if (!input || !Array.isArray(input.conditionIds) || input.conditionIds.length > 20 ||
    input.conditionIds.some((id) => typeof id !== "string" || !/^0x[0-9a-f]{64}$/i.test(id))) {
    throw new Error("Entre 0 e 20 condition IDs válidos.");
  }
  return { conditionIds: [...new Set(input.conditionIds.map((id) => id.toLowerCase()))] };
}

const memoryCache = new Map<string, { record: TerminalMarketIdentity; expires: number }>();
const CACHE_MS = 60_000;
export async function fetchTerminalMarketIdentities(ids: readonly string[], now = Date.now()):
  Promise<TerminalMarketIdentity[]> {
  const requested = [...new Set(ids.filter(validCondition))].slice(0, 20);
  if (!requested.length) return [];
  const missing = requested.filter((id) => (memoryCache.get(id)?.expires ?? 0) <= now);
  if (missing.length) {
    const url = new URL("https://gamma-api.polymarket.com/markets");
    url.searchParams.set("closed", "any");
    url.searchParams.set("limit", String(missing.length));
    for (const id of missing) url.searchParams.append("condition_ids", id);
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5_000),
      headers: { accept: "application/json" },
    });
    if (!res.ok) throw new Error("gamma_market_metadata_unavailable");
    const json: unknown = await res.json();
    if (!Array.isArray(json) || json.length > 100) throw new Error("gamma_market_metadata_invalid");
    const clock = new Date(now).toISOString();
    const wanted = new Set(missing);
    for (const item of json) {
      const record = parseTerminalGammaMarket(item, wanted, clock);
      if (record) memoryCache.set(record.conditionId, { record, expires: now + CACHE_MS });
    }
    // Do not cache missing labels forever; the source may index them later.
    while (memoryCache.size > 250) memoryCache.delete(memoryCache.keys().next().value!);
  }
  return requested.flatMap((id) => {
    const cached = memoryCache.get(id);
    return cached && cached.expires > now ? [cached.record] : [];
  });
}
