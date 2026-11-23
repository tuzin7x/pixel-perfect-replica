import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Policy p11 (owner, 2026-11-14): every fixture of the Painel tiers S, 1, 2 and 3 WITH a Polymarket price
 * gets a pick; below the confidence tiers it is a LEAN chosen by the models (never by the odds). Exercises
 * the real `recordPregameOpinions` with the market reader and the insight builder mocked (same harness as
 * pregame-opinions-price-read.test.ts) and an in-memory database.
 */
const now = Date.parse("2026-11-15T05:00:00Z");
const at = (min: number) => new Date(now + min * 60_000).toISOString();
const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");

type Acq = "ok" | "market_absent";
let market: Record<string, Acq> = {};
/** Best asks (team 1, team 2) per fixture; default 0,52 / 0,50. */
let asks: Record<string, [number, number]> = {};
function quote(matchId: string, kickoff: string) {
  const [a1, a2] = asks[matchId] ?? [0.52, 0.5];
  const side = (ask: number) => ({ ask, bid: ask - 0.02, askSize: 100, decimalOdds: Math.round(100 / ask) / 100 });
  return {
    matchId, source: "Polymarket CLOB", fixtureStatus: "upcoming", verifying: false, status: "open",
    tradeable: true, simulationOnly: true, marketUrl: "https://polymarket.com/event/cs2-spirit-furia-2026-11-15",
    marketId: "m-" + matchId, eventId: "e-" + matchId, token1: "1".repeat(40), token2: "2".repeat(40),
    team1: side(a1), team2: side(a2), spread1: 0.02, spread2: 0.02,
    capturedAt: new Date(now).toISOString(), bookUpdatedAt: new Date(now).toISOString(), gameStartTime: kickoff, liquidity: "ok",
  };
}
vi.mock("./polymarket/market-data.server", () => ({
  ACQUISITION_FAILURES: new Set(["read_failed", "invalid_payload"]),
  getPolymarketQuotesForFixtures: async (rows: Array<{ id: string; scheduledAt: string }>) => {
    const quotes: Record<string, unknown> = {}, acquisition: Record<string, Acq> = {};
    for (const r of rows) { const a = market[r.id] ?? "market_absent"; acquisition[r.id] = a; if (a === "ok") quotes[r.id] = quote(r.id, r.scheduledAt); }
    return { quotes, acquisition, bookReads: { retries: 0, failedChunks: 0 } };
  },
}));

type Ins = { eloP1?: number | null; side?: "team1" | "team2" | null; basis?: string; ml?: number | null; ens?: number | null; form?: [number, number] };
let insightsBy: Record<string, Ins> = {};
const form = (wins: number) => ({ played: 10, wins, last90Days: { played: 6 } });
vi.mock("@/lib/opinions/pregame-insights.server", () => ({
  computePregameInsights: async (_db: unknown, opts: { matchIds: string[] }) => ({
    insights: Object.fromEntries(opts.matchIds.map(mid => {
      const c = insightsBy[mid] ?? {};
      const elo = c.eloP1 ?? null;
      return [mid, {
        assessment: {
          kind: elo !== null ? "recorded_model" : "exploratory_form", probability1: elo ?? 0.5, summary: "7x Intelligence AI: sem palpite recomendado.",
          evidenceGrade: c.side ? { level: 2, reasons: [] } : { level: 0, reasons: ["Nenhuma equipe escolhida: ..."] },
          evidenceIfChosen: c.side ? null : { team1: { level: 3, reasons: ["lado 1"] }, team2: { level: 2, reasons: ["lado 2"] } },
          botViews: [{ mode: "ai", side: c.side ?? null, basis: c.basis ?? "hypothesis", evidence: [] }],
        },
        mlForecast: c.ml === undefined ? { p1: 0.55, version: "lgbm-v2-20261114-34a1b615", rev: "r6-2026-11-14", recordedAt: at(-60) }
          : c.ml === null ? null : { p1: c.ml, version: "lgbm-v2-20261114-34a1b615", rev: "r6-2026-11-14", recordedAt: at(-60) },
        ensembleP1: c.ens === undefined ? 0.53 : c.ens, agreementGate: { removed: false },
        form1: form(c.form?.[0] ?? 6), form2: form(c.form?.[1] ?? 6), coverage: { coveragePct: 80, factors: [] },
      }];
    })),
  }),
}));

