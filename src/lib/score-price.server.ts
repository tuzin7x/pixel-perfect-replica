/**
 * "Placar × preço" recorder (owner 2026-11-24, in test; migration 0199). For each live match: the official Polymarket
 * score of the series event (public Gamma event read, oriented to the fixture's teams like the live card) and the live
 * series price (public CLOB book), turned into the score-only chance (engine/live-win-prob.ts) and stored append-only
 * so the divergence can be validated against results. Evaluation only (R52): never a pick, result or settlement input.
 */
import type { IntegrityInput } from "./engine/match-integrity";

type Db = any;
export const SCORE_PRICE_VERSION = "score-price-v1";
const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";

async function getJson(url: string): Promise<any | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function bestAsk(tokenId: string): Promise<number | null> {
  const b = await getJson(`${CLOB}/book?token_id=${tokenId}`);
  const asks = (b?.asks ?? []).map((l: any) => Number(l.price)).filter((p: number) => p > 0 && p < 1);
  return asks.length ? Math.min(...asks) : null;
}
const list = (v: unknown): string[] => { if (Array.isArray(v)) return v.map(String); try { const p = JSON.parse(String(v)); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } };

/** One live match -> one row (null when the source has no usable score or the teams cannot be oriented). */
export async function readScorePrice(input: IntegrityInput, preA: number | null, now: number) {
  const series = input.markets.find((m) => m.kind === "series");
  if (!series) return null;
  const mk = (await getJson(`${GAMMA}/markets?condition_ids=${series.conditionId}`))?.[0];
  const tokens = list(mk?.clobTokenIds), names = list(mk?.outcomes);
  const slug = String(mk?.events?.[0]?.slug ?? "");
  if (tokens.length !== 2 || !/^[\w-]{3,200}$/.test(slug)) return null;
  const iA = series.outcomeSide[0] === "A" ? 0 : series.outcomeSide[1] === "A" ? 1 : -1;
  if (iA < 0) return null;
  const ev = (await getJson(`${GAMMA}/events?slug=${encodeURIComponent(slug)}`))?.[0];
  const { eventTeams, parseCs2Score, parseCs2Period } = await import("./polymarket/sports-live");
  const teams = eventTeams(ev?.teams, { team1Label: names[iA] ?? input.teamA, team2Label: names[1 - iA] ?? input.teamB });
  const s = parseCs2Score(ev?.score);
  if (!teams || !s || ev?.ended === true) return null;
  const same = teams.orientation === "same";
  const maps = same ? { t1: s.maps.a, t2: s.maps.b } : { t1: s.maps.b, t2: s.maps.a };
  const rounds = s.rounds ? (same ? { t1: s.rounds.a, t2: s.rounds.b } : { t1: s.rounds.b, t2: s.rounds.a }) : null;
  const { scoreWinProb, marketChance, divergence } = await import("./engine/live-win-prob");
  const [askA, askB] = await Promise.all([bestAsk(tokens[iA]!), bestAsk(tokens[1 - iA]!)]);
  const scoreA = scoreWinProb({ maps, rounds, bestOf: s.bestOf }, preA);
  const marketA = marketChance(askA, askB);
  const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
  return {
    match_id: input.matchId, model_version: SCORE_PRICE_VERSION, as_of: new Date(now).toISOString(), best_of: s.bestOf,
    maps_a: maps.t1, maps_b: maps.t2, rounds_a: rounds?.t1 ?? null, rounds_b: rounds?.t2 ?? null, current_map: parseCs2Period(ev?.period, s.bestOf),
    pre_a: preA != null && preA > 0 && preA < 1 ? r4(preA) : null, score_a: r4(scoreA), market_a: marketA === null ? null : r4(marketA),
    divergence_pts: divergence(scoreA, marketA)?.points ?? null, raw_score: String(ev.score).slice(0, 40),
    source_url: `https://polymarket.com/event/${slug}`, fetched_at: new Date(now).toISOString(),
  };
}

/** Live matches of this research run; a failed read skips that match (never invents a score). */
export async function recordScorePrice(db: Db, items: { input: IntegrityInput; preA: number | null }[], now = Date.now()): Promise<number> {
  let n = 0;
  for (const it of items.slice(0, 20)) {
    const row = await readScorePrice(it.input, it.preA, now).catch(() => null);
    if (!row) continue;
    const { error } = await db.from("score_price_snapshots").insert(row);
    if (!error) n++;
  }
  return n;
}
