/**
 * Fatigue-vs-market study (research only; value track, queue item 10, the part
 * with data in the DB). Question: does an as-of fatigue asymmetry (rest, 48h
 * load) or the price itself (favourite/longshot scale) correct the Polymarket
 * CLOSING price,
 *   p = sigmoid(logit(m) + β·x / sd_train(x)),
 * with one β per variable, no intercept, an L2 penalty and a pre-registered gate
 * (diário 2026-11-09 ~12h45 UTC, version FATIGUE_MARKET_VERSION)?
 *
 * Protocol (declared before the data was exported and the test was read):
 *  - variables (K = 3, fixed order): rest = ln(1+min(h1,336)) − ln(1+min(h2,336)),
 *    load48 = n48_1 − n48_2, mscale = logit(m);
 *  - one global chronological 60/20/20 split over every fixture with a closing
 *    price (same definition as market-correction-study.ts);
 *  - λ chosen on validation (grid {0.25,1,4,16,64}, ties → larger λ); final β
 *    refitted on train+validation; gate: n ≥ 30, converged, validation gain vs
 *    market, |Wald z| ≥ 2.394 (Bonferroni two-sided 0.05/3, sign free), else
 *    β = 0 (the market itself, EV 0);
 *  - test read once: Δ log loss (corrected − market) with a paired bootstrap
 *    IC95 (B = 10 000, seed 20261109); n_test < 30 → "inconclusivo";
 *  - secondary (no decision power): raw β on test; 1-unit ROI buying the ask
 *    when p/ask − 1 ≥ 3% and spread ≤ 0.05.
 *
 * Input: scripts/research/fixtures/fatigue-market-2026-11-09.json (exported by
 * DATASET_SQL, SELECT only, through the Lovable `query_database` tool).
 * Usage: bunx tsx scripts/research/fatigue-market-study.ts [fixture.json] [--json]
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  MARKET_CORRECTION_PARAMS,
  chronoSplit,
  fairFromBook,
  logLoss,
  logit,
  pairedBootstrap,
  sigmoid,
} from "../../src/lib/engine/market-correction";

export const FATIGUE_MARKET_VERSION = "fatigue-market-v1/offset-l2-noint";

/** Pre-declared (diário 2026-11-09 ~12h45 UTC). Changing anything is a new version. */
export const FATIGUE_MARKET_PARAMS = {
  clamp: 0.01,
  lambdaGrid: [0.25, 1, 4, 16, 64] as readonly number[],
  /** Φ⁻¹(1 − 0.05/(2·3)) ≈ 2.394: Bonferroni over the 3 variables, two-sided. */
  zCrit: 2.394,
  minFitN: 30,
  minTestN: 30,
  restCapHours: 336,
  bootstrapB: 10_000,
  seed: 20261109,
  valueEdge: 0.03,
  valueMaxSpread: 0.05,
} as const;
const P = FATIGUE_MARKET_PARAMS;

export const FEATURES = ["rest", "load48", "mscale"] as const;
type Feature = (typeof FEATURES)[number];

/** Exact export query (read-only). The closing CTE is copied from market-correction-study.ts. */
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
r as (
  select fx.id, fx.k, fx.f, fx.y, c.src, round(extract(epoch from (fx.k - c.observed_at)) / 60)::int lead, c.a1, c.b1, c.a2, c.b2,
    (select round((extract(epoch from (fx.k - max(m2.scheduled_at))) / 3600)::numeric, 2) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team1_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '336 hours') h1,
    (select round((extract(epoch from (fx.k - max(m2.scheduled_at))) / 3600)::numeric, 2) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team2_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '336 hours') h2,
    (select count(*) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team1_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '48 hours') n1,
    (select count(*) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team2_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '48 hours') n2
  from fx join closing c on c.match_id = fx.id),
