/**
 * "Bot vs mercado" scoreboard of official picks (pure). For every settled pick
 * that had a sane pre-kickoff Polymarket book, compare the bot's frozen
 * probability of the picked side with the market's fair probability of the
 * same side: hit rate vs the hits the market expected, and log loss of both.
 * A hit rate above 50% is not an edge; beating the market's expectation and
 * its log loss is. Display/evaluation only: never feeds a model or a pick.
 */
import { wilson } from "./calibration";
import { pairedBootstrap, type PairedInterval } from "./paired-bootstrap";

/** `day` (UTC kickoff day) makes the bootstrap resample whole days (same-day fixtures share information). */
export type ScoreRow = { botP: number; marketP: number; won: boolean; day?: string };
/** Below this many paired picks the interval is shown but nothing is concluded. */
export const SCOREBOARD_MIN_N = 30;
export type ScoreVerdict = "bot_melhor" | "mercado_melhor" | "inconclusivo" | "amostra_insuficiente";
export type MarketScoreboard = {
  n: number;
  hits: number;
  hitRate: number | null;
  hitRateCi: { lo: number; hi: number } | null;
  marketExpectedHits: number;       // sum of market probabilities of the picked side
  marketExpectedRate: number | null;
  botLogLoss: number | null;
  marketLogLoss: number | null;
  /** Mean log loss bot − market on the same picks (negative = bot better), paired
   * bootstrap IC95 with a fixed seed. Replaces the point-estimate `botBeatsMarket`
   * (quant review 2026-11-09): a lower point estimate is not evidence. */
  deltaLogLoss: PairedInterval | null;
  verdict: ScoreVerdict;
};

const clamp = (p: number) => Math.min(0.99, Math.max(0.01, p));
const ll = (p: number, won: boolean) => -Math.log(won ? clamp(p) : 1 - clamp(p));
const valid = (x: number) => Number.isFinite(x) && x > 0 && x < 1;

export function marketScoreboard(rows: readonly ScoreRow[]): MarketScoreboard {
  const ok = rows.filter((r) => valid(r.botP) && valid(r.marketP));
  const n = ok.length;
  const hits = ok.filter((r) => r.won).length;
  const exp = ok.reduce((s, r) => s + r.marketP, 0);
  const bot = n ? ok.reduce((s, r) => s + ll(r.botP, r.won), 0) / n : null;
  const mkt = n ? ok.reduce((s, r) => s + ll(r.marketP, r.won), 0) / n : null;
  const days = ok.every((r) => typeof r.day === "string") ? ok.map((r) => r.day!) : undefined;
  const delta = pairedBootstrap(ok.map((r) => ll(r.botP, r.won) - ll(r.marketP, r.won)), { clusters: days });
  const verdict: ScoreVerdict = !delta || n < SCOREBOARD_MIN_N ? "amostra_insuficiente" :
    delta.upper < 0 ? "bot_melhor" : delta.lower > 0 ? "mercado_melhor" : "inconclusivo";
  return {
    n, hits,
    hitRate: n ? hits / n : null,
    hitRateCi: wilson(hits, n),
    marketExpectedHits: exp,
    marketExpectedRate: n ? exp / n : null,
    botLogLoss: bot, marketLogLoss: mkt,
    deltaLogLoss: delta, verdict,
  };
}

export type KickoffSnapshot = { match_id: string; observed_at: string; scheduled_at?: string | null; tradeable?: boolean | null };
/** Closing quote per fixture: the LAST tradeable snapshot observed before the
 * kickoff it was taken for (and before `kickoffOf(match)` when given). */
export function closingSnapshots<T extends KickoffSnapshot>(snaps: readonly T[], kickoffOf?: (matchId: string) => string | null | undefined): Map<string, T> {
  const out = new Map<string, T>();
  for (const s of snaps) {
    if (s.tradeable === false) continue;
    const at = Date.parse(s.observed_at);
    if (!Number.isFinite(at)) continue;
    if (s.scheduled_at && !(at < Date.parse(s.scheduled_at))) continue;
    const k = kickoffOf?.(s.match_id);
    if (k && !(at < Date.parse(k))) continue;
    const cur = out.get(s.match_id);
    if (!cur || s.observed_at > cur.observed_at) out.set(s.match_id, s);
  }
  return out;
}

/** Market fair probability of `pickedTeamId` from a two-sided book (midpoints, spread <= 0.10). */
export function marketFairForPick(s: { team1_id: string; team2_id: string; team1_ask: unknown; team1_bid: unknown;
  team2_ask: unknown; team2_bid: unknown }, pickedTeamId: string): number | null {
  const n = (x: unknown) => (x === null || x === undefined ? NaN : Number(x));
  const a1 = n(s.team1_ask), b1 = n(s.team1_bid), a2 = n(s.team2_ask), b2 = n(s.team2_bid);
  if (![a1, b1, a2, b2].every(valid) || a1 - b1 > 0.10 + 1e-9 || a2 - b2 > 0.10 + 1e-9 || b1 > a1 || b2 > a2) return null;
  const m1 = (a1 + b1) / 2, m2 = (a2 + b2) / 2;
  const p1 = m1 / (m1 + m2);
  if (pickedTeamId === s.team1_id) return p1;
  if (pickedTeamId === s.team2_id) return 1 - p1;
  return null;
}
