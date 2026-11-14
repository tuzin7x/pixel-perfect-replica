import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ probe: vi.fn(), roster: vi.fn(), discover: vi.fn(), faceit: vi.fn(), model: vi.fn() }));
vi.mock("@/lib/providers/faceit.server", () => ({ probeFaceitConnection: m.probe }));
vi.mock("@/lib/engine/pandascore-rosters.server", () => ({ seedPandascoreRosterIdentities: m.roster }));
vi.mock("@/lib/engine/faceit-discovery.server", () => ({ discoverFaceitPlayerCandidates: m.discover }));
vi.mock("@/lib/engine/enrichment-jobs.server", () => ({ refreshFaceitEvidence: m.faceit }));
vi.mock("@/lib/engine/prediction-jobs.server", () => ({ updatePredictionHistory: m.model }));
import { AGENT_STAGES, nextAgentStage, runModelAgents } from "./model-agents.server";

/** data_sync_logs stand-in: `running` rows answer the lease/queue reads, `last` the cursor read. */
function db(opts: { running?: any[]; last?: any } = {}) {
  const writes: any[] = [];
  const from = () => {
    let isInsert = false, isUpdate: any = null, neqRunning = false;
    const b: any = {
      select: () => b, eq: () => b, in: () => b, gte: () => b, order: () => b, limit: () => b,
      neq: (_c: string, v: string) => { if (v === "running") neqRunning = true; return b; },
      insert: (v: any) => { isInsert = true; writes.push({ insert: v }); return b; },
      update: (v: any) => { isUpdate = v; writes.push({ update: v }); return b; },
      single: async () => ({ data: { id: "job-new" }, error: null }),
      then: (res: any) => Promise.resolve(res(isInsert || isUpdate ? { error: null }
        : { data: neqRunning ? (opts.last ? [opts.last] : []) : (opts.running ?? []), error: null })),
    };
    return b;
  };
  return { db: { from }, writes };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.probe.mockResolvedValue({ authenticated: true, game: "cs2", checkedAt: "2026-11-09T16:00:00Z" });
  m.roster.mockResolvedValue({ failures: 0, reason: null });
  m.discover.mockResolvedValue({ failures: 0, reason: null });
  m.faceit.mockResolvedValue({ ready: true, scanned: 3, stored: 2, failures: 0, reason: null });
  m.model.mockResolvedValue({ botLedgerReady: true, botLedgerIssue: null });
});

describe("incremental data agents", () => {
  it("cursor: resumes after the last completed stage, skips a stage whose worker died, restarts after a full cycle", () => {
    expect(nextAgentStage(null)).toBe(0);
    expect(nextAgentStage({ status: "success", details: { nextStage: 3 } })).toBe(3);
    expect(nextAgentStage({ status: "partial", details: { nextStage: 0 } })).toBe(0);
    expect(nextAgentStage({ status: "error", details: { currentStage: "discovery" } })).toBe(3);
    expect(nextAgentStage({ status: "error", details: { currentStage: "model" } })).toBe(0);
  });

  it("runs every agent once per cycle within the budget, then reports the cycle complete", async () => {
    const { db: d, writes } = db();
    const r = await runModelAgents(d, { budgetMs: 60_000 });
    expect(r.httpStatus).toBe(200);
    expect(r.body).toMatchObject({ status: "success", stagesRun: [...AGENT_STAGES], cycleComplete: true });
    for (const f of [m.probe, m.roster, m.discover, m.faceit, m.model]) expect(f).toHaveBeenCalledOnce();
    const final = writes.filter((w) => w.update?.status).at(-1)!.update;
    expect(final.details.faceitAuth.authenticated).toBe(true);
    expect(final.details.nextStage).toBe(0);
  });

  it("over budget: stops after the current agent and the next call resumes there, keeping earlier results", async () => {
    let t = 0;
    const clock = () => (t += 15_000);
    const first = db();
    const r1 = await runModelAgents(first.db, { budgetMs: 20_000, now: clock });
    expect(r1.body).toMatchObject({ stagesRun: ["faceit_auth"], nextStage: "roster", cycleComplete: false });
    const lastDetails = first.writes.filter((w) => w.update?.status).at(-1)!.update.details;
    const second = db({ last: { status: "success", details: lastDetails } });
    t = 0;
    const r2 = await runModelAgents(second.db, { budgetMs: 20_000, now: clock });
    expect(r2.body).toMatchObject({ stagesRun: ["roster"], nextStage: "discovery" });
    const carried = second.writes.filter((w) => w.update?.status).at(-1)!.update.details;
    expect(carried.faceitAuth.authenticated).toBe(true);
  });

  it("yields to a running settlement (heavy-job queue) without running any agent", async () => {
    const { db: d, writes } = db({ running: [] });
    // Lease read returns no own-type run; the queue read sees a settlement.
    let call = 0;
    const from = d.from;
    (d as any).from = () => { const b = from(); const then = b.then; b.then = (res: any) => { call++;
      return call === 3 ? Promise.resolve(res({ data: [{ id: "s", job_type: "scheduled_settlement", status: "running", started_at: new Date().toISOString() }], error: null })) : then(res); }; return b; };
    const r = await runModelAgents(d);
    expect(r.body).toMatchObject({ status: "skipped", reason: "queued", detail: "fila: liquidação em andamento" });
    expect(m.probe).not.toHaveBeenCalled();
    expect(writes.some((w) => w.update?.status === "skipped")).toBe(true);
  });
});

it("the managed scheduler allows one early resume per stage (MAX_EARLY_RESUMES = AGENT_STAGES.length)", async () => {
  const { MAX_EARLY_RESUMES } = await import("./managed-agents.server");
  const { AGENT_STAGES } = await import("./model-agents.server");
  expect(MAX_EARLY_RESUMES).toBe(AGENT_STAGES.length);
});
