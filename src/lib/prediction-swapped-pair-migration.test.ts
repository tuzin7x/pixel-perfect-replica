import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { snapshotPairOrientation, snapshotTeam1Outcome } from "./engine/forecast-integrity";

// Bug review 2026-11-10: migration 0162 lets `protect_prediction` resolve a
// forecast whose SAME two teams the provider moved to the other slots, scored
// from the snapshot's team 1. The SQL mirrors the TS rule; these checks fail
// when one side changes without the other. Behaviour: scripts/db-guards
// (10_shadow_pred.sql, cases `pred:swap_*` and `pred:reassigned_*`).
const DIR = "drizzle/migrations";
const sql = (f: string) => readFileSync(`${DIR}/${f}`, "utf8");
const body = (text: string) => {
  const from = text.indexOf("CREATE OR REPLACE FUNCTION public.protect_prediction()");
  const to = text.indexOf("\n$$;", from);
  if (from < 0 || to < 0) throw new Error("protect_prediction not found");
  return text.slice(from, to);
};
const m110 = sql("0110_shadow_prediction_guards.sql");
const m162 = sql("0162_prediction_swapped_pair.sql");

describe("0162: protect_prediction accepts the same pair in swapped slots", () => {
  it("changes ONLY the pair check and the side of the score, nothing else of 0110", () => {
    const expected = body(m110)
      .replace("  snap_kick timestamptz;\n", "  snap_kick timestamptz;\n  snap_t1 text;\n  snap_t2 text;\n")
      .replace(
        "  IF (OLD.inputs_snapshot->>'team1Id') IS DISTINCT FROM m.team1_id::text\n" +
        "     OR (OLD.inputs_snapshot->>'team2Id') IS DISTINCT FROM m.team2_id::text\n",
        "  snap_t1 := OLD.inputs_snapshot->>'team1Id';\n" +
        "  snap_t2 := OLD.inputs_snapshot->>'team2Id';\n" +
        "  -- Same two teams in either slot order (snapshotPairOrientation); a third team never.\n" +
        "  IF snap_t1 IS NULL OR snap_t2 IS NULL OR snap_t1 = snap_t2\n" +
        "     OR m.team1_id IS NULL OR m.team2_id IS NULL\n" +
        "     OR NOT ((snap_t1 = m.team1_id::text AND snap_t2 = m.team2_id::text) OR\n" +
        "             (snap_t1 = m.team2_id::text AND snap_t2 = m.team1_id::text))\n",
      )
      .replace(
        "  y := CASE WHEN m.winner_team_id = m.team1_id THEN 1 ELSE 0 END;\n",
        "  -- The frozen probability is the snapshot's team 1 (snapshotTeam1Outcome), never slot 1.\n" +
        "  y := CASE WHEN m.winner_team_id::text = snap_t1 THEN 1 ELSE 0 END;\n",
      );
    expect(expected).not.toBe(body(m110));
    expect(body(m162)).toBe(expected);
  });

  it("is idempotent, writes no row and reloads the PostgREST schema", () => {
    const code = (text: string) => text.split("\n").filter((l) => l.trim() && !l.trimStart().startsWith("--")).join("\n");
    expect(code(m162)).toMatch(/^CREATE OR REPLACE FUNCTION public\.protect_prediction\(\)/);
    // No data statement outside the function, and none on `predictions` inside it.
    const outside = code(m162.replace(body(m162), ""));
    expect(outside).not.toMatch(/\b(UPDATE|INSERT|DELETE|TRUNCATE|DROP|ALTER|CREATE)\b/i);
    expect(body(m162)).not.toMatch(/\b(UPDATE|INSERT INTO|DELETE FROM)\s+(public\.)?predictions\b/i);
    expect(outside).toContain("REVOKE EXECUTE ON FUNCTION public.protect_prediction() FROM PUBLIC, anon, authenticated;");
    expect(m162.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("the TS reference decides the same cases the SQL condition encodes", () => {
    const snap = { team1Id: "a", team2Id: "b" };
    expect(snapshotPairOrientation(snap, "a", "b")).toBe("same");
    expect(snapshotPairOrientation(snap, "b", "a")).toBe("swapped");
    for (const [t1, t2] of [["a", "c"], ["c", "a"], ["c", "b"], ["b", "c"], ["a", null], [null, "b"]])
      expect(snapshotPairOrientation(snap, t1, t2)).toBeNull();
    expect(snapshotPairOrientation({ team1Id: "a", team2Id: "a" }, "a", "a")).toBeNull(); // snap_t1 = snap_t2
    expect([snapshotTeam1Outcome(snap, "a"), snapshotTeam1Outcome(snap, "b")]).toEqual([1, 0]); // y by snap_t1
  });

  it("the newest migration that defines protect_prediction is in the behaviour test list", () => {
    const newest = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()
      .filter((f) => sql(f).includes("FUNCTION public.protect_prediction()")).pop();
    // 0162 or a later redefinition (which must then also enter the list below).
    expect(newest! >= "0162_").toBe(true);
    const listed = readFileSync("scripts/db-guards/migrations.list", "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
    expect(listed).toContain(newest!.slice(0, 4));
    // Order matters: the newer definition must be applied after 0110.
    expect(listed.indexOf("0162")).toBeGreaterThan(listed.indexOf("0110"));
  });
});
