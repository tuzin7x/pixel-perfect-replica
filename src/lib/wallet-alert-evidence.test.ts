import { describe, expect, it } from "vitest";
import { buildWalletMovementAlerts } from "./wallet-alert-evidence";

const base = Date.parse("2026-11-22T12:00:00Z");
const timestamp = (seconds: number) => new Date(base + seconds * 1000).toISOString();
const condition = `0x${"a".repeat(64)}`;
const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;

function trade(
  id: string,
  usd: number,
  seconds: number,
  patch: Record<string, unknown> = {},
) {
  return {
    id,
    wallet_id: "wallet-a",
    condition_id: condition,
    transaction_hash: hash(Number(id.replace(/\\D/g, "")) || 1),
    outcome_index: 0,
    outcome: "Team A",
    side: "BUY",
    value_usd: usd,
    size: usd * 2,
    price: 0.5,
    timestamp: timestamp(seconds),
    received_at: timestamp(seconds + 1),
    created_at: timestamp(seconds + 2),
    ...patch,
  };
}

const alerts = (rows: ReturnType<typeof trade>[]) =>
  buildWalletMovementAlerts(rows as Parameters<typeof buildWalletMovementAlerts>[0] extends readonly (infer T)[] ? T[] : never, base + 600_000, false);

describe("wallet alert ledger evidence", () => {
  it("deduplicates repeated identical fills before testing the $1000 threshold", () => {
    const first = trade("fill1", 400, 0);
    const second = trade("fill2", 400, 10);
    expect(alerts([first, second]).filter((a) => a.kind === "burst")).toHaveLength(0);
    expect(alerts([first, first, second]).filter((a) => a.kind === "burst")).toHaveLength(0);
    expect(alerts([trade("fill3", 1200, 0), trade("fill3", 1200, 0)]).filter((a) => a.kind === "large-buy")).toHaveLength(1);
  });

  it("quarantines conflicting fills reusing one evidence ID", () => {
    const first = trade("fill1", 1200, 0);
    const conflict = trade("fill1", 1600, 0, { transaction_hash: hash(4), size: 3200, value_usd: 1600 });
    expect(alerts([first, conflict]).filter((a) => a.kind === "large-buy")).toHaveLength(0);
    expect(alerts([conflict, first]).filter((a) => a.kind === "large-buy")).toHaveLength(0);
  });

  it("reports a side switch only with separate sale and purchase transactions", () => {
    const sale = trade("fill1", 1200, 0, { side: "SELL", outcome_index: 0 });
    const buy = trade("fill2", 1200, 10, { outcome_index: 1 });
    expect(alerts([sale, buy]).filter((a) => a.kind === "side-switch")).toHaveLength(1);
    expect(alerts([sale, { ...buy, transaction_hash: sale.transaction_hash }]).filter((a) => a.kind === "side-switch")).toHaveLength(0);
    expect(alerts([sale, { ...buy, wallet_id: "wallet-b" }]).filter((a) => a.kind === "side-switch")).toHaveLength(0);
  });
});
