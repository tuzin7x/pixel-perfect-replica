import { describe, expect, it } from "vitest";
import { relevantTerminalTrades, individualTransactionAnalysis, terminalMovementEvidence } from "./terminal-transaction-evidence";
import { analyzeLargeMovements, type LargeWalletTrade } from "@/features/terminal/lib/terminal-large-movements";
const condition = `0x${"a".repeat(64)}`;
const asOf = Date.parse("2026-11-22T12:10:00Z");
const fill = (id: string, usd: number, seconds = 0, patch: Partial<LargeWalletTrade> = {}): LargeWalletTrade => ({
  id, wallet_id: "wallet", condition_id: condition, side: "BUY", outcome_index: 0, outcome: "A",
  size: usd * 2, price: 0.5, value_usd: usd, timestamp: new Date(asOf-60000+seconds*1000).toISOString(), ...patch,
});
describe("individual $1000 transaction evidence", () => {
  it("uses dollars, not shares; includes exactly $1000 and excludes $999.99 and $10", () => {
    expect(relevantTerminalTrades([fill("equal",1000),fill("below",999.99),fill("tiny",10)],asOf).map(r=>r.id)).toEqual(["equal"]);
    expect(relevantTerminalTrades([fill("shares",500)],asOf)).toEqual([]);
  });
  it("does not qualify the default dashboard through accumulated small entries", () => {
    const rows=[fill("a",600),fill("b",600,1)];
    expect(individualTransactionAnalysis(analyzeLargeMovements(rows,1000,asOf),1000).wallets.size).toBe(0);
  });
  it("preserves configurable thresholds without discarding stored reconstruction rows", () => {
    expect(relevantTerminalTrades([fill("a",1000),fill("b",1500)],asOf,1500).map(r=>r.id)).toEqual(["b"]);
  });
  it("does not promote inconsistent canonical values or future fills", () => {
    expect(relevantTerminalTrades([fill("bad",1000,0,{price:0.1}),fill("future",1000,120)],asOf)).toEqual([]);
  });
  it("requires a sale then opposite binary buy by the same wallet in the same market", () => {
    const rows=[fill("sale",1000,0,{side:"SELL"}),fill("buy",1200,1,{outcome_index:1,outcome:"B"})];
    const movement=analyzeLargeMovements(rows,1000,asOf).movements.find(m=>m.kind==="side-switch");
    expect(movement).toBeDefined(); if(!movement) throw new Error("switch missing");
    expect(terminalMovementEvidence(movement,rows,asOf).verified).toBe(true);
    for(const patch of [{wallet_id:"other"},{condition_id:`0x${"b".repeat(64)}`},{outcome_index:0},{timestamp:rows[0]?.timestamp??""}])
      expect(terminalMovementEvidence(movement,[rows[0] as LargeWalletTrade,{...rows[1] as LargeWalletTrade,...patch}],asOf).verified).toBe(false);
    expect(terminalMovementEvidence(movement,rows.slice(1),asOf).verified).toBe(false);
  });
  it("does not call different outcomes in nonbinary markets opposite", () => {
    expect(analyzeLargeMovements([fill("s",1000,0,{side:"SELL"}),fill("b",1000,1,{outcome_index:2})],1000,asOf).movements.filter(m=>m.kind==="side-switch")).toEqual([]);
  });
});