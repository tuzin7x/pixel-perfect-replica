/**
 * Match-integrity monitor (owner mission 2026-11-23, policy p14): reads the public Polymarket fills of ONE CS2
 * match (series, map and handicap markets) and scores how strongly the money flow shows the patterns that
 * usually come with match-fixing. Pure and deterministic (R03): no network, no clock, no generative AI.
 *
 * Honesty rules built into the output:
 * - the score is a SUSPICION INDEX (0-100) of how many independent suspicious signals are present and how strong
 *   they are. It is NOT a calibrated probability that the match was fixed: there is no labelled set of fixed CS2
 *   matches with Polymarket data to calibrate against. The UI says so.
 * - high volume alone never makes a match suspicious: volume has a low weight and a broad, unconcentrated crowd
 *   lowers the score.
 * - every report separates FACTS (numbers read from the fills) from INTERPRETATION (what the rules infer).
 * - a reading made "as of" time T only uses fills the system had received by T (no look-ahead).
 */

export const INTEGRITY_MODEL_VERSION = "integrity-v1";

export type Side = "A" | "B";
export type Stage = "pre_hours" | "pre_minutes" | "live";
export type MarketKind = "series" | "map" | "handicap" | "totals" | "other";

export const STAGE_LABEL: Record<Stage, string> = {
  pre_hours: "horas antes",
  pre_minutes: "minutos antes",
  live: "ao vivo",
};

/** Minutes before kickoff where "horas antes" ends and "minutos antes" starts. */
export const MINUTES_STAGE_MS = 60 * 60_000;
/** Money below this in a stage is too little to read a pattern from. */
export const MIN_STAGE_USD = 1_000;
/** A wallet is "big" in this match from this much directional money (or one fill this large). */
export const BIG_WALLET_USD = 1_000;
/** Fills outside [0.03, 0.97] are treated as settled-price fills, not opinions. */
export const RESOLVED_LOW = 0.03;
export const RESOLVED_HIGH = 0.97;
/** Live one-sidedness and concentration count half: in-play money follows the scoreboard, which is public. */
export const LIVE_DISCOUNT = 0.5;

export interface IntegrityMarket {
  conditionId: string;
  kind: MarketKind;
  mapNumber?: number | null;
  label: string;
  /** Which team each outcome index stands for (null = not a team outcome, e.g. totals). */
  outcomeSide: [Side | null, Side | null];
  /** Outcome names as the source publishes them (e.g. "Over"/"Under"), when known. */
  outcomeNames?: [string | null, string | null];
}

export interface IntegrityTrade {
  id: string;
  wallet: string;
  conditionId: string;
  side: "BUY" | "SELL";
  outcomeIndex: number;
  /** Shares. */
  size: number;
  /** Price 0-1 of the traded outcome. */
  price: number;
  /** Execution time (ms). */
  ts: number;
  /** When the system received the fill (ms); used for as-of readings. Defaults to `ts`. */
  receivedAt?: number;
  txHash?: string | null;
}

export interface WalletHistory {
  /** First fill of this wallet anywhere in the stored data (ms). */
  firstSeenMs: number;
  /** Distinct other CS2 matches the wallet traded before this one. */
  priorMatches: number;
}

export interface IntegrityInput {
  matchId: string;
  teamA: string;
  teamB: string;
  kickoffMs: number;
  markets: IntegrityMarket[];
  trades: IntegrityTrade[];
  citoScore?: {at:number;knownAt:number;map:number|null;roundsA:number;roundsB:number;
    mapsA:number|null;mapsB:number|null;bestOf:1|3|5|null}[];
  /** Optional: wallet history outside this match, to spot fresh wallets. */
  walletHistory?: Record<string, WalletHistory>;
  /** Polymarket join date (ms) of the wallets whose public profile was read (owner 2026-11-24: real account age). */
  walletJoined?: Record<string, number>;
  /** Optional: money the source reports for the linked markets, to state coverage honestly. */
  sourceVolumeUsd?: number | null;
  /** Tournament tier (PandaScore s/a/b/c/d), for the niche-match signal of the insider rule (owner 2026-11-25). */
  tier?: string | null;
  /** The shared hand-picked elite list (lower-case): the reference for "moved with an elite" (owner 2026-11-25). */
  elite?: string[];
  /** Wallets that bet like the elite: similarity 0-100 from the cached candidates ranking (lower-case address). */
  eliteLike?: Record<string, number>;
}

function mirrorKey(trade:IntegrityTrade) {
  if(!trade.txHash||!Number.isFinite(trade.price)||!Number.isFinite(trade.size))return null;
  return [trade.txHash.toLowerCase(),trade.wallet.toLowerCase(),trade.conditionId.toLowerCase(),
    trade.side,trade.outcomeIndex,trade.price.toFixed(6),trade.size.toFixed(6)].join("|");
}

/** Consume one exact ledger mirror per live fill. Trades in the same transaction can be distinct. */
export function unmatchedOnchainTrades(ledger:IntegrityTrade[],onchain:IntegrityTrade[]) {
  const mirrors=new Map<string,number>(),seenLogs=new Set<string>();
  for(const trade of ledger){
    const key=mirrorKey(trade);
    if(key)mirrors.set(key,(mirrors.get(key)??0)+1);
  }
  return onchain.filter(trade=>{
    if(seenLogs.has(trade.id))return false;
    seenLogs.add(trade.id);
    const key=mirrorKey(trade),count=key?mirrors.get(key)??0:0;
    if(!key||!count)return true;
    mirrors.set(key,count-1);
    return false;
  });
}

export interface SideMoney {
  A: number;
  B: number;
}

export interface StageSummary {
  stage: Stage;
  volumeUsd: number;
  directional: SideMoney;
  trades: number;
  wallets: number;
  /** Money per hour in the observed span of the stage. */
  ratePerHour: number;
  hours: number;
  byMarket: {
    conditionId: string;
    label: string;
    kind: MarketKind;
    mapNumber: number | null;
    directional: SideMoney;
    volumeUsd: number;
  }[];
  topWallets: WalletStageFlow[];
}

export interface WalletStageFlow {
  wallet: string;
  toA: number;
  toB: number;
  net: Side | null;
  usd: number;
}

export type WalletEventKind =
  "entrada" | "aumento" | "reducao" | "saida" | "reversao" | "troca_de_lado";

export interface WalletEvent {
  wallet: string;
  kind: WalletEventKind;
  ts: number;
  stage: Stage;
  side: Side | null;
  usd: number;
  conditionId: string;
  marketLabel: string;
  tradeId: string;
  txHash: string | null;
}

