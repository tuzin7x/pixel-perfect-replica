/**
 * Series ended on Polymarket (owner 2026-11-23: "quando a partida acabar tem que aparecer acabou"): PandaScore can
 * keep a finished series "live" for many minutes, while the Polymarket event already says `ended: true`.
 * Display only (R52): it hides the series from the live lists and labels it ended; never a result, a settlement,
 * a winner_team_id or a statistic (those stay with the official source and the DB trigger).
 */
export interface SeriesEnded { ended: true; leader: string | null; leaderPrice: number | null; stale?: true; /** first time the 7x saw it ended (ms) */ at?: number }

/** Pure: the series is over when the source says so OR one side already has the maps it needs ("0-2|Bo3"). */
export function seriesOverByScore(score: unknown, endedFlag: unknown): boolean {
  if (endedFlag === true) return true;
  if (typeof score !== "string") return false;
  const m = /\|(\d)-(\d)\|Bo([135])$/i.exec(score.trim());
  if (!m) return false;
  const need = (Number(m[3]) + 1) / 2;
  return Number(m[1]) >= need || Number(m[2]) >= need;
}

/** A fixture PandaScore keeps "live" 12 h after kickoff (a BO5 lasts ~8 h) is stuck: no source updates it anymore. */
export const STALE_LIVE_MS = 12 * 3_600_000;
export function isStaleLive(status: string | null | undefined, kickoffMs: number, now = Date.now()): boolean {
  return status === "live" && Number.isFinite(kickoffMs) && now - kickoffMs > STALE_LIVE_MS;
}

const pair = (v: unknown): [string, string] | null => {
  try { const a = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(a) && a.length === 2 ? [String(a[0]), String(a[1])] : null; } catch { return null; }
};

/** Pure: one Gamma market (series winner) -> ended state, with the side the market prices at 98%+ (if any). */
export function seriesEndedFromGamma(market: unknown): SeriesEnded | null {
  if (!market || typeof market !== "object") return null;
  const m = market as Record<string, unknown>;
  const ev = Array.isArray(m.events) ? (m.events[0] as Record<string, unknown> | undefined) : undefined;
  if (!seriesOverByScore(ev?.score, ev?.ended) && m.closed !== true) return null;
  const labels = pair(m.outcomes), prices = pair(m.outcomePrices)?.map(Number) as [number, number] | undefined;
  let leader: string | null = null, leaderPrice: number | null = null;
  if (labels && prices && prices.every(Number.isFinite)) {
    const i = prices[0] >= prices[1] ? 0 : 1;
    if (prices[i]! >= 0.98) { leader = labels[i]!; leaderPrice = prices[i]!; }
  }
  return { ended: true, leader, leaderPrice };
}
