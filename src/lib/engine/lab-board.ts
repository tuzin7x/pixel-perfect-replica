/**
 * /modelos board (pure, evaluation only; quant review 2026-11-09).
 *
 * - Every challenger is scored ONLY on fixtures where it AND the official Elo
 *   champion both settled (paired); unpaired rows never enter a number.
 * - Hit rate carries a Wilson IC95.
 * - Δ log loss vs the official Elo (challenger − Elo) and vs the market close
 *   (model − market, on the paired fixtures that also have a closing quote),
 *   both with a paired day-block bootstrap (fixed seed). Negative = model better.
 * - "melhor que o oficial" uses a Bonferroni-corrected interval over the number
 *   of challengers (k tests at once), plus the 150-pair minimum.
 * The market close is the last tradeable `market_kickoff_snapshots` row
 * observed before kickoff, de-vigged (`marketImplied`); it never feeds a model.
 */
import { wilson } from "./calibration";
import { marketImplied, type MarketSnapshot } from "./market-benchmark";
import { closingSnapshots } from "./market-scoreboard";
import { logLoss, pairedBootstrap, type PairedInterval } from "./paired-bootstrap";

export const LAB_MIN_PAIRS = 150;

export type LabRow = {
  match_id: string; model_version: string; team1_id: string; team2_id: string;
  scheduled_at: string; created_at: string; team1_prob: number | string; outcome: string; team1_won: boolean | null;
};
export type LabSnapshot = Pick<MarketSnapshot, "match_id" | "team1_id" | "team2_id" | "observed_at" | "team1_ask" | "team1_bid" | "team2_ask" | "team2_bid"> & {
  scheduled_at?: string | null; tradeable?: boolean | null;
};

export type LabSide = { logLoss: number | null; brier: number | null; correct: number; decided: number;
  accuracy: number | null; wilson95: { lo: number; hi: number } | null };
export type LabEntry = {
  version: string; champion: boolean;
  /** Fixtures where this model and the official Elo both settled. */
  paired: number; pending: number;
  model: LabSide; elo: LabSide;
  /** challenger − Elo, IC95 (null for the champion). */
  deltaVsElo: PairedInterval | null;
  /** Same delta at the Bonferroni level 1 − 0.05/k (decides the status). */
  deltaVsEloBonferroni: PairedInterval | null;
  /** model − market close on the paired fixtures that have a closing quote. */
  deltaVsMarket: PairedInterval | null;
  /** Elo − market close on exactly the same fixtures (reference for the row). */
  eloVsMarket: PairedInterval | null;
  status: string;
};

type Settled = { match: string; day: string; team1: string; team2: string; p: number; y: 0 | 1 };

function settledByMatch(rows: readonly LabRow[], version: string): Map<string, Settled> {
  const out = new Map<string, Settled>();
  for (const r of rows) {
    if (r.model_version !== version || r.outcome !== "settled" || r.team1_won == null) continue;
    const p = Number(r.team1_prob);
    if (!Number.isFinite(p) || !(Date.parse(r.created_at) < Date.parse(r.scheduled_at))) continue;
    out.set(r.match_id, { match: r.match_id, day: r.scheduled_at.slice(0, 10), team1: r.team1_id, team2: r.team2_id, p, y: r.team1_won ? 1 : 0 });
  }
  return out;
}

function side(xs: readonly { p: number; y: 0 | 1 }[]): LabSide {
  let l = 0, b = 0, dec = 0, ok = 0;
  for (const x of xs) {
    l += logLoss(x.p, x.y); b += (Math.min(0.99, Math.max(0.01, x.p)) - x.y) ** 2;
    if (x.p !== 0.5) { dec++; if ((x.p > 0.5) === (x.y === 1)) ok++; }
  }
  const n = xs.length;
  return { logLoss: n ? l / n : null, brier: n ? b / n : null, correct: ok, decided: dec,
    accuracy: dec ? ok / dec : null, wilson95: wilson(ok, dec) };
}

