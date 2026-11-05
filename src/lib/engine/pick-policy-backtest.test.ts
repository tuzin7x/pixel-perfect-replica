import { describe, expect, it } from "vitest";
import { backtestPickPolicy, summarizePolicy, type PolicyMatch } from "./pick-policy-backtest";
import { VrsArchive } from "../valve-archive";

const H = 3600_000, D = 24 * H;
const T0 = Date.UTC(2026, 6, 1);
/** Strong "A" beats a pool of weaker teams repeatedly, then meets "B". */
function history(): PolicyMatch[] {
  const out: PolicyMatch[] = [];
  let i = 0;
  for (let k = 0; k < 12; k++) {
    out.push({ id: "a" + k, at: T0 + (i++) * 2 * D, a: "A", b: "X" + (k % 3), sa: 2, sb: 0, format: "BO3", name1: "Alpha", name2: "Pool" + (k % 3) });
    out.push({ id: "b" + k, at: T0 + (i++) * 2 * D, a: "B", b: "X" + (k % 3), sa: k % 2 ? 2 : 0, sb: k % 2 ? 1 : 2, format: "BO3", name1: "Beta", name2: "Pool" + (k % 3) });
  }
  return out;
}
const at = T0 + 60 * D;
const target = (o: Partial<PolicyMatch> = {}): PolicyMatch => ({ id: "t", at, a: "A", b: "B", sa: 2, sb: 1, format: "BO3", name1: "Alpha", name2: "Beta", ...o });
const vrs = (posA: number, posB: number, edition = "2026-08-24") => new VrsArchive([
  { published_on: edition, position: posA, team_key: "alpha", roster: [] },
  { published_on: edition, position: posB, team_key: "beta", roster: [] },
]);

describe("backtestPickPolicy", () => {
  it("picks only with strong probability, enough sample and both teams in a fresh pre-kickoff VRS edition", () => {
    const d = backtestPickPolicy([...history(), target()], vrs(5, 40)).find((x) => x.id === "t")!;
    expect(d.p1).toBeGreaterThanOrEqual(0.58);
    expect(d).toMatchObject({ side: "team1", won: true, blocked: null });
  });
  it("blocks without a fresh ranking, with a stale one, or when the rank strongly contradicts", () => {
    const pick = (a: VrsArchive) => backtestPickPolicy([...history(), target()], a).find((x) => x.id === "t")!;
    expect(pick(new VrsArchive([])).blocked).toBe("no_rank");
    expect(pick(vrs(5, 40, "2026-06-01")).blocked).toBe("no_rank"); // > 45 days old
    expect(pick(vrs(60, 10)).blocked).toBe("rank_conflict");
    // An edition published on the kickoff day is not usable (future data).
    expect(pick(vrs(5, 40, new Date(at).toISOString().slice(0, 10))).blocked).toBe("no_rank");
  });
  it("blocks thin samples and never uses the game's own result", () => {
    const thin = backtestPickPolicy([target()], vrs(5, 40))[0]!;
    expect(["probability", "sample"]).toContain(thin.blocked);
    const lost = backtestPickPolicy([...history(), target({ sa: 0, sb: 2 })], vrs(5, 40)).find((x) => x.id === "t")!;
    expect(lost).toMatchObject({ side: "team1", won: false });
  });
  it("summarizes accuracy, coverage and what the gates add over the bare model", () => {
    const s = summarizePolicy(backtestPickPolicy([...history(), target()], vrs(5, 40)));
    expect(s.picks).toBeGreaterThanOrEqual(1);
    expect(s.correct).toBeLessThanOrEqual(s.picks);
    expect(s.modelOnly.picks).toBeGreaterThanOrEqual(s.picks);
    expect(s.blocked.no_rank ?? 0).toBeGreaterThanOrEqual(0);
  });
});
