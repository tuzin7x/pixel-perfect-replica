/**
 * Review 2026-11-14: the reconciler's `shadow_registro` step must put every guard refusal of the
 * champion/challenger recorder in the run's issues (R22: never silent). No other test called the real
 * `settleOfficialRecords`, so a broken wiring would pass unnoticed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const recordShadowForecasts = vi.fn(async () => ({ recorded: 2, refused: 1, refusedByReason: { shadow_match_not_upcoming: 1 } }));
vi.mock("@/lib/shadow-forecasts.server", () => ({ recordShadowForecasts }));
vi.mock("@/lib/pregame-opinions.server", () => ({
  recordPregameOpinions: vi.fn(async () => ({ recorded: 0, waitedForPriceRead: 0 })),
  snapshotPregameAnalyses: vi.fn(async () => 0),
}));

import { settleOfficialRecords } from "./settlement.server";

describe("settleOfficialRecords: shadow_registro", () => {
  // Order-independent: the call count is per test (third review round, 2026-11-14).
  beforeEach(() => recordShadowForecasts.mockClear());
  it("counts the recorded rows and logs each refusal as an issue", async () => {
    const out = await settleOfficialRecords({} as never, { skipSettle: true });
    expect(recordShadowForecasts).toHaveBeenCalledTimes(1);
    expect(out.shadowRecorded).toBe(2);
    expect(out.issues).toEqual(["shadow_registro: recusa do gatilho guard_shadow_forecast shadow_match_not_upcoming x1"]);
  });
  it("no refusal: no issue", async () => {
    recordShadowForecasts.mockResolvedValueOnce({ recorded: 3 } as never);
    const out = await settleOfficialRecords({} as never, { skipSettle: true });
    expect(recordShadowForecasts).toHaveBeenCalledTimes(1);
    expect(out.shadowRecorded).toBe(3);
    expect(out.issues).toEqual([]);
  });
});