export interface MarketPrice {
  conditionId: string;
  label: string;
  kind: MarketKind;
  mapNumber: number | null;
  /** Implied probability of team A, from fills (median of the first 5 / last 3). */
  openA: number | null;
  lastA: number | null;
  /** Largest move of A's implied probability inside any 10-minute window, on a 5-fill rolling median (0 below 10 fills). */
  maxJumpA: number;
  volumeUsd: number;
}

export type SignalKey =
  | "volume_surge"
  | "one_sided"
  | "concentration"
  | "underdog_money"
  | "price_move"
  | "late_timing"
  | "fresh_wallets"
  | "cross_market"
  | "map_divergence"
  | "wallet_alignment"
  | "wallet_divergence"
  | "reversals"
  | "live_contrarian"
  | "broad_crowd";

export interface Signal {
  key: SignalKey;
  label: string;
  /** 0-1. */
  strength: number;
  /** Contribution to the log-odds (weight x strength; negative for signals that lower suspicion). */
  contribution: number;
  facts: string[];
  interpretation: string;
}

export type Verdict = "baixa" | "moderada" | "alta" | "extremamente_alta";
export const VERDICT_LABEL: Record<Verdict, string> = {
  baixa: "Baixa suspeita",
  moderada: "Suspeita moderada",
  alta: "Alta suspeita",
  extremamente_alta: "Suspeita extremamente alta",
};

export interface IntegrityAnalysis {
  version: string;
  matchId: string;
  asOf: number;
  stage: Stage;
  teamA: string;
  teamB: string;
  /** Team the suspicious money points to (side with most directional money before kickoff, else live). */
  focus: Side | null;
  totalUsd: number;
  directional: SideMoney;
  stages: StageSummary[];
  prices: MarketPrice[];
  walletEvents: WalletEvent[];
  signals: Signal[];
  /** 0-100 suspicion index (not a calibrated probability). */
  score: number;
  verdict: Verdict;
  /** Captured money vs the source's reported volume (0-1), when known. */
  coverage: number | null;
  tradesUsed: number;
  tradesUnmapped: number;
  /** Anomaly Lab: the exact arithmetic behind the score (prior + contributions + synergy -> logistic). */
  lab: { prior: number; synergy: number; strongCore: number; z: number; rawScore: number; cappedThin: boolean };
}

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
const other = (s: Side): Side => (s === "A" ? "B" : "A");
const usdOf = (t: IntegrityTrade) => Math.max(0, t.size) * Math.max(0, t.price);
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
export const shortWallet = (w: string) => (w.length > 12 ? w.slice(0, 6) + "…" + w.slice(-4) : w);
export const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
export const pct = (x: number) => Math.round(x * 100) + "%";
export const pp = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(Math.round(x * 100)) + " pp";

export function stageOf(ts: number, kickoffMs: number): Stage {
  if (ts >= kickoffMs) return "live";
  return ts >= kickoffMs - MINUTES_STAGE_MS ? "pre_minutes" : "pre_hours";
}

export function verdictOf(score: number): Verdict {
  if (score >= 70) return "extremamente_alta";
  if (score >= 45) return "alta";
  if (score >= 20) return "moderada";
  return "baixa";
}

interface Flow {
  t: IntegrityTrade;
  m: IntegrityMarket;
  team: Side;
  toward: Side;
  usd: number;
  pA: number;
  stage: Stage;
}

/** Direction of one fill: buying team X's outcome, or selling the other team's outcome, is money toward X. */
function flowOf(t: IntegrityTrade, m: IntegrityMarket, kickoffMs: number): Flow | null {
  const team = m.outcomeSide[t.outcomeIndex === 1 ? 1 : 0];
  if (!team || !(t.size > 0)) return null;
  // Fills at a resolved price (a map or the series already decided, redemption/arbitrage) carry no opinion.
  if (!(t.price >= RESOLVED_LOW && t.price <= RESOLVED_HIGH)) return null;
  const toward = t.side === "BUY" ? team : other(team);
  return {
    t,
    m,
    team,
    toward,
    usd: usdOf(t),
    pA: team === "A" ? t.price : 1 - t.price,
    stage: stageOf(t.ts, kickoffMs),
  };
}

