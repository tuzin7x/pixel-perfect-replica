// Same scenarios as run.sh, in-process with PGlite (Postgres 16 in WASM), for machines without a
// Postgres server. PGlite is not a project dependency; install it anywhere and point to it:
//   bun add @electric-sql/pglite@0.2.17   (in a scratch folder)
//   PGLITE=<that folder>/node_modules/@electric-sql/pglite/dist/index.js bun scripts/db-guards/run-pglite.ts
// GUARDS_SKIP=0140,0141 leaves migrations out (to watch the new scenarios fail on the old schema).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const HERE = import.meta.dir;
const ROOT = join(HERE, "..", "..");
const { PGlite } = await import(process.env.PGLITE ?? "@electric-sql/pglite");
const skip = new Set((process.env.GUARDS_SKIP ?? "").split(",").filter(Boolean));
const db = new PGlite();
const run = async (label: string, sql: string) => {
  try { await db.exec(sql); } catch (e) { console.error(`failed: ${label}`); throw e; }
};
const file = (p: string) => readFileSync(p, "utf8");
await run("00_base", file(join(HERE, "00_base.sql")));
await run("01_helpers", file(join(HERE, "01_helpers.sql")));
const migDir = join(ROOT, "drizzle", "migrations");
for (const n of ["0110", "0111", "0112", "0113", "0130", "0140", "0141"]) {
  if (skip.has(n)) { console.log(`skip ${n}`); continue; }
  const f = readdirSync(migDir).find((x) => x.startsWith(n + "_") && x.endsWith(".sql"))!;
  console.log(`apply ${f}`);
  await run(f, file(join(migDir, f)));
}
await run("02_triggers", file(join(HERE, "02_triggers.sql")));
await run("10_shadow_pred", file(join(HERE, "10_shadow_pred.sql")));
const gen = spawnSync("bun", [join(HERE, "gen-paper.ts")], { cwd: ROOT, encoding: "utf8" });
if (gen.status !== 0) throw new Error(gen.stderr);
await run("gen-paper", gen.stdout);
await run("RESET", "RESET ROLE;");
await run("20_truncate_v2", file(join(HERE, "20_truncate_v2.sql")));
await run("30_grants", file(join(HERE, "30_grants.sql")));
const log = (await db.query(`SELECT label, expected, ok, pass, left(coalesce(err,''), 90) AS err FROM test_log ORDER BY pass, label`)).rows as any[];
for (const r of log) console.log([r.label, r.expected, r.ok, r.pass, r.err].join(" | "));
const failed = log.filter((r) => !r.pass).length;
console.log(`${log.length - failed} pass / ${failed} fail`);
const verify = file(join(HERE, "verify-append-only-grants.sql")).trim().replace(/;\s*$/, "");
const bad = (await db.query(verify)).rows as any[];
if (bad.length) { console.log("verify-append-only-grants.sql returned rows:"); for (const r of bad) console.log(JSON.stringify(r)); }
else console.log("verify-append-only-grants.sql: 0 rows");
process.exit(failed || bad.length ? 1 : 0);
