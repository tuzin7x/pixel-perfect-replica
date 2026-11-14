/**
 * Reads behind the first screen (performance v2, 2026-11-10). `readOpenOpinions` feeds the picks
 * shown with the first screen of the Painel: only ledger rows STILL WAITING for a result, of
 * the recent window, by fixture. A settled, void or abstained row never comes through it.
 */
import { describe, expect, it } from "vitest";
import { fakeDb } from "@/test/fake-postgrest";
import { OPEN_OPINIONS_BACK_MS, OPEN_OPINIONS_LIMIT, readMatchOpinion, readOpenOpinions } from "./board-readers";

const NOW = Date.parse("2026-11-10T15:00:00Z");
const id = (n: number) => `${String(n).padStart(8, "0")}-19a0-46cf-9b6c-c128e4e2f40a`;
const row = (n: number, over: Record<string, unknown> = {}) => ({
  match_id: id(n), team1_id: "t1", team2_id: "t2", picked_team_id: "t2",
  scheduled_at: "2026-11-10T18:00:00Z", recorded_at: "2026-11-09T18:03:11Z",
  kind: "recorded_model", basis: "model", outcome: "pending", probability1: 0.306, consensusP1: 0.31,
  ...over,
});

describe("readOpenOpinions", () => {
  it("returns only rows still pending: settled, void and abstained rows of the same window stay out", async () => {
    const { db, calls } = fakeDb({ pregame_opinions: [
      row(1),
      row(2, { outcome: "won" }),
      row(3, { outcome: "lost" }),
      row(4, { outcome: "void" }),
      row(5, { outcome: "abstained", picked_team_id: null }),
      row(6, { scheduled_at: "2026-11-10T20:00:00Z", picked_team_id: "t1" }),
    ] });
    const out = await readOpenOpinions(db, NOW);
    expect(Object.keys(out).sort()).toEqual([id(1), id(6)]);
    expect(out[id(1)]).toEqual({
      match_id: id(1), team1_id: "t1", team2_id: "t2", picked_team_id: "t2",
      scheduled_at: "2026-11-10T18:00:00Z", recorded_at: "2026-11-09T18:03:11Z",
      kind: "recorded_model", basis: "model", outcome: "pending",
      inputs: { probability1: 0.306, consensusP1: 0.31, gateReason: null, unavailable: null },
    });
    expect(calls).toEqual({ pregame_opinions: 1 });
  });

  it("keeps the recent window only (kickoff up to 36 h ago) and at most the board's limit", async () => {
    const edge = new Date(NOW - OPEN_OPINIONS_BACK_MS).toISOString();
    const before = new Date(NOW - OPEN_OPINIONS_BACK_MS - 1000).toISOString();
    const { db } = fakeDb({ pregame_opinions: [row(1, { scheduled_at: edge }), row(2, { scheduled_at: before })] });
    expect(Object.keys(await readOpenOpinions(db, NOW))).toEqual([id(1)]);
    const many = Array.from({ length: OPEN_OPINIONS_LIMIT + 20 }, (_, i) => row(i + 1));
    expect(Object.keys(await readOpenOpinions(fakeDb({ pregame_opinions: many }).db, NOW))).toHaveLength(OPEN_OPINIONS_LIMIT);
  });

  it("a database error is an error (the caller falls back), never an empty answer", async () => {
    const failing = { from: () => {
      const b: any = { select: () => b, eq: () => b, gte: () => b, order: () => b, limit: () => b, abortSignal: () => b,
        then: (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "JWT expired" } }).then(res) };
      return b;
    } } as any;
    await expect(readOpenOpinions(failing, NOW)).rejects.toThrow("Falha ao consultar os palpites registrados.");
  });
});

describe("readMatchOpinion", () => {
  it("is the fixture's one ledger row whatever its outcome (the match page shows settled picks too)", async () => {
    const { db, calls } = fakeDb({ pregame_opinions: [row(1, { outcome: "won" }), row(2)] });
    expect(await readMatchOpinion(db, id(1))).toMatchObject({ match_id: id(1), outcome: "won", inputs: { probability1: 0.306 } });
    expect(await readMatchOpinion(db, id(9))).toBeNull();
    // a malformed id is "not found" without a request
    const before = calls["pregame_opinions"];
    expect(await readMatchOpinion(db, "not-a-uuid")).toBeNull();
    expect(calls["pregame_opinions"]).toBe(before);
  });
});
