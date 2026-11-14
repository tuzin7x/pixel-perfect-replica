import { describe, expect, it } from "vitest";
import { MANAGED_AGENTS, nextManagedAgent } from "./managed-agents.server";

const now = Date.parse("2026-11-10T12:00:00Z");
const ago = (min: number) => new Date(now - min * 60_000).toISOString();

describe("nextManagedAgent", () => {
  it("runs nothing while every agent is inside its interval", () => {
    expect(nextManagedAgent({ faceit_auto_verify_job: ago(30), roster_backfill_job: ago(100), model_agents: ago(200) }, now)).toBeNull();
  });
  it("picks the agent most overdue relative to its own interval", () => {
    // FACEIT 90/60 = 1.5x, rosters 200/180 = 1.1x, agents 300/240 = 1.25x
    expect(nextManagedAgent({ faceit_auto_verify_job: ago(90), roster_backfill_job: ago(200), model_agents: ago(300) }, now)).toBe("faceit_auto_verify_job");
    // rosters 400/180 = 2.2x beats FACEIT 70/60
    expect(nextManagedAgent({ faceit_auto_verify_job: ago(70), roster_backfill_job: ago(400), model_agents: ago(100) }, now)).toBe("roster_backfill_job");
  });
  it("an agent that never ran goes first, and exactly at the interval it is due", () => {
    expect(nextManagedAgent({ faceit_auto_verify_job: ago(500), roster_backfill_job: ago(500) }, now)).toBe("model_agents");
    expect(nextManagedAgent({ faceit_auto_verify_job: ago(60), roster_backfill_job: ago(10), model_agents: ago(10) }, now)).toBe("faceit_auto_verify_job");
  });
  it("after the GitHub outage (all stale) every agent gets a turn within three calls", () => {
    const last: Record<string, string | null> = { faceit_auto_verify_job: ago(1200), roster_backfill_job: ago(1200), model_agents: ago(840) };
    const seen = new Set<string>();
    for (let call = 0; call < 3; call++) {
      const a = nextManagedAgent(last, now + call * 20 * 60_000)!;
      seen.add(a); last[a] = new Date(now + call * 20 * 60_000).toISOString();
    }
    expect(seen.size).toBe(MANAGED_AGENTS.length);
  });
});

// Re-audit F09 (2026-11-14): an incomplete cycle resumes on the next call instead of waiting 4 h per slice.
import { vi, beforeEach } from "vitest";
const runs = vi.hoisted(() => ({ model: vi.fn(), faceit: vi.fn(), roster: vi.fn() }));
vi.mock("@/lib/model-agents.server", () => ({ runModelAgents: runs.model }));
vi.mock("@/lib/faceit-auto-verify.server", () => ({ runFaceitAutoVerify: runs.faceit }));
vi.mock("@/lib/roster-backfill.server", () => ({ runRosterBackfill: runs.roster }));
import { runManagedAgents } from "./managed-agents.server";

type LogRow = { job_type: string; status: string; started_at: string; details: Record<string, unknown> };
function logDb(rows: LogRow[]) {
  return { from: () => {
    let r = [...rows]; let cols: string[] = []; let n = Infinity;
    const q = {
      select(c: string) { cols = c.split(","); return q; },
      eq(k: string, v: unknown) { r = r.filter(x => (x as Record<string, unknown>)[k] === v); return q; },
      neq(k: string, v: unknown) { r = r.filter(x => (x as Record<string, unknown>)[k] !== v); return q; },
      order() { r.sort((a, b) => b.started_at.localeCompare(a.started_at)); return q; },
      limit(k: number) { n = k; return q; },
      then(ok: (v: unknown) => unknown) {
        const data = r.slice(0, n).map(x => Object.fromEntries(cols.map(c => {
          const [alias, path] = c.includes(":") ? c.split(":") as [string, string] : [c, c];
          return [alias, path.startsWith("details->") ? x.details[path.slice(9)] : (x as Record<string, unknown>)[path]];
        })));
        return Promise.resolve({ data, error: null }).then(ok);
      },
    };
    return q;
  } };
}

