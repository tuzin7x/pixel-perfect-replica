import { fetchTerminalMarketIdentities } from "./terminal-market-identity.server";

/** On-demand public CLOB pricing timeline, aligned with the precise executed
 * outcome token from the market's Gamma identity. A price movement is not
 * evidence that the particular wallet caused it.
 */
type TimelineInput = {
  conditionId: string;
  tokenId: string;
  at: string;
};
export type TerminalMarketPricePoint = { t: number; p: number };
export type TerminalMarketTimeline = {
  conditionId: string;
  tokenId: string;
  outcome: string;
  eventTitle: string | null;
  eventSlug: string | null;
  at: string;
  fetchedAt: string;
  history: TerminalMarketPricePoint[];
  status: "ok" | "no_history" | "token_unverified";
  coverage: "clob_historical_samples";
};
const CONDITION = /^0x[0-9a-f]{64}$/i;
const TOKEN = /^(?:[0-9]{1,100}|0x[0-9a-f]{64})$/i;
const WINDOW_MS = 6 * 60 * 60_000;
const MAX_POINTS = 600;

export function validateTerminalMarketTimelineRequest(raw: TimelineInput) {
  if (!raw || typeof raw !== "object" || !CONDITION.test(raw.conditionId) ||
      !TOKEN.test(raw.tokenId) || typeof raw.at !== "string") {
    throw new Error("Identidade do mercado ou horário inválido.");
  }
  const epoch = Date.parse(raw.at);
  const now = Date.now();
  if (!Number.isFinite(epoch) || epoch > now + 60_000 ||
      epoch < now - 365 * 24 * 60 * 60_000) {
    throw new Error("Operação fora da janela histórica verificável.");
  }
  return {
    conditionId: raw.conditionId.toLowerCase(),
    tokenId: raw.tokenId.toLowerCase(),
    at: new Date(epoch).toISOString(),
  };
}

export function parseTerminalClobHistory(raw: unknown, fromMs: number, untilMs: number) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("clob_invalid_history");
  const rows = (raw as { history?: unknown }).history;
  if (!Array.isArray(rows) || rows.length > 2000) throw new Error("clob_invalid_history");
  const unique = new Map<number, number>();
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const { t, p } = item as { t?: unknown; p?: unknown };
    const seconds = typeof t === "number" ? t : NaN;
    const price = typeof p === "number" || typeof p === "string" ? Number(p) : NaN;
    if (!Number.isFinite(seconds) || !Number.isFinite(price)) continue;
    const ms = seconds * 1000;
    if (ms < fromMs || ms > untilMs || price < 0 || price > 1) continue;
    unique.set(ms, price);
  }
  return [...unique].sort(([a], [b]) => a - b).slice(-MAX_POINTS)
    .map(([t,p]) => ({ t, p }));
}

export async function readTerminalMarketTimeline(input: TimelineInput): Promise<TerminalMarketTimeline> {
  const data = validateTerminalMarketTimelineRequest(input);
  const [identity] = await fetchTerminalMarketIdentities([data.conditionId]);
  if (!identity || identity.clobTokenIds.length !== identity.outcomes.length) {
    return {
      ...data, outcome: "Não verificado", eventTitle: identity?.eventTitle ?? null,
      eventSlug: identity?.eventSlug ?? null, fetchedAt: new Date().toISOString(),
      history: [], status: "token_unverified", coverage: "clob_historical_samples",
    };
  }
  const index = identity.clobTokenIds.findIndex(x => x.toLowerCase() === data.tokenId);
  if (index < 0) {
    return {
      ...data, outcome: "Não verificado", eventTitle: identity.eventTitle,
      eventSlug: identity.eventSlug, fetchedAt: new Date().toISOString(),
      history: [], status: "token_unverified", coverage: "clob_historical_samples",
    };
  }
  const operationMs = Date.parse(data.at);
  const fromMs = operationMs - WINDOW_MS;
  const untilMs = Math.min(Date.now(), operationMs + WINDOW_MS);
  if (untilMs <= fromMs) {
    return {
      ...data, outcome: identity.outcomes[index]!, eventTitle: identity.eventTitle,
      eventSlug: identity.eventSlug, fetchedAt: new Date().toISOString(),
      history: [], status: "no_history", coverage: "clob_historical_samples",
    };
  }
  const url = new URL("https://clob.polymarket.com/prices-history");
  url.searchParams.set("market", data.tokenId);
  url.searchParams.set("startTs", String(Math.floor(fromMs / 1000)));
  url.searchParams.set("endTs", String(Math.floor(untilMs / 1000)));
  url.searchParams.set("fidelity", "5");
  const res = await fetch(url, { signal: AbortSignal.timeout(7_000),
    headers: { accept: "application/json" } });
  if (!res.ok) throw new Error("clob_history_unavailable");
  const history = parseTerminalClobHistory(await res.json(), fromMs, untilMs);
  return {
    ...data, outcome: identity.outcomes[index]!, eventTitle: identity.eventTitle,
    eventSlug: identity.eventSlug, fetchedAt: new Date().toISOString(),
    history, status: history.length ? "ok" : "no_history",
    coverage: "clob_historical_samples",
  };
}
