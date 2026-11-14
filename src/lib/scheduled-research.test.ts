import { afterEach, describe, expect, it, vi } from "vitest";
import { ML_DISPATCH_COOLDOWN_MS, ML_TRAIN_COOLDOWN_MS, maybeDispatchMl, mlBackupJob, shouldDispatchMl } from "./scheduled-research.server";
import { ML_PIPELINE_REV } from "./engine/ml-rev";

const now = Date.parse("2026-11-06T12:00:00Z");
const ago = (m: number) => new Date(now - m * 60_000).toISOString();
describe("ML backup dispatch", () => {
  it("dispatches only when predictions are stale, the cooldown passed and a token exists", () => {
    expect(shouldDispatchMl(ago(240), null, now, true)).toBe(true);
    expect(shouldDispatchMl(ago(30), null, now, true)).toBe(false);
    expect(shouldDispatchMl(ago(240), ago(20), now, true)).toBe(false);
    expect(shouldDispatchMl(ago(240), ago(180), now, true)).toBe(true);
    expect(shouldDispatchMl(ago(240), null, now, false)).toBe(false);
    // 2-hour cadence (GitHub Actions budget, 2026-11-10): 131 min old with a 121-min-old
    // dispatch -> dispatch; 130 min old -> wait; an hour-old forecast never dispatches.
    expect(shouldDispatchMl(ago(131), ago(121), now, true)).toBe(true);
    expect(shouldDispatchMl(ago(130), null, now, true)).toBe(false);
    expect(shouldDispatchMl(ago(60), null, now, true)).toBe(false);
  });
  it("can never dispatch more than 12 predict runs a day", () => {
    expect(Math.floor(86_400_000 / ML_DISPATCH_COOLDOWN_MS)).toBeLessThanOrEqual(12);
  });
});

// 2026-11-14: after the r4 bump no ML forecast existed for ~6 h until a manual train.
describe("ML backup: train after a revision bump", () => {
  const base = { lastPredictAt: ago(30), lastDispatchAt: null, lastTrainAt: ago(20 * 60), currentRevVersions: 4, now, hasToken: true };
  it("no version of the current revision and no recent train: train (it also evaluates and predicts)", () => {
    expect(mlBackupJob({ ...base, currentRevVersions: 0 })).toBe("train");
    expect(mlBackupJob({ ...base, currentRevVersions: 0, lastTrainAt: null })).toBe("train");
  });
  it("one train per cooldown; a failed registry read or existing versions never train", () => {
    expect(mlBackupJob({ ...base, currentRevVersions: 0, lastTrainAt: ago(5 * 60) })).toBeNull();
    expect(mlBackupJob({ ...base, currentRevVersions: 0, lastTrainAt: ago(5 * 60), lastPredictAt: ago(240) })).toBe("predict");
    expect(mlBackupJob({ ...base, currentRevVersions: null })).toBeNull();
    expect(mlBackupJob({ ...base, currentRevVersions: 4, lastPredictAt: ago(240) })).toBe("predict");
    expect(mlBackupJob({ ...base, currentRevVersions: 0, hasToken: false })).toBeNull();
    expect(Math.floor(86_400_000 / ML_TRAIN_COOLDOWN_MS)).toBeLessThanOrEqual(4);
  });

  type Q = Record<string, unknown>;
  function fakeDb(o: { versions: number | null; lastTrain?: string | null; lastTrainDispatch?: string | null }) {
    const inserts: Q[] = [];
    const db = { inserts, from(table: string) {
      const f: [string, unknown][] = []; let head = false;
      const q: Q = {
        select: (_c: string, opt?: { head?: boolean }) => { head = !!opt?.head; return q; },
        eq: (k: string, v: unknown) => { f.push([k, v]); return q; },
        order: () => q, limit: () => q,
        insert: (row: Q) => { inserts.push(row); return Promise.resolve({ error: null }); },
        then: (ok: (v: unknown) => unknown) => {
          const has = (k: string, v: unknown) => f.some(([a, b]) => a === k && b === v);
          if (table === "ml_model_versions") {
            return Promise.resolve(o.versions === null ? { count: null, error: { code: "57014" } }
              : { count: has("params->>rev", ML_PIPELINE_REV) ? o.versions : 99, error: null }).then(ok);
          }
          if (table === "ml_runs" && has("kind", "train")) return Promise.resolve({ data: o.lastTrain ? [{ started_at: o.lastTrain }] : [], error: null }).then(ok);
          if (table === "ml_runs") return Promise.resolve({ data: [{ started_at: ago(30) }], error: null }).then(ok);
          if (has("details->>job", "train")) return Promise.resolve({ data: o.lastTrainDispatch ? [{ started_at: o.lastTrainDispatch }] : [], error: null }).then(ok);
          return Promise.resolve({ data: [], error: null }).then(ok);
        },
      };
      void head;
      return q;
    } };
    return db;
  }
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it("dispatches train with the revision in the log, and nothing again inside the cooldown", async () => {
    vi.stubEnv("GITHUB_ACTIONS_TOKEN", "test-token");
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const db = fakeDb({ versions: 0, lastTrain: ago(20 * 60) });
    expect(await maybeDispatchMl(db, now)).toBe("dispatched_train");
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body).toEqual({ ref: "main", inputs: { job: "train" } });
    expect(db.inserts[0]).toMatchObject({ job_type: "ml_dispatch", status: "success", details: { job: "train", rev: ML_PIPELINE_REV } });
    // the dispatch itself is the cooldown: an hour later, still no version, no second train
    expect(await maybeDispatchMl(fakeDb({ versions: 0, lastTrain: ago(20 * 60), lastTrainDispatch: ago(60) }), now)).toBe("fresh");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // versions of the current revision exist: the usual fresh/predict rule
    expect(await maybeDispatchMl(fakeDb({ versions: 4 }), now)).toBe("fresh");
    expect(await maybeDispatchMl(fakeDb({ versions: null }), now)).toBe("fresh");
  });
});
