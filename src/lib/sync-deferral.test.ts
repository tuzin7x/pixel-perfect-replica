import { describe, expect, it } from "vitest";
import { RECONCILER_STAGE, deferralIssues } from "./sync-deferral";

describe("sync deferrals (operations review 2026-11-14)", () => {
  it("a heavy mode handing the final reconciler to the live job is not a failure, and says so", () => {
    for (const mode of ["rosters", "full", "history_daily", "history_2026", "history_cs2"]) {
      expect(deferralIssues(mode, [RECONCILER_STAGE])).toEqual({ issues: [], handedOffToLive: true });
    }
  });
  it("the live job deferring it is still partial (it is the last resort)", () => {
    expect(deferralIssues("live", [RECONCILER_STAGE])).toEqual({ issues: ["Adiado por limite de tempo: " + RECONCILER_STAGE], handedOffToLive: false });
  });
  it("any other deferred step stays an issue in every mode", () => {
    expect(deferralIssues("rosters", ["modelo", RECONCILER_STAGE]).issues).toEqual(["Adiado por limite de tempo: modelo"]);
    expect(deferralIssues("full", ["sinais Polymarket"])).toEqual({ issues: ["Adiado por limite de tempo: sinais Polymarket"], handedOffToLive: false });
    expect(deferralIssues("rosters", [])).toEqual({ issues: [], handedOffToLive: false });
  });
});