/** Public view of the direction rule, for the money-flow narrative (same rule as the index, nothing new). */
export interface DirectionalFill {
  conditionId: string;
  marketLabel: string;
  kind: MarketKind;
  mapNumber: number | null;
  wallet: string;
  toward: Side;
  usd: number;
  /** Price of team A implied by this fill (0-1). */
  pA: number;
  ts: number;
}
export function directionalFills(input: IntegrityInput, asOf: number): DirectionalFill[] {
  const marketById = new Map(input.markets.map((m) => [m.conditionId, m]));
  const out: DirectionalFill[] = [];
  for (const t of input.trades) {
    if ((t.receivedAt ?? t.ts) > asOf || t.ts > asOf) continue;
    const m = marketById.get(t.conditionId);
    const f = m ? flowOf(t, m, input.kickoffMs) : null;
    if (!f) continue;
    out.push({ conditionId: m!.conditionId, marketLabel: m!.label, kind: m!.kind, mapNumber: m!.mapNumber ?? null, wallet: t.wallet, toward: f.toward, usd: f.usd, pA: f.pA, ts: t.ts });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

function stageSummary(
  stage: Stage,
  flows: Flow[],
  allTrades: IntegrityTrade[],
  kickoffMs: number,
  asOf: number,
): StageSummary {
  const fs = flows.filter((f) => f.stage === stage);
  const directional: SideMoney = { A: 0, B: 0 };
  const byMarket = new Map<string, StageSummary["byMarket"][number]>();
  const byWallet = new Map<string, WalletStageFlow>();
  for (const f of fs) {
    directional[f.toward] += f.usd;
    const bm = byMarket.get(f.m.conditionId) ?? {
      conditionId: f.m.conditionId,
      label: f.m.label,
      kind: f.m.kind,
      mapNumber: f.m.mapNumber ?? null,
      directional: { A: 0, B: 0 },
      volumeUsd: 0,
    };
    bm.directional[f.toward] += f.usd;
    bm.volumeUsd += f.usd;
    byMarket.set(f.m.conditionId, bm);
    const w = byWallet.get(f.t.wallet) ?? { wallet: f.t.wallet, toA: 0, toB: 0, net: null, usd: 0 };
    if (f.toward === "A") w.toA += f.usd;
    else w.toB += f.usd;
    w.usd += f.usd;
    byWallet.set(f.t.wallet, w);
  }
  for (const w of byWallet.values()) w.net = w.toA === w.toB ? null : w.toA > w.toB ? "A" : "B";
  const stageTrades = allTrades.filter((t) => stageOf(t.ts, kickoffMs) === stage);
  const volumeUsd = stageTrades.reduce((s, t) => s + usdOf(t), 0);
  const start =
    stage === "live"
      ? kickoffMs
      : stage === "pre_minutes"
        ? kickoffMs - MINUTES_STAGE_MS
        : Math.min(kickoffMs - MINUTES_STAGE_MS, ...stageTrades.map((t) => t.ts));
  const end =
    stage === "pre_hours"
      ? Math.min(asOf, kickoffMs - MINUTES_STAGE_MS)
      : stage === "pre_minutes"
        ? Math.min(asOf, kickoffMs)
        : asOf;
  const hours = Math.max(0.25, (end - start) / 3_600_000);
  return {
    stage,
    volumeUsd,
    directional,
    trades: stageTrades.length,
    wallets: new Set(stageTrades.map((t) => t.wallet)).size,
    ratePerHour: volumeUsd / hours,
    hours,
    byMarket: [...byMarket.values()].sort((a, b) => b.volumeUsd - a.volumeUsd),
    topWallets: [...byWallet.values()].sort((a, b) => b.usd - a.usd).slice(0, 10),
  };
}

function marketPrices(flows: Flow[], markets: IntegrityMarket[]): MarketPrice[] {
  return markets
    .map((m) => {
      const fs = flows
        .filter((f) => f.m.conditionId === m.conditionId)
        .sort((a, b) => a.t.ts - b.t.ts);
      // Thin books fill on both sides of a wide spread: jumps are read on a 5-fill rolling median, not raw fills.
      const sm = fs.map(
        (_, i) => median(fs.slice(Math.max(0, i - 2), i + 3).map((f) => f.pA)) ?? 0,
      );
      let maxJumpA = 0;
      for (let i = 0, j = 0; i < fs.length; i++) {
        while (fs[i]!.t.ts - fs[j]!.t.ts > 10 * 60_000) j++;
        for (let k = j; k < i; k++) maxJumpA = Math.max(maxJumpA, Math.abs(sm[i]! - sm[k]!));
      }
      if (fs.length < 10) maxJumpA = 0;
      return {
        conditionId: m.conditionId,
        label: m.label,
        kind: m.kind,
        mapNumber: m.mapNumber ?? null,
        openA: median(fs.slice(0, 5).map((f) => f.pA)),
        lastA: median(fs.slice(-3).map((f) => f.pA)),
        maxJumpA,
        volumeUsd: fs.reduce((s, f) => s + f.usd, 0),
      };
    })
    .filter((p) => p.volumeUsd > 0);
}

/** Wallet behaviour over the whole history: entries, increases, cash-outs, reversals and side switches. */
function walletEvents(flows: Flow[]): WalletEvent[] {
  const out: WalletEvent[] = [];
  const net = new Map<string, number>(); // >0 toward A
  const total = new Map<string, number>();
  const shares = new Map<string, number>(); // wallet|condition|outcome -> shares held (observed)
  const lastSell = new Map<string, Flow>();
  for (const f of [...flows].sort((a, b) => a.t.ts - b.t.ts || a.t.id.localeCompare(b.t.id))) {
    const w = f.t.wallet;
    const before = net.get(w) ?? 0;
    const after = before + (f.toward === "A" ? f.usd : -f.usd);
    const tot = (total.get(w) ?? 0) + f.usd;
    net.set(w, after);
    total.set(w, tot);
    const key = w + "|" + f.m.conditionId + "|" + f.t.outcomeIndex;
    const held = shares.get(key) ?? 0;
    shares.set(key, f.t.side === "BUY" ? held + f.t.size : Math.max(0, held - f.t.size));
    const big = tot >= BIG_WALLET_USD || f.usd >= BIG_WALLET_USD;
    const base = {
      wallet: w,
      ts: f.t.ts,
      stage: f.stage,
      usd: f.usd,
      conditionId: f.m.conditionId,
      marketLabel: f.m.label,
      tradeId: f.t.id,
      txHash: f.t.txHash ?? null,
    };
    if (!big) {
      if (f.t.side === "SELL") lastSell.set(w, f);
      continue;
    }
    if (f.t.side === "SELL" && held > 0) {
      out.push({
        ...base,
        kind: held - f.t.size <= 0.01 * held ? "saida" : "reducao",
        side: f.team,
      });
    } else if (f.t.side === "BUY") {
      const prev = lastSell.get(w);
      if (
        prev &&
        prev.team !== f.team &&
        f.t.ts - prev.t.ts <= 10 * 60_000 &&
        prev.m.conditionId === f.m.conditionId &&
        f.usd >= BIG_WALLET_USD / 2
      ) {
        out.push({ ...base, kind: "troca_de_lado", side: f.team });
      } else if (Math.abs(before) < 1 && tot - f.usd < 1) {
        out.push({ ...base, kind: "entrada", side: f.toward });
      } else if (
        Math.sign(before) !== 0 &&
        Math.sign(after) !== Math.sign(before) &&
        Math.abs(before) >= BIG_WALLET_USD / 2
      ) {
        out.push({ ...base, kind: "reversao", side: f.toward });
      } else {
        out.push({ ...base, kind: "aumento", side: f.toward });
      }
    }
    if (f.t.side === "SELL") lastSell.set(w, f);
  }
  return out;
}

export const SIGNAL_WEIGHT: Record<SignalKey, number> = {
  volume_surge: 0.5,
  one_sided: 1.0,
  concentration: 1.1,
  underdog_money: 1.0,
  price_move: 1.2,
  late_timing: 0.8,
  fresh_wallets: 0.8,
  cross_market: 0.6,
  map_divergence: 0.9,
  wallet_alignment: 0.4,
  wallet_divergence: -0.7,
  reversals: 0.5,
  live_contrarian: 0.9,
  broad_crowd: -0.9,
};
const CORE: SignalKey[] = [
  "one_sided",
  "concentration",
  "underdog_money",
  "price_move",
  "late_timing",
  "fresh_wallets",
  "map_divergence",
  "live_contrarian",
];
const W = SIGNAL_WEIGHT;
export const PRIOR_LOGIT = -3.2;

export const SIGNAL_LABEL: Record<SignalKey, string> = {
  volume_surge: "Volume acima do padrão da etapa anterior",
  one_sided: "Dinheiro concentrado em um lado",
  concentration: "Poucas carteiras carregam o fluxo",
  underdog_money: "Dinheiro pesado no azarão",
  price_move: "Movimento forte de preço",
  late_timing: "Entrada tardia, perto do início",
  fresh_wallets: "Carteiras novas no nosso registro",
  cross_market: "Mesmas carteiras em série e mapas, mesmo lado",
  map_divergence: "Mapa contra a série",
  wallet_alignment: "Carteiras grandes confirmam o fluxo",
  wallet_divergence: "Carteiras grandes contrariam o fluxo",
  reversals: "Reversões e trocas de lado de carteiras grandes",
  live_contrarian: "Compra ao vivo de quem está perdendo",
  broad_crowd: "Fluxo espalhado por muitas carteiras",
};

function sig(key: SignalKey, strength: number, facts: string[], interpretation: string): Signal {
  const s = clamp01(strength);
  return {
    key,
    label: SIGNAL_LABEL[key],
    strength: s,
    contribution: W[key] * s,
    facts,
    interpretation,
  };
}

export function analyzeIntegrity(input: IntegrityInput, asOf: number): IntegrityAnalysis {
  const marketById = new Map(input.markets.map((m) => [m.conditionId, m]));
  const known = input.trades.filter((t) => (t.receivedAt ?? t.ts) <= asOf && t.ts <= asOf);
  const flows: Flow[] = [];
  let unmapped = 0;
  for (const t of known) {
    const m = marketById.get(t.conditionId);
    const f = m ? flowOf(t, m, input.kickoffMs) : null;
    if (f) flows.push(f);
    else unmapped++;
  }
  const team = (s: Side) => (s === "A" ? input.teamA : input.teamB);
  const stage = stageOf(asOf, input.kickoffMs);
  const stages = (["pre_hours", "pre_minutes", "live"] as Stage[])
    .filter((s) => s !== "live" || stage === "live")
    .filter((s) => s !== "pre_minutes" || stage !== "pre_hours")
    .map((s) => stageSummary(s, flows, known, input.kickoffMs, asOf));
  const directional: SideMoney = { A: 0, B: 0 };
  for (const f of flows) directional[f.toward] += f.usd;
  const pre = flows.filter((f) => f.stage !== "live");
  const preDir: SideMoney = { A: 0, B: 0 };
  for (const f of pre) preDir[f.toward] += f.usd;
  const basis = preDir.A + preDir.B >= MIN_STAGE_USD ? preDir : directional;
  const focus: Side | null = basis.A + basis.B <= 0 ? null : basis.A >= basis.B ? "A" : "B";
  const prices = marketPrices(flows, input.markets);
  const events = walletEvents(flows);
  const signals: Signal[] = [];
  const totalUsd = known.reduce((s, t) => s + usdOf(t), 0);

  if (focus) {
    const F = team(focus);
    const series = prices.find((p) => p.kind === "series") ?? prices[0] ?? null;
    const pF = (p: number | null) => (p == null ? null : focus === "A" ? p : 1 - p);
    const preP = marketPrices(pre, input.markets);
    // 1. volume surge between consecutive stages
    for (let i = 1; i < stages.length; i++) {
      const a = stages[i - 1]!,
        b = stages[i]!;
      if (b.volumeUsd < MIN_STAGE_USD || a.ratePerHour <= 0) continue;
      const ratio = b.ratePerHour / a.ratePerHour;
      if (ratio < 2) continue;
      signals.push(
        sig(
          "volume_surge",
          (Math.log2(ratio) - 1) / 3,
          [
            `${STAGE_LABEL[b.stage]}: ${usd(b.ratePerHour)}/h contra ${usd(a.ratePerHour)}/h em ${STAGE_LABEL[a.stage]} (${ratio.toFixed(1)}x)`,
          ],
          "O ritmo do dinheiro acelerou. Sozinho isso é comum perto do jogo e pesa pouco; só importa junto de outros sinais.",
        ),
      );
    }
    // 2. one-sided money, per stage (strongest stage)
    let best: Signal | null = null;
    for (const s of stages) {
      const tot = s.directional.A + s.directional.B;
      if (tot < MIN_STAGE_USD) continue;
      const share = s.directional[focus] / tot;
      const g = sig(
        "one_sided",
        ((share - 0.65) / 0.3) * (s.stage === "live" ? LIVE_DISCOUNT : 1),
        [
          `${STAGE_LABEL[s.stage]}: ${pct(share)} do dinheiro direcional (${usd(s.directional[focus])} de ${usd(tot)}) foi para ${F}`,
        ],
        share >= 0.8
          ? `Fluxo quase todo em ${F}: o mercado não está dividido.`
          : `Fluxo inclinado para ${F}, ainda com dinheiro do outro lado.`,
      );
      if (!best || g.strength > best.strength) best = g;
    }
    if (best && best.strength > 0) signals.push(best);
    // 3. concentration of the focus side in few wallets
    const byW = new Map<string, number>();
    for (const f of pre.length ? pre : flows)
      if (f.toward === focus) byW.set(f.t.wallet, (byW.get(f.t.wallet) ?? 0) + f.usd);
    const focusUsd = [...byW.values()].reduce((s, x) => s + x, 0);
    const top = [...byW.entries()].sort((a, b) => b[1] - a[1]);
    if (focusUsd >= MIN_STAGE_USD) {
      const top3 = top.slice(0, 3).reduce((s, x) => s + x[1], 0) / focusUsd;
      const g = sig(
        "concentration",
        ((top3 - 0.5) / 0.45) * (pre.length ? 1 : LIVE_DISCOUNT),
        [
          `3 maiores wallets em ${F}: ${pct(top3)} de ${usd(focusUsd)} (${top
            .slice(0, 3)
            .map(([w, v]) => shortWallet(w) + " " + usd(v))
            .join(", ")})`,
          `${byW.size} carteiras distintas apostaram em ${F}`,
        ],
        top3 >= 0.75
          ? "Poucas carteiras movem quase todo o dinheiro: padrão típico de quem tem informação ou de uma operação coordenada."
          : "Há concentração, mas o fluxo não depende só de duas ou três carteiras.",
      );
      if (g.strength > 0) signals.push(g);
      if (byW.size >= 40 && top3 < 0.35)
        signals.push(
          sig(
            "broad_crowd",
            (0.35 - top3) / 0.2 + 0.5,
            [`${byW.size} carteiras em ${F}; as 3 maiores somam só ${pct(top3)}`],
            "Muita gente pequena no mesmo lado parece opinião do público, não informação privilegiada. Isso reduz a suspeita.",
          ),
        );
    }
    // 4. heavy money on the underdog (by the opening price of the series)
    const open = pF(series?.openA ?? null);
    if (open != null && open < 0.45 && focusUsd >= MIN_STAGE_USD) {
      signals.push(
        sig(
          "underdog_money",
          (0.5 - open) / 0.3,
          [
            `${F} abriu com ${pct(open)} de chance implícita em ${series!.label} e recebeu ${usd(focusUsd)}`,
          ],
          "Dinheiro grande no azarão é o padrão clássico de quem sabe que o favorito vai perder.",
        ),
      );
    }
    // 5. price move toward the focus side, and abrupt jumps
    // Only pre-match prices: in play the price follows the public scoreboard, so a move there is not a signal.
    for (const p of preP) {
      const o = pF(p.openA),
        l = pF(p.lastA);
      if (o == null || l == null || p.volumeUsd < MIN_STAGE_USD) continue;
      const move = l - o;
      if (move >= 0.08 || p.maxJumpA >= 0.07) {
        signals.push(
          sig(
            "price_move",
            Math.max((move - 0.05) / 0.2, (p.maxJumpA - 0.05) / 0.15),
            [
              `${p.label}: ${F} foi de ${pct(o)} para ${pct(l)} (${pp(move)}); maior salto em 10 min: ${pp(p.maxJumpA)}`,
            ],
            move > 0
              ? `O preço andou na direção do dinheiro: o mercado incorporou o fluxo para ${F}.`
              : `O preço saltou, mas não a favor de ${F}: o fluxo ainda não foi incorporado.`,
          ),
        );
      }
    }
    // 6. late entry: share of pre-match focus money inside the last hour (and last 15 min)
    const preFocus = pre.filter((f) => f.toward === focus);
    const preFocusUsd = preFocus.reduce((s, f) => s + f.usd, 0);
    if (preFocusUsd >= MIN_STAGE_USD && stage !== "pre_hours") {
      const late =
        preFocus.filter((f) => f.stage === "pre_minutes").reduce((s, f) => s + f.usd, 0) /
        preFocusUsd;
      const last15 =
        preFocus
          .filter((f) => f.t.ts >= input.kickoffMs - 15 * 60_000)
          .reduce((s, f) => s + f.usd, 0) / preFocusUsd;
      if (late >= 0.4)
        signals.push(
          sig(
            "late_timing",
            (late - 0.4) / 0.5 + last15 * 0.3,
            [
              `${pct(late)} do dinheiro pré-jogo em ${F} entrou na última hora; ${pct(last15)} nos últimos 15 min`,
            ],
            "Entrar tarde reduz o risco de a informação vazar e o preço corrigir antes; é um padrão de timing comum em manipulação.",
          ),
        );
    }
    // 7. fresh wallets
    if (input.walletHistory && focusUsd >= MIN_STAGE_USD) {
      let fresh = 0;
      const freshW: string[] = [];
      for (const [w, v] of byW) {
        const h = input.walletHistory[w];
        if (h && h.priorMatches === 0 && h.firstSeenMs >= input.kickoffMs - 72 * 3_600_000) {
          fresh += v;
          freshW.push(w);
        }
      }
      const share = fresh / focusUsd;
      if (share >= 0.3)
        signals.push(
          sig(
            "fresh_wallets",
            (share - 0.3) / 0.5,
            [
              `${pct(share)} do dinheiro em ${F} (${usd(fresh)}) veio de ${freshW.length} wallet(s) sem jogo anterior no nosso registro: ${freshW.slice(0, 3).map(shortWallet).join(", ")}`,
            ],
            "Carteiras recém-criadas para um único jogo escondem a origem do dinheiro. Ressalva: 'nova' quer dizer nova no que o 7x já coletou.",
          ),
        );
    }
    // 8. same wallets, same side, series and maps
    const seriesW = new Set(
      flows.filter((f) => f.m.kind === "series" && f.toward === focus).map((f) => f.t.wallet),
    );
    const mapFocus = flows.filter((f) => f.m.kind === "map" && f.toward === focus);
    const crossUsd = mapFocus.filter((f) => seriesW.has(f.t.wallet)).reduce((s, f) => s + f.usd, 0);
    const crossW = new Set(mapFocus.filter((f) => seriesW.has(f.t.wallet)).map((f) => f.t.wallet));
    if (focusUsd >= MIN_STAGE_USD && crossUsd > 0) {
      const share = crossUsd / focusUsd;
      if (share >= 0.2)
        signals.push(
          sig(
            "cross_market",
            (share - 0.2) / 0.5,
            [
              `${crossW.size} wallet(s) apostaram em ${F} na série e nos mapas, somando ${usd(crossUsd)} nos mapas`,
            ],
            "Apostar o mesmo lado em vários mercados mostra convicção forte no resultado, coerente com informação privilegiada.",
          ),
        );
    }
    // 9. a map market loaded against the series side
    for (const s of stages)
      for (const bm of s.byMarket) {
        if (bm.kind !== "map" || s.stage === "live") continue;
        const tot = bm.directional.A + bm.directional.B;
        const against = bm.directional[other(focus)];
        if (tot >= MIN_STAGE_USD && against / tot >= 0.7) {
          signals.push(
            sig(
              "map_divergence",
              ((against / tot - 0.7) / 0.25 + 0.3) * Math.min(1, tot / (5 * MIN_STAGE_USD)),
              [
                `${bm.label} (${STAGE_LABEL[s.stage]}): ${pct(against / tot)} de ${usd(tot)} em ${team(other(focus))}, contra o lado da série (${F})`,
              ],
              "Dinheiro num mapa específico contra o lado da série pode indicar um mapa 'entregue'. Também pode ser só leitura de veto; pesa como sinal, não como prova.",
            ),
          );
        }
      }
    // 10. big wallets confirm or contradict the aggregate flow
    const bigNet = new Map<string, number>();
    const bigTot = new Map<string, number>();
    for (const f of flows) {
      bigNet.set(f.t.wallet, (bigNet.get(f.t.wallet) ?? 0) + (f.toward === focus ? f.usd : -f.usd));
      bigTot.set(f.t.wallet, (bigTot.get(f.t.wallet) ?? 0) + f.usd);
    }
    let withF = 0,
      against = 0;
    for (const [w, n] of bigNet)
      if ((bigTot.get(w) ?? 0) >= BIG_WALLET_USD) {
        if (n > 0) withF += n;
        else against += -n;
      }
    if (withF + against >= MIN_STAGE_USD) {
      const share = withF / (withF + against);
      if (share >= 0.7)
        signals.push(
          sig(
            "wallet_alignment",
            (share - 0.7) / 0.3,
            [
              `Carteiras grandes: ${usd(withF)} líquidos em ${F} contra ${usd(against)} no outro lado`,
            ],
            "As carteiras grandes estão do mesmo lado do fluxo geral: o movimento é coerente.",
          ),
        );
      else if (share <= 0.4)
        signals.push(
          sig(
            "wallet_divergence",
            (0.4 - share) / 0.4,
            [
              `Carteiras grandes: ${usd(against)} líquidos em ${team(other(focus))}, contra o fluxo geral em ${F}`,
            ],
            "As carteiras grandes apostam contra a maioria. O sinal fica ambíguo, o que reduz a suspeita sobre o lado do fluxo.",
          ),
        );
    }
    // 11. reversals / side switches of big wallets
    const rev = events.filter((e) => e.kind === "reversao" || e.kind === "troca_de_lado");
    if (rev.length)
      signals.push(
        sig(
          "reversals",
          rev.length / 3,
          rev
            .slice(-3)
            .map(
              (e) =>
                `${shortWallet(e.wallet)}: ${e.kind === "reversao" ? "reverteu" : "trocou de lado"} para ${e.side ? team(e.side) : "?"} com ${usd(e.usd)} (${e.marketLabel})`,
            ),
          "Carteiras grandes mudando de lado mostram que algo mudou na leitura delas; pode ser informação nova ou só gestão de risco.",
        ),
      );
    // 12. live: buying the side that is losing (price below 35% at the time)
    // Big, concentrated live money on the side that is clearly losing (price 5-30%).
    const liveBuys = flows.filter(
      (f) => f.stage === "live" && f.t.side === "BUY" && f.t.price >= 0.05 && f.t.price <= 0.3,
    );
    for (const s of ["A", "B"] as Side[]) {
      const fs = liveBuys.filter((f) => f.team === s);
      const v = fs.reduce((x, f) => x + f.usd, 0);
      if (v < 5 * MIN_STAGE_USD) continue;
      const byLw = new Map<string, number>();
      for (const f of fs) byLw.set(f.t.wallet, (byLw.get(f.t.wallet) ?? 0) + f.usd);
      const top3 =
        [...byLw.values()]
          .sort((a, b) => b - a)
          .slice(0, 3)
          .reduce((x, y) => x + y, 0) / v;
      if (top3 < 0.6) continue;
      signals.push(
        sig(
          "live_contrarian",
          ((top3 - 0.6) / 0.4) * 0.6 + Math.min(0.4, Math.log10(v / (5 * MIN_STAGE_USD)) * 0.4),
          [
            `Ao vivo: ${usd(v)} comprados em ${team(s)} a 5-30% de preço; 3 carteiras somam ${pct(top3)}`,
          ],
          "Poucas carteiras comprando muito de quem está perdendo durante o jogo só faz sentido com convicção de virada; é um padrão de quem sabe o fim do jogo. Sem o placar ao vivo na leitura, pesa como sinal, não como prova.",
        ),
      );
    }
  }

  // One signal per kind: the strongest stays, the others only add their facts (no double counting).
  const byKey = new Map<SignalKey, Signal>();
  for (const g of signals) {
    const cur = byKey.get(g.key);
    if (!cur) {
      byKey.set(g.key, g);
      continue;
    }
    const [hi, lo] = g.strength > cur.strength ? [g, cur] : [cur, g];
    byKey.set(g.key, { ...hi, facts: [...hi.facts, ...lo.facts].slice(0, 4) });
  }
  signals.length = 0;
  signals.push(...[...byKey.values()].filter((g) => g.strength > 0));
  const strong = signals.filter((s) => CORE.includes(s.key) && s.strength >= 0.5).length;
  const synergy = strong >= 4 ? 1.5 : strong >= 3 ? 0.8 : 0;
  const z = PRIOR_LOGIT + signals.reduce((s, g) => s + g.contribution, 0) + synergy;
  const thin = totalUsd < MIN_STAGE_USD;
  const raw = 100 / (1 + Math.exp(-z));
  const score = Math.round(thin ? Math.min(raw, 19) : raw);
  return {
    version: INTEGRITY_MODEL_VERSION,
    lab: { prior: PRIOR_LOGIT, synergy, strongCore: strong, z, rawScore: raw, cappedThin: thin && raw > 19 },
    matchId: input.matchId,
    asOf,
    stage,
    teamA: input.teamA,
    teamB: input.teamB,
    focus,
    totalUsd,
    directional,
    stages,
    prices,
    walletEvents: events,
    signals: signals.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)),
    score,
    verdict: verdictOf(score),
    coverage:
      input.sourceVolumeUsd && input.sourceVolumeUsd > 0
        ? clamp01(totalUsd / input.sourceVolumeUsd)
        : null,
    tradesUsed: flows.length,
    tradesUnmapped: unmapped,
  };
}