let fixtures: any[] = [];
let opinions: any[] = [];
const db = {
  from: (table: string) => {
    const filters: Array<(r: any) => boolean> = [];
    let limit = Infinity, upserted: any[] | null = null;
    const q: any = {
      select: () => q,
      in: (k: string, v: any[]) => { filters.push(r => v.includes(r[k])); return q; },
      not: (k: string, _op: string, v: any) => { if (v === null) filters.push(r => r[k] != null); return q; },
      gt: (k: string, v: string) => { filters.push(r => r[k] > v); return q; },
      lte: (k: string, v: string) => { filters.push(r => r[k] <= v); return q; },
      order: () => q,
      limit: (n: number) => { limit = n; return q; },
      or: (expr: string) => {
        const v = [...expr.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(x => JSON.parse(x[0]));
        filters.push(r => r.scheduled_at > v[0] || (r.scheduled_at === v[1] && r.id > v[2]));
        return q;
      },
      upsert: (rows: any[]) => { upserted = rows.filter(r => !opinions.some(o => o.match_id === r.match_id)); opinions.push(...upserted); return q; },
      then: (resolve: (x: unknown) => unknown) => {
        if (upserted) return Promise.resolve(resolve({ data: upserted.map(r => ({ id: "op-" + r.match_id })), error: null }));
        const src = table === "matches" ? [...fixtures].sort((a, b) => (a.scheduled_at + a.id < b.scheduled_at + b.id ? -1 : 1)) : opinions;
        return Promise.resolve(resolve({ data: src.filter(r => filters.every(f => f(r))).slice(0, limit), error: null }));
      },
    };
    return q;
  },
};
const fixture = (n: number, kickoffMin: number, tier: string | null) => ({
  id: id(n), status: "upcoming", scheduled_at: at(kickoffMin), format: "BO3", team1_id: "t1-" + n, team2_id: "t2-" + n,
  team1: { name: "Spirit" }, team2: { name: "FURIA" }, tournament: tier === null ? null : { tier },
});
async function run() {
  const { recordPregameOpinions } = await import("./pregame-opinions.server");
  return recordPregameOpinions(db, now, { paused: false });
}
const only = () => { expect(opinions).toHaveLength(1); return opinions[0]; };

describe("policy p11: a pick for every tier S/1/2/3 fixture with a Polymarket price", () => {
  beforeEach(() => { fixtures = []; opinions = []; market = {}; insightsBy = {}; asks = {}; });

  it("tier S, Elo 51.2% with every input present: a lean on the Elo side, with the real odd", async () => {
    fixtures = [fixture(1, 120, "s")]; market[id(1)] = "ok"; insightsBy[id(1)] = { eloP1: 0.512 };
    expect((await run()).recorded).toBe(1);
    const o = only();
    expect(o).toMatchObject({ picked_team_id: "t1-1", kind: "recorded_model", basis: "lean" });
    expect(o.reference_odds).toBeGreaterThan(1);
    expect(o.inputs).toMatchObject({ policyVersion: "p13-2026-11-17", leanSource: "elo", leanTier: "s", leanShowPercent: true, probability1: 0.512, eloProbability1: 0.512, oddsUsed: false, leanMissing: [] });
    expect(o.summary).toContain("inclinação do modelo (51,2% para o time escolhido)");
    expect(o.evidence[0]).toContain("INCLINAÇÃO (p11): fonte Elo campeão com 51,2%");
    // The evidence recorded is the rubric graded for the lean's side, never the "no side" grade (2026-11-15).
    expect(o.evidence_level).toBe(3);
    expect(o.evidence).toContain("lado 1");
    expect(o.evidence.join(" ")).not.toContain("Nenhuma equipe escolhida");
    // fin-v1: a lean is a pick, never a financial entry.
    expect(o.inputs.financial).toMatchObject({ version: "fin-v1", eligible: false });
    expect(o.inputs.financial.reasons[0]).toBe("lean");
  });

  it("the lean follows the Elo even when the market favours the other side (odds never choose)", async () => {
    fixtures = [fixture(1, 120, "a")]; market[id(1)] = "ok"; insightsBy[id(1)] = { eloP1: 0.47 };
    await run();
    expect(only()).toMatchObject({ picked_team_id: "t2-1", basis: "lean" });     // market quote favours team 1 (0.52)
  });

  it("p13: tier D and a fixture without tier get an immediate out-of-scope abstention, even with a strong Elo and a price", async () => {
    fixtures = [fixture(1, 170, "d"), fixture(2, 175, null)]; market[id(1)] = "ok"; market[id(2)] = "ok";
    insightsBy[id(1)] = { eloP1: 0.72 }; insightsBy[id(2)] = { eloP1: 0.72 };
    expect((await run()).recorded).toBe(2);
    expect(opinions).toHaveLength(2);
    for (const o of opinions) {
      expect(o).toMatchObject({ picked_team_id: null, basis: null, kind: "neutral", reference_odds: null });
      expect(o.inputs).toMatchObject({ policyVersion: "p13-2026-11-17", unavailable: [], outOfScope: { rule: "p13" } });
      expect(o.summary).toContain("fora do escopo");
    }
    expect(opinions.map(o => o.inputs.outOfScope.tier)).toEqual(["d", null]);
  });

  it("no Polymarket price: waits until T-1h, then the p8 abstention names the lean that had no odd", async () => {
    fixtures = [fixture(1, 120, "s")]; insightsBy[id(1)] = { eloP1: 0.512 };
    expect((await run()).recorded).toBe(0);
    fixtures = [fixture(1, 50, "s")];
    await run();
    expect(only()).toMatchObject({ picked_team_id: null, basis: "hypothesis", inputs: { marketGate: { reason: "no_polymarket_odd", basis: "lean" } } });
    expect(only().inputs.financial).toBeUndefined();                  // no pick, no financial verdict
  });

  it("p12 (owner, 2026-11-15): a missing ML or ensemble no longer delays the lean; only the Elo counts", async () => {
    fixtures = [fixture(1, 120, "b")]; market[id(1)] = "ok"; insightsBy[id(1)] = { eloP1: 0.53, ml: null, ens: null };
    expect((await run()).recorded).toBe(1);
    expect(only()).toMatchObject({ basis: "lean", inputs: { leanSource: "elo", leanMissing: [] } });
  });

  it("the established tiers are untouched: a validated Elo pick stays basis model", async () => {
    fixtures = [fixture(1, 120, "s")]; market[id(1)] = "ok"; insightsBy[id(1)] = { eloP1: 0.63, side: "team1", basis: "model" };
    await run();
    expect(only()).toMatchObject({ picked_team_id: "t1-1", basis: "model" });
    expect(only().inputs.leanSource).toBeUndefined();
    // fin-v1 at the recording price: odd 1,9231, fair 0,51, model 63% (12 pp), net EV with the 3 pp margin > 0.
    expect(only().inputs.financial).toMatchObject({ version: "fin-v1", eligible: true, reasons: [], odd: 1.9231, band: "1_80_2_00", params: "b3-d15-l10" });
  });

  it("fin-v1: a validated pick at odd 1,35 stays the pick; the financial verdict says no entry (odd below 1,60)", async () => {
    fixtures = [fixture(1, 120, "s")]; market[id(1)] = "ok"; asks[id(1)] = [0.74, 0.28];
    insightsBy[id(1)] = { eloP1: 0.8, side: "team1", basis: "model" };
    await run();
    expect(only()).toMatchObject({ picked_team_id: "t1-1", basis: "model", reference_odds: 1.35 });
    expect(only().inputs.financial).toMatchObject({ eligible: false, reasons: ["odd_below_min"], band: "abaixo_1_60" });
  });

  it("p12: without the Elo there is no lean from another model: it waits until T-1h, then abstains as model unavailable", async () => {
    fixtures = [fixture(1, 120, "c")]; market[id(1)] = "ok";
    insightsBy[id(1)] = { eloP1: null, ens: 0.44, ml: 0.3, form: [8, 3] };      // other models and form exist but never choose
    expect((await run()).recorded).toBe(0);                                         // T-2h: waits for the Elo
    fixtures = [fixture(1, 50, "c")];
    await run();
    expect(only()).toMatchObject({ picked_team_id: null, inputs: { unavailable: ["elo"] } });
    expect(only().inputs.leanSource).toBeUndefined();
  });
});
