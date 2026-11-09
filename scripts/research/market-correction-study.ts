/**
 * Market-correction study (research only; value track). Question: does any
 * forecast recorded before kickoff improve the Polymarket CLOSING price when it
 * enters only as a correction of the market,
 *   p = sigmoid(logit(m) + β·(logit(model) − logit(m))),
 * with β learnt under a pre-registered L2 penalty and gate
 * (`src/lib/engine/market-correction.ts`, diário 2026-11-09 noite)?
 *
 * Protocol (declared before the test was read):
 *  - one global chronological 60/20/20 split over every fixture with a closing
 *    price (same windows for every model; a model only uses its own fixtures);
 *  - λ chosen on validation (grid MARKET_CORRECTION_PARAMS.lambdaGrid); final β
 *    refitted on train+validation; gate: validation gain AND n ≥ 30 AND β > 0
 *    AND Wald z ≥ 3.03 (Bonferroni over 13 models), else β = 0 (EV 0);
 *  - test read once: log loss of model, market, corrected; Δ vs market with a
 *    paired bootstrap IC95; n_test < 30 → "inconclusivo".
 *
 * Input: the JSON exported by DATASET_SQL (SELECT only) through the Lovable
 * `query_database` tool: scripts/research/fixtures/market-correction-2026-11-09.json
 * Usage: bunx tsx scripts/research/market-correction-study.ts [fixture.json] [--json]
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  MARKET_CORRECTION_PARAMS as P,
  MARKET_CORRECTION_VERSION,
  chronoSplit,
  correctedProbability,
  fairFromBook,
  fitCorrection,
  gateBeta,
  logLoss,
  meanLogLoss,
  pairedBootstrap,
  selectLambda,
  type Correction,
  type FitRow,
} from "../../src/lib/engine/market-correction";

/** Exact export query (read-only). Re-running it later returns more fixtures; the fixture's rowsMd5 pins this run. */
export const DATASET_SQL = `
with fx as (
  select m.id, m.team1_id, m.team2_id, m.scheduled_at k, m.format::text f,
         case when m.winner_team_id = m.team1_id then 1 when m.winner_team_id = m.team2_id then 0 end y
  from matches m where m.status = 'finished' and m.winner_team_id is not null and m.format::text in ('BO1','BO3','BO5')),
obs as (
  select t.match_id, t.observed_at, t.scheduled_at rs, 'tick' src, t.tradeable, t.team1_id, t.team2_id, t.team1_ask, t.team1_bid, t.team2_ask, t.team2_bid from polymarket_odds_ticks t
  union all
  select s.match_id, s.observed_at, s.scheduled_at, 'snap', s.tradeable, s.team1_id, s.team2_id, s.team1_ask, s.team1_bid, s.team2_ask, s.team2_bid from market_kickoff_snapshots s),
oriented as (
  select o.match_id, o.observed_at, o.src, fx.k,
    case when o.team1_id = fx.team1_id then o.team1_ask else o.team2_ask end a1,
    case when o.team1_id = fx.team1_id then o.team1_bid else o.team2_bid end b1,
    case when o.team1_id = fx.team1_id then o.team2_ask else o.team1_ask end a2,
    case when o.team1_id = fx.team1_id then o.team2_bid else o.team1_bid end b2
  from obs o join fx on fx.id = o.match_id
  where o.tradeable
    and ((o.team1_id = fx.team1_id and o.team2_id = fx.team2_id) or (o.team1_id = fx.team2_id and o.team2_id = fx.team1_id))
    and o.observed_at < least(fx.k, o.rs) and o.observed_at >= fx.k - interval '6 hours'),
closing as (
  select distinct on (match_id) * from oriented
  where a1 is not null and b1 is not null and a2 is not null and b2 is not null
    and b1 > 0 and a1 < 1 and b1 <= a1 and a1 - b1 <= 0.10
    and b2 > 0 and a2 < 1 and b2 <= a2 and a2 - b2 <= 0.10
  order by match_id, observed_at desc, src),
sf as (
  select distinct on (s.match_id, s.key) s.match_id, s.key,
    case when s.team1_id = fx.team1_id then s.team1_prob else 1 - s.team1_prob end p
  from (select s.*, case
      when model_version like 'logreg-v2-%' then 'logreg_v2'
      when model_version like 'logreg-%' then 'logreg'
      when model_version like 'lgbm-v2-%' then 'lgbm_v2'
      when model_version like 'lgbm-%' then 'lgbm'
      when model_version = 'elo-series-v1/k24' then 'elo'
      when model_version = 'v5-shadow-2026-11-03/hl30-l30' then 'v5'
      when model_version = 'v6-tier-fast-2026-11-04/k16-t50-b1.5-dur' then 'v6'
      when model_version = 'v7-roster-2026-11-05/k24-shrink0.5' then 'v7'
      when model_version = 'glicko-v1/c12-rd350' then 'glicko'
      when model_version = 'ensemble-v1/elo-glicko-ctx' then 'ens'
      when model_version = 'map-v1/k20-km16-s8' then 'map1'
      when model_version = 'map-v2/k20-km16-s8-mov1-uniform' then 'map2' end key
    from shadow_forecasts s) s
  join fx on fx.id = s.match_id
  where s.key is not null and s.team1_prob is not null
    and ((s.team1_id = fx.team1_id and s.team2_id = fx.team2_id) or (s.team1_id = fx.team2_id and s.team2_id = fx.team1_id))
    and s.created_at < least(fx.k, s.scheduled_at)
  order by s.match_id, s.key, s.created_at desc),
op as (
  select distinct on (o.match_id) o.match_id, 'op'::text key,
    case when o.team1_id = fx.team1_id then (o.inputs->>'probability1')::numeric else 1 - (o.inputs->>'probability1')::numeric end p
  from pregame_opinions o join fx on fx.id = o.match_id
  where o.inputs->>'probability1' is not null
    and ((o.team1_id = fx.team1_id and o.team2_id = fx.team2_id) or (o.team1_id = fx.team2_id and o.team2_id = fx.team1_id))
    and o.recorded_at < least(fx.k, o.scheduled_at)
  order by o.match_id, o.recorded_at desc),
probs as (select * from sf union all select * from op),
r as (
  select fx.id, fx.k, fx.f, fx.y, c.src, round(extract(epoch from (fx.k - c.observed_at)) / 60)::int lead, c.a1, c.b1, c.a2, c.b2,
    coalesce((select string_agg('"' || p.key || '":' || round(p.p, 4)::text, ',' order by p.key) from probs p where p.match_id = fx.id), '') pm
  from fx join closing c on c.match_id = fx.id),
t as (select string_agg('["' || id || '","' || to_char(k at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '","' || f || '",' || y || ',"' || src || '",' || lead || ',' || a1::float8 || ',' || b1::float8 || ',' || a2::float8 || ',' || b2::float8 || ',{' || pm || '}]', E',\\n' order by k, id) txt from r)
select md5(txt) h, length(txt) len, txt from t`;

