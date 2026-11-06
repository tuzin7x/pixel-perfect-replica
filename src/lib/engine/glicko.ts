/**
 * Glicko-style series rating with uncertainty (research, pure). Each team has
 * a rating r and a rating deviation RD (uncertainty). RD grows with inactivity
 * (c² per day) and shrinks with every result, so new or long-inactive teams
 * move fast and carry wide intervals, while established teams are stable.
 * Forecasts discount the rating gap by both teams' uncertainty (g(RD)).
 * Glicko-1 update applied per series (Glickman 1999). Odds never enter.
 */
export const GLICKO_VERSION = "glicko-v1";
export type GlickoParams = { r0: number; rd0: number; rdMin: number; c: number };
/** Predeclared before the study: RD 350 start, floor 50, c=12/day (~ +60 RD in 25 idle days). */
export const GLICKO_PARAMS: GlickoParams = { r0: 1500, rd0: 350, rdMin: 50, c: 12 };

const Q = Math.log(10) / 400;
const g = (rd: number) => 1 / Math.sqrt(1 + (3 * Q * Q * rd * rd) / (Math.PI * Math.PI));

export type GlickoState = { r: number; rd: number; last: number; n: number };

export class Glicko {
  private s = new Map<string, GlickoState>();
  constructor(private p: GlickoParams = GLICKO_PARAMS) {}

  /** State as of `at` (RD inflated by inactivity, never above rd0). */
  get(team: string, at: number): GlickoState {
    const x = this.s.get(team);
    if (!x) return { r: this.p.r0, rd: this.p.rd0, last: at, n: 0 };
    const days = Math.max(0, (at - x.last) / 86400_000);
    return { ...x, rd: Math.min(this.p.rd0, Math.sqrt(x.rd * x.rd + this.p.c * this.p.c * days)) };
  }

  /** P(a beats b) at `at`, accounting for both uncertainties. */
  win(a: string, b: string, at: number): number {
    const A = this.get(a, at), B = this.get(b, at);
    return 1 / (1 + Math.pow(10, (-g(Math.sqrt(A.rd * A.rd + B.rd * B.rd)) * (A.r - B.r)) / 400));
  }

  /** 95% interval of the rating (r ± 1.96·RD). */
  interval(team: string, at: number): { lo: number; hi: number } {
    const x = this.get(team, at);
    return { lo: x.r - 1.96 * x.rd, hi: x.r + 1.96 * x.rd };
  }

  update(a: string, b: string, aWon: boolean, at: number) {
    const A = this.get(a, at), B = this.get(b, at);
    const one = (me: GlickoState, op: GlickoState, s: number): GlickoState => {
      const gg = g(op.rd);
      const e = 1 / (1 + Math.pow(10, (-gg * (me.r - op.r)) / 400));
      const d2 = 1 / (Q * Q * gg * gg * e * (1 - e));
      const denom = 1 / (me.rd * me.rd) + 1 / d2;
      const r = me.r + (Q / denom) * gg * (s - e);
      const rd = Math.max(this.p.rdMin, Math.sqrt(1 / denom));
      return { r, rd, last: at, n: me.n + 1 };
    };
    const na = one(A, B, aWon ? 1 : 0), nb = one(B, A, aWon ? 0 : 1);
    this.s.set(a, na); this.s.set(b, nb);
  }
}
