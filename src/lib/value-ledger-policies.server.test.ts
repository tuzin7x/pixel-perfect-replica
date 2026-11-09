import { describe, expect, it } from "vitest";
import { paperRow, policiesDue, refFromTicks, type EntryBook } from "./value-ledger.server";

const now = Date.parse("2026-11-09T12:00:00Z");
const o = { id: "op", match_id: "m", team1_id: "a", team2_id: "b", picked_team_id: "a", basis: "ml", inputs: { probability1: 0.6 } };
const book = (over: Partial<EntryBook> = {}): EntryBook => ({ s1: { ask: 0.52, bid: 0.50 }, s2: { ask: 0.50, bid: 0.48 },
  observedAt: "2026-11-09T11:58:00Z", marketId: "pm", source: "live_book", size1: 300, size2: 200, ...over });

describe("paper entry policies and line movement", () => {
  const ref = { mid: 0.54, at: "2026-11-09T08:00:00Z" }; // picked side mid now 0.51: 3 pp against
  it("first sight records the move but keeps the registered rule (no line guard)", () => {
    const r = paperRow(o, book(), now, { ref })!;
    expect(r).toMatchObject({ entry_policy: "first_sight", flag: null, would_bet: true, line_ref_mid: 0.54, line_ref_at: ref.at });
    expect(r.line_move).toBeCloseTo(-0.03, 12);
  });
  it("late window refuses a bet with the line >= 2 pp against the pick", () => {
    expect(paperRow(o, book(), now, { policy: "late_window", ref })).toMatchObject({ entry_policy: "late_window", flag: "line_against",
      would_bet: false, kelly_stake: 0 });
    // Line in our favour (or no reference): normal rules.
    expect(paperRow(o, book(), now, { policy: "late_window", ref: { mid: 0.49, at: ref.at } })).toMatchObject({ flag: null, would_bet: true });
    expect(paperRow(o, book(), now, { policy: "late_window" })).toMatchObject({ flag: null, would_bet: true, line_move: null, line_ref_mid: null });
  });
  it("orients the move to the picked side", () => {
    const r = paperRow({ ...o, picked_team_id: "b", inputs: { probability1: 0.45 } }, book(), now, { ref: { mid: 0.47, at: ref.at } })!;
    expect(r.line_move).toBeCloseTo(0.49 - 0.47, 12);
  });
  it("is due once per policy; the late window only at T-90..T-33 min", () => {
    const kick = now + 60 * 60_000;
    expect(policiesDue(new Set(), now + 5 * 3600_000, now)).toEqual(["first_sight"]);
    expect(policiesDue(new Set(), kick, now)).toEqual(["first_sight", "late_window"]);
    expect(policiesDue(new Set(["first_sight"]), kick, now)).toEqual(["late_window"]);
    expect(policiesDue(new Set(["first_sight", "late_window"]), kick, now)).toEqual([]);
    expect(policiesDue(new Set(["first_sight"]), now + 31 * 60_000, now)).toEqual([]);
  });
  it("reference from ticks: last tradeable same-orientation tick at most 30 min before the pick", () => {
    const t = (observed_at: string, over: object = {}) => ({ match_id: "m", market_id: "pm", observed_at, team1_id: "a", team2_id: "b",
      team1_ask: 0.56, team1_bid: 0.54, team2_ask: 0.46, team2_bid: 0.44, tradeable: true, ...over });
    const op = { team1_id: "a", team2_id: "b", picked_team_id: "a", recorded_at: "2026-11-09T08:00:00Z" };
    expect(refFromTicks([t("2026-11-09T07:40:00Z"), t("2026-11-09T07:55:00Z", { team1_ask: 0.6, team1_bid: 0.58 })], op))
      .toEqual({ mid: 0.59, at: "2026-11-09T07:55:00Z" });
    expect(refFromTicks([t("2026-11-09T08:05:00Z")], op)).toBeNull();          // after the pick
    expect(refFromTicks([t("2026-11-09T07:20:00Z")], op)).toBeNull();          // too old
    expect(refFromTicks([t("2026-11-09T07:55:00Z", { team1_id: "b", team2_id: "a" })], op)).toBeNull(); // swapped
    expect(refFromTicks([t("2026-11-09T07:55:00Z", { tradeable: false })], op)).toBeNull();
    expect(refFromTicks([t("2026-11-09T07:55:00Z")], { ...op, picked_team_id: "b" })).toEqual({ mid: 0.45, at: "2026-11-09T07:55:00Z" });
  });
});
