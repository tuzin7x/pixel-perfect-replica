/**
 * GitHub Actions budget (2026-11-10). The repository is private: 2 000 free minutes a month.
 * They ran out on 2026-11-09 (840 CI runs in 8 days plus 5-minute schedules) and every
 * workflow, ML predict and the ledger anchor included, stopped until the monthly reset.
 * This test adds up the worst case of every scheduled workflow (each run bills whole
 * minutes) and keeps it under a ceiling that leaves room for CI.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = ".github/workflows";
/** Billed minutes of one scheduled run (measured: predict 73 s = 2 min; the rest are one HTTP call). */
const MINUTES: Record<string, (cron: string) => number> = {
  "cs2-ml.yml": (cron) => (cron === "41 4 * * *" ? 8 : 2),
  "cs2-ai-agents.yml": () => 2,
};
const SCHEDULED_CEILING = 1_450; // of 2 000; the rest is CI (one ~4-minute run per merge, ~4 merges a day)

/** How many values of [0, max) a cron field selects ("*", "a", "a-b", "a,b", with "/step"). */
function fieldCount(field: string, max: number): number {
  const hit = new Set<number>();
  for (const part of field.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    const [from, to] = range === "*" ? [0, max - 1] : range!.includes("-") ? range!.split("-").map(Number) : [Number(range), stepText ? max - 1 : Number(range)];
    for (let v = from!; v <= to!; v += step) hit.add(v);
  }
  return hit.size;
}
function runsPerMonth(cron: string): number {
  const [minute, hour, dom, , dow] = cron.split(/\s+/);
  const perDay = fieldCount(minute!, 60) * fieldCount(hour!, 24);
  const days = dom !== "*" ? fieldCount(dom!, 31) : dow !== "*" ? (fieldCount(dow!, 7) * 30) / 7 : 30;
  return perDay * days;
}
const workflows = readdirSync(DIR).filter((f) => f.endsWith(".yml")).map((f) => ({ file: f, text: readFileSync(path.join(DIR, f), "utf8") }));
const crons = workflows.flatMap(({ file, text }) => [...text.matchAll(/^\s*- cron:\s*"([^"]+)"/gm)].map((m) => ({ file, cron: m[1]! })));

describe("GitHub Actions budget", () => {
  it("counts cron runs", () => {
    expect(runsPerMonth("7 */2 * * *")).toBe(360);
    expect(runsPerMonth("2-59/5 * * * *")).toBe(12 * 24 * 30);
    expect(runsPerMonth("0,15,30,45 * * * *")).toBe(4 * 24 * 30);
    expect(runsPerMonth("37 4 * * *")).toBe(30);
  });

  it("the scheduled workflows fit the free minutes with room for CI", () => {
    expect(crons.length).toBeGreaterThan(3);                     // parser sanity (p12 removed the 2 ML crons)
    const total = crons.reduce((sum, { file, cron }) => sum + runsPerMonth(cron) * (MINUTES[file]?.(cron) ?? 1), 0);
    expect(total).toBeLessThanOrEqual(SCHEDULED_CEILING);
  });

  // Re-audit F13 (2026-11-14): the SQL guard harness is part of the existing CI job (no new workflow,
  // trigger or schedule), PGlite stays out of the repository and every harness script is run.
  it("the SQL guard harness runs in the one CI job, with PGlite outside the repo", () => {
    const ci = workflows.find((w) => w.file === "ci.yml")!.text;
    expect(ci).toMatch(/name: SQL guard behaviour tests \(PGlite\)/);
    for (const s of ["run-pglite", "alias-0171", "media-0170", "oddspapi-0172"]) expect(ci).toContain(s);
    const harnesses = readdirSync(path.join(process.cwd(), "scripts/db-guards")).filter((f) => f.endsWith(".mjs")).map((f) => f.replace(/\.mjs$/, ""));
    for (const h of harnesses) expect(ci, h + " missing from CI").toContain(h);
    const pkg = readFileSync(path.join(process.cwd(), "package.json"), "utf8");
    expect(pkg).not.toContain("@electric-sql/pglite");
    // Block keys at the second level are only the two triggers and the one job: no new trigger or job.
    expect((ci.match(/^ {2}[a-z][\w-]*:\s*$/gm) ?? []).filter((l) => !/^ {2}(push|pull_request|workflow_dispatch|verify):/.test(l))).toEqual([]);
  });
  it("CI runs once per merge and no data workflow runs on push", () => {
    const ci = workflows.find((w) => w.file === "ci.yml")!.text;
    // 2026-11-25: the stale pull_request trigger (an old refactor branch) is gone; CI runs only on pushes to main.
    expect(ci).not.toMatch(/^\s*pull_request:/m);
    expect(ci).toMatch(/push:\s*\n\s*branches: \[main\]/);
    for (const f of ["cs2-sync.yml", "cs2-ai-agents.yml"]) {
      const on = workflows.find((w) => w.file === f)!.text.split(/^permissions:/m)[0]!;
      expect(on).not.toMatch(/^\s*push:/m);
    }
  });
  it("p12 (owner, 2026-11-15): the ML workflow has no schedule, only manual runs", () => {
    const ml = workflows.find((w) => w.file === "cs2-ml.yml")!.text;
    const on = ml.split(/^permissions:/m)[0]!;
    expect(on).not.toMatch(/^\s*schedule:/m);
    expect(on).not.toMatch(/cron:/);
    expect(on).toMatch(/^\s*workflow_dispatch:/m);
  });
  it("the Sports channel capture is manual and runs only on the owner's runner (never a billed minute)", () => {
    const ml = workflows.find((w) => w.file === "cs2-ml.yml")!.text;
    expect(ml).toMatch(/inputs\.job == 'sports-capture'\)\) && 'self-hosted'/);
    expect(ml).toContain('if [[ "$MODE" == "sports-capture" ]]; then');
    expect(ml).toMatch(/'cs2-ml-capture'/);                      // its own queue: never blocks a predict
  });
  it("the contextual research shadow runs only on the owner's runner, inside the guard (never a billed minute)", () => {
    const ml = workflows.find((w) => w.file === "cs2-ml.yml")!.text;
    const at = ml.indexOf("cs2ml.cli contextual-live");
    expect(at).toBeGreaterThan(0);
    const guard = ml.lastIndexOf('if [[ "${RUNNER_ENVIRONMENT:-}" == "self-hosted" ]]; then', at);
    expect(guard).toBeGreaterThan(0);
    // No `fi` at the guard's indentation between the guard and the step: still inside it.
    const indent = ml.slice(ml.lastIndexOf("\n", guard) + 1, guard);
    expect(ml.slice(guard, at)).not.toContain("\n" + indent + "fi\n");
  });
});