/** Closing market P(team1 of `s`), oriented to (team1, team2); null when teams differ. */
function marketP1(snap: LabSnapshot | undefined, team1: string, team2: string): number | null {
  if (!snap) return null;
  const m = marketImplied(snap);
  if (m === null) return null;
  if (snap.team1_id === team1 && snap.team2_id === team2) return m;
  if (snap.team1_id === team2 && snap.team2_id === team1) return 1 - m;
  return null;
}

export function labBoard(rows: readonly LabRow[], snapshots: readonly LabSnapshot[], champion: string,
  challengers: readonly string[], opts: { B?: number | undefined; seed?: number | undefined } = {}): LabEntry[] {
  const k = Math.max(1, challengers.length);
  const bonf = 1 - 0.05 / k;
  const B = opts.B ?? 4000;
  const elo = settledByMatch(rows, champion);
  const close = closingSnapshots(snapshots);
  const pending = (v: string) => rows.filter((r) => r.model_version === v && r.outcome === "pending").length;
  const vsMarket = (xs: readonly Settled[]) => {
    const pts = xs.flatMap((x) => { const m = marketP1(close.get(x.match), x.team1, x.team2); return m === null ? [] : [{ x, m }]; });
    return pts;
  };
  const boot = (d: number[], days: string[], level = 0.95) => pairedBootstrap(d, { B, seed: opts.seed, level, clusters: days });

  return [champion, ...challengers].map((version): LabEntry => {
    const isChampion = version === champion;
    if (isChampion) {
      const all = [...elo.values()];
      const pts = vsMarket(all);
      const dm = boot(pts.map(({ x, m }) => logLoss(x.p, x.y) - logLoss(m, x.y)), pts.map(({ x }) => x.day));
      const s = side(all);
      return { version, champion: true, paired: all.length, pending: pending(version), model: s, elo: s,
        deltaVsElo: null, deltaVsEloBonferroni: null, deltaVsMarket: dm, eloVsMarket: dm, status: "modelo oficial" };
    }
    const mine = settledByMatch(rows, version);
    // Paired = both settled, same two teams (orientation-checked; swapped -> 1 − p).
    const pairs: { c: Settled; e: Settled }[] = [];
    for (const c of mine.values()) {
      const e = elo.get(c.match);
      if (!e) continue;
      if (e.team1 === c.team1 && e.team2 === c.team2) pairs.push({ c, e });
      else if (e.team1 === c.team2 && e.team2 === c.team1) pairs.push({ c, e: { ...e, team1: c.team1, team2: c.team2, p: 1 - e.p, y: (1 - e.y) as 0 | 1 } });
    }
    const days = pairs.map((x) => x.c.day);
    const dElo = pairs.map(({ c, e }) => logLoss(c.p, c.y) - logLoss(e.p, e.y));
    const deltaVsElo = boot(dElo, days);
    const deltaVsEloBonferroni = boot(dElo, days, bonf);
    const pts = pairs.flatMap(({ c, e }) => { const m = marketP1(close.get(c.match), c.team1, c.team2); return m === null ? [] : [{ c, e, m }]; });
    const mDays = pts.map((x) => x.c.day);
    const deltaVsMarket = boot(pts.map(({ c, m }) => logLoss(c.p, c.y) - logLoss(m, c.y)), mDays);
    const eloVsMarket = boot(pts.map(({ e, m }) => logLoss(e.p, e.y) - logLoss(m, e.y)), mDays);
    const n = pairs.length;
    const status = n < LAB_MIN_PAIRS ? `em teste (${n}/${LAB_MIN_PAIRS} jogos pareados)` :
      deltaVsEloBonferroni && deltaVsEloBonferroni.upper < 0 ? "melhor que o oficial (Bonferroni; aguarda decisão do dono)" :
      deltaVsEloBonferroni && deltaVsEloBonferroni.lower > 0 ? "pior que o oficial (Bonferroni)" : "empatado, segue em teste";
    return { version, champion: false, paired: n, pending: pending(version),
      model: side(pairs.map((x) => x.c)), elo: side(pairs.map((x) => x.e)),
      deltaVsElo, deltaVsEloBonferroni, deltaVsMarket, eloVsMarket, status };
  });
}