/* ------------------------------------------------------------------ report ------------------------------------ */

export interface ReportSection {
  title: string;
  facts: string[];
  interpretation: string[];
}

export interface IntegrityUpdate {
  seq: number;
  asOf: number;
  stage: Stage;
  analysis: IntegrityAnalysis;
  previousScore: number | null;
  /** New money since the previous update. */
  newUsd: number;
  sections: {
    situacao: ReportSection;
    movimentacao: ReportSection;
    interpretacao: ReportSection;
    impacto: ReportSection;
    conclusao: ReportSection;
  };
}

function situation(a: IntegrityAnalysis): ReportSection {
  const tot = a.directional.A + a.directional.B;
  const facts = [
    `Etapa: ${STAGE_LABEL[a.stage]}. Dinheiro registrado: ${usd(a.totalUsd)} em ${a.tradesUsed} operações.`,
    tot > 0
      ? `Lado do dinheiro: ${a.teamA} ${pct(a.directional.A / tot)} · ${a.teamB} ${pct(a.directional.B / tot)}.`
      : "Ainda sem dinheiro direcional.",
    ...a.prices
      .slice(0, 6)
      .map(
        (p) =>
          `${p.label}: ${a.teamA} ${p.lastA == null ? "?" : pct(p.lastA)} / ${a.teamB} ${p.lastA == null ? "?" : pct(1 - p.lastA)} (abriu ${p.openA == null ? "?" : pct(p.openA)}), ${usd(p.volumeUsd)}`,
      ),
  ];
  const preTrades = a.stages.filter((s) => s.stage !== "live").reduce((x, s) => x + s.trades, 0);
  if (a.stage === "live" && preTrades === 0)
    facts.push(
      "O 7x não capturou nenhuma operação antes do início: as etapas 'horas antes' e 'minutos antes' ficam sem leitura e o índice usa só o ao vivo.",
    );
  if (a.coverage != null)
    facts.push(
      `Cobertura: o 7x capturou ${pct(a.coverage)} do volume que a Polymarket informa para esses mercados.`,
    );
  if (a.tradesUnmapped)
    facts.push(
      `${a.tradesUnmapped} operação(ões) de mercados sem lado de time (totais) não entram na leitura de lado.`,
    );
  return { title: "Situação atual", facts, interpretation: [] };
}