/** Pre-declared model list and order (13 models → Bonferroni K = 13). */
export const MODELS = [
  "elo",
  "v5",
  "v6",
  "v7",
  "glicko",
  "ens",
  "map1",
  "map2",
  "logreg",
  "logreg_v2",
  "lgbm",
  "lgbm_v2",
  "op",
] as const;
const MIN_TEST_N = 30;

const args = process.argv.slice(2);
const file =
  args.find((a) => !a.startsWith("--")) ??
  "scripts/research/fixtures/market-correction-2026-11-09.json";
const asJson = args.includes("--json");
const text = readFileSync(file, "utf8");
const ds = JSON.parse(text) as {
  meta: { rowsMd5?: string };
  rows: [
    string,
    string,
    string,
    0 | 1,
    string,
    number,
    number,
    number,
    number,
    number,
    Record<string, number>,
  ][];
};
const a = text.indexOf('"rows":[\n') + 9,
  b = text.lastIndexOf("\n]}");
const md5 = createHash("md5").update(text.slice(a, b)).digest("hex");
if (ds.meta.rowsMd5 && md5 !== ds.meta.rowsMd5)
  throw new Error(`fixture md5 ${md5} != ${ds.meta.rowsMd5}`);

type Fx = {
  id: string;
  at: number;
  format: string;
  y: 0 | 1;
  m: number;
  src: string;
  lead: number;
  p: Record<string, number>;
};
const fixtures: Fx[] = ds.rows
  .flatMap(([id, k, format, y, src, lead, ask1, bid1, ask2, bid2, p]) => {
    const m = fairFromBook({ ask1, bid1, ask2, bid2 });
    return m === null ? [] : [{ id, at: Date.parse(k), format, y, m, src, lead, p }];
  })
  .sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));

