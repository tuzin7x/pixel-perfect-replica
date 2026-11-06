import { describe, expect, it } from "vitest";
import { canonicalLine, dayText, sealDay, sealableUntil, LEDGER_GENESIS, sha256 } from "./ledger-digest";

const row = (id: string, at: string, p?: number) => ({ id, match_id: "m" + id, team1_id: "a", team2_id: "b", picked_team_id: "a",
  kind: "recorded_model", basis: "model", scheduled_at: "2026-11-05T12:00:00Z", recorded_at: at, inputs: p == null ? {} : { probability1: p } });
describe("public ledger digest", () => {
  it("builds a fixed canonical line without the outcome", () => {
    expect(canonicalLine(row("1", "2026-11-04T10:00:00Z", 0.62))).toBe("1|m1|a|b|a|recorded_model|model|2026-11-05T12:00:00.000Z|2026-11-04T10:00:00.000Z|0.620000");
  });
  it("is order independent and chains from the genesis", async () => {
    const a = row("1", "2026-11-04T10:00:00Z"), b = row("2", "2026-11-04T11:00:00Z");
    expect(dayText([b, a])).toBe(dayText([a, b]));
    const s = await sealDay("2026-11-04", [a, b], null);
    expect(s.digest).toBe(await sha256(dayText([a, b])));
    expect(s.chain).toBe(await sha256(LEDGER_GENESIS + ":" + s.digest));
    const edited = await sealDay("2026-11-04", [a, { ...b, picked_team_id: "b" }], null);
    expect(edited.digest).not.toBe(s.digest);
  });
  it("seals a day only after all its fixtures started", () => {
    expect(sealableUntil(Date.parse("2026-11-06T13:00:00Z"))).toBe("2026-11-04");
  });
});
