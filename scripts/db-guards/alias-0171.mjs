// Behaviour proof of migration 0171 (women's roster aliases) on a real PostgreSQL in memory
// (PGlite, not a repo dependency; same setup as run-pglite.mjs). Never connects anywhere.
//   PGLITE_DIR=/tmp/pglite node scripts/db-guards/alias-0171.mjs      # from the repo root
// Checks: "mibr.fe" -> MIBR is re-pointed to "MIBR fe" with the old team id kept in evidence;
// a wrong row without exactly one women's team, a manual link, a correct link, a country suffix
// and another source are left untouched; nothing is deleted; a second run changes nothing.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const dir = process.env.PGLITE_DIR;
if (!dir) { console.error("PGLITE_DIR is not set (see run-pglite.mjs)."); process.exit(2); }
const entry = createRequire(join(dir, "noop.js")).resolve("@electric-sql/pglite");
const { PGlite } = await import(pathToFileURL(entry).href);
const db = new PGlite();
const mig = (name) => readFileSync(join(HERE, "..", "..", "drizzle", "migrations", name), "utf8");
const T = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.teams (id uuid PRIMARY KEY, name text NOT NULL, short_name text);
`);
await db.exec(mig("0037_team_aliases.sql"));
await db.exec(mig("0073_team_aliases_polymarket.sql"));
await db.exec(`
INSERT INTO public.teams (id, name, short_name) VALUES
  ('${T(1)}', 'MIBR', 'MIBR'), ('${T(2)}', 'MIBR fe', 'MIBR.F'), ('${T(3)}', 'FURIA', 'FURIA'), ('${T(4)}', 'FURIA fe', 'FURIA.F'),
  ('${T(5)}', 'Zeta', 'ZETA'), ('${T(6)}', 'Twin', 'TW'), ('${T(7)}', 'Twin fe', 'TW.F'), ('${T(8)}', 'TWIN.fe', 'TW.F'),
  ('${T(9)}', 'Akuma.fe', 'AKU.F'), ('${T(10)}', 'Sparta', 'SPA'), ('${T(11)}', 'Queens', 'QNS');
INSERT INTO public.team_aliases (source, alias, team_id, method, evidence) VALUES
  ('liquipedia', 'mibr.fe', '${T(1)}', 'name_key', 'nome normalizado "mibr"'),
  ('liquipedia', 'furia.fe', '${T(3)}', 'co_match', '2 séries'),
  ('liquipedia', 'mibr', '${T(1)}', 'name_key', 'nome normalizado "mibr"'),
  ('liquipedia', 'zeta.fe', '${T(5)}', 'name_key', 'nome normalizado "zeta"'),
  ('liquipedia', 'twin.fe', '${T(6)}', 'name_key', 'nome normalizado "twin"'),
  ('liquipedia', 'akuma.fe', '${T(9)}', 'name_key', 'nome normalizado "akumafe"'),
  ('liquipedia', 'sparta.ru', '${T(10)}', 'name_key', 'nome normalizado "sparta"'),
  ('liquipedia', 'queens.fe', '${T(11)}', 'manual', 'dona'),
  ('polymarket', 'mibr.fe', '${T(1)}', 'co_match', '2 séries');
`);
const snapshot = async () => (await db.query(
  "SELECT source, alias, team_id::text AS team_id, method, evidence FROM public.team_aliases ORDER BY source, alias")).rows;
const before = await snapshot();
await db.exec(mig("0171_team_aliases_women_roster.sql"));
const after = await snapshot();
await db.exec(mig("0171_team_aliases_women_roster.sql"));
const again = await snapshot();

const of = (rows, source, alias) => rows.find((r) => r.source === source && r.alias === alias);
const same = (source, alias) => JSON.stringify(of(before, source, alias)) === JSON.stringify(of(after, source, alias));
const checks = [
  ["mibr.fe is re-pointed to MIBR fe", of(after, "liquipedia", "mibr.fe").team_id === T(2) && of(after, "liquipedia", "mibr.fe").method === "name_key"],
  ["the old team id stays in evidence", of(after, "liquipedia", "mibr.fe").evidence.includes(T(1)) && of(after, "liquipedia", "mibr.fe").evidence.includes('"mibrfe"')],
  ["furia.fe (co_match on the main roster) is re-pointed to FURIA fe", of(after, "liquipedia", "furia.fe").team_id === T(4)],
  ["a wrong row with no women's team is left as it is", same("liquipedia", "zeta.fe")],
  ["a wrong row with two candidate women's teams is left as it is", same("liquipedia", "twin.fe")],
  ["the main roster alias is untouched", same("liquipedia", "mibr")],
  ["a correct women's alias is untouched", same("liquipedia", "akuma.fe")],
  ["a country suffix alias is untouched", same("liquipedia", "sparta.ru")],
  ["a manual link is untouched", same("liquipedia", "queens.fe")],
  ["another source is untouched", same("polymarket", "mibr.fe")],
  ["nothing is deleted", after.length === before.length],
  ["a second run changes nothing", JSON.stringify(after) === JSON.stringify(again)],
];
for (const [label, pass] of checks) console.log(`${pass ? "pass" : "FAIL"} | ${label}`);
const fail = checks.filter(([, pass]) => !pass).length;
console.log(`${checks.length - fail} pass / ${fail} fail`);
process.exit(fail === 0 ? 0 : 1);
