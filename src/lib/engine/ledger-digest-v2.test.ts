import { describe, expect, it } from "vitest";
import {
  canonicalJson, canonicalLine, canonicalLineV2, dayText, dayTextV2, LEDGER_GENESIS, LEDGER_V2_GENESIS, LEDGER_V2_START,
  sealDay, sealDayV2, sha256, type LedgerRow,
} from "./ledger-digest";

const row = (id: string, recorded: string, inputs: unknown): LedgerRow => ({
  id, match_id: "m1", team1_id: "a", team2_id: "b", picked_team_id: "a", kind: "recorded_model", basis: "model",
  scheduled_at: "2026-11-09T12:00:00Z", recorded_at: recorded, inputs,
});

describe("canonicalJson", () => {
  it("sorts keys at every level and has no spaces", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe('{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}');
  });
  it("is independent of key insertion order", () => {
    expect(canonicalJson({ x: 1, y: { p: true, q: null } })).toBe(canonicalJson({ y: { q: null, p: true }, x: 1 }));
  });
  it("maps non-finite numbers and undefined to JSON-compatible values", () => {
    expect(canonicalJson({ a: Number.NaN, b: undefined, c: [undefined] })).toBe('{"a":null,"c":[null]}');
    expect(canonicalJson(null)).toBe("null");
    expect(canonicalJson(undefined)).toBe("null");
  });
});

describe("pick chain v2", () => {
  const inputs = { probability1: 0.62, eloSource: "champion", redFlags: { roster: false }, policyVersion: "p6-2026-11-09" };
  it("appends the SHA-256 of the canonical inputs to the unchanged v1 line", async () => {
    const r = row("1", "2026-11-08T10:00:00Z", inputs);
    const line = await canonicalLineV2(r);
    expect(line.startsWith(canonicalLine(r) + "|")).toBe(true);
    expect(line.split("|").at(-1)).toBe(await sha256(canonicalJson(inputs)));
    expect(line.split("|").at(-1)).toMatch(/^[0-9a-f]{64}$/);
  });
  it("a change in ANY frozen input breaks the v2 seal, while v1 only sees probability1", async () => {
    const a = [row("1", "2026-11-08T10:00:00Z", inputs)];
    const b = [row("1", "2026-11-08T10:00:00Z", { ...inputs, eloSource: "edited" })];
    expect(dayText(a)).toBe(dayText(b));
    expect(await dayTextV2(a)).not.toBe(await dayTextV2(b));
    expect((await sealDayV2("2026-11-08", a, null)).digest).not.toBe((await sealDayV2("2026-11-08", b, null)).digest);
  });
  it("same order as v1 (recorded_at, then id) and its own genesis", async () => {
    const rows = [row("2", "2026-11-08T10:00:00Z", {}), row("1", "2026-11-08T10:00:00Z", { k: 1 }), row("0", "2026-11-08T11:00:00Z", null)];
    const text = await dayTextV2(rows);
    expect(text.split("\n").map((l) => l.split("|")[0])).toEqual(["1", "2", "0"]);
    const s = await sealDayV2("2026-11-08", rows, null);
    expect(s.prevChain).toBe(LEDGER_V2_GENESIS);
    expect(LEDGER_V2_GENESIS).not.toBe(LEDGER_GENESIS);
    expect(s.chain).toBe(await sha256(LEDGER_V2_GENESIS + ":" + (await sha256(text))));
    // v1 of the same rows is a different chain.
    expect((await sealDay("2026-11-08", rows, null)).chain).not.toBe(s.chain);
  });
  it("starts on a day v1 had not sealed when v2 was written (2026-11-07 was the last v1 seal)", () => {
    expect(LEDGER_V2_START).toBe("2026-11-08");
  });
});
