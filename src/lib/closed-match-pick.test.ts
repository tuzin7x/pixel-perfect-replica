import { describe, expect, it } from "vitest";
import { closedMatchPick, isClosedFixture, recordedOpenPick, NO_RECORDED_PICK, PICK_ABSTAINED, PICK_VOIDED } from "./closed-match-pick";
import type { FrozenBotOpinion } from "./frozen-bot-pick";

const now = Date.parse("2026-11-09T19:00:00Z");
const match = { id: "m1", team1_id: "t1", team2_id: "t2" };
const base: FrozenBotOpinion = {
  match_id: "m1", team1_id: "t1", team2_id: "t2", picked_team_id: "t1",
  scheduled_at: "2026-11-09T16:00:00Z", recorded_at: "2026-11-09T04:57:11Z",
  kind: "recorded_model", basis: "ensemble", outcome: "won", inputs: { probability1: 0.742058 },
};

describe("closedMatchPick", () => {
  it("renders the ledger pick with its frozen % and the result", () => {
    const r = closedMatchPick(base, match, "Alpha", "Beta", now);
    expect(r.visual).toMatchObject({ name: "Alpha", percent: 74.2, kind: "ensemble" });
    expect(r.note).toContain("acertou");
    expect(closedMatchPick({ ...base, outcome: "lost" }, match, "Alpha", "Beta", now).note).toContain("errou");
  });

  it("orients a swapped fixture to the current team order", () => {
    const r = closedMatchPick(base, { id: "m1", team1_id: "t2", team2_id: "t1" }, "Beta", "Alpha", now);
    expect(r.visual).toMatchObject({ name: "Alpha", percent: 74.2 });
  });

  it("never says Skippar: no row, void, abstention and legacy opinions get explicit labels", () => {
    expect(closedMatchPick(null, match, "A", "B", now)).toEqual({ visual: null, label: NO_RECORDED_PICK, note: null });
    expect(closedMatchPick({ ...base, outcome: "void" }, match, "A", "B", now).label).toBe(PICK_VOIDED);
    expect(closedMatchPick({ ...base, outcome: "abstained", picked_team_id: null }, match, "A", "B", now).label).toBe(PICK_ABSTAINED);
    // Legacy preliminary opinion (no ledger basis): not shown as the 7x pick, same rule as botPickVisual.
    const legacy = closedMatchPick({ ...base, kind: "preliminary", basis: null }, match, "A", "B", now);
    expect(legacy.visual).toBeNull();
    expect(legacy.label).toBe(NO_RECORDED_PICK);
    // Recorded after kickoff: integrity fails, no pick.
    expect(closedMatchPick({ ...base, recorded_at: "2026-11-09T16:30:00Z" }, match, "A", "B", now).visual).toBeNull();
  });

  it("applies only to finished and cancelled fixtures", () => {
    expect(["finished", "cancelled"].every(isClosedFixture)).toBe(true);
    expect(["upcoming", "live", "postponed", null].some(isClosedFixture)).toBe(false);
  });
});

describe("recordedOpenPick (match page, before the dossier arrives)", () => {
  const open: FrozenBotOpinion = { ...base, outcome: "pending" };
  const before = Date.parse("2026-11-09T12:00:00Z");
  it("shows the pending ledger pick of an open fixture exactly as frozen", () => {
    expect(recordedOpenPick(open, match, "Alpha", "Beta", before)).toMatchObject({ name: "Alpha", percent: 74.2, kind: "ensemble" });
    expect(recordedOpenPick(open, { id: "m1", team1_id: "t2", team2_id: "t1" }, "Beta", "Alpha", before)).toMatchObject({ name: "Alpha" });
  });
  it("shows nothing early without a counted pending pick (the box waits for the dossier)", () => {
    expect(recordedOpenPick(null, match, "A", "B", before)).toBeNull();
    expect(recordedOpenPick({ ...open, picked_team_id: null, outcome: "abstained" }, match, "A", "B", before)).toBeNull();
    expect(recordedOpenPick({ ...open, outcome: "void" }, match, "A", "B", before)).toBeNull();
    expect(recordedOpenPick({ ...open, kind: "preliminary", basis: null }, match, "A", "B", before)).toBeNull();
    expect(recordedOpenPick({ ...open, recorded_at: "2026-11-09T16:30:00Z" }, match, "A", "B", before)).toBeNull();
  });
});
