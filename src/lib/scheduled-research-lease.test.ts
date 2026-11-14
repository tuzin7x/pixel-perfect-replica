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
        is(k: string, v: unknown) { call.filters.push([k, v]); return q; },
        order() { return q; }, limit() { return q; }, single() { return q; }, maybeSingle() { return q; },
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

  it("the oldest row runs its steps and closes its own row", async () => {
    selfId = "a";
    owners = [{ id: "a", started_at: T0 }, { id: "b", started_at: T1 }];
    const r = await runScheduledResearch({ budgetMs: 20_000 });
    expect(stepSpy).toHaveBeenCalled();
    // No step fails on its own (the mock used to lack `.is()`, so the Liquipedia step ended in "erro" and
    // made the job "partial" whatever the refusals were): the status below comes from the issues only.
    for (const [k, v] of Object.entries(r.steps ?? {})) expect(v, k).not.toMatch(/^erro|^sem_tempo$|\[object Object\]/);
    // The real `shadowStepOutput` wiring: count plus the refusal in the step text, and an issue per
    // step (job "partial", R22), never "erro" or "[object Object]".
    const shadowSteps = ["shadow_v6", "shadow_v7", "shadow_mapas", "shadow_glicko_ensemble", "shadow_mapas_v2", "shadow_mercado"];
    expect(shadowSpy).toHaveBeenCalledTimes(shadowSteps.length);
    for (const k of shadowSteps) {
      expect(r.steps?.[k]).toBe("1 recusas: shadow_kickoff_mismatch=1");
      expect(r.issues).toContain(k + ": recusa do gatilho guard_shadow_forecast shadow_kickoff_mismatch x1");
    }
    expect(r.status).toBe("partial");
    const last = calls.filter((c) => c.op === "update").at(-1)!;
    expect(last.filters).toContainEqual(["id", "a"]);
    expect(last.payload.status).toBe("partial");
    expect(last.payload.details.issues).toEqual(r.issues);
  });

  it("the same run without refusals ends success, with no issue (a refusal alone makes it partial, R22)", async () => {
    selfId = "a";
    owners = [{ id: "a", started_at: T0 }, { id: "b", started_at: T1 }];
    shadowSpy.mockImplementation(async () => ({ recorded: 1, refused: 0, refusedByReason: {} }));
    const r = await runScheduledResearch({ budgetMs: 20_000 });
    expect(r.steps?.["shadow_v6"]).toBe("1");
    expect(r.issues).toBeUndefined();
    expect(r.status).toBe("success");
    expect(calls.filter((c) => c.op === "update").at(-1)!.payload.status).toBe("success");
  });
});
