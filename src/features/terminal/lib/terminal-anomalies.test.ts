import { describe, expect, it } from "vitest";
import { aggregateTerminalAnomalies, terminalAlertTitle } from "./terminal-anomalies";
const row = {
  condition_id: "condition",
  match_id: null,
  wallet_id: "wallet",
  score: 38,
  detected_at: "2026-11-21T10:00:00Z",
  anomaly_type: "large_trade",
};

describe("ranking from recorded individual alerts", () => {
  it("does not turn alert records into a match without evidence", () => {
    expect(aggregateTerminalAnomalies([{ ...row, id: "1" }], [])).toEqual([]);
    expect(
      aggregateTerminalAnomalies(
        [{ ...row, id: "1", match_id: "first" }],
        [
          { condition_id: "condition", match_id: "first" },
          { condition_id: "condition", match_id: "second" },
        ],
      ),
    ).toEqual([]);
    expect(
      aggregateTerminalAnomalies(
        [{ ...row, id: "1", match_id: "first" }],
        [{ condition_id: "condition", match_id: "second" }],
      ),
    ).toEqual([]);
  });
  it("ranks by the strongest alert, without adding overlapping trade counts", () => {
    const links = [{ condition_id: "condition", match_id: "match" }];
    const rows = [
      { ...row, id: "1" },
      { ...row, id: "2", score: 76 },
      { ...row, id: "3", wallet_id: "other" },
    ];
    expect(aggregateTerminalAnomalies(rows, links)).toEqual([
      {
        match_id: "match",
        score: 76,
        alert_count: 3,
        wallet_count: 2,
        calculated_at: row.detected_at,
        anomaly_types: ["large_trade"],
      },
    ]);
  });
});

describe("specific titles for documented movement sequences", () => {
  it("names the exact recorded sold and bought outcomes when both exist", () => {
    expect(terminalAlertTitle({
      anomaly_type: "position_change",
      details: { movementKind: "side-switch", soldOutcome: "WBT", boughtOutcome: "Phantom" },
    })).toBe("Vendeu WBT → comprou Phantom");
  });
  it("does not invent an outcome or mislabel an unrelated position change", () => {
    expect(terminalAlertTitle({
      anomaly_type: "position_change", details: { movementKind: "side-switch" },
    })).toBe("Venda seguida de compra do outro resultado");
    expect(terminalAlertTitle({
      anomaly_type: "position_change", details: { movementKind: "accumulated-entry" },
    })).toBe("Mudança de posição");
    expect(terminalAlertTitle({ anomaly_type: "large_trade" })).toBe("Operação grande");
  });
});
