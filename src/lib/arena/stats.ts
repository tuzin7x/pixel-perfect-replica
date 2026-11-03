/**
 * Private Arena statistics (pure, tested). Inputs are the caller's own ledger
 * rows only. Hit rate uses won+lost as denominator (void and pending excluded).
 * Units are VIRTUAL stakes: "acertadas" = stakes of won picks, "erradas" =
 * stakes of lost picks. Net units/ROI need a recorded price per pick; ledger
 * v1 is "sem odds", so net is reported unavailable instead of assuming
 * even-money odds.
 */
import type { ArenaOutcome } from "./ledger-rules";
import { payoutCoins } from "./progression";

export type ArenaPeriod = "7d" | "30d" | "90d" | "all";
export type ArenaResultFilter = ArenaOutcome | "all";
export const ARENA_PERIODS: { id: ArenaPeriod; label: string; days: number | null }[] = [
  { id: "7d", label: "7 dias", days: 7 },
  { id: "30d", label: "30 dias", days: 30 },
  { id: "90d", label: "90 dias", days: 90 },
  { id: "all", label: "Tudo", days: null },
];
export const FORMATS = ["BO1", "BO3", "BO5"] as const;

export type StatPick = {
  outcome: ArenaOutcome;
  format: string;
  stakeUnits: number;
  scheduledAt: string;
  oddsStatus: string;
  stakeCoins?: number | null;
  odds?: number | null;
};

export type Bucket = {
  total: number;
  pending: number;
  won: number;
  lost: number;
  void: number;
  resolved: number;
  hitRate: number | null;
  unitsWon: number;
  unitsLost: number;
  unitsPending: number;
};
export type ArenaStats = Bucket & {
  byFormat: Record<(typeof FORMATS)[number], Bucket>;
  /** null = unavailable; always null while every pick is "sem odds". */
  netUnits: number | null;
  netUnavailableReason: string | null;
};

const empty = (): Bucket => ({
  total: 0,
  pending: 0,
  won: 0,
  lost: 0,
  void: 0,
  resolved: 0,
  hitRate: null,
  unitsWon: 0,
  unitsLost: 0,
  unitsPending: 0,
});

function add(b: Bucket, p: StatPick) {
  b.total++;
  b[p.outcome]++;
  // Coins (ledger v2): won = profit (payout − stake), lost = stake, pending = stake in play.
  const stake = p.stakeCoins ?? 0;
  if (p.outcome === "won")
    b.unitsWon += payoutCoins({ outcome: "won", odds: p.odds ?? null, stakeCoins: stake }) - stake;
  else if (p.outcome === "lost") b.unitsLost += stake;
  else if (p.outcome === "pending") b.unitsPending += stake;
}
function finish(b: Bucket) {
  b.resolved = b.won + b.lost;
  b.hitRate = b.resolved ? b.won / b.resolved : null;
}

/** Period is measured on the fixture's official kickoff (scheduled_at). */
export function inPeriod(
  p: { scheduledAt: string },
  period: ArenaPeriod,
  now = Date.now(),
): boolean {
  const days = ARENA_PERIODS.find((x) => x.id === period)?.days ?? null;
  if (days === null) return true;
  const t = Date.parse(p.scheduledAt);
  return Number.isFinite(t) && t >= now - days * 86400_000;
}

export function filterArenaPicks<T extends StatPick>(
  picks: T[],
  f: { period: ArenaPeriod; result: ArenaResultFilter; format?: string | "all" },
  now = Date.now(),
): T[] {
  return picks.filter(
    (p) =>
      inPeriod(p, f.period, now) &&
      (f.result === "all" || p.outcome === f.result) &&
      (!f.format || f.format === "all" || p.format === f.format),
  );
}

export function computeArenaStats(picks: StatPick[]): ArenaStats {
  const all = empty();
  const byFormat = { BO1: empty(), BO3: empty(), BO5: empty() };
  for (const p of picks) {
    add(all, p);
    if (p.format === "BO1" || p.format === "BO3" || p.format === "BO5") add(byFormat[p.format], p);
  }
  finish(all);
  Object.values(byFormat).forEach(finish);
  const resolved = picks.filter((p) => p.outcome === "won" || p.outcome === "lost");
  return {
    ...all,
    byFormat,
    netUnits: resolved.length ? all.unitsWon - all.unitsLost : null,
    netUnavailableReason: resolved.length ? null : "Ainda não há palpites resolvidos.",
  };
}

export const pct = (v: number | null) => (v === null ? "—" : Math.round(v * 1000) / 10 + "%");
