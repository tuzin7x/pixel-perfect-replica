// Behaviour proof of migration 0170 (liquipedia_media_links) on a real PostgreSQL in memory
// (PGlite, not a repo dependency; same setup as run-pglite.mjs). Never connects anywhere.
//   PGLITE_DIR=/tmp/pglite node scripts/db-guards/media-0170.mjs      # from the repo root
// Checks: the service role inserts; the trigger sets item_key and the server clock; the writer's
// ON CONFLICT (page_title, item_key) DO NOTHING ignores a stored entry and appends a corrected one;
// UPDATE / DELETE / TRUNCATE are refused for every role (with Supabase's default privileges in place); members cannot write; anon reads nothing; only an
// admin reads (RLS); the CHECKs refuse a non-http link, an empty title and a non-Liquipedia source.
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
`);
await db.exec(readFileSync(join(HERE, "..", "..", "drizzle", "migrations", "0170_liquipedia_media_links.sql"), "utf8"));

const results = [];
const ROW = `('Sample/2026', 'vitality', '2026-11-08', 'https://www.hltv.org/news/1/x', 'apEX: ready', 'hltv', 'lp-media-v1', 'https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2', '2020-01-01T00:00:00Z')`;
const COLS = "(page_title, team_name, published_on, url, title, outlet, parser_version, source_url, fetched_at)";
const insert = (row = ROW) => `INSERT INTO public.liquipedia_media_links ${COLS} VALUES ${row} ON CONFLICT (page_title, item_key) DO NOTHING`;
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
const count = async () => Number((await db.query("SELECT count(*)::int AS n FROM public.liquipedia_media_links")).rows[0].n);

await expect("service role inserts an entry", "service_role", insert(), true, async () => (await count()) === 1);
await expect("trigger sets item_key and the server clock", null,
  "SELECT item_key, fetched_at > now() - interval '1 minute' AS fresh, source_id FROM public.liquipedia_media_links", true,
  (r) => /^[0-9a-f]{32}$/.test(r[0].item_key) && r[0].fresh === true && r[0].source_id === "liquipedia");
await expect("the same entry read again is ignored (ON CONFLICT DO NOTHING)", "service_role", insert(), true, async () => (await count()) === 1);
await expect("a corrected title is appended as a new row", "service_role", insert(ROW.replace("apEX: ready", "apEX: we are ready")), true, async () => (await count()) === 2);
await expect("the same entry on another page is another row", "service_role", insert(ROW.replace("Sample/2026", "Sample/2026/Playoffs")), true, async () => (await count()) === 3);
await expect("service role cannot UPDATE (no privilege)", "service_role", "UPDATE public.liquipedia_media_links SET title = 'x'", false);
await expect("service role cannot DELETE (no privilege)", "service_role", "DELETE FROM public.liquipedia_media_links", false);
await expect("owner UPDATE is refused by the trigger", null, "UPDATE public.liquipedia_media_links SET title = 'x'", false);
await expect("service role cannot TRUNCATE (no privilege)", "service_role", "TRUNCATE public.liquipedia_media_links", false, null, "42501");
await expect("owner TRUNCATE is refused by the trigger", null, "TRUNCATE public.liquipedia_media_links", false, null, "23514");
await expect("service role UPDATE fails on the privilege, before the trigger", "service_role", "UPDATE public.liquipedia_media_links SET title = 'x'", false, null, "42501");
await expect("service role DELETE fails on the privilege, before the trigger", "service_role", "DELETE FROM public.liquipedia_media_links", false, null, "42501");
await expect("owner DELETE is refused by the trigger", null, "DELETE FROM public.liquipedia_media_links", false);
await expect("a member cannot INSERT", "authenticated", insert(ROW.replace("/news/1/x", "/news/2/y")), false);
await expect("anon cannot read", "anon", "SELECT 1 FROM public.liquipedia_media_links", false);
await expect("a member who is not admin reads no row (RLS)", "authenticated", "SELECT id FROM public.liquipedia_media_links", true, (r) => r.length === 0);
await db.exec("SET test.admin = 'on';");
await expect("an admin reads the rows (RLS)", "authenticated", "SELECT id FROM public.liquipedia_media_links", true, (r) => r.length === 3);
await db.exec("RESET test.admin;");
await expect("a non-http link is refused", "service_role", insert(ROW.replace("https://www.hltv.org/news/1/x", "javascript:alert(1)")), false);
await expect("an empty title is refused", "service_role", insert(ROW.replace("apEX: ready", "")), false);
await expect("a source that is not a Liquipedia page is refused", "service_role", insert(ROW.replace("https://liquipedia.net/counterstrike/index.php?curid=1&oldid=2", "https://example.org/x")), false);
await expect("rows are unchanged after every refused write", null, "SELECT count(*)::int AS n, count(*) FILTER (WHERE title LIKE 'apEX%')::int AS t FROM public.liquipedia_media_links", true,
  (r) => r[0].n === 3 && r[0].t === 3);

for (const r of results) console.log(`${r.pass ? "pass" : "FAIL"} | ${r.label}${r.pass ? "" : " | " + r.err}`);
const fail = results.filter((r) => !r.pass).length;
console.log(`${results.length - fail} pass / ${fail} fail`);
process.exit(fail === 0 ? 0 : 1);