function movement(a: IntegrityAnalysis, prev: IntegrityAnalysis | null): ReportSection {
  const since = prev?.asOf ?? -Infinity;
  const evs = a.walletEvents.filter((e) => e.ts > since);
  const flowsNew: Record<string, SideMoney & { label: string }> = {};
  let newUsd = 0;
  for (const s of a.stages) {
    const ps = prev?.stages.find((x) => x.stage === s.stage);
    for (const bm of s.byMarket) {
      const pb = ps?.byMarket.find((x) => x.conditionId === bm.conditionId);
      const dA = bm.directional.A - (pb?.directional.A ?? 0),
        dB = bm.directional.B - (pb?.directional.B ?? 0);
      if (dA + dB < 1) continue;
      const k = flowsNew[bm.conditionId] ?? { A: 0, B: 0, label: bm.label };
      k.A += dA;
      k.B += dB;
      flowsNew[bm.conditionId] = k;
      newUsd += dA + dB;
    }
  }
  const facts = Object.values(flowsNew)
    .sort((x, y) => y.A + y.B - (x.A + x.B))
    .slice(0, 6)
    .map((k) => `${k.label}: +${usd(k.A + k.B)} (${a.teamA} ${usd(k.A)} · ${a.teamB} ${usd(k.B)})`);
  if (!facts.length)
    facts.push(
      prev ? "Nenhum dinheiro novo desde a última verificação." : "Primeira leitura do mercado.",
    );
  const KIND: Record<WalletEventKind, string> = {
    entrada: "entrou",
    aumento: "aumentou a posição",
    reducao: "reduziu a posição",
    saida: "saiu (cash out)",
    reversao: "reverteu o lado",
    troca_de_lado: "trocou de lado",
  };
  for (const e of evs.slice(-8))
    facts.push(
      `Wallet ${shortWallet(e.wallet)} ${KIND[e.kind]}${e.side ? " · " + (e.side === "A" ? a.teamA : a.teamB) : ""} · ${usd(e.usd)} · ${e.marketLabel} (${STAGE_LABEL[e.stage]})`,
    );
  if (evs.length > 8) facts.push(`… e mais ${evs.length - 8} movimento(s) de carteiras grandes.`);
  return { title: "Movimentação detectada", facts, interpretation: [] };
}

