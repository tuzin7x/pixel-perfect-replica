// Same behaviour test as run.sh, in PGlite (Postgres compiled to WASM) for machines without a local
// Postgres superuser. PGlite is NOT a repo dependency (about 27 MB; REGRA SUPREMA: no unneeded
// dependency): install it once OUTSIDE the repo and point PGLITE_DIR at that folder.
//   mkdir -p /tmp/pglite && (cd /tmp/pglite && npm i @electric-sql/pglite@0.5.16)
//   PGLITE_DIR=/tmp/pglite node scripts/db-guards/run-pglite.mjs      # from the repo root (needs bun for gen-paper.ts)
// GUARDS_SKIP is not supported: edit migrations.list to watch scenarios fail on an older schema.
// Exit code 0 only when every case passes and the grants query returns 0 rows. Never point it at production (it never connects anywhere).
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const dir = process.env.PGLITE_DIR;
if (!dir) {
  console.error("PGLITE_DIR is not set (folder where @electric-sql/pglite is installed); see the header of this file.");
  process.exit(2);
}
const entry = createRequire(join(dir, "noop.js")).resolve("@electric-sql/pglite");
const { PGlite } = await import(pathToFileURL(entry).href);
const db = new PGlite();
const run = async (label, sql) => {
  // psql runs each file in a new session: start every file as the owner again.
  try { await db.exec("RESET ROLE;\n" + sql); } catch (e) { console.error(`failed in ${label}: ${e.message}`); process.exit(1); }
};
const file = (name) => readFileSync(join(HERE, name), "utf8");
const migDir = join(ROOT, "drizzle", "migrations");
await run("00_base.sql", file("00_base.sql"));
await run("01_helpers.sql", file("01_helpers.sql"));
for (const n of file("migrations.list").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))) {
  const name = readdirSync(migDir).find((f) => f.startsWith(`${n}_`) && f.endsWith(".sql"));
  if (!name) { console.error(`migration ${n} not found`); process.exit(1); }
  console.log(`apply ${name}`);
  await run(name, readFileSync(join(migDir, name), "utf8"));
}
await run("02_triggers.sql", file("02_triggers.sql"));
await run("10_shadow_pred.sql", file("10_shadow_pred.sql"));
await run("gen-paper.ts", execFileSync("bun", [join(HERE, "gen-paper.ts")], { cwd: ROOT, encoding: "utf8" }));
await run("20_truncate_v2.sql", file("20_truncate_v2.sql"));
await run("30_grants.sql", file("30_grants.sql"));
await run("30_bank_bets.sql", file("30_bank_bets.sql"));
const { rows } = await db.query("SELECT label, ok, pass, left(coalesce(err, ''), 90) AS err FROM test_log ORDER BY pass, label");
for (const r of rows) console.log(`${r.pass ? "pass" : "FAIL"} | ${r.label} | ok=${r.ok} | ${r.err}`);
const fail = rows.filter((r) => !r.pass).length;
console.log(`${rows.length - fail} pass / ${fail} fail`);
// Post-apply check of the append-only privileges (same query run in production after 0140/0141).
await db.exec("RESET ROLE;");
const bad = (await db.query(file("verify-append-only-grants.sql").trim().replace(/;\s*$/, ""))).rows;
if (bad.length) { console.log("verify-append-only-grants.sql returned rows:"); for (const r of bad) console.log(JSON.stringify(r)); }
else console.log("verify-append-only-grants.sql: 0 rows");
// Additional isolated guards run in this existing CI job. A thrown failure must
// reach the runner, rather than being overwritten by its legacy process.exit.
await db.close();
await import("./cases/wallet-terminal-0181.mjs");
await import("./cases/terminal-signals-0182.mjs");
process.exit(fail === 0 && bad.length === 0 ? 0 : 1);
