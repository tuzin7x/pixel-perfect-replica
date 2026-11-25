import { describe, expect, it } from "vitest";
import { clockMs, delayText, markBeforeScore, mergeLog, oddsMoveRow, tradeRow, type LogRow } from "./live-log";

describe("live log (owner 2026-11-25)", () => {
  it("prints milliseconds and the source delay", () => {
    expect(clockMs(Date.UTC(2026, 10, 25, 0, 14, 7, 412), "UTC")).toBe("00:14:07.412");
    expect(delayText({ id: "x", at: 10_840, srcAt: 10_000, kind: "dinheiro", text: "" })).toBe("+0,84 s");
    expect(delayText({ id: "x", at: 10_000, kind: "dinheiro", text: "" })).toBeNull();
  });
  it("logs odds moves of 2+ pp and a favourite flip", () => {
    expect(oddsMoveRow({ p: 0.5, at: 0 }, { p: 0.51, at: 1000 }, "A", "B")).toBeNull();
    const r = oddsMoveRow({ p: 0.48, at: 0 }, { p: 0.56, at: 12_000 }, "A", "B")!;
    expect(r.text).toBe("A 48% → 56% (+8 pp em 12 s) · A virou favorita");
    expect(r.tone).toBe("up");
  });
  it("flags a 5+ pp move in the 10 s before a round changed the score, not after", () => {
    const rows: LogRow[] = [
      { id: "o1", at: 1000, kind: "odds", text: "A 50% → 58% (+8 pp em 3 s)" },
      { id: "r1", at: 6000, kind: "placar", text: "Mapa 1 · round 5: A (3–2)" },
      { id: "o2", at: 8000, kind: "odds", text: "A 58% → 64% (+6 pp em 2 s)" },
    ];
    const out = markBeforeScore(rows);
    expect(out.find((r) => r.id === "o1")!.beforeScore).toBe(true);
    expect(out.find((r) => r.id === "o2")!.beforeScore).toBeUndefined();
  });
  it("merges newest first without duplicates and tags elite wallets", () => {
    const t = tradeRow({ id: "t1", ts: 5000, receivedAt: 6200, usd: 415, outcome: "Milk", side: "BUY", price: 0.78, wallet: "0x1234567890abcdef1234567890abcdef12345678", alias: "RN01", totalUsd: 830, role: "elite" });
    expect(t.text).toBe("👑 RN01 comprou US$ 415 em Milk a 78¢ · total US$ 830");
    expect(delayText(t)).toBe("+1,20 s");
    const m = mergeLog([t], [{ id: "a", at: 7000, kind: "placar", text: "x" }], [t]);
    expect(m.map((r) => r.id)).toEqual(["a", "fill:t1"]);
  });
});
