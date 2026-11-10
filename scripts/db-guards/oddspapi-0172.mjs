// Behaviour proof of migration 0172 (OddsPapi tables) on a real PostgreSQL in memory (PGlite,
// not a repo dependency; same setup as run-pglite.mjs). Never connects anywhere.
//   PGLITE_DIR=/tmp/pglite node scripts/db-guards/oddspapi-0172.mjs      # from the repo root
// Checks: the service role inserts requests, links and pre-kickoff price points; the writer's
// ON CONFLICT DO NOTHING ignores a stored point; a point at or after the start is refused;
// UPDATE / DELETE / TRUNCATE are refused for every role; members cannot write; anon reads
// nothing; only an admin reads (RLS); a source_url carrying the key is refused.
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

await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
-- Supabase gives ALL on every new public table to the three API roles; the migration must take it back.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
CREATE FUNCTION public.has_role(_user_id uuid, _role text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('test.admin', true), '') = 'on' $$;
CREATE TABLE public.matches (id uuid PRIMARY KEY);
INSERT INTO public.matches VALUES ('11111111-1111-1111-1111-111111111111');
`);
await db.exec(readFileSync(join(HERE, "..", "..", "drizzle", "migrations", "0172_oddspapi_prices.sql"), "utf8"));

const M = "'11111111-1111-1111-1111-111111111111'";
const URL = "'https://api.oddspapi.io/v4/historical-odds?fixtureId=id1704460976485146&bookmakers=pinnacle'";
const results = [];
const point = (at = "2026-11-10T13:00:00Z", extra = {}) => {
  const v = { p1: "1.4", p2: "3.0", url: URL, book: "'pinnacle'", ...extra };
  return `INSERT INTO public.oddspapi_price_points (match_id, fixture_ref, bookmaker, observed_at, team1_price, team2_price, active, swapped, scheduled_at, source_url, fetched_at)
    VALUES (${M}, 'id1704460976485146', ${v.book}, '${at}', ${v.p1}, ${v.p2}, true, false, '2026-11-10T14:06:45Z', ${v.url}, '2020-01-01T00:00:00Z')
    ON CONFLICT (match_id, bookmaker, observed_at) DO NOTHING`;
};
const link = `INSERT INTO public.oddspapi_fixture_links (match_id, fixture_ref, participant1_name, participant2_name, swapped, start_time, source_url)
  VALUES (${M}, 'id1704460976485146', 'Natus Vincere Junior', 'Sanctum', false, '2026-11-10T14:10:00Z', 'https://api.oddspapi.io/v4/fixtures?sportId=17') ON CONFLICT (match_id) DO NOTHING`;
const request = `INSERT INTO public.oddspapi_requests (kind, fixture_ref, match_id, http_status, items, requested_at) VALUES ('historical', 'id1704460976485146', ${M}, 200, 4, '2020-01-01T00:00:00Z')`;
async function expect(label, role, sql, wantOk, check, wantCode) {
  let ok = true, err = "", rows = [];
  try {
    await db.exec(`RESET ROLE; ${role ? `SET ROLE ${role};` : ""}`);
    rows = (await db.query(sql)).rows;
  } catch (e) { ok = false; err = String(e.code ?? "") + " " + String(e.message ?? "").slice(0, 80); }
  await db.exec("RESET ROLE;");
  let pass = ok === wantOk;
  if (pass && wantCode && !err.startsWith(wantCode + " ")) pass = false;
  if (pass && check) { try { pass = (await check(rows)) === true; } catch (e) { pass = false; err = String(e.message ?? e); } }
  results.push({ label, pass, err });
}
const count = async (t) => Number((await db.query(`SELECT count(*)::int AS n FROM public.${t}`)).rows[0].n);
const TABLES = ["oddspapi_requests", "oddspapi_fixture_links", "oddspapi_price_points"];

await expect("service role logs a request", "service_role", request, true, async () => (await count("oddspapi_requests")) === 1);
await expect("the request is stamped with the server clock", null, "SELECT requested_at > now() - interval '1 minute' AS fresh FROM public.oddspapi_requests", true, (r) => r[0].fresh === true);
await expect("service role stores a link", "service_role", link, true, async () => (await count("oddspapi_fixture_links")) === 1);
await expect("the same fixture linked again is ignored", "service_role", link, true, async () => (await count("oddspapi_fixture_links")) === 1);
await expect("service role stores a pre-kickoff point", "service_role", point(), true, async () => (await count("oddspapi_price_points")) === 1);
await expect("the point is stamped with the server clock and the source", null,
  "SELECT fetched_at > now() - interval '1 minute' AS fresh, source_id FROM public.oddspapi_price_points", true, (r) => r[0].fresh === true && r[0].source_id === "oddspapi");
await expect("the same point read again is ignored (ON CONFLICT DO NOTHING)", "service_role", point(), true, async () => (await count("oddspapi_price_points")) === 1);
await expect("another book at the same instant is another row", "service_role", point(undefined, { book: "'bet365'" }), true, async () => (await count("oddspapi_price_points")) === 2);
await expect("a point at the start is refused", "service_role", point("2026-11-10T14:06:45Z"), false, null, "23514");
await expect("a point after the start is refused", "service_role", point("2026-11-10T15:00:00Z"), false, null, "23514");
await expect("a price of 1 or less is refused", "service_role", point("2026-11-10T12:00:00Z", { p1: "1.0" }), false);
await expect("a point without any price is refused", "service_role", point("2026-11-10T12:00:00Z", { p1: "NULL", p2: "NULL" }), false);
await expect("a source_url carrying the key is refused", "service_role", point("2026-11-10T12:00:00Z", { url: "'https://api.oddspapi.io/v4/historical-odds?fixtureId=x&apiKey=abc'" }), false);
await expect("a source that is not OddsPapi is refused", "service_role", point("2026-11-10T12:00:00Z", { url: "'https://example.org/x'" }), false);
for (const t of TABLES) {
  await expect(`${t}: service role cannot UPDATE (no privilege)`, "service_role", `UPDATE public.${t} SET match_id = match_id`, false, null, "42501");
  await expect(`${t}: service role cannot DELETE (no privilege)`, "service_role", `DELETE FROM public.${t}`, false, null, "42501");
  await expect(`${t}: service role cannot TRUNCATE (no privilege)`, "service_role", `TRUNCATE public.${t}`, false, null, "42501");
  await expect(`${t}: owner UPDATE is refused by the trigger`, null, `UPDATE public.${t} SET match_id = match_id`, false, null, "23514");
  await expect(`${t}: owner DELETE is refused by the trigger`, null, `DELETE FROM public.${t}`, false, null, "23514");
  await expect(`${t}: owner TRUNCATE is refused by the trigger`, null, `TRUNCATE public.${t}`, false, null, "23514");
  await expect(`${t}: anon cannot read`, "anon", `SELECT 1 FROM public.${t}`, false);
  await expect(`${t}: a member who is not admin reads no row (RLS)`, "authenticated", `SELECT 1 FROM public.${t}`, true, (r) => r.length === 0);
}
await expect("a member cannot INSERT a point", "authenticated", point("2026-11-10T11:00:00Z"), false);
await expect("a member cannot INSERT a request", "authenticated", request, false);
await db.exec("SET test.admin = 'on';");
await expect("an admin reads the points (RLS)", "authenticated", "SELECT id FROM public.oddspapi_price_points", true, (r) => r.length === 2);
await db.exec("RESET test.admin;");
await expect("rows are unchanged after every refused write", null,
  "SELECT (SELECT count(*)::int FROM public.oddspapi_requests) AS r, (SELECT count(*)::int FROM public.oddspapi_fixture_links) AS l, (SELECT count(*)::int FROM public.oddspapi_price_points) AS p", true,
  (r) => r[0].r === 1 && r[0].l === 1 && r[0].p === 2);

for (const r of results) console.log(`${r.pass ? "pass" : "FAIL"} | ${r.label}${r.pass ? "" : " | " + r.err}`);
const fail = results.filter((r) => !r.pass).length;
console.log(`${results.length - fail} pass / ${fail} fail`);
process.exit(fail === 0 ? 0 : 1);