function interpretation(a: IntegrityAnalysis, prev: IntegrityAnalysis | null): ReportSection {
  const lines: string[] = [];
  const facts: string[] = [];
  const F = a.focus ? (a.focus === "A" ? a.teamA : a.teamB) : null;
  if (!F)
    return {
      title: "Interpretação e raciocínio",
      facts: [],
      interpretation: ["Sem dinheiro direcional suficiente para ler um lado."],
    };
  const tot = a.directional.A + a.directional.B;
  const share = tot > 0 ? a.directional[a.focus!] / tot : 0;
  lines.push(
    share >= 0.75
      ? `O fluxo está concentrado em ${F} (${pct(share)}).`
      : share >= 0.6
        ? `O fluxo pende para ${F} (${pct(share)}), sem ser unânime.`
        : `O fluxo está dividido (${F} com ${pct(share)}).`,
  );
  const align = a.signals.find((s) => s.key === "wallet_alignment"),
    div = a.signals.find((s) => s.key === "wallet_divergence");
  if (align) lines.push("As carteiras grandes confirmam o movimento.");
  else if (div) lines.push("As carteiras grandes contrariam o movimento: a leitura fica ambígua.");
  const pm = a.signals.find((s) => s.key === "price_move");
  lines.push(
    pm
      ? pm.interpretation
      : "O preço ainda não se moveu de forma relevante: ou o fluxo é pequeno para o livro, ou o mercado ainda não incorporou a informação.",
  );
  for (const s of a.signals) {
    const p = prev?.signals.find((x) => x.key === s.key);
    const changed = !p || Math.abs(p.strength - s.strength) >= 0.15;
    if (!changed) continue;
    facts.push(...s.facts);
    lines.push(
      `${s.label}${p ? ` (${pct(p.strength)} → ${pct(s.strength)})` : ` (novo, força ${pct(s.strength)})`}: ${s.interpretation}`,
    );
  }
  for (const p of prev?.signals ?? [])
    if (!a.signals.some((s) => s.key === p.key))
      lines.push(`${p.label}: deixou de valer com os dados novos.`);
  return { title: "Interpretação e raciocínio", facts, interpretation: lines };
}

