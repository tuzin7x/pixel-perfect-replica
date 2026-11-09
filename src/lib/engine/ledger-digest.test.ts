import { describe, expect, it } from "vitest";
import { anchorAppend, ANCHOR_HEADER, canonicalLine, dayText, outcomeDayText, outcomeLine, parseAnchorCsv, sealDay, sealOutcomeDay,
  sealableUntil, LEDGER_GENESIS, OUTCOME_LEDGER_GENESIS, sha256 } from "./ledger-digest";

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

describe("result chain (second, independent)", () => {
  const out = (id: string, at: string, outcome = "won", winner: string | null = "a") => ({ id, outcome, winner_team_id: winner, settled_at: at });
  it("builds id|outcome|winner|settled_at lines, sorted by settled_at then id", () => {
    expect(outcomeLine(out("1", "2026-11-04T10:00:00.08+00:00"))).toBe("1|won|a|2026-11-04T10:00:00.080Z");
    expect(outcomeLine(out("2", "2026-11-04T11:00:00Z", "void", null))).toBe("2|void||2026-11-04T11:00:00.000Z");
    const a = out("b", "2026-11-04T10:00:00Z"), b = out("a", "2026-11-04T10:00:00Z"), c = out("c", "2026-11-04T09:00:00Z");
    expect(outcomeDayText([a, b, c]).split("\n").map((l) => l[0])).toEqual(["c", "a", "b"]);
  });
  it("chains from its own genesis and detects an edited result", async () => {
    const rows = [out("1", "2026-11-04T10:00:00Z"), out("2", "2026-11-04T11:00:00Z", "lost", "b")];
    const s = await sealOutcomeDay("2026-11-04", rows, null);
    expect(s.prevChain).toBe(OUTCOME_LEDGER_GENESIS);
    expect(s.chain).toBe(await sha256(OUTCOME_LEDGER_GENESIS + ":" + s.digest));
    const edited = await sealOutcomeDay("2026-11-04", [rows[0]!, { ...rows[1]!, outcome: "won" }], null);
    expect(edited.digest).not.toBe(s.digest);
    const next = await sealOutcomeDay("2026-11-05", [], s.chain);
    expect(next.digest).toBe(await sha256(""));
    expect(next.chain).toBe(await sha256(s.chain + ":" + next.digest));
  });
});

describe("external anchor", () => {
  const publish = async (texts: string[], genesis = LEDGER_GENESIS) => {
    let prev = genesis;
    const out = [];
    for (let i = 0; i < texts.length; i++) {
      const digest = await sha256(texts[i]!), chain = await sha256(prev + ":" + digest);
      out.push({ day: `2026-11-0${i + 3}`, digest, chain, prev_chain: prev, recomputedDigest: digest });
      prev = chain;
    }
    return out;
  };
  const rowsOf = (xs: { day: string; digest: string; chain: string }[]) => xs.map(({ day, digest, chain }) => ({ day, digest, chain }));
  it("appends only the days not anchored yet", async () => {
    const pub = await publish(["a", "b", "c"]);
    expect(await anchorAppend(pub, rowsOf(pub.slice(0, 1)), LEDGER_GENESIS)).toEqual({ ok: true, append: rowsOf(pub.slice(1)) });
  });
  it("refuses a public text that no longer matches its seal", async () => {
    const pub = await publish(["a", "b"]);
    pub[1]!.recomputedDigest = await sha256("b editado");
    expect(await anchorAppend(pub, [], LEDGER_GENESIS)).toMatchObject({ ok: false, day: "2026-11-04" });
  });
  it("refuses a published chain that changed after it was anchored, or lost a day", async () => {
    const pub = await publish(["a", "b"]);
    const rewritten = await publish(["a", "b2"]);
    expect(await anchorAppend(rewritten, rowsOf(pub), LEDGER_GENESIS)).toMatchObject({ ok: false, day: "2026-11-04" });
    expect(await anchorAppend(pub.slice(0, 1), rowsOf(pub), LEDGER_GENESIS)).toMatchObject({ ok: false, day: "2026-11-04" });
  });
  it("refuses a broken link and parses the CSV", async () => {
    const pub = await publish(["a", "b"]);
    pub[1]!.prev_chain = "x";
    expect(await anchorAppend(pub, [], LEDGER_GENESIS)).toMatchObject({ ok: false, reason: "elo anterior não confere" });
    expect(parseAnchorCsv(ANCHOR_HEADER + "\n2026-11-03,d,c\n")).toEqual([{ day: "2026-11-03", digest: "d", chain: "c" }]);
  });
});
