import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { shadowEligible } from "./engine/shadow-forecast";
import { isMarketReference, SHADOW_MARKET_CORRECTION_VERSION } from "./engine/market-correction-shadow";

// Owner decision 2026-11-11: only the market reference shadow is recorded on a `postponed`
// fixture with a known time. TS (shadowEligible's allowPostponed) and the trigger
// guard_shadow_forecast (migration 0173) change together; these checks fail when one side
// moves without the other. Behaviour: scripts/db-guards/10_shadow_pred.sql (`shadow:postponed_*`).
const DIR = "drizzle/migrations";
const sql = (f: string) => readFileSync(`${DIR}/${f}`, "utf8");
const body = (text: string) => {
  const from = text.indexOf("CREATE OR REPLACE FUNCTION public.guard_shadow_forecast()");
  const to = text.indexOf("\n$$;", from);
  if (from < 0 || to < 0) throw new Error("guard_shadow_forecast not found");
  return text.slice(from, to);
};
const m110 = sql("0110_shadow_prediction_guards.sql");
const m173 = sql("0173_shadow_market_reference_postponed.sql");

describe("0173: guard_shadow_forecast accepts a postponed fixture only for the market reference", () => {
  it("changes ONLY the status check of the INSERT, nothing else of 0110", () => {
    const expected = body(m110).replace(
      "    IF m.status <> 'upcoming' OR m.scheduled_at IS NULL THEN\n",
      "    -- `upcoming`; or `postponed` with a known time, ONLY for the market reference shadow\n" +
      "    -- (shadowEligible(..., allowPostponed) in engine/shadow-forecast.ts).\n" +
      "    IF m.scheduled_at IS NULL OR NOT (m.status = 'upcoming' OR\n" +
      "         (m.status = 'postponed' AND NEW.model_version LIKE 'market-correction%')) THEN\n",
    );
    expect(expected).not.toBe(body(m110));
    expect(body(m173)).toBe(expected);
  });

  it("is idempotent, writes no row and reloads the PostgREST schema", () => {
    expect(m173).not.toMatch(/^\s*(UPDATE|DELETE|INSERT|TRUNCATE|DROP|ALTER)\b/im);
    expect(m173.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(1);
    expect(m173.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("uses the same prefix as the TS rule that marks a market reference", () => {
    expect(m173).toContain("NEW.model_version LIKE 'market-correction%'");
    expect(SHADOW_MARKET_CORRECTION_VERSION.startsWith("market-correction")).toBe(true);
    expect(isMarketReference(SHADOW_MARKET_CORRECTION_VERSION)).toBe(true);
    expect(isMarketReference("x-market-correction-v1/beta0")).toBe(false);
  });
});

describe("shadowEligible", () => {
  const now = Date.parse("2026-11-11T12:00:00Z");
  const t = { id: "m", status: "postponed", scheduled_at: "2026-11-11T14:00:00Z", format: "BO3", team1_id: "A", team2_id: "B" };
  it("keeps every result model on `upcoming` by default", () => {
    expect(shadowEligible(t, now)).toBe(false);
    expect(shadowEligible({ ...t, status: "upcoming" }, now)).toBe(true);
  });
  it("accepts `postponed` only when asked, with the same time window", () => {
    expect(shadowEligible(t, now, undefined, true)).toBe(true);
    expect(shadowEligible({ ...t, scheduled_at: "2026-11-11T11:59:00Z" }, now, undefined, true)).toBe(false);
    expect(shadowEligible({ ...t, scheduled_at: "2026-11-12T12:00:01Z" }, now, undefined, true)).toBe(false);
    expect(shadowEligible({ ...t, scheduled_at: null }, now, undefined, true)).toBe(false);
    expect(shadowEligible({ ...t, status: "live" }, now, undefined, true)).toBe(false);
    expect(shadowEligible({ ...t, status: "cancelled" }, now, undefined, true)).toBe(false);
  });
});
