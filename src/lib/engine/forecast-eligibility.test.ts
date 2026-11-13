import { describe, expect, it } from "vitest";
import { forecastUsable } from "./forecast-eligibility";

const row = { outcome: "pending", format: "BO3", scheduled_at: "2026-11-14T18:00:00Z", created_at: "2026-11-14T10:00:00Z",
  data_cutoff_at: "2026-11-13T10:00:00Z", team1_prob: 0.62 };
const fx = { format: "BO3", scheduled_at: "2026-11-14T18:00:00Z", status: "upcoming" };

describe("forecastUsable (audit A5)", () => {
  it("repro: a void BO3 of 10/11 is never the candidate of a BO1 on 14/11 with the same teams", () => {
    const old = { outcome: "void", format: "BO3", scheduled_at: "2026-11-10T18:00:00Z", created_at: "2026-11-10T09:00:00Z", data_cutoff_at: "2026-11-09T09:00:00Z", team1_prob: 0.7 };
    expect(forecastUsable(old, { format: "BO1", scheduled_at: "2026-11-14T18:00:00Z", status: "upcoming" })).toBe(false);
    // even with the same format, a 4-day move is outside the +-6 h rule
    expect(forecastUsable({ ...old, outcome: "pending" }, { format: "BO3", scheduled_at: "2026-11-14T18:00:00Z", status: "upcoming" })).toBe(false);
  });
  it("accepts the matching pending forecast", () => expect(forecastUsable(row, fx)).toBe(true));
  it("accepts a kickoff moved within 6 h when recorded before both starts", () => {
    expect(forecastUsable(row, { ...fx, scheduled_at: "2026-11-14T21:00:00Z" })).toBe(true);
    expect(forecastUsable(row, { ...fx, scheduled_at: "2026-11-15T01:00:00Z" })).toBe(false);
    expect(forecastUsable(row, { ...fx, scheduled_at: "2026-11-14T09:00:00Z" })).toBe(false); // moved before the recording
  });
  it("rejects a different format, bad probability, post-kickoff or cutoff after recording", () => {
    expect(forecastUsable(row, { ...fx, format: "BO1" })).toBe(false);
    expect(forecastUsable({ ...row, team1_prob: 1 }, fx)).toBe(false);
    expect(forecastUsable({ ...row, team1_prob: "x" }, fx)).toBe(false);
    expect(forecastUsable({ ...row, created_at: "2026-11-14T18:30:00Z" }, fx)).toBe(false);
    expect(forecastUsable({ ...row, data_cutoff_at: "2026-11-14T11:00:00Z" }, fx)).toBe(false);
  });
  it("new decision needs an unsettled row; a historical read (live/finished) keeps the settled one", () => {
    expect(forecastUsable({ ...row, outcome: "settled" }, fx)).toBe(false);
    expect(forecastUsable({ ...row, outcome: "settled" }, { ...fx, status: "finished" })).toBe(true);
    expect(forecastUsable({ ...row, outcome: "void" }, { ...fx, status: "finished" })).toBe(false);
  });
});
