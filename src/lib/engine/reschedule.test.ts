import { describe, expect, it } from "vitest";
import { confirmedReschedule, forecastableStatus, RESCHEDULE_EVIDENCE_FRESH_MS } from "./reschedule";
import { shadowEligible, buildShadowForecasts, SHADOW_CHAMPION } from "./shadow-forecast";
import { scheduleState, RESCHEDULE_EVIDENCE_FRESH_MS as BOARD_FRESH } from "@/lib/schedule-board";
import { modelStatus } from "./prediction-jobs.server";

const now = Date.parse("2026-11-14T00:30:00Z");
// Shape of the BLAST Rivals fixtures on 14/11: postponed by PandaScore with an announced time, rechecked every few minutes.
const blast = { id: "m1", status: "postponed", scheduled_at: "2026-11-14T08:00:00Z", fetched_at: "2026-11-14T00:27:00Z",
  format: "BO3", team1_id: "spirit", team2_id: "mouz" };

describe("confirmed reschedule is ONE rule everywhere (audit F07/Z0)", () => {
  it("postponed + announced time + recent recheck is confirmed; Painel, Elo publication and shadows agree", () => {
    expect(confirmedReschedule(blast, now)).toBe(true);
    expect(scheduleState({ ...blast, live_updated_at: null } as any, now)).toBe("rescheduled");
    expect(modelStatus(blast, now)).toBe("upcoming");
    expect(shadowEligible(blast, now)).toBe(true);
    expect(forecastableStatus(blast, now)).toBe(true);
    expect(BOARD_FRESH).toBe(RESCHEDULE_EVIDENCE_FRESH_MS);
  });
  it("an unannounced delay, a stale recheck or a recheck from the future is not confirmed anywhere", () => {
    for (const bad of [{ ...blast, scheduled_at: null }, { ...blast, fetched_at: "2026-11-13T23:50:00Z" }, { ...blast, fetched_at: "2026-11-14T00:45:00Z" }, { ...blast, fetched_at: null }]) {
      expect(confirmedReschedule(bad, now)).toBe(false);
      expect(shadowEligible(bad, now)).toBe(false);
      expect(modelStatus(bad, now)).toBe("postponed");
    }
  });
  it("the market reference keeps its wider 2026-11-11 rule (any postponed fixture with a time)", () => {
    expect(shadowEligible({ ...blast, fetched_at: "2026-11-13T20:00:00Z" }, now, 24 * 3600_000, true)).toBe(true);
  });
  it("the champion shadow is now produced for a confirmed reschedule inside its window (was 0/10 BLAST fixtures)", () => {
    const hist = Array.from({ length: 40 }, (_, i) => ({ id: "h" + i, scheduled_at: new Date(now - (60 - i) * 86400_000).toISOString(), status: "finished",
      format: "BO3", team1_id: i % 2 ? "spirit" : "mouz", team2_id: "x" + i, team1_score: 2, team2_score: i % 3 ? 0 : 1 }));
    const drafts = buildShadowForecasts(hist as any, [blast as any], now);
    expect(drafts.some((d) => d.model_version === SHADOW_CHAMPION && d.match_id === "m1")).toBe(true);
    expect(buildShadowForecasts(hist as any, [{ ...blast, fetched_at: "2026-11-13T20:00:00Z" } as any], now)).toEqual([]);
  });
});

/* Deploy-order safety (2026-11-14): before migration 0177 the trigger refuses a confirmed reschedule.
 * One refused row must not block the batch of the other fixtures, and the refusal is counted. */
describe("insertDrafts with a guard refusal", () => {
  const draft = (id: string) => ({ match_id: id, model_version: "elo-series-v1/k24", model_role: "champion" as const,
    team1_id: "a", team2_id: "b", format: "BO3" as const, scheduled_at: "2026-11-14T08:00:00Z", data_cutoff_at: "2026-11-13T00:00:00Z",
    team1_prob: 0.6, chosen_team_id: "a", hashInput: id, coverage: {}, inputs: {} });
  it("records the accepted rows, counts the refused one by reason, and still throws on other errors", async () => {
    const { insertDrafts, shadowGuardRefusal } = await import("@/lib/shadow-forecasts.server");
    const stored: string[] = [];
    const db = { from: () => ({ upsert: (rows: any[]) => ({ select: async () => {
      if (rows.some(r => r.match_id === "postponed")) return { data: null, error: { code: "23514", message: "shadow_match_not_upcoming" } };
      stored.push(...rows.map(r => r.match_id));
      return { data: rows.map(() => ({ id: "x" })), error: null };
    } }) }) };
    const r = await insertDrafts(db, [draft("up1"), draft("postponed"), draft("up2")]);
    expect(r).toEqual({ recorded: 2, refused: 1, refusedByReason: { shadow_match_not_upcoming: 1 } });
    expect(stored).toEqual(["up1", "up2"]);
    expect(shadowGuardRefusal({ code: "23514", message: "shadow_after_kickoff" })).toBe("shadow_after_kickoff");
    expect(shadowGuardRefusal({ code: "57014", message: "canceling statement due to statement timeout" })).toBeNull();
    const broken = { from: () => ({ upsert: () => ({ select: async () => ({ data: null, error: { code: "57014", message: "timeout" } }) }) }) };
    await expect(insertDrafts(broken, [draft("up1")])).rejects.toMatchObject({ code: "57014" });
  });
});
