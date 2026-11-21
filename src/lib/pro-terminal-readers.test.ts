import { describe, expect, it, vi } from "vitest";
import { readUnresolvedWalletAnomalies, type Db } from "./pro-terminal-readers";

function databaseWithResponse(data: unknown, error: unknown = null) {
  const eq = vi.fn().mockResolvedValue({ data, error });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  return { db: { from } as unknown as Db, from, select, eq };
}

describe("wallet anomaly reader", () => {
  it("unwraps database rows so the wallet page can map wallet IDs", async () => {
    const rows = [{ wallet_id: "wallet-a", score: 80 }, { wallet_id: "wallet-b", score: 30 }];
    const { db, from, select, eq } = databaseWithResponse(rows);
    const result = await readUnresolvedWalletAnomalies(db);
    expect(result.map((row) => row.wallet_id)).toEqual(["wallet-a", "wallet-b"]);
    expect(from).toHaveBeenCalledWith("trade_anomalies");
    expect(select).toHaveBeenCalledWith("wallet_id, score");
    expect(eq).toHaveBeenCalledWith("resolved", false);
  });

  it("returns an empty array when no rows are available", async () => {
    const { db } = databaseWithResponse(null);
    expect(await readUnresolvedWalletAnomalies(db)).toEqual([]);
  });

  it("propagates database failures instead of treating them as zero anomalies", async () => {
    const error = { message: "permission denied", code: "42501" };
    const { db } = databaseWithResponse(null, error);
    await expect(readUnresolvedWalletAnomalies(db)).rejects.toEqual(error);
  });
});