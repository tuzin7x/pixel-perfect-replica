// Disposable PostgreSQL/WASM proof; never opens a network connection or reads DB credentials.
// PGlite is an external test tool, not a repository dependency (see run-pglite.mjs).
//   PGLITE_DIR=/tmp/pglite node scripts/db-guards/cases/terminal-signals-0182.mjs
// Only 0182 and the two actual immutable functions from 0180 are applied. The
// minimal upstream tables allow deliberately malformed ticks to reach the new guard.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..");
const dir = process.env.PGLITE_DIR;
if (!dir) throw new Error("Set PGLITE_DIR to a local PGlite installation; see run-pglite.mjs.");
const entry = createRequire(join(dir, "noop.js")).resolve("@electric-sql/pglite");
const { PGlite } = await import(pathToFileURL(entry).href);
const db = new PGlite();
const migration = (name) => readFileSync(join(root, "drizzle", "migrations", name), "utf8");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";
const M = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const URL = "https://polymarket.com/event/cs2-alpha-beta-2026-11-22";
const condition = `0x${"a".repeat(64)}`;
const results = [];
const now = Date.parse((await db.query("SELECT clock_timestamp() AS at")).rows[0].at);
const at = (offset) => new Date(now + offset).toISOString();

try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TYPE public.app_role AS ENUM ('admin', 'user');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
    CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE
      AS $$ SELECT coalesce(current_setting('test.admin', true), '') = 'on' $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    CREATE TABLE public.teams (id uuid PRIMARY KEY);
    CREATE TABLE public.matches (
      id uuid PRIMARY KEY, status text NOT NULL, scheduled_at timestamptz,
      format text, team1_id uuid, team2_id uuid
    );
    CREATE TABLE public.polymarket_odds_ticks (
      id bigint PRIMARY KEY, match_id uuid NOT NULL, market_id text NOT NULL,
      scheduled_at timestamptz NOT NULL, team1_id uuid NOT NULL, team2_id uuid NOT NULL,
      observed_at timestamptz NOT NULL, fetched_at timestamptz NOT NULL,
      source text NOT NULL, source_id text NOT NULL, source_url text,
      tradeable boolean NOT NULL, team1_bid numeric, team1_ask numeric, team2_bid numeric, team2_ask numeric
    );
  `);
  const immutableFunctions = migration("0180_wallet_tracking.sql").match(
    /CREATE FUNCTION public\.wallet_prevent_(?:mutation|truncate)\(\)[\s\S]*?\$fn\$;/g,
  );
  assert.equal(immutableFunctions?.length, 2);
  await db.exec(immutableFunctions.join("\n"));
  await db.exec(migration("0182_terminal_initial_signals.sql"));
  await db.query("INSERT INTO public.teams VALUES ($1), ($2), ($3)", [A, B, C]);
  await db.query("INSERT INTO public.matches VALUES ($1, 'upcoming', $2, 'BO3', $3, $4)", [
    M,
    at(3_600_000),
    A,
    B,
  ]);

  const signal = {
    condition_id: condition,
    match_id: M,
    market_id: "4964022",
    scheduled_at: at(3_600_000),
    market_start_at: at(3_600_000),
    format: "BO3",
    team1_id: A,
    team2_id: B,
    selected_team_id: A,
    outcome: "Alpha",
    book_price: 0.63,
    score: 80,
    rule_version: "initial-price-v1",
    observed_at: at(-1_000),
    recorded_at: "2000-01-01T00:00:00Z",
    opening_tick_id: 1,
    quote_tick_id: 2,
    opening_team1_mid: 0.54,
    opening_team2_mid: 0.46,
    quote_team1_mid: 0.62,
    quote_team2_mid: 0.38,
    source_id: "polymarket",
    source_url: URL,
    fetched_at: at(-9_000),
  };
  const tick = {
    id: 1,
    match_id: M,
    market_id: "4964022",
    scheduled_at: signal.scheduled_at,
    team1_id: A,
    team2_id: B,
    observed_at: at(-600_000),
    fetched_at: at(-599_000),
    source: "polymarket",
    source_id: "polymarket",
    source_url: URL,
    tradeable: true,
    team1_bid: 0.53,
    team1_ask: 0.55,
    team2_bid: 0.45,
    team2_ask: 0.47,
  };
  async function insert(table, values, suffix = "") {
    const keys = Object.keys(values);
    return db.query(
      `INSERT INTO public.${table} (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")}) ${suffix}`,
      Object.values(values),
    );
  }
  const insertSignal = (patch = {}, suffix = "RETURNING *") =>
    insert("terminal_initial_signals", { ...signal, ...patch }, suffix);
  await insert("polymarket_odds_ticks", tick);
  await insert("polymarket_odds_ticks", {
    ...tick,
    id: 2,
    observed_at: at(-10_000),
    fetched_at: at(-9_000),
    team1_bid: 0.61,
    team1_ask: 0.63,
    team2_bid: 0.37,
    team2_ask: 0.39,
  });

  async function scenario(
    label,
    { role = "service_role", before, action = () => insertSignal(), code, reason, check } = {},
  ) {
    await db.exec("BEGIN");
    let caught;
    try {
      if (before) await before();
      if (role) await db.exec(`SET LOCAL ROLE ${role}`);
      const result = await action();
      assert.equal(code, undefined, `expected SQLSTATE ${code}`);
      await db.exec("RESET ROLE");
      if (check) await check(result.rows);
    } catch (error) {
      caught = error;
    }
    await db.exec("ROLLBACK; RESET ROLE;");
    const pass = code
      ? caught?.code === code && (!reason || caught.message.includes(reason))
      : !caught;
    results.push({
      label,
      pass,
      error: caught && !pass ? `${caught.code ?? ""} ${caught.message}` : "",
    });
  }
  const reject = (label, patch = {}, before, reason, code = "23514") =>
    scenario(label, { before, code, reason, action: () => insertSignal(patch) });
  const changeTick =
    (fragment, id = 2) =>
    () =>
      db.exec(`UPDATE public.polymarket_odds_ticks SET ${fragment} WHERE id = ${id}`);

  await scenario("service records a verified prospective observation; DB overrides recorded_at", {
    check: (rows) => {
      assert.equal(rows.length, 1);
      assert.equal(rows[0].score, 80);
      assert.ok(Date.parse(rows[0].recorded_at) >= now);
      assert.equal(rows[0].outcome, "Alpha");
    },
  });
  await scenario("second team orientation uses its ask and the opposite price movement", {
    before: changeTick("team1_bid=.45,team1_ask=.47,team2_bid=.53,team2_ask=.55"),
    action: () =>
      insertSignal({
        selected_team_id: B,
        outcome: "Beta",
        book_price: 0.55,
        quote_team1_mid: 0.46,
        quote_team2_mid: 0.54,
      }),
  });
  await scenario("same condition replay with ignoreDuplicates preserves the original row", {
    action: async () => {
      const first = (await insertSignal()).rows[0];
      assert.equal(
        (
          await insertSignal(
            { outcome: "Later label" },
            "ON CONFLICT (condition_id) DO NOTHING RETURNING *",
          )
        ).rows.length,
        0,
      );
      const row = (await db.query("SELECT * FROM public.terminal_initial_signals")).rows[0];
      assert.equal(row.outcome, "Alpha");
      assert.deepEqual(row.recorded_at, first.recorded_at);
      return { rows: [] };
    },
  });
  await scenario("PK refuses a duplicate condition without an explicit ignore", {
    before: () => insertSignal(),
    code: "23505",
  });
  await scenario("service DO UPDATE cannot change a prior observation", {
    before: () => insertSignal(),
    code: "42501",
    action: () => insertSignal({}, "ON CONFLICT (condition_id) DO UPDATE SET score=excluded.score"),
  });
  await scenario("even owner DO UPDATE reaches the immutable trigger", {
    role: null,
    before: () => insertSignal(),
    code: "23514",
    action: () => insertSignal({}, "ON CONFLICT (condition_id) DO UPDATE SET score=excluded.score"),
  });

  for (const status of ["live", "finished", "postponed", "cancelled"]) {
    await reject(`fixture ${status} is refused`, {}, () =>
      db.query("UPDATE public.matches SET status=$1", [status]),
    );
  }
  await reject("fixture reassigned to another team is refused", {}, () =>
    db.query("UPDATE public.matches SET team1_id=$1", [C]),
  );
  await reject("fixture format drift is refused", { format: "BO1" });
  await reject("fixture kickoff drift is refused", { scheduled_at: at(3_600_001) });
  await reject("Gamma start drift above 15 minutes is refused", { market_start_at: at(4_500_001) });
  await scenario("Gamma drift at the 15-minute boundary is accepted", {
    action: () => insertSignal({ market_start_at: at(4_500_000) }),
  });
  await reject(
    "already-started Gamma market is refused",
    { scheduled_at: at(600_000), market_start_at: at(-1) },
    async () => {
      await db.query("UPDATE public.matches SET scheduled_at=$1", [at(600_000)]);
      await db.query("UPDATE public.polymarket_odds_ticks SET scheduled_at=$1", [at(600_000)]);
    },
    "terminal_signal_invalid_time",
  );
  await reject(
    "future evaluation is refused",
    { observed_at: at(60_000) },
    undefined,
    "terminal_signal_invalid_time",
  );
  await reject(
    "evaluation older than 120s is refused",
    { observed_at: at(-121_000), fetched_at: at(-129_000) },
    changeTick(`observed_at='${at(-130_000)}',fetched_at='${at(-129_000)}'`),
    "terminal_signal_invalid_time",
  );
  await reject(
    "provider fetch after evaluation is refused",
    { fetched_at: at(1_000) },
    undefined,
    "terminal_signal_invalid_time",
  );
  await reject(
    "provenance must be the exact stored quote fetch time",
    { fetched_at: at(-2_000) },
    undefined,
    "terminal_signal_provenance_mismatch",
  );
  await reject("infinite source time is refused", { fetched_at: "-infinity" });
  await reject("infinite Gamma start is refused", { market_start_at: "infinity" });
  await reject(
    "tick observed after it was fetched is refused",
    {},
    changeTick("fetched_at=observed_at-interval '1 second'"),
  );
  await reject(
    "opening fetched after evaluation is refused",
    {},
    changeTick(`fetched_at='${at(1_000)}'`, 1),
  );
  await reject(
    "quote outside evaluation freshness is refused",
    { fetched_at: at(-121_500) },
    changeTick(`observed_at='${at(-122_000)}',fetched_at='${at(-121_500)}'`),
    "terminal_signal_stale_quote",
  );
  await reject(
    "quote ages out before DB recording even when evaluation was fresh",
    {
      observed_at: at(-10_000),
      fetched_at: at(-120_500),
    },
    changeTick(`observed_at='${at(-121_000)}',fetched_at='${at(-120_500)}'`),
    "terminal_signal_stale_quote",
  );
  await reject("missing opening id is refused", { opening_tick_id: 999 });
  await reject("missing quote id is refused", { quote_tick_id: 999 });
  for (const [label, fragment] of [
    ["another match", `match_id='${C}'`],
    ["another market", "market_id='9'"],
    ["other orientation", `team1_id='${B}',team2_id='${A}'`],
    ["another kickoff", "scheduled_at=scheduled_at+interval '1 second'"],
    ["another source", "source='other'"],
    ["conflicting provenance", "source_id='other'"],
    ["not tradeable", "tradeable=false"],
  ]) {
    await reject(`quote from ${label} is refused`, {}, changeTick(fragment));
    await reject(`opening from ${label} is refused`, {}, changeTick(fragment, 1));
  }
  await reject("a newer closed tick prevents fallback to an older valid quote", {}, () =>
    insert("polymarket_odds_ticks", {
      ...tick,
      id: 3,
      observed_at: at(-5_000),
      fetched_at: at(-4_000),
      tradeable: false,
    }),
  );
  await reject("an earlier tradeable invalid book prevents choosing a convenient opening", {}, () =>
    insert("polymarket_odds_ticks", {
      ...tick,
      id: 0,
      observed_at: at(-700_000),
      fetched_at: at(-699_000),
      team1_bid: null,
    }),
  );
  await scenario("a future unknown tick does not change the evaluation's known head", {
    before: () =>
      insert("polymarket_odds_ticks", {
        ...tick,
        id: 3,
        observed_at: at(-500),
        fetched_at: at(60_000),
        tradeable: false,
      }),
  });
  await scenario("a tick from a different reschedule does not become the opening", {
    before: () =>
      insert("polymarket_odds_ticks", {
        ...tick,
        id: 0,
        observed_at: at(-700_000),
        scheduled_at: at(3_660_000),
      }),
  });
  await reject("same timestamp uses id to identify the latest tick, including invalid", {}, () =>
    insert("polymarket_odds_ticks", {
      ...tick,
      id: 3,
      observed_at: at(-10_000),
      fetched_at: at(-9_000),
      tradeable: false,
    }),
  );
  await reject(
    "price movement with an opening at the exact same timestamp is refused",
    {},
    changeTick(`observed_at='${at(-10_000)}',fetched_at='${at(-9_000)}'`, 1),
    "terminal_signal_tick_order",
  );
  for (const [label, fragment] of [
    ["missing bid", "team1_bid=NULL"],
    ["crossed book", "team1_bid=.64"],
    ["zero bid", "team2_bid=0"],
    ["ask of one", "team2_ask=1"],
    ["NaN ask", "team1_ask='NaN'"],
    ["infinite ask", "team1_ask='Infinity'"],
  ])
    await reject(`invalid quote: ${label}`, {}, changeTick(fragment));
  await reject("forged opening midpoint is refused", { opening_team1_mid: 0.540001 });
  await reject("forged quote midpoint is refused", { quote_team2_mid: 0.380001 });
  await reject("book price is selected ask, not midpoint", { book_price: 0.62 });
  await scenario("sub-nanounit JS decimal differences are tolerated", {
    action: () =>
      insertSignal({
        opening_team1_mid: 0.5400000005,
        quote_team2_mid: 0.3800000005,
        book_price: 0.6300000005,
      }),
  });
  await reject("forged score is refused", { score: 100 });
  await reject(
    "one-sided price rise does not meet the two-sided movement rule",
    {
      quote_team2_mid: 0.4,
    },
    changeTick("team2_bid=.39,team2_ask=.41"),
  );
  await scenario("movement exactly 7pp qualifies with score 70", {
    before: changeTick("team1_bid=.60,team1_ask=.62,team2_bid=.38,team2_ask=.40"),
    action: () =>
      insertSignal({ quote_team1_mid: 0.61, quote_team2_mid: 0.39, book_price: 0.62, score: 70 }),
  });
  await scenario("decimal .0705 rounds consistently to score 71", {
    before: changeTick("team1_bid=.6005,team1_ask=.6205,team2_bid=.3795,team2_ask=.3995"),
    action: () =>
      insertSignal({
        quote_team1_mid: 0.6105,
        quote_team2_mid: 0.3895,
        book_price: 0.6205,
        score: 71,
      }),
  });
  await scenario("score saturates at 100 for a stronger movement", {
    before: changeTick("team1_bid=.69,team1_ask=.71,team2_bid=.29,team2_ask=.31"),
    action: () =>
      insertSignal({ quote_team1_mid: 0.7, quote_team2_mid: 0.3, book_price: 0.71, score: 100 }),
  });
  for (const [label, patch] of [
    ["noncanonical condition", { condition_id: `0x${"A".repeat(64)}` }],
    ["wrong rule version", { rule_version: "initial-price-v2" }],
    ["wrong source", { source_id: "other" }],
    ["empty outcome", { outcome: "" }],
    ["untrimmed outcome", { outcome: " Alpha " }],
    ["oversized outcome", { outcome: "a".repeat(141) }],
    ["other domain URL", { source_url: "https://polymarket.com.evil/event/cs2-alpha" }],
    ["non-event URL", { source_url: "https://polymarket.com/market/cs2-alpha" }],
    ["non-CS2 URL", { source_url: "https://polymarket.com/event/nba-alpha" }],
    ["URL with query", { source_url: `${URL}?token=x` }],
  ])
    await reject(label, patch);

  for (const role of ["service_role", "authenticated", "anon", null]) {
    for (const [op, sql] of [
      ["UPDATE", "UPDATE public.terminal_initial_signals SET outcome='changed'"],
      ["DELETE", "DELETE FROM public.terminal_initial_signals"],
      ["TRUNCATE", "TRUNCATE public.terminal_initial_signals"],
    ])
      await scenario(`${role ?? "owner"} cannot ${op}`, {
        role,
        before: () => insertSignal(),
        action: () => db.query(sql),
        code: role ? "42501" : "23514",
      });
  }
  await scenario("anon cannot SELECT", {
    role: "anon",
    action: () => db.query("SELECT * FROM public.terminal_initial_signals"),
    code: "42501",
  });
  await scenario("member cannot INSERT", { role: "authenticated", code: "42501" });
  await scenario("anon cannot INSERT", { role: "anon", code: "42501" });
  await scenario("non-admin member sees no rows under RLS", {
    role: "authenticated",
    before: () => insertSignal(),
    action: () => db.query("SELECT * FROM public.terminal_initial_signals"),
    check: (rows) => assert.equal(rows.length, 0),
  });
  await scenario("admin reads the sealed observation under RLS", {
    role: "authenticated",
    before: async () => {
      await insertSignal();
      await db.exec("SET LOCAL test.admin='on'");
    },
    action: () => db.query("SELECT * FROM public.terminal_initial_signals"),
    check: (rows) => assert.equal(rows.length, 1),
  });
  await scenario("service reads the sealed observation", {
    before: () => insertSignal(),
    action: () => db.query("SELECT * FROM public.terminal_initial_signals"),
    check: (rows) => assert.equal(rows.length, 1),
  });
  await scenario(
    "grant matrix removes Supabase default writes and keeps only required privileges",
    {
      role: null,
      action: () =>
        db.query(`SELECT role, privilege,
      has_table_privilege(role, 'public.terminal_initial_signals', privilege) AS allowed
      FROM unnest(ARRAY['service_role','authenticated','anon']) AS role
      CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege`),
      check: (rows) => {
        for (const row of rows)
          assert.equal(
            row.allowed,
            (row.role === "service_role" && ["SELECT", "INSERT"].includes(row.privilege)) ||
              (row.role === "authenticated" && row.privilege === "SELECT"),
            `${row.role} ${row.privilege}`,
          );
      },
    },
  );
  await scenario("guard execution is private and RLS is enabled", {
    role: null,
    action: () =>
      db.query(`SELECT relrowsecurity AS enabled,
      has_function_privilege('anon','public.guard_terminal_initial_signal()','EXECUTE') AS anon_exec,
      has_function_privilege('authenticated','public.guard_terminal_initial_signal()','EXECUTE') AS member_exec,
      has_function_privilege('service_role','public.guard_terminal_initial_signal()','EXECUTE') AS service_exec
      FROM pg_class WHERE oid='public.terminal_initial_signals'::regclass`),
    check: (rows) =>
      assert.deepEqual(rows[0], {
        enabled: true,
        anon_exec: false,
        member_exec: false,
        service_exec: true,
      }),
  });
} finally {
  await db.close();
}
for (const result of results)
  console.log(
    `${result.pass ? "pass" : "FAIL"} | ${result.label}${result.error ? ` | ${result.error}` : ""}`,
  );
const failed = results.filter((result) => !result.pass).length;
console.log(`${results.length - failed} pass / ${failed} fail; disposable PGlite only`);
if (failed) throw new Error(`terminal_initial_signals: ${failed} SQL guard scenarios failed`);