t as (select count(*) n, string_agg('["' || id || '","' || to_char(k at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '","' || f || '",' || y || ',"' || src || '",' || lead || ',' || a1::float8 || ',' || b1::float8 || ',' || a2::float8 || ',' || b2::float8 || ',' || coalesce(h1::text, 'null') || ',' || coalesce(h2::text, 'null') || ',' || n1 || ',' || n2 || ']', E',\\n' order by k, id) txt from r)
select n, md5(txt) h, length(txt) len, txt from t`;

// ---------------------------------------------------------------- pure fit --

export type Row = { o: number; x: number; y: 0 | 1 };
export type Fit = {
  beta: number;
  lambda: number;
  n: number;
  se: number | null;
  z: number | null;
  converged: boolean;
};

/** Penalised NLL Σ logloss(sigmoid(o + βx)) + (λ/2)β², Newton–Raphson (convex for λ > 0). */
export function fitOffset(rows: readonly Row[], lambda: number): Fit {
  let beta = 0,
    h = lambda,
    converged = false;
  for (let it = 0; it < 100; it++) {
    let g = lambda * beta;
    h = lambda;
    for (const r of rows) {
      const p = sigmoid(r.o + beta * r.x);
      g += (p - r.y) * r.x;
      h += p * (1 - p) * r.x * r.x;
    }
    if (!(h > 1e-12)) break;
    const step = g / h;
    beta -= step;
    if (Math.abs(step) < 1e-10) {
      converged = true;
      break;
    }
  }
  const se = h > 1e-12 ? Math.sqrt(1 / h) : null;
  return { beta, lambda, n: rows.length, se, z: se ? beta / se : null, converged };
}

const prob = (r: Row, beta: number) => sigmoid(r.o + beta * r.x);
const meanLl = (rows: readonly Row[], beta: number) =>
  rows.reduce((s, r) => s + logLoss(prob(r, beta), r.y, P.clamp), 0) / rows.length;

export function selectLambda(train: readonly Row[], validation: readonly Row[]) {
  let best: { lambda: number; fit: Fit; val: number } | null = null;
  for (const lambda of P.lambdaGrid) {
    const fit = fitOffset(train, lambda);
    const val = meanLl(validation, fit.beta);
    if (
      !best ||
      val < best.val - 1e-12 ||
      (Math.abs(val - best.val) <= 1e-12 && lambda > best.lambda)
    )
      best = { lambda, fit, val };
  }
  return best!;
}

export function gate(
  fit: Fit,
  validationImproved: boolean,
): { beta: number; kept: boolean; reason: string } {
  const zero = (reason: string) => ({ beta: 0, kept: false, reason });
  if (fit.n < P.minFitN) return zero(`amostra de ajuste ${fit.n} < ${P.minFitN}`);
  if (!fit.converged || fit.z === null) return zero("ajuste não convergiu");
  if (!validationImproved) return zero("não melhorou o mercado na validação");
  if (Math.abs(fit.z) < P.zCrit) return zero(`|z| = ${Math.abs(fit.z).toFixed(2)} < ${P.zCrit}`);
  return { beta: fit.beta, kept: true, reason: `|z| = ${Math.abs(fit.z).toFixed(2)} ≥ ${P.zCrit}` };
}

// ------------------------------------------------------------------- data --

const args = process.argv.slice(2);
const file =
  args.find((a) => !a.startsWith("--")) ??
  "scripts/research/fixtures/fatigue-market-2026-11-09.json";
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
    number | null,
    number | null,
    number,
    number,
  ][];
};
const a0 = text.indexOf('"rows":[\n') + 9,
  b0 = text.lastIndexOf("\n]}");
const md5 = createHash("md5").update(text.slice(a0, b0)).digest("hex");
if (ds.meta.rowsMd5 && md5 !== ds.meta.rowsMd5)
  throw new Error(`fixture md5 ${md5} != ${ds.meta.rowsMd5}`);

type Fx = {
  id: string;
  at: number;
  format: string;
  y: 0 | 1;
  m: number;
  o: number;
  ask1: number;
  bid1: number;
  ask2: number;
  bid2: number;
  raw: Record<Feature, number>;
};
const cap = (h: number | null) => Math.min(h ?? P.restCapHours, P.restCapHours);
const fixtures: Fx[] = ds.rows
  .flatMap(([id, k, format, y, , , ask1, bid1, ask2, bid2, h1, h2, n1, n2]) => {
    const m = fairFromBook({ ask1, bid1, ask2, bid2 }, MARKET_CORRECTION_PARAMS.maxSpread);
    if (m === null) return [];
    const o = logit(m, P.clamp);
    return [
      {
        id,
        at: Date.parse(k),
        format,
        y,
        m,
        o,
        ask1,
        bid1,
        ask2,
        bid2,
        raw: {
          rest: Math.log1p(cap(h1)) - Math.log1p(cap(h2)),
          load48: n1 - n2,
          mscale: o,
        },
      },
    ];
  })
  .sort((x, y) => x.at - y.at || x.id.localeCompare(y.id));

const split = chronoSplit(fixtures);
const windowOf = (s: Fx[]) =>
  s.length
    ? `${new Date(s[0]!.at).toISOString().slice(0, 16)}..${new Date(s[s.length - 1]!.at).toISOString().slice(0, 16)}`
    : "-";
const sdOf = (xs: number[]) => {
  const mu = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mu) ** 2, 0) / Math.max(1, xs.length - 1));
};

// ---- Phase 1: chosen on train/validation only (test untouched) ----
const decisions = FEATURES.map((f) => {
  const sd = sdOf(split.train.map((x) => x.raw[f])) || 1;
  const rowsOf = (s: Fx[]): Row[] => s.map((x) => ({ o: x.o, x: x.raw[f] / sd, y: x.y }));
  const train = rowsOf(split.train),
    validation = rowsOf(split.validation);
  const sel = selectLambda(train, validation);
  const valMarket = meanLl(validation, 0);
  const fit = fitOffset([...train, ...validation], sel.lambda);
  const g = gate(fit, sel.val < valMarket);
  return {
    feature: f,
    sd,
    rowsOf,
    lambda: sel.lambda,
    valMarket,
    valCorrected: sel.val,
    trainBeta: sel.fit.beta,
    fit,
    gate: g,
  };
});
Object.freeze(decisions);

// ---- Phase 2: test, read once ----
function valueRoi(test: Fx[], pOf: (x: Fx) => number) {
  const profits: number[] = [];
  for (const x of test) {
    const p1 = pOf(x);
    const sides = [
      { p: p1, ask: x.ask1, spread: x.ask1 - x.bid1, won: x.y === 1 },
      { p: 1 - p1, ask: x.ask2, spread: x.ask2 - x.bid2, won: x.y === 0 },
    ]
      .map((s) => ({ ...s, ev: s.p / s.ask - 1 }))
      .filter((s) => s.ev >= P.valueEdge && s.spread <= P.valueMaxSpread + 1e-12)
      .sort((u, v) => v.ev - u.ev);
    const s = sides[0];
    if (s) profits.push(s.won ? 1 / s.ask - 1 : -1);
  }
  return {
    bets: profits.length,
    roi: profits.length ? pairedBootstrap(profits, P.bootstrapB, P.seed) : null,
  };
}

const results = decisions.map((d) => {
  const test = d.rowsOf(split.test);
  const llM = test.map((r) => logLoss(prob(r, 0), r.y, P.clamp));
  const llC = test.map((r) => logLoss(prob(r, d.gate.beta), r.y, P.clamp));
  const llR = test.map((r) => logLoss(prob(r, d.fit.beta), r.y, P.clamp));
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const dC = pairedBootstrap(
    llC.map((x, i) => x - llM[i]!),
    P.bootstrapB,
    P.seed,
  );
  const rawDiffs = llR.map((x, i) => x - llM[i]!);
  const dR = pairedBootstrap(rawDiffs, P.bootstrapB, P.seed);
  const sdDiff = sdOf(rawDiffs);
  const nFor001 = Math.ceil((((1.96 + 0.8416) * sdDiff) / 0.01) ** 2);
  const n = test.length;
  const verdict = !d.gate.kept
    ? "sem vantagem: β = 0, devolve o mercado (EV 0)"
    : n < P.minTestN
      ? "inconclusivo (n de teste < 30)"
      : dC!.upper < 0
        ? "correção melhor que o fechamento (IC95 < 0)"
        : dC!.lower > 0
          ? "correção pior que o fechamento (IC95 > 0)"
          : "inconclusivo (IC95 cruza 0)";
  const testFx = split.test;
  const pGated = (x: Fx) => sigmoid(x.o + d.gate.beta * (x.raw[d.feature] / d.sd));
  const pRaw = (x: Fx) => sigmoid(x.o + d.fit.beta * (x.raw[d.feature] / d.sd));
  return {
    feature: d.feature,
    sdTrain: d.sd,
    nTrain: split.train.length,
    nValidation: split.validation.length,
    nTest: n,
    lambda: d.lambda,
    betaTrain: d.trainBeta,
    betaFit: d.fit.beta,
    zFit: d.fit.z,
    betaUsed: d.gate.beta,
    gate: d.gate.reason,
    validation: { market: d.valMarket, corrected: d.valCorrected },
    test: {
      market: mean(llM),
      corrected: mean(llC),
      rawCorrected: mean(llR),
      deltaCorrected: dC,
      deltaRawCorrected: dR,
      sdRawDiff: sdDiff,
      nFor001,
      valueGated: valueRoi(testFx, pGated),
      valueRaw: valueRoi(testFx, pRaw),
    },
    verdict,
  };
});

const summary = {
  version: FATIGUE_MARKET_VERSION,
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
  featureSummary: Object.fromEntries(
    FEATURES.map((f) => {
      const xs = fixtures.map((x) => x.raw[f]);
      return [
        f,
        {
          mean: xs.reduce((s, x) => s + x, 0) / xs.length,
          sd: sdOf(xs),
          nonZero: xs.filter((x) => x !== 0).length,
        },
      ];
    }),
  ),
  marketOnlyValue: valueRoi(split.test, (x) => x.m),
  results,
  anyEdge: results.some(
    (r) =>
      r.betaUsed !== 0 &&
      r.nTest >= P.minTestN &&
      r.test.deltaCorrected &&
      r.test.deltaCorrected.upper < 0,
  ),
};

if (asJson) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  const f = (x: number | null | undefined, d = 4) =>
    x == null || Number.isNaN(x) ? "-" : x.toFixed(d);
  const ci = (c: { mean: number; lower: number; upper: number } | null) =>
    c ? `${f(c.mean)} [${f(c.lower)}; ${f(c.upper)}]` : "-";
  console.log(`${FATIGUE_MARKET_VERSION} | fixture md5 ${md5} | n=${fixtures.length}`);
  console.log(
    `split train ${split.train.length} ${summary.split.windows.train} | val ${split.validation.length} ${summary.split.windows.validation} | test ${split.test.length} ${summary.split.windows.test}`,
  );
  console.log(`features ${JSON.stringify(summary.featureSummary)}`);
  for (const r of results) {
    console.log(
      `${r.feature.padEnd(7)} λ=${r.lambda} β_tr=${f(r.betaTrain, 3)} | val merc ${f(r.validation.market)} corr ${f(r.validation.corrected)} | β̂(tr+val)=${f(r.betaFit, 3)} z=${f(r.zFit, 2)} β usado=${f(r.betaUsed, 3)} (${r.gate})`,
    );
    console.log(
      `        teste n=${r.nTest}: merc ${f(r.test.market)} corr ${f(r.test.corrected)} cru ${f(r.test.rawCorrected)} | Δ corr−merc ${ci(r.test.deltaCorrected)} | Δ cru−merc ${ci(r.test.deltaRawCorrected)} | sd Δ ${f(r.test.sdRawDiff)} → n p/ 0,01 ≈ ${r.test.nFor001}`,
    );
    console.log(
      `        valor (portão) apostas=${r.test.valueGated.bets} ROI ${ci(r.test.valueGated.roi)} | valor (β cru) apostas=${r.test.valueRaw.bets} ROI ${ci(r.test.valueRaw.roi)} | ${r.verdict}`,
    );
  }
  console.log(`mercado puro no teste: apostas=${summary.marketOnlyValue.bets}`);
  console.log(`vantagem demonstrada em alguma variável: ${summary.anyEdge ? "sim" : "não"}`);
}