const split = chronoSplit(fixtures);
const windowOf = (s: Fx[]) =>
  s.length
    ? `${new Date(s[0]!.at).toISOString().slice(0, 16)}..${new Date(s[s.length - 1]!.at).toISOString().slice(0, 16)}`
    : "-";
const rowsFor = (s: Fx[], key: string): FitRow[] =>
  s.flatMap((f) =>
    typeof f.p[key] === "number" ? [{ market: f.m, model: f.p[key]!, y: f.y }] : [],
  );
const mll = (rows: FitRow[]) => meanLogLoss(rows, { beta: 0, intercept: 0 });
const modelLl = (rows: FitRow[]) =>
  rows.reduce((s, r) => s + logLoss(r.model, r.y), 0) / rows.length;

// ---- Phase 1: everything chosen on train/validation (test untouched) ----
const decisions = MODELS.map((key) => {
  const train = rowsFor(split.train, key),
    validation = rowsFor(split.validation, key);
  if (train.length === 0 || validation.length === 0) {
    return {
      key,
      train: train.length,
      validation: validation.length,
      lambda: null as number | null,
      valMarket: NaN,
      valCorrected: NaN,
      valModel: NaN,
      fit: null as ReturnType<typeof fitCorrection> | null,
      gate: { beta: 0, intercept: 0, kept: false, reason: "sem dados no treino ou na validação" },
    };
  }
  const sel = selectLambda(train, validation, P.lambdaGrid, { fitIntercept: P.fitIntercept });
  const valMarket = mll(validation);
  const validationImproved = sel.best.validationLogLoss < valMarket;
  const fit = fitCorrection([...train, ...validation], {
    lambda: sel.best.lambda,
    fitIntercept: P.fitIntercept,
  });
  const gate = gateBeta({ fit, validationImproved }, { zCrit: P.zCrit, minFitN: P.minFitN });
  return {
    key,
    train: train.length,
    validation: validation.length,
    lambda: sel.best.lambda,
    valMarket,
    valCorrected: sel.best.validationLogLoss,
    valModel: modelLl(validation),
    fit,
    gate,
  };
});
Object.freeze(decisions);