function impact(a: IntegrityAnalysis, prev: IntegrityAnalysis | null): ReportSection {
  const lines: string[] = [];
  if (!prev) lines.push(`Ponto de partida: índice ${a.score}/100.`);
  else {
    const d = a.score - prev.score;
    lines.push(
      d >= 3
        ? `A suspeita SUBIU de ${prev.score} para ${a.score} (+${d}).`
        : d <= -3
          ? `A suspeita CAIU de ${prev.score} para ${a.score} (${d}).`
          : `A suspeita se manteve (${prev.score} → ${a.score}).`,
    );
    const deltas = a.signals
      .map((s) => ({
        s,
        d: s.contribution - (prev.signals.find((x) => x.key === s.key)?.contribution ?? 0),
      }))
      .concat(
        prev.signals
          .filter((p) => !a.signals.some((s) => s.key === p.key))
          .map((p) => ({ s: p, d: -p.contribution })),
      )
      .filter((x) => Math.abs(x.d) >= 0.1)
      .sort((x, y) => Math.abs(y.d) - Math.abs(x.d))
      .slice(0, 3);
    for (const x of deltas)
      lines.push(`${x.d > 0 ? "Empurrou para cima" : "Puxou para baixo"}: ${x.s.label}.`);
    if (!deltas.length) lines.push("Nenhum sinal mudou de forma relevante; a decisão não mudou.");
  }
  if (a.totalUsd < MIN_STAGE_USD)
    lines.push(
      `Pouco dinheiro registrado (${usd(a.totalUsd)}): o índice fica limitado a 'baixa' até haver dados suficientes.`,
    );
  return { title: "Impacto na decisão", facts: [], interpretation: lines };
}

function conclusion(a: IntegrityAnalysis): ReportSection {
  const F = a.focus ? (a.focus === "A" ? a.teamA : a.teamB) : null;
  const main = a.signals
    .filter((s) => s.contribution > 0)
    .slice(0, 3)
    .map((s) => s.label.toLowerCase());
  const lines = [
    `${VERDICT_LABEL[a.verdict]} — índice ${a.score}/100${F ? `, dinheiro apontando para ${F}` : ""}.`,
    main.length
      ? `Principais fatores: ${main.join("; ")}.`
      : "Nenhum sinal suspeito relevante até agora.",
    "O índice mede sinais suspeitos no mercado; não é prova de manipulação nem uma probabilidade calibrada.",
  ];
  return { title: "Conclusão atualizada", facts: [], interpretation: lines };
}

export function buildUpdate(
  seq: number,
  a: IntegrityAnalysis,
  prev: IntegrityAnalysis | null,
): IntegrityUpdate {
  const mv = movement(a, prev);
  const prevTotal = prev ? prev.directional.A + prev.directional.B : 0;
  return {
    seq,
    asOf: a.asOf,
    stage: a.stage,
    analysis: a,
    previousScore: prev?.score ?? null,
    newUsd: Math.max(0, a.directional.A + a.directional.B - prevTotal),
    sections: {
      situacao: situation(a),
      movimentacao: mv,
      interpretacao: interpretation(a, prev),
      impacto: impact(a, prev),
      conclusao: conclusion(a),
    },
  };
}

