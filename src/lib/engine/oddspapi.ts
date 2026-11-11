/**
 * OddsPapi free plan (pure rules; collector in `oddspapi-collector.server.ts`, tables in
 * migration 0172). Evaluation only: the price history of the match-winner market of reference
 * books for FINISHED fixtures (closing price, CLV of picks already recorded). Odds never feed a
 * pick model (R04); nothing here chooses a side, a gate or a stake.
 *
 * Shapes seen in the real answers (2026-11-10, docs/agents/diario-decisoes.md):
 *  - `/v4/fixtures?sportId=17&from=&to=`: array with `fixtureId`, `participant1Name`,
 *    `participant2Name`, `startTime`, `trueStartTime`, `tournamentId`, `hasOdds`;
 *  - `/v4/historical-odds?fixtureId=&bookmakers=`: `bookmakers[book].markets["171"].outcomes`
 *    with outcome "171" = participant 1 and "172" = participant 2, each
 *    `players["0"] = [{ createdAt, price, active }]` (one entry per change).
 */

/** Free plan: 250 requests a month. The reserve covers manual probes and provider-side counting differences. */
export const ODDSPAPI_MONTHLY_QUOTA = 250;
export const ODDSPAPI_RESERVE = 30;
export const ODDSPAPI_DAILY_CAP = 8;
export const ODDSPAPI_SPORT_CS2 = 17;
/** Match winner (moneyline) and its two outcomes. */
export const ODDSPAPI_WINNER_MARKET = "171";
export const ODDSPAPI_OUTCOME_1 = "171";
export const ODDSPAPI_OUTCOME_2 = "172";
/** Sharp reference plus the books the owner actually uses that the provider lists (owner,
 * 2026-11-11: there is no Brazilian book any more; of Betpanda, Gamdom, Dicey and Thunderpick,
 * only Thunderpick and Gamdom are in OddsPapi's bookmaker list). Until 2026-11-11 the list was
 * pinnacle, bet365, blaze.bet.br; rows already stored keep their bookmaker. */
export const ODDSPAPI_BOOKMAKERS = ["pinnacle", "thunderpick.io", "gamdom"] as const;
export const ODDSPAPI_MAX_DRIFT_MS = 3 * 3600_000;
export const ODDSPAPI_MAX_POINTS_PER_BOOK = 300;
export const ODDSPAPI_MAX_TRIES = 2;

/** Requests the collector may still make today: what is left of the month above the reserve,
 * spread over the days until the month ends (UTC), never more than the daily cap. */
export function oddspapiBudgetToday(usedThisMonth: number, usedToday: number, now: number): number {
  const left = ODDSPAPI_MONTHLY_QUOTA - ODDSPAPI_RESERVE - usedThisMonth;
  if (!(left > 0)) return 0;
  const d = new Date(now);
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const daysLeft = daysInMonth - d.getUTCDate() + 1;
  const perDay = Math.min(ODDSPAPI_DAILY_CAP, Math.floor((left + usedToday) / daysLeft));
  return Math.max(0, Math.min(left, perDay - usedToday));
}

export type OddspapiFixture = {
  fixtureId: string; participant1Name: string; participant2Name: string;
  startTime: string; trueStartTime: string | null; tournamentId: number | null;
};
const iso = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);

/** Fixtures list -> the fields we use; rows without id, both names or a start are dropped. */
export function parseOddspapiFixtures(json: unknown): OddspapiFixture[] {
  if (!Array.isArray(json)) return [];
  const out: OddspapiFixture[] = [];
  for (const r of json as any[]) {
    const id = r?.fixtureId, n1 = r?.participant1Name, n2 = r?.participant2Name, start = iso(r?.startTime);
    if (typeof id !== "string" || !/^[A-Za-z0-9]{6,40}$/.test(id) || typeof n1 !== "string" || typeof n2 !== "string" || !n1.trim() || !n2.trim() || !start) continue;
    out.push({ fixtureId: id, participant1Name: n1.trim().slice(0, 120), participant2Name: n2.trim().slice(0, 120), startTime: start,
      trueStartTime: iso(r?.trueStartTime), tournamentId: Number.isInteger(r?.tournamentId) ? r.tournamentId : null });
  }
  return out;
}

export type OurFixture = { id: string; team1Name: string; team2Name: string; scheduledAt: string };
export type OddspapiLink = { matchId: string; fixture: OddspapiFixture; swapped: boolean };

/** Our fixture <-> the provider's: the SAME two teams (either order, by the given name key) and a
 * start within 3 h (the provider's planned or real start). Exactly one candidate on each side,
 * otherwise no link (ambiguity never links, R35). */
export function linkOddspapiFixtures(theirs: readonly OddspapiFixture[], ours: readonly OurFixture[],
  theirKey: (name: string) => string, ourKey: (name: string) => string, maxDriftMs = ODDSPAPI_MAX_DRIFT_MS): { links: OddspapiLink[]; ambiguous: number; unmatched: number } {
  const candidates = new Map<string, OddspapiLink[]>();
  for (const m of ours) {
    const at = Date.parse(m.scheduledAt), k1 = ourKey(m.team1Name), k2 = ourKey(m.team2Name);
    if (!Number.isFinite(at) || !k1 || !k2 || k1 === k2) continue;
    const found: OddspapiLink[] = [];
    for (const f of theirs) {
      const p1 = theirKey(f.participant1Name), p2 = theirKey(f.participant2Name);
      const same = p1 === k1 && p2 === k2, swapped = p1 === k2 && p2 === k1;
      if (!same && !swapped) continue;
      const near = [f.startTime, f.trueStartTime].some((t) => t !== null && Math.abs(Date.parse(t) - at) <= maxDriftMs);
      if (near) found.push({ matchId: m.id, fixture: f, swapped });
    }
    candidates.set(m.id, found);
  }
  const claims = new Map<string, number>();
  for (const found of candidates.values()) if (found.length === 1) claims.set(found[0]!.fixture.fixtureId, (claims.get(found[0]!.fixture.fixtureId) ?? 0) + 1);
  const links: OddspapiLink[] = [];
  let ambiguous = 0, unmatched = 0;
  for (const found of candidates.values()) {
    if (found.length === 0) unmatched++;
    else if (found.length > 1 || claims.get(found[0]!.fixture.fixtureId) !== 1) ambiguous++;
    else links.push(found[0]!);
  }
  return { links, ambiguous, unmatched };
}