// ---- Phase 2: the test window, read once ----
const results = decisions.map((d) => {
  const test = rowsFor(split.test, d.key);
  const n = test.length;
  const gated: Correction = { beta: d.gate.beta, intercept: d.gate.intercept };
  const raw: Correction | null = d.fit ? { beta: d.fit.beta, intercept: d.fit.intercept } : null;
  const llM = test.map((r) => logLoss(r.market, r.y));
  const llC = test.map((r) => logLoss(correctedProbability(r.market, r.model, gated), r.y));
  const llP = test.map((r) => logLoss(r.model, r.y));
  const llR = raw
    ? test.map((r) => logLoss(correctedProbability(r.market, r.model, raw), r.y))
    : null;
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
  const brier = (f: (r: FitRow) => number) => mean(test.map((r) => (f(r) - r.y) ** 2));
  const dC = pairedBootstrap(llC.map((x, i) => x - llM[i]!));
  const dP = pairedBootstrap(llP.map((x, i) => x - llM[i]!));
  const dR = llR ? pairedBootstrap(llR.map((x, i) => x - llM[i]!)) : null;
  const verdict = !d.gate.kept
    ? "sem vantagem: β = 0, devolve o mercado (EV 0)"
    : n < MIN_TEST_N
      ? "inconclusivo (n de teste < 30)"
      : dC!.upper < 0
        ? "correção melhor que o fechamento (IC95 < 0)"
        : dC!.lower > 0
          ? "correção pior que o fechamento (IC95 > 0)"
          : "inconclusivo (IC95 cruza 0)";
  return {
    key: d.key,
    nTrain: d.train,
    nValidation: d.validation,
    nTest: n,
    lambda: d.lambda,
    betaFit: d.fit?.beta ?? null,
    zFit: d.fit?.z ?? null,
    betaUsed: d.gate.beta,
    gate: d.gate.reason,
    validation: { market: d.valMarket, corrected: d.valCorrected, model: d.valModel },
    test: {
      model: mean(llP),
      market: mean(llM),
      corrected: mean(llC),
      rawCorrected: llR ? mean(llR) : null,
      deltaCorrected: dC,
      deltaModel: dP,
      deltaRawCorrected: dR,
      brierMarket: brier((r) => r.market),
      brierModel: brier((r) => r.model),
    },
    verdict,
  };
});

const summary = {
  version: MARKET_CORRECTION_VERSION,
  params: P,
  fixture: file,
  rowsMd5: md5,
  nFixtures: fixtures.length,
  split: {
    train: split.train.length,
    validation: split.validation.length,
    test: split.test.length,
    windows: {
      train: windowOf(split.train),
      validation: windowOf(split.validation),
      test: windowOf(split.test),
    },
  },
  closingSources: fixtures.reduce<Record<string, number>>((acc, f) => {
    acc[f.src] = (acc[f.src] ?? 0) + 1;
    return acc;
  }, {}),
  results,
  anyEdge: results.some(
    (r) =>
      r.betaUsed !== 0 &&
      r.test.deltaCorrected &&
      r.test.deltaCorrected.upper < 0 &&
      r.nTest >= MIN_TEST_N,
  ),
};

if (asJson) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const f = (x: number | null | undefined, d = 4) =>
    x == null || Number.isNaN(x) ? "-" : x.toFixed(d);
  const ci = (c: { mean: number; lower: number; upper: number } | null) =>
    c ? `${f(c.mean)} [${f(c.lower)}; ${f(c.upper)}]` : "-";
  console.log(
    `${MARKET_CORRECTION_VERSION} | fixture md5 ${md5} | n=${fixtures.length} (${JSON.stringify(summary.closingSources)})`,
  );
  console.log(
    `split train ${split.train.length} ${summary.split.windows.train} | val ${split.validation.length} ${summary.split.windows.validation} | test ${split.test.length} ${summary.split.windows.test}`,
  );
  console.log(
    "modelo     nTr nVa nTe   λ     β̂     z    β usado | val: merc  corr  modelo | teste: modelo merc  corr | Δ corr−merc [IC95] | Δ modelo−merc [IC95] | Δ β̂ cru−merc [IC95] | portão / veredito",
  );
  for (const r of results) {
    console.log(
      [
        r.key.padEnd(10),
        String(r.nTrain).padStart(3),
        String(r.nValidation).padStart(3),
        String(r.nTest).padStart(3),
        String(r.lambda ?? "-").padStart(5),
        f(r.betaFit, 3).padStart(6),
        f(r.zFit, 2).padStart(5),
        f(r.betaUsed, 3).padStart(6),
        "|",
        f(r.validation.market),
        f(r.validation.corrected),
        f(r.validation.model),
        "|",
        f(r.test.model),
        f(r.test.market),
        f(r.test.corrected),
        "|",
        ci(r.test.deltaCorrected),
        "|",
        ci(r.test.deltaModel),
        "|",
        ci(r.test.deltaRawCorrected),
        "|",
        `${r.gate} / ${r.verdict}`,
      ].join(" "),
    );
  }
  console.log(`vantagem demonstrada em algum modelo: ${summary.anyEdge ? "sim" : "não"}`);
}