describe("an incomplete model-agents cycle resumes on the next call (re-audit F09)", () => {
  beforeEach(() => {
    for (const f of [runs.model, runs.faceit, runs.roster]) f.mockReset();
    runs.model.mockResolvedValue({ httpStatus: 200 });
    runs.faceit.mockResolvedValue({ status: 200 });
    runs.roster.mockResolvedValue({ status: 200 });
  });
  const fresh = (job: string, min: number, status = "success", details: Record<string, unknown> = {}) =>
    ({ job_type: job, status, started_at: ago(min), details });
  const others = [fresh("faceit_auto_verify_job", 30), fresh("roster_backfill_job", 60)];

  it("budget ran out mid-cycle (cycleComplete false) 20 min ago: model agents run now", async () => {
    const r = await runManagedAgents(logDb([...others, fresh("model_agents", 20, "success", { cycleComplete: false, nextStage: 2 })]), now);
    expect(r.agent).toBe("model_agents");
    expect(runs.model).toHaveBeenCalledTimes(1);
  });
  it("the worker died in a stage (status error) 20 min ago: model agents run now", async () => {
    expect((await runManagedAgents(logDb([...others, fresh("model_agents", 20, "error", { currentStage: "faceit_auth" })]), now)).agent).toBe("model_agents");
  });
  it("a complete cycle 20 min ago waits its 4-hour interval; an agent without a cycle never resumes early", async () => {
    expect((await runManagedAgents(logDb([...others, fresh("model_agents", 20, "success", { cycleComplete: true })]), now)).agent).toBeNull();
    const faceitError = [fresh("faceit_auto_verify_job", 20, "error"), fresh("roster_backfill_job", 60), fresh("model_agents", 20, "success", { cycleComplete: true })];
    expect((await runManagedAgents(logDb(faceitError), now)).agent).toBeNull();
    expect(runs.faceit).not.toHaveBeenCalled();
  });
  it("pure: incomplete goes ahead of agents merely due; a never-run agent still goes first", () => {
    expect(nextManagedAgent({ faceit_auto_verify_job: ago(90), roster_backfill_job: ago(10), model_agents: ago(20) }, now, { model_agents: true })).toBe("model_agents");
    expect(nextManagedAgent({ roster_backfill_job: ago(10), model_agents: ago(20) }, now, { model_agents: true })).toBe("faceit_auto_verify_job");
  });
  it("fake clock, one stage per call: the cycle completes on consecutive 20-min calls, then waits 4 h", async () => {
    const rows: LogRow[] = [fresh("faceit_auto_verify_job", 10), fresh("roster_backfill_job", 10)];
    let stage = 0; const stages = 5;
    runs.model.mockImplementation(async () => { // the real runner's contract: one stage, cursor forward
      stage = (stage + 1) % stages;
      rows.push({ job_type: "model_agents", status: "success", started_at: new Date(t).toISOString(), details: { cycleComplete: stage === 0, nextStage: stage } });
      return { httpStatus: 200 };
    });
    let t = now; const modelCalls: number[] = [];
    rows.push({ job_type: "model_agents", status: "success", started_at: ago(300), details: { cycleComplete: true, nextStage: 0 } });
    for (let tick = 0; tick < 18; tick++, t += 20 * 60_000) {
      // keep the other agents inside their intervals so only the model agents' scheduling is measured
      for (const r of rows) if (r.job_type !== "model_agents") r.started_at = new Date(t - 5 * 60_000).toISOString();
      const r = await runManagedAgents(logDb(rows), t);
      if (r.agent === "model_agents") modelCalls.push(tick);
    }
    expect(modelCalls.slice(0, 5)).toEqual([0, 1, 2, 3, 4]); // five slices on five consecutive calls
    expect(modelCalls[5]).toBeGreaterThanOrEqual(4 + 12);     // then the 4-hour interval (12 calls of 20 min)
  });
});

describe("early resumes are bounded (a cycle that keeps failing never starves the others)", () => {
  it("resumes while the incomplete streak is shorter than one per stage, then waits its interval", async () => {
    const { resumesEarly, MAX_EARLY_RESUMES } = await import("./managed-agents.server");
    const err = { status: "error" }, cut = { status: "success", cycle_complete: false }, done = { status: "success", cycle_complete: true };
    expect(resumesEarly([err, done])).toBe(true);
    expect(resumesEarly([cut, err, cut, done])).toBe(true);
    expect(resumesEarly(Array.from({ length: MAX_EARLY_RESUMES }, () => err))).toBe(false);
    expect(resumesEarly([done, err])).toBe(false);
    expect(resumesEarly([])).toBe(false);
  });
  it("five failing slices in a row: the next call is for the agent most overdue, not the model agents", async () => {
    const rows = [...Array.from({ length: 5 }, (_, i) => ({ job_type: "model_agents", status: "error", started_at: ago(20 * (i + 1)), details: {} })),
      { job_type: "faceit_auto_verify_job", status: "success", started_at: ago(90), details: {} },
      { job_type: "roster_backfill_job", status: "success", started_at: ago(60), details: {} }];
    expect((await runManagedAgents(logDb(rows), now)).agent).toBe("faceit_auto_verify_job");
  });
});
