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
