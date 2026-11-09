import { describe, expect, it } from "vitest";
import { buildEloReport, type EloFixture } from "@/lib/engine/elo";
import { compactEloReport, eloSlice, loadEloReportFixtures } from "./elo-report-view";
import { cacheableJson } from "./cacheable-json";

/** Deterministic pseudo-random history: finished series in the past, upcoming fixtures ahead. */
function fixtures(): EloFixture[] {
  let s = 42;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const teams = Array.from({ length: 30 }, (_, i) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0"));
  const now = Date.now();
  const out: EloFixture[] = [];
  for (let i = 0; i < 900; i++) {
    const a = teams[Math.floor(rnd() * teams.length)]!;
    let b = teams[Math.floor(rnd() * teams.length)]!;
    if (b === a) b = teams[(teams.indexOf(a) + 1) % teams.length]!;
    const future = i >= 860;
    const win = rnd() < 0.5;
    out.push({
      id: "10000000-0000-4000-8000-" + String(i).padStart(12, "0"),
      team1Id: a, team2Id: b,
      team1Score: future ? null : win ? 2 : Math.floor(rnd() * 2),
      team2Score: future ? null : win ? Math.floor(rnd() * 2) : 2,
      scheduledAt: new Date(now + (future ? (i - 859) * 3600_000 : -(900 - i) * 6 * 3600_000)).toISOString(),
      status: future ? (i % 7 === 0 ? "live" : "upcoming") : "finished",
    });
  }
  // A newcomer with no history (fresh 1500 team in the prediction).
  out.push({ id: "20000000-0000-4000-8000-000000000001", team1Id: teams[0]!, team2Id: "30000000-0000-4000-8000-000000000009",
    team1Score: null, team2Score: null, scheduledAt: new Date(now + 3600_000).toISOString(), status: "upcoming" });
  return out;
}

describe("Elo match slice", () => {
  it("gives exactly what the page used to read from the full report", () => {
    const all = fixtures();
    const report = buildEloReport(all);
    // Through the JSON round trip of the shared cache.
    const body = cacheableJson(compactEloReport(report));
    expect(body).not.toBeNull();
    const compact = JSON.parse(body!);
    expect(report.predictions.length).toBeGreaterThan(30);
    for (const m of all.filter((f) => f.status !== "finished")) {
      const slice = eloSlice(compact, m.id, m.team1Id, m.team2Id);
      expect(slice.prediction ?? undefined).toEqual(report.predictions.find((p) => p.matchId === m.id));
      expect(slice.team1 ?? undefined).toEqual(report.teams.find((t) => t.id === m.team1Id));
      expect(slice.team2 ?? undefined).toEqual(report.teams.find((t) => t.id === m.team2Id));
      expect(slice.finishedCount).toBe(report.finishedCount);
      expect(slice.evaluationCount).toBe(report.evaluation.count);
    }
    // Finished fixture: no prediction, teams still available (cold-start box).
    const done = all[10]!;
    const s = eloSlice(compact, done.id, done.team1Id, done.team2Id);
    expect(s.prediction).toBeNull();
    expect(s.team1).toEqual(report.teams.find((t) => t.id === done.team1Id));
    expect(eloSlice(compact, done.id, null, null).team1).toBeNull();
  });

  it("reads the newest fixtures by keyset pages, skipping rows without a kickoff", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({
      id: "id-" + String(i).padStart(5, "0"), team1_id: "a", team2_id: "b", team1_score: 2, team2_score: 0,
      scheduled_at: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 3) * 3600_000).toISOString(), status: "finished",
    }));
    const seen: string[] = [];
    const db = {
      from: () => {
        const filters: Array<(r: any) => boolean> = [];
        let lim = Infinity;
        const q: any = {
          select: () => q,
          not: (k: string) => { seen.push("not:" + k); filters.push((r) => r[k] !== null); return q; },
          lte: (k: string, v: string) => { filters.push((r) => r[k] <= v); return q; },
          or: (expr: string) => {
            const m = /scheduled_at\.lt\."([^"]+)",and\(scheduled_at\.eq\."([^"]+)",id\.lt\."([^"]+)"\)/.exec(expr)!;
            filters.push((r) => r.scheduled_at < m[1]! || (r.scheduled_at === m[2] && r.id < m[3]!));
            return q;
          },
          order: () => q,
          limit: (n: number) => { lim = n; return q; },
          then: (resolve: (x: unknown) => unknown) => resolve({
            data: rows.filter((r) => filters.every((f) => f(r)))
              .sort((x, y) => y.scheduled_at.localeCompare(x.scheduled_at) || y.id.localeCompare(x.id)).slice(0, lim),
            error: null,
          }),
        };
        return q;
      },
    };
    const got = await loadEloReportFixtures(db);
    expect(got).toHaveLength(2500);
    expect(new Set(got.map((f) => f.id)).size).toBe(2500);
    expect(got[0]!.id).toBe("id-02499");
    expect(seen[0]).toBe("not:scheduled_at");
  });
});