/** Checkpoints: hourly while "horas antes", every 10 min in the last hour, every 5 min live; stage boundaries always. */
export function integrityCheckpoints(
  input: IntegrityInput,
  now: number,
  maxUpdates = 48,
): number[] {
  const times = input.trades
    .map((t) => t.receivedAt ?? t.ts)
    .filter((x) => x <= now)
    .sort((a, b) => a - b);
  if (!times.length) return [now];
  const k = input.kickoffMs;
  const step = (t: number) =>
    t >= k ? 5 * 60_000 : t >= k - MINUTES_STAGE_MS ? 10 * 60_000 : 60 * 60_000;
  const cps: number[] = [];
  let t = times[0]!;
  let i = 0;
  while (t < now) {
    let next = t + step(t);
    for (const b of [k - MINUTES_STAGE_MS, k]) if (t < b && next > b) next = b;
    next = Math.min(next, now);
    let fresh = false;
    while (i < times.length && times[i]! <= next) {
      fresh = true;
      i++;
    }
    if (fresh || next === k || next === k - MINUTES_STAGE_MS) cps.push(next);
    t = next;
  }
  if (cps[cps.length - 1] !== now) cps.push(now);
  // Keep stage boundaries and the most recent updates when there are too many.
  if (cps.length <= maxUpdates) return cps;
  const keep = new Set([k - MINUTES_STAGE_MS, k, now]);
  const tail = cps.slice(-maxUpdates);
  return [...new Set([...cps.filter((c) => keep.has(c)), ...tail])].sort((a, b) => a - b);
}

/** The whole report: one update per checkpoint, each one reading only what was known at that time. */
export function buildIntegrityTimeline(
  input: IntegrityInput,
  now: number,
  maxUpdates = 48,
): IntegrityUpdate[] {
  const out: IntegrityUpdate[] = [];
  let prev: IntegrityAnalysis | null = null;
  for (const at of integrityCheckpoints(input, now, maxUpdates)) {
    const a = analyzeIntegrity(input, at);
    out.push(buildUpdate(out.length + 1, a, prev));
    prev = a;
  }
  return out;
}

/* --------------------------------------------------------------- simulated entries ---------------------------- */

/** Pre-registered in the diário (2026-11-23): `integrity-paper-v1`. */
export const PAPER_RULE = {
  version: "integrity-paper-v1",
  /** Enter at the first update whose index reaches this (verdict "alta" or above). */
  minScore: 45,
  stakeUsd: 10,
  /** Paid above the last fill price, since the book of map markets is not stored. */
  slippage: 0.01,
  maxPrice: 0.9,
  feeRate: 0.05,
} as const;

/** Polymarket taker fee per share at price p (rate 0.05, as in integrity-paper-v1). */
export const takerFeeOf = (p: number) => PAPER_RULE.feeRate * p * (1 - p);

export interface PaperEntry {
  version: string;
  matchId: string;
  conditionId: string;
  marketLabel: string;
  side: Side;
  team: string;
  enteredAt: number;
  stage: Stage;
  score: number;
  price: number;
  stakeUsd: number;
  /** Implied price of the side at the last fill before kickoff (pre-match entries only). */
  closePrice: number | null;
  /** Net of the taker fee. */
  clv: number | null;
  result: "won" | "lost" | "pending";
  profitUsd: number | null;
}

/** Last fill price of `side` in a market, as known at `asOf`. */
function lastSidePrice(
  input: IntegrityInput,
  conditionId: string,
  side: Side,
  asOf: number,
): number | null {
  const m = input.markets.find((x) => x.conditionId === conditionId);
  if (!m) return null;
  const ts = input.trades
    .filter(
      (t) =>
        t.conditionId === conditionId &&
        (t.receivedAt ?? t.ts) <= asOf &&
        t.ts <= asOf &&
        t.price > 0 &&
        t.price < 1,
    )
    .sort((a, b) => a.ts - b.ts);
  const last = ts[ts.length - 1];
  if (!last) return null;
  const team = m.outcomeSide[last.outcomeIndex === 1 ? 1 : 0];
  if (!team) return null;
  return team === side ? last.price : 1 - last.price;
}

/**
 * One simulated entry per match: at the first update with index >= minScore, US$ 10 on the focus side in the
 * market (series or map) with the most money toward it, at the last fill + 1 c. Result: the official series
 * winner for the series market; for map markets the resolved price (>= 0.97 / <= 0.03), else pending.
 */
export function paperEntry(
  input: IntegrityInput,
  timeline: IntegrityUpdate[],
  winner: Side | null,
  now: number,
): PaperEntry | null {
  const hit = timeline.find((u) => u.analysis.score >= PAPER_RULE.minScore && u.analysis.focus);
  if (!hit) return null;
  const a = hit.analysis;
  const side = a.focus!;
  const markets = new Map<string, number>();
  for (const s of a.stages)
    for (const bm of s.byMarket)
      if (bm.kind === "series" || bm.kind === "map")
        markets.set(bm.conditionId, (markets.get(bm.conditionId) ?? 0) + bm.directional[side]);
  const best = [...markets.entries()].sort((x, y) => y[1] - x[1])[0];
  if (!best) return null;
  const m = input.markets.find((x) => x.conditionId === best[0])!;
  const last = lastSidePrice(input, m.conditionId, side, a.asOf);
  if (last == null) return null;
  const price = Math.min(0.99, last + PAPER_RULE.slippage);
  if (price > PAPER_RULE.maxPrice) return null;
  const cost = price + PAPER_RULE.feeRate * price * (1 - price);
  const close =
    a.stage === "live"
      ? null
      : lastSidePrice(input, m.conditionId, side, Math.min(now, input.kickoffMs - 1));
  let result: PaperEntry["result"] = "pending";
  if (m.kind === "series" && winner) result = winner === side ? "won" : "lost";
  else {
    const fin = lastSidePrice(input, m.conditionId, side, now);
    if (fin != null && fin >= 0.97) result = "won";
    else if (fin != null && fin <= 0.03) result = "lost";
  }
  const shares = PAPER_RULE.stakeUsd / cost;
  return {
    version: PAPER_RULE.version,
    matchId: input.matchId,
    conditionId: m.conditionId,
    marketLabel: m.label,
    side,
    team: side === "A" ? input.teamA : input.teamB,
    enteredAt: a.asOf,
    stage: a.stage,
    score: a.score,
    price,
    stakeUsd: PAPER_RULE.stakeUsd,
    closePrice: close,
    clv: close == null ? null : close / cost - 1,
    result,
    profitUsd:
      result === "pending"
        ? null
        : result === "won"
          ? shares - PAPER_RULE.stakeUsd
          : -PAPER_RULE.stakeUsd,
  };
}
