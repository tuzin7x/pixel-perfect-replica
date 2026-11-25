import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression for the research lease (commit 2de13e9, insert-then-recheck):
 * two invocations both pass the "no running row" check, both insert; on the
 * recheck the OLDEST running row owns the lease and the newer one closes its own
 * row as `skipped` without running any step.
 */
type Call = { table: string; op: "select" | "insert" | "update"; cols?: string | undefined; payload?: any; filters: [string, unknown][] };
const calls: Call[] = [];
let selfId = "b";
let owners: { id: string; started_at: string }[] = [];

function makeDb() {
  return {
    from(table: string) {
      const call: Call = { table, op: "select", filters: [] };
      const q: any = {
        select(cols?: string) { if (call.op === "select") call.cols = cols; return q; },
        insert(payload: unknown) { call.op = "insert"; call.payload = payload; return q; },
        update(payload: unknown) { call.op = "update"; call.payload = payload; return q; },
        eq(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        gte(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        lte(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        lt(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        in(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        not(k: string, _o: string, v: unknown) { call.filters.push([k, v]); return q; },
        is(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        order() { return q; }, limit() { return q; }, range() { return q; }, single() { return q; }, maybeSingle() { return q; },
        then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) {
          calls.push(call);
          let res: unknown = { data: [], error: null };
          if (table === "data_sync_logs" && call.op === "insert") res = { data: { id: selfId }, error: null };
          else if (table === "data_sync_logs" && call.op === "select" && call.cols === "id,started_at") res = { data: owners, error: null };
          else if (call.op === "update") res = { data: null, error: null };
          return Promise.resolve(res).then(ok, ko);
        },
      };
      return q;
    },
  };
}
const db = makeDb();

const stepSpy = vi.fn(async () => ({ recorded: 0 }));
// The shadow recorders report a guard refusal: the job log must carry it (review 2026-11-14: the mock
// used to lack `shadowStepOutput`, so these six steps ended in "erro" and the test stayed green).
const REFUSED = async () => ({ recorded: 1, refused: 1, refusedByReason: { shadow_kickoff_mismatch: 1 } as Record<string, number> });
const shadowSpy = vi.fn(REFUSED);
// Paper bets return counts (`recordPaperBets` etc.); a step that ends in "erro" would make the job
// "partial" on its own and hide the wiring under test (third review round, 2026-11-14).
const countSpy = vi.fn(async () => { await stepSpy(); return 0; });
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
vi.mock("./shadow-forecasts.server", () => ({
  shadowRunContext: () => ({ now: Date.now() }),
  recordShadowV6Forecasts: shadowSpy, recordShadowV7Forecasts: shadowSpy, recordShadowMapForecasts: shadowSpy,
  recordShadowSeriesLabForecasts: shadowSpy, recordShadowMapV2Forecasts: shadowSpy, recordShadowMarketCorrectionForecasts: shadowSpy,
}));
vi.mock("./market-snapshots.server", () => ({ recordMarketSnapshots: stepSpy }));
vi.mock("./odds-ticks.server", () => ({ recordOddsTicks: stepSpy }));
vi.mock("./value-ledger.server", () => ({ recordPaperBets: countSpy, closePaperBets: countSpy, settlePaperBets: countSpy }));
vi.mock("./liquipedia-backfill.server", () => ({ runLiquipediaBackfill: vi.fn(async () => "nada a fazer") }));
vi.mock("./bankrolls.server", () => ({ placeBankBets: stepSpy, settleBankBets: stepSpy }));
vi.mock("./cito-collector.server", () => ({ runCitoFreeVeto: vi.fn(async () => "nada a pedir"), runCitoFreeStats: vi.fn(async () => "nada a pedir"), runCitoLink: vi.fn(async () => { await stepSpy(); return "ok"; }), runCitoProCollector: vi.fn(async () => { await stepSpy(); return "ok"; }) }));
vi.mock("./ledger-digest.server", () => ({ sealLedgerDays: vi.fn(async () => { await stepSpy(); return "ok"; }) }));
vi.mock("./oddspapi-collector.server", () => ({ runOddspapiCollector: vi.fn(async () => { await stepSpy(); return "ok"; }) }));
vi.mock("./job-queue.server", () => ({ heavyQueueCheck: vi.fn(async () => ({ run: true })), markSkipped: vi.fn(async () => undefined) }));

import { runScheduledResearch } from "./scheduled-research.server";

const T0 = new Date(Date.now() - 1_000).toISOString();
const T1 = new Date(Date.now() - 800).toISOString();

describe("research lease: insert-then-recheck", () => {
  beforeEach(() => {
    calls.length = 0;
    stepSpy.mockClear();
    shadowSpy.mockClear();
    shadowSpy.mockImplementation(REFUSED);
    vi.stubEnv("GITHUB_ACTIONS_TOKEN", "");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in tests"); }));
  });

  it("with two running rows, the newer one ends skipped and runs no step", async () => {
    selfId = "b";
    owners = [{ id: "a", started_at: T0 }, { id: "b", started_at: T1 }];
    const r = await runScheduledResearch({ budgetMs: 20_000 });
    expect(r.status).toBe("skipped");
    const updates = calls.filter((c) => c.table === "data_sync_logs" && c.op === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload.status).toBe("skipped");
    expect(updates[0]!.filters).toContainEqual(["id", "b"]);
    expect(updates[0]!.filters).toContainEqual(["status", "running"]);
    expect(stepSpy).not.toHaveBeenCalled();
    expect(shadowSpy).not.toHaveBeenCalled();
  });

  it("same started_at: the smaller id owns the lease", async () => {
    selfId = "b";
    owners = [{ id: "b", started_at: T0 }, { id: "a", started_at: T0 }];
    expect((await runScheduledResearch({ budgetMs: 20_000 })).status).toBe("skipped");
    expect(stepSpy).not.toHaveBeenCalled();
  });

  it("the oldest row runs its steps and closes its own row; p12: the model steps are off and logged as such", async () => {
    selfId = "a";
    owners = [{ id: "a", started_at: T0 }, { id: "b", started_at: T1 }];
    const r = await runScheduledResearch({ budgetMs: 20_000 });
    expect(stepSpy).toHaveBeenCalled();
    for (const [k, v] of Object.entries(r.steps ?? {})) expect(v, k).not.toMatch(/^erro|^sem_tempo$|\[object Object\]/);
    // p12 (owner, 2026-11-15): ONE bot, ONE model. The research shadows and the ML backup never run.
    const offSteps = ["shadow_v6", "shadow_v7", "shadow_mapas", "shadow_glicko_ensemble", "shadow_mapas_v2", "shadow_mercado", "ml_backup"];
    expect(shadowSpy).not.toHaveBeenCalled();
    for (const k of offSteps) expect(r.steps?.[k], k).toBe("desligado (p12)");
    // Market data and the paper ledger keep running (prices for odds, CLV and the financial verdict).
    for (const k of ["mercado", "odds_serie", "apostas_papel"]) expect(r.steps?.[k], k).toBeDefined();
    expect(r.status).toBe("success");
    const last = calls.filter((c) => c.op === "update").at(-1)!;
    expect(last.filters).toContainEqual(["id", "a"]);
    expect(last.payload.status).toBe("success");
  });

  it("a guard refusal reported by a step reaches the job's issues and makes it partial (R22)", async () => {
    const { runResearchStep } = await import("./scheduled-research.server");
    const { shadowStepOutput } = await import("./shadow-step-output");
    const steps: Record<string, string> = {}, issues: string[] = [];
    await runResearchStep(steps, issues, "shadow_x", async () => shadowStepOutput(await REFUSED()), Date.now() + 10_000);
    expect(steps["shadow_x"]).toBe("1 recusas: shadow_kickoff_mismatch=1");
    expect(issues).toContain("shadow_x: recusa do gatilho guard_shadow_forecast shadow_kickoff_mismatch x1");
  });
});
