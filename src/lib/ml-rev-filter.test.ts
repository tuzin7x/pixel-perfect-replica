import { describe, expect, it, vi } from "vitest";

/** Policy p7 (pre-registered 2026-11-09): the ML pick reads only forecasts of versions with the
 * shown version's `params.rev`, like the family record (`version_current`). Data shaped like the
 * live registry on 2026-11-09: the newest lgbm_v2 challenger is r3, the older ones have no rev. */
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  ml_model_versions: [
    { version: "lgbm-v2-r3", family: "lgbm_v2", status: "challenger", created_at: "2026-11-09T13:00:00Z", params: { rev: "r3-2026-11-09" } },
    { version: "lgbm-v2-old", family: "lgbm_v2", status: "challenger", created_at: "2026-11-09T11:46:00Z", params: {} },
    { version: "lgbm-v2-older", family: "lgbm_v2", status: "retired", created_at: "2026-11-08T20:46:00Z", params: null },
  ],
  matches: [
    { id: "m1", team1_id: "a", team2_id: "b", format: "BO3", scheduled_at: "2026-11-09T20:00:00Z", status: "upcoming" },
    { id: "m2", team1_id: "c", team2_id: "d", format: "BO3", scheduled_at: "2026-11-09T20:00:00Z", status: "upcoming" },
  ],
  shadow_forecasts: [
    // m1: first forecast from a pre-revision version (65%), the r3 one later (55%).
    { match_id: "m1", model_version: "lgbm-v2-older", team1_id: "a", team2_id: "b", team1_prob: 0.65, created_at: "2026-11-08T21:00:00Z", outcome: "pending", format: "BO3", scheduled_at: "2026-11-09T20:00:00Z" },
    { match_id: "m1", model_version: "lgbm-v2-r3", team1_id: "a", team2_id: "b", team1_prob: 0.55, created_at: "2026-11-09T13:10:00Z", outcome: "pending", format: "BO3", scheduled_at: "2026-11-09T20:00:00Z" },
    // m2: only a pre-revision forecast -> no ML forecast at all.
    { match_id: "m2", model_version: "lgbm-v2-old", team1_id: "c", team2_id: "d", team1_prob: 0.7, created_at: "2026-11-09T12:00:00Z", outcome: "pending", format: "BO3", scheduled_at: "2026-11-09T20:00:00Z" },
  ],
};
function from(name: string) {
  const filters: ((r: Row) => boolean)[] = [];
  const chain: any = {
    select: () => chain, order: () => chain, limit: () => chain,
    in: (k: string, vs: unknown[]) => { filters.push(r => vs.includes(r[k])); return chain; },
    eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return chain; },
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
      Promise.resolve({ data: (tables[name] ?? []).filter(r => filters.every(f => f(r))), error: null }).then(ok, ko),
  };
  return chain;
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from } }));

describe("mlForecastsFor (policy p7)", () => {
  it("uses the first forecast of the shown version's revision, never a pre-revision one", async () => {
    const { mlForecastsFor } = await import("@/lib/opinions/pregame-insights.server");
    const out = await mlForecastsFor(["m1", "m2"]);
    expect(out.get("m1")).toMatchObject({ version: "lgbm-v2-r3", p1: 0.55, recordedAt: "2026-11-09T13:10:00Z" });
    expect(out.has("m2")).toBe(false);
  });
});

describe("mlDisplayVersion (policy p7)", () => {
  it("never shows a challenger without params.rev and prefers the newest revision", async () => {
    const { mlDisplayVersion } = await import("./ml-platform.server");
    const vs = [
      { version: "lgbm-v2-norev", family: "lgbm_v2", status: "challenger", created_at: "2026-11-10T00:00:00Z", params: {} },
      { version: "lgbm-v2-r3", family: "lgbm_v2", status: "challenger", created_at: "2026-11-09T13:00:00Z", params: { rev: "r3" } },
    ];
    expect(mlDisplayVersion(vs)).toBe("lgbm-v2-r3");
    expect(mlDisplayVersion([vs[0]!])).toBeNull();
    // A newer revision wins over older-revision challengers.
    expect(mlDisplayVersion([...vs, { version: "lgbm-v2-r4", family: "lgbm_v2", status: "challenger", created_at: "2026-11-11T00:00:00Z", params: { rev: "r4" } }])).toBe("lgbm-v2-r4");
  });
});

describe("pick policy version", () => {
  it("is p13 (owner, 2026-11-17: only tiers S/1/2/3), ranks 13 and records only from T-3h", async () => {
    const { PICK_POLICY_VERSION, OPINION_RECORD_WINDOW_MS } = await import("./pregame-opinions.server");
    expect(OPINION_RECORD_WINDOW_MS).toBe(3 * 3600_000);
    const { policyRank } = await import("./engine/calibration");
    expect(PICK_POLICY_VERSION).toBe("p13-2026-11-17");
    expect(policyRank({ policyVersion: PICK_POLICY_VERSION })).toBe(13);
  });
});

describe("market gate (policy p8)", () => {
  it("records a pick only with a Polymarket odd, waits until T-1h and then abstains", async () => {
    const { marketGate } = await import("./pregame-opinions.server");
    const now = Date.parse("2026-11-11T12:00:00Z"), at = (h: number) => new Date(now + h * 3600_000).toISOString();
    expect(marketGate("team", true, true, at(10), now)).toBe("record");
    expect(marketGate(null, false, true, at(10), now)).toBe("record"); // a plain abstention follows its own timing
    expect(marketGate("team", false, true, at(10), now)).toBe("wait");
    expect(marketGate("team", false, true, at(0.9), now)).toBe("abstain");
    // A failed price read is never recorded as "no odd".
    expect(marketGate("team", false, false, at(0.5), now)).toBe("wait");
  });
});
