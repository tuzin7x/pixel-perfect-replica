import { describe, expect, it } from "vitest";
import { siblingRows } from "./event-sibling-links.server";

const c = (n: number) => "0x" + String(n).padStart(64, "0");
const ev = {
  markets: [
    { conditionId: c(1), question: "Counter-Strike: A vs B (BO3) - Cup", outcomes: '["A","B"]' },
    { conditionId: c(2), question: "Counter-Strike: A vs B - Map 1 Winner", outcomes: '["A","B"]' },
    { conditionId: c(3), question: "Games Total: O/U 2.5", outcomes: ["Over", "Under"] },
    { conditionId: "bad", question: "x", outcomes: '["A","B"]' },
  ],
};

describe("event sibling links", () => {
  it("links the other markets of an event that holds a verified market of the fixture", () => {
    const rows = siblingRows(ev, "m1", new Set([c(1)]));
    expect(rows.map((r) => r.condition_id)).toEqual([c(2), c(3)]);
    expect(rows[1]).toEqual({ condition_id: c(3), match_id: "m1", outcome_0_condition: "Over", outcome_1_condition: "Under", market_name: "Games Total: O/U 2.5" });
  });
  it("links nothing when the event has no market of the fixture", () => {
    expect(siblingRows(ev, "m1", new Set([c(9)]))).toEqual([]);
    expect(siblingRows(null, "m1", new Set([c(1)]))).toEqual([]);
  });
});
