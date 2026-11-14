import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COHORT_CHAMPION, DATASET_FIX, PLAYERS_SHADOW, type CohortRow, orientToRow, pairPlayersWithBase, pairWithChampion, postFixCohort, postFixExclusion, runOf } from "./post-fix-cohort";

const POST = String(DATASET_FIX.firstPostFixRunId), PRE = String(DATASET_FIX.lastPreFixRunId);
const run = (runId: string | number | null, codeSha = "cdc34427c40c") => ({ run: { runId, codeSha, dataHash: "2c7c39f04a8bc5b6" } });
const row = (o: Partial<CohortRow> & Pick<CohortRow, "match_id" | "model_version" | "created_at">): CohortRow =>
  ({ team1_id: "a", team2_id: "b", team1_prob: 0.6, outcome: "settled", team1_won: true, settled_at: "2026-11-16T10:00:00Z", inputs: run(POST), ...o });
const deepFreeze = <T>(x: T): T => { if (x && typeof x === "object") { Object.values(x).forEach(deepFreeze); Object.freeze(x); } return x; };

describe("post-fix cohort: provenance decides, never the name (amendment 2026-11-14)", () => {
  it("time boundary: a row recorded before the fixed deployment was served is out, at the instant is in", () => {
    const at = Date.parse(DATASET_FIX.newServedAt);
    expect(postFixExclusion({ created_at: new Date(at - 1).toISOString(), inputs: run(POST) })).toBe("gravada_antes_da_publicacao");
    expect(postFixExclusion({ created_at: new Date(at).toISOString(), inputs: run(POST) })).toBeNull();
    expect(Date.parse(DATASET_FIX.oldServedAt)).toBeLessThan(at);
  });

  it("run boundary: the dataset is read at the START of a run, so a pre-fix run is out even if it recorded later", () => {
    const late = "2026-11-14T19:30:00Z";
    expect(postFixExclusion({ created_at: late, inputs: run(PRE) })).toBe("run_anterior_a_correcao");
    expect(postFixExclusion({ created_at: late, inputs: run(Number(POST) - 1) })).toBe("run_anterior_a_correcao");
    expect(postFixExclusion({ created_at: late, inputs: run(POST) })).toBeNull();
    expect(postFixExclusion({ created_at: late, inputs: run(Number(POST)) })).toBeNull();      // number or string
    expect(postFixExclusion({ created_at: late, inputs: {} })).toBe("sem_run");
    expect(postFixExclusion({ created_at: late, inputs: run("43631415070x") })).toBe("sem_run");
    expect(postFixExclusion({ created_at: late, inputs: null })).toBe("sem_run");
    expect(runOf(run(POST))).toEqual({ runId: DATASET_FIX.firstPostFixRunId, codeSha: "cdc34427c40c", dataHash: "2c7c39f04a8bc5b6" });
  });

  it("same shadow name before and after the fix: only the post-fix row stays, and inputs are never mutated", () => {
    const rows = deepFreeze([
      row({ match_id: "m1", model_version: "contextual-critic-v1/both-l100", created_at: "2026-11-14T19:03:47Z", inputs: run(PRE, "fc5405c1a022") }),
      row({ match_id: "m2", model_version: "contextual-critic-v1/both-l100", created_at: "2026-11-15T10:07:00Z", inputs: run("43640000000") }),
      row({ match_id: "m3", model_version: "contextual-critic-v1/both-l100", created_at: "2026-11-15T10:07:00Z", inputs: {} }),
    ]);
    const out = postFixCohort(rows);
    expect(out.kept.map(r => r.match_id)).toEqual(["m2"]);
    expect(out.excluded).toEqual({ run_anterior_a_correcao: 1, sem_run: 1 });
    expect(rows).toHaveLength(3);
  });

  it("r5/r6 mixes: the revision is checked even for a post-fix run; research shadows have no revision", () => {
    const rev: Record<string, string> = { "lgbm-v2-r5": "r5-2026-11-14", "lgbm-v2-r6": DATASET_FIX.mlRev };
    const rows = [
      row({ match_id: "m1", model_version: "lgbm-v2-r5", created_at: "2026-11-14T19:03:18Z", inputs: run(PRE) }),
      row({ match_id: "m1", model_version: "lgbm-v2-r6", created_at: "2026-11-14T19:25:05Z", inputs: run("43631700845") }),
      row({ match_id: "m2", model_version: "lgbm-v2-r5", created_at: "2026-11-15T10:00:00Z", inputs: run("43640000000") }),
      row({ match_id: "m3", model_version: "lgbm-unknown", created_at: "2026-11-15T10:00:00Z", inputs: run("43640000000") }),
    ];
    const out = postFixCohort(rows, v => rev[v] ?? null);
    expect(out.kept.map(r => `${r.model_version}@${r.match_id}`)).toEqual(["lgbm-v2-r6@m1"]);
    expect(out.excluded).toEqual({ run_anterior_a_correcao: 1, revisao_diferente: 2 });
    expect(postFixExclusion(rows[1]!, undefined)).toBeNull();            // shadow path: no revision check
  });

  it("pairs with the champion like the Python family record: first row per group, oriented, both settled, ordered by known", () => {
    const champ = (match_id: string, o: Partial<CohortRow> = {}) =>
      row({ match_id, model_version: COHORT_CHAMPION, created_at: "2026-11-14T18:00:00Z", inputs: {}, team1_prob: 0.7, ...o });
    const cohort = [
      row({ match_id: "m1", model_version: "v-r6-a", created_at: "2026-11-14T19:25:05Z", settled_at: "2026-11-16T12:00:00Z" }),
      row({ match_id: "m1", model_version: "v-r6-b", created_at: "2026-11-14T20:25:05Z" }),                       // same family, later
      row({ match_id: "m2", model_version: "v-r6-a", created_at: "2026-11-14T19:25:05Z", settled_at: "2026-11-16T09:00:00Z" }),
      row({ match_id: "m3", model_version: "v-r6-a", created_at: "2026-11-14T19:25:05Z" }),                       // no champion
      row({ match_id: "m4", model_version: "v-r6-a", created_at: "2026-11-14T19:25:05Z", outcome: null, team1_won: null }),
      row({ match_id: "m5", model_version: "v-r6-a", created_at: "2026-11-14T19:25:05Z" }),                       // champion other team
    ];
    const champion = [
      champ("m1", { settled_at: "2026-11-16T13:00:00Z" }),
      champ("m1", { created_at: "2026-11-14T19:00:00Z", team1_prob: 0.1 }),                                      // later champion row ignored
      champ("m2", { team1_id: "b", team2_id: "a", team1_prob: 0.7 }),                                            // swapped -> 0.3
      champ("m4"), champ("m5", { team2_id: "z" }),
      row({ match_id: "m2", model_version: "elo-other", created_at: "2026-11-14T17:00:00Z", inputs: {}, team1_prob: 0.99 }),
    ];
    const { pairs, excluded } = pairWithChampion(cohort, champion, v => v.replace(/-[ab]$/, ""));
    expect(pairs.map(p => [p.match_id, p.version])).toEqual([["m2", "v-r6-a"], ["m1", "v-r6-a"]]);
    expect(pairs[0]!.q).toBeCloseTo(0.3, 12);                             // champion swapped: 1 - 0.7
    expect(pairs[1]!.q).toBe(0.7);                                        // the FIRST champion row, not the later 0.1
    expect(pairs[1]!.known).toBe("2026-11-16T13:00:00.000Z");
    expect(excluded).toEqual({ duplicada: 1, sem_referencia: 1, nao_liquidada: 1, times_diferentes: 1 });
    expect(orientToRow({ team1_id: "a", team2_id: null, team1_prob: 0.7 }, { team1_id: "a", team2_id: "b" })).toBeNull();
  });

  it("orders by instant, not by text, when rows mix the PostgREST and SQL timestamp forms", () => {
    const champion = [row({ match_id: "m1", model_version: COHORT_CHAMPION, created_at: "2026-11-14 18:00:00+00", inputs: {}, settled_at: "2026-11-16 08:00:00+00" }),
      row({ match_id: "m2", model_version: COHORT_CHAMPION, created_at: "2026-11-14T18:00:00+00:00", inputs: {}, settled_at: "2026-11-16T07:00:00+00:00" })];
    const cohort = [
      row({ match_id: "m1", model_version: "v", created_at: "2026-11-14 19:25:05.871939+00", settled_at: "2026-11-16 09:30:00+00" }),
      row({ match_id: "m1", model_version: "w", created_at: "2026-11-14T19:25:06+00:00" }),                      // same group, 0.13 s later
      row({ match_id: "m2", model_version: "v", created_at: "2026-11-14T19:25:05+00:00", settled_at: "2026-11-16T10:00:00+00:00" }),
    ];
    const { pairs, excluded } = pairWithChampion(cohort, champion, () => "g");
    expect(pairs.map(p => [p.match_id, p.version, p.known])).toEqual([["m1", "v", "2026-11-16T09:30:00.000Z"], ["m2", "v", "2026-11-16T10:00:00.000Z"]]);
    expect(excluded).toEqual({ duplicada: 1 });
    expect(postFixExclusion({ created_at: "2026-11-14 19:18:37.999+00", inputs: run(POST) })).toBe("gravada_antes_da_publicacao");
    expect(postFixExclusion({ created_at: "2026-11-14 19:18:38+00", inputs: run(POST) })).toBeNull();
  });

  it("player-form shadow: paired with its own base, and BOTH arms must be post-fix", () => {
    const mk = (match_id: string, model_version: string, runId: string, created_at = "2026-11-15T10:07:00Z") =>
      row({ match_id, model_version, created_at, inputs: run(runId) });
    const rows = [
      mk("m1", PLAYERS_SHADOW.model, "43640000000"), mk("m1", PLAYERS_SHADOW.base, "43640000000"),                 // both post-fix
      mk("m2", PLAYERS_SHADOW.model, "43640000000"), mk("m2", PLAYERS_SHADOW.base, PRE, "2026-11-14T17:59:23Z"),   // base pre-fix
      mk("m3", PLAYERS_SHADOW.model, "43623865174", "2026-11-14T17:59:24Z"), mk("m3", PLAYERS_SHADOW.base, "43623865174"),
    ];
    const { pairs, excluded } = pairPlayersWithBase(rows);
    expect(pairs.map(p => p.match_id)).toEqual(["m1"]);
    expect(excluded).toEqual({ sem_referencia: 1 });                        // m2: its base is outside the cohort
  });

  it("the audit SQL carries exactly the same constants", () => {
    const sql = readFileSync("scripts/research/coorte-pos-correcao.sql", "utf8");
    for (const c of [DATASET_FIX.newServedAt, DATASET_FIX.oldServedAt.slice(11, 19), String(DATASET_FIX.firstPostFixRunId),
      String(DATASET_FIX.lastPreFixRunId), DATASET_FIX.mlRev, COHORT_CHAMPION]) expect(sql).toContain(c);
    expect(sql.match(/'2026-11-14T19:18:38Z'::timestamptz/g)).toHaveLength(3);
    expect(sql.match(/43631415070::bigint/g)).toHaveLength(3);
    expect(sql).toContain(PLAYERS_SHADOW.base);
    expect(sql).not.toMatch(/\b(insert|update|delete|truncate|drop|alter)\b/i);
  });
});