export type OddspapiPoint = { bookmaker: string; observedAt: string; team1Price: number | null; team2Price: number | null; active: boolean };

type Change = { at: number; side: 1 | 2; price: number | null; active: boolean };
const changesOf = (outcome: any, side: 1 | 2): Change[] => {
  const list = outcome?.players?.["0"];
  if (!Array.isArray(list)) return [];
  const out: Change[] = [];
  for (const e of list) {
    const at = typeof e?.createdAt === "string" ? Date.parse(e.createdAt) : NaN;
    if (!Number.isFinite(at)) continue;
    const price = typeof e?.price === "number" && e.price > 1 && e.price < 1000 ? e.price : null;
    out.push({ at, side, price, active: e?.active === true && price !== null });
  }
  return out;
};

/**
 * Winner-market history -> one full quote per instant a side changed, oriented to OUR fixture
 * (`swapped` = the provider's participant 1 is our team 2), only BEFORE `cutoff` (the start).
 * A side without a change yet is null; `active` is true only when both sides are quoted and
 * open. More than the cap per book keeps the opening point and the latest ones; the number
 * dropped is returned (never cut in silence).
 */
export function parseOddspapiHistory(json: unknown, swapped: boolean, cutoff: number,
  maxPerBook = ODDSPAPI_MAX_POINTS_PER_BOOK): { points: OddspapiPoint[]; dropped: number } {
  const books = (json as any)?.bookmakers;
  const points: OddspapiPoint[] = [];
  let dropped = 0;
  if (!books || typeof books !== "object" || !Number.isFinite(cutoff)) return { points, dropped };
  for (const [bookmaker, b] of Object.entries(books as Record<string, any>)) {
    if (!/^[a-z0-9._-]{2,40}$/.test(bookmaker)) continue;
    const outcomes = b?.markets?.[ODDSPAPI_WINNER_MARKET]?.outcomes;
    if (!outcomes || typeof outcomes !== "object") continue;
    const changes = [...changesOf(outcomes[ODDSPAPI_OUTCOME_1], swapped ? 2 : 1), ...changesOf(outcomes[ODDSPAPI_OUTCOME_2], swapped ? 1 : 2)]
      .filter((c) => c.at < cutoff).sort((a, b2) => a.at - b2.at || a.side - b2.side);
    const rows: OddspapiPoint[] = [];
    let p1: number | null = null, p2: number | null = null, a1 = false, a2 = false;
    for (let i = 0; i < changes.length; i++) {
      const c = changes[i]!;
      if (c.side === 1) { if (c.price !== null) p1 = c.price; a1 = c.active; } else { if (c.price !== null) p2 = c.price; a2 = c.active; }
      if (i + 1 < changes.length && changes[i + 1]!.at === c.at) continue; // both sides of the same instant = one row
      if (p1 === null && p2 === null) continue;
      rows.push({ bookmaker, observedAt: new Date(c.at).toISOString(), team1Price: p1, team2Price: p2, active: a1 && a2 && p1 !== null && p2 !== null });
    }
    if (rows.length > maxPerBook) {
      dropped += rows.length - maxPerBook;
      points.push(rows[0]!, ...rows.slice(rows.length - (maxPerBook - 1)));
    } else points.push(...rows);
  }
  return { points, dropped };
}

/** Closing quote of one book: the last ACTIVE two-sided point before the start; no-margin P(team 1). */
export function oddspapiClosing(points: readonly OddspapiPoint[], bookmaker: string): { observedAt: string; team1Price: number; team2Price: number; fair1: number } | null {
  let best: OddspapiPoint | null = null;
  for (const p of points) {
    if (p.bookmaker !== bookmaker || !p.active || p.team1Price === null || p.team2Price === null) continue;
    if (!best || Date.parse(p.observedAt) > Date.parse(best.observedAt)) best = p;
  }
  if (!best) return null;
  const i1 = 1 / best.team1Price!, i2 = 1 / best.team2Price!;
  return { observedAt: best.observedAt, team1Price: best.team1Price!, team2Price: best.team2Price!, fair1: i1 / (i1 + i2) };
}

export type PendingHistory = { matchId: string; fixtureRef: string; finished: boolean; hasPick: boolean; startedAt: number; tries: number; done: boolean };
/** Which linked fixtures get a history request now: finished, not done, under the try limit;
 * fixtures with an official pick first, then the most recent. */
export function oddspapiHistoryQueue(items: readonly PendingHistory[], limit: number): PendingHistory[] {
  return items.filter((i) => i.finished && !i.done && i.tries < ODDSPAPI_MAX_TRIES)
    .sort((a, b) => Number(b.hasPick) - Number(a.hasPick) || b.startedAt - a.startedAt || a.fixtureRef.localeCompare(b.fixtureRef))
    .slice(0, Math.max(0, limit));
}
