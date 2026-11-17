/**
 * Financial eligibility fin-v1 (pre-registered 2026-11-14 in docs/agents/diario-decisoes.md and
 * docs/research/rentabilidade-2026-11-14.md). The PICK is chosen only by the models (R25); this layer only
 * says whether that already-chosen side is ALSO a simulated financial entry at the price of the recording
 * moment. It never changes the side, the pick's visibility or the WinRate; "no entry" never erases a pick.
 * Simulation only: no order, no wallet (Polymarket is a reference price, blocked in Brazil; R46).
 *
 * An entry needs ALL of (each failure is an auditable reason):
 *  1. a qualified pick (validated / moderate / consensus / ML / ensemble). A p11 lean is a low-confidence
 *     mandatory pick: it stays a pick, never an entry;
 *  2. a numeric calibrated probability of the picked side (no p = no EV);
 *  3. a verified series-winner market (`verifiedPolymarketMarket`) whose start agrees with the fixture
 *     (+-6 h, the R16 tolerance);
 *  4. executable odd 1/ask of the picked side >= 1.60 (owner, 2026-11-14);
 *  5. spread <= 5 c (the paper ledger's BET_MAX_SPREAD) and US$ at the best ask >= the fixed simulated
 *     stake (US$ 10): the stake fits the best price, no slippage;
 *  6. model within 15 pp of the market's no-margin fair price (MAX_DIVERGENCE): a larger gap is treated as
 *     a probable model error, not an opportunity;
 *  7. EV net of the Polymarket sports taker fee still > 0 after a 3 pp probability haircut (calibration
 *     uncertainty): (p - 0.03) / (ask + fee(ask)) - 1 > 0. Fee = shares x 0.05 x p x (1 - p), verified
 *     2026-11-14 on docs.polymarket.com/trading/fees and on a live CS2 moneyline (feesEnabled, rate 0.05,
 *     exponent 1, taker only, feeType sports_fees_v3); no deposit/withdrawal fee on Polymarket.
 * Parameters are fixed a priori from existing platform constants (none was fitted to examined results).
 * The 8-cell grid (`FIN_GRID`) is recorded with every verdict for the pre-registered multiple-hypothesis
 * reading; only the primary cell is ever displayed. Pure; tested in financial-eligibility.test.ts.
 */
import { BET_MAX_SPREAD, MAX_DIVERGENCE, marketFair1, netAsk, takerFeePerShare, type BookSide } from "./value-ledger";

export const FIN_VERSION = "fin-v1";
/** Owner decision 2026-11-14: odds below 1.60 are out of the financial strategy. */
export const FIN_MIN_ODD = 1.6;
/** Fixed simulated stake (the smallest stake of the old fictitious banks, US$ 10). */
export const FIN_STAKE_USD = 10;
export const FIN_START_TOLERANCE_MS = 6 * 3600_000;
export const FIN_QUALIFIED_BASES: ReadonlySet<string> = new Set(["model", "moderate", "consensus", "ml", "ensemble"]);

export type FinParams = { id: string; probBuffer: number; maxDivergence: number; minAskUsd: number };
export const FIN_PRIMARY: FinParams = { id: "b3-d15-l10", probBuffer: 0.03, maxDivergence: MAX_DIVERGENCE, minAskUsd: FIN_STAKE_USD };
/** Pre-registered grid: haircut {3, 5} pp x divergence cap {15, 10} pp x US$ at the ask {10, 25}. */
export const FIN_GRID: readonly FinParams[] = [0.03, 0.05].flatMap((b) => [0.15, 0.1].flatMap((d) => [10, 25].map((l) => ({
  id: `b${Math.round(b * 100)}-d${Math.round(d * 100)}-l${l}`, probBuffer: b, maxDivergence: d, minAskUsd: l,
}))));

export type OddBand = "abaixo_1_60" | "1_60_1_80" | "1_80_2_00" | "2_00_2_50" | "acima_2_50";
export const ODD_BAND_LABEL: Record<OddBand, string> = {
  abaixo_1_60: "abaixo de 1,60", "1_60_1_80": "1,60–1,80", "1_80_2_00": "1,80–2,00", "2_00_2_50": "2,00–2,50", acima_2_50: "acima de 2,50",
};
export function oddBand(odd: number | null | undefined): OddBand | null {
  if (typeof odd !== "number" || !(odd > 1)) return null;
  return odd < FIN_MIN_ODD ? "abaixo_1_60" : odd < 1.8 ? "1_60_1_80" : odd < 2 ? "1_80_2_00" : odd < 2.5 ? "2_00_2_50" : "acima_2_50";
}

export type FinReason = "lean" | "not_qualified" | "no_probability" | "market_unverified" | "start_mismatch" | "no_price"
  | "odd_below_min" | "spread" | "thin_book" | "divergence" | "no_edge";

export type FinInput = {
  /** Recorded basis of the pick. */
  basis: string | null | undefined;
  /** Calibrated probability of the PICKED side (null = no numeric probability). */
  probability: number | null | undefined;
  /** Picked side's book at the decision; askSize in shares. */
  side: (BookSide & { askSize?: number | null }) | null | undefined;
  /** The other side's book (for the no-margin fair price). */
  other: BookSide | null | undefined;
  marketVerified: boolean;
  marketStart: string | null | undefined;
  fixtureStart: string | null | undefined;
};

export type FinVerdict = {
  version: typeof FIN_VERSION;
  eligible: boolean;
  reasons: FinReason[];
  params: string;
  p: number | null; odd: number | null; band: OddBand | null;
  ask: number | null; spread: number | null; askUsd: number | null;
  /** Taker fee per share at the ask and the odd after it (1 / (ask + fee)). */
  fee: number | null; netOdd: number | null;
  fair: number | null; divergence: number | null;
  evGross: number | null; evNet: number | null; evNetLo: number | null;
  /** Market start seen at the decision (identity/time audit). */
  marketStart: string | null;
  /** Eligibility of every pre-registered grid cell (research reading only). */
  grid: Record<string, boolean>;
};

const prob = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 && x < 1 ? x : null);
const r4 = (x: number | null) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000);

type Base = { p: number | null; ask: number | null; bid: number | null; odd: number | null; spread: number | null; askUsd: number | null;
  fair: number | null; common: FinReason[] };

function base(i: FinInput): Base {
  const common: FinReason[] = [];
  const basis = i.basis ?? null;
  if (basis === "lean") common.push("lean");
  else if (!basis || !FIN_QUALIFIED_BASES.has(basis)) common.push("not_qualified");
  const p = prob(i.probability);
  if (p === null) common.push("no_probability");
  if (!i.marketVerified) common.push("market_unverified");
  const ms = Date.parse(i.marketStart ?? ""), fs = Date.parse(i.fixtureStart ?? "");
  if (!Number.isFinite(ms) || !Number.isFinite(fs) || Math.abs(ms - fs) > FIN_START_TOLERANCE_MS) common.push("start_mismatch");
  const ask = prob(i.side?.ask), bidRaw = i.side?.bid;
  const bid = typeof bidRaw === "number" && Number.isFinite(bidRaw) && bidRaw > 0 && ask !== null && bidRaw <= ask ? bidRaw : null;
  if (ask === null) common.push("no_price");
  // Same rounding as the recorded reference odd (market-data `decimalOdds`).
  const odd = ask === null ? null : Math.round(10000 / ask) / 10000;
  if (odd !== null && odd < FIN_MIN_ODD) common.push("odd_below_min");
  const spread = ask !== null && bid !== null ? ask - bid : null;
  if (ask !== null && (spread === null || spread > BET_MAX_SPREAD + 1e-9)) common.push("spread");
  const size = i.side?.askSize;
  const askUsd = ask !== null && typeof size === "number" && Number.isFinite(size) && size > 0 ? size * ask : null;
  const fair = i.side && i.other ? marketFair1({ ask: i.side.ask, bid: i.side.bid }, { ask: i.other.ask, bid: i.other.bid }) : null;
  return { p, ask, bid, odd, spread, askUsd, fair, common };
}

function reasonsFor(b: Base, k: FinParams): FinReason[] {
  const out = [...b.common];
  if (b.ask !== null && (b.askUsd === null || b.askUsd < k.minAskUsd)) out.push("thin_book");
  // No reliable fair price counts as divergence (same convention as the paper ledger's valueGuard).
  if (b.p !== null && (b.fair === null || Math.abs(b.p - b.fair) > k.maxDivergence + 1e-9)) out.push("divergence");
  if (b.p !== null && b.ask !== null && !((b.p - k.probBuffer) / netAsk(b.ask) - 1 > 0)) out.push("no_edge");
  return out;
}

export function financialEligibility(i: FinInput, params: FinParams = FIN_PRIMARY): FinVerdict {
  const b = base(i);
  const reasons = reasonsFor(b, params);
  const grid: Record<string, boolean> = {};
  for (const cell of FIN_GRID) grid[cell.id] = reasonsFor(b, cell).length === 0;
  const fee = b.ask === null ? null : takerFeePerShare(b.ask);
  return {
    version: FIN_VERSION, eligible: reasons.length === 0, reasons, params: params.id,
    p: r4(b.p), odd: b.odd, band: oddBand(b.odd), ask: r4(b.ask), spread: r4(b.spread), askUsd: b.askUsd === null ? null : Math.round(b.askUsd * 100) / 100,
    fee: r4(fee), netOdd: b.ask === null ? null : r4(1 / netAsk(b.ask)),
    fair: r4(b.fair), divergence: b.p !== null && b.fair !== null ? r4(b.p - b.fair) : null,
    evGross: b.p !== null && b.ask !== null ? r4(b.p / b.ask - 1) : null,
    evNet: b.p !== null && b.ask !== null ? r4(b.p / netAsk(b.ask) - 1) : null,
    evNetLo: b.p !== null && b.ask !== null ? r4((b.p - params.probBuffer) / netAsk(b.ask) - 1) : null,
    marketStart: i.marketStart ?? null,
    grid,
  };
}

/**
 * fin-v2 (owner, 2026-11-17, pre-registered in the diário): fin-v1 PLUS a cheaper entry, because ~87% of the
 * bot's negative net CLV (03-17/11) was execution cost (half spread 2.1 pp + fee 1.0 pp). An entry also needs
 * spread <= 2 c and an ask at most 1 c above the market's fair price of that side. Frozen next to fin-v1
 * (`inputs.financial.v2`); never changes the side, the pick or the WinRate. Cohort: >= 150 entries, net CLV.
 */
export const FIN_V2_VERSION = "fin-v2";
export const FIN_V2_MAX_SPREAD = 0.02;
export const FIN_V2_MAX_OVER_FAIR = 0.01;
export type FinV2Reason = FinReason | "spread_v2" | "over_fair";
export type FinV2Verdict = { version: typeof FIN_V2_VERSION; eligible: boolean; reasons: FinV2Reason[]; overFair: number | null };
export function finV2(v1: FinVerdict): FinV2Verdict {
  const reasons: FinV2Reason[] = [...v1.reasons];
  if (v1.spread === null || v1.spread > FIN_V2_MAX_SPREAD + 1e-9) reasons.push("spread_v2");
  const overFair = v1.ask !== null && v1.fair !== null ? r4(v1.ask - v1.fair) : null;
  if (overFair === null || overFair > FIN_V2_MAX_OVER_FAIR + 1e-9) reasons.push("over_fair");
  return { version: FIN_V2_VERSION, eligible: reasons.length === 0, reasons, overFair };
}

/** A verdict frozen in `pregame_opinions.inputs.financial`; null for anything else (older records). */
export function parseFinVerdict(x: unknown): FinVerdict | null {
  if (!x || typeof x !== "object") return null;
  const v = x as Partial<FinVerdict>;
  if (v.version !== FIN_VERSION || typeof v.eligible !== "boolean" || !Array.isArray(v.reasons)) return null;
  return v as FinVerdict;
}

const pt = (x: number, d = 2) => x.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x: number) => `${x >= 0 ? "+" : "−"}${pt(Math.abs(x) * 100, 1)}%`;

/** One pt-BR sentence per reason, with the recorded numbers (auditable). */
export function finReasonText(r: FinReason, v: Pick<FinVerdict, "odd" | "spread" | "askUsd" | "divergence" | "evNet" | "evNetLo">, k: FinParams = FIN_PRIMARY): string {
  switch (r) {
    case "lean": return "inclinação de baixa confiança (regra p11): é palpite, não entrada";
    case "not_qualified": return "palpite fora dos níveis qualificados";
    case "no_probability": return "sem probabilidade numérica do modelo: sem EV";
    case "market_unverified": return "mercado da Polymarket não verificado no registro";
    case "start_mismatch": return "horário do mercado não confere com o do jogo";
    case "no_price": return "sem preço executável no registro";
    case "odd_below_min": return `odd ${v.odd === null ? "—" : pt(v.odd)} abaixo de 1,60`;
    case "spread": return v.spread === null ? "spread desconhecido" : `spread de ${pt(v.spread * 100, 1)} centavos (máx. 5)`;
    case "thin_book": return v.askUsd === null ? "liquidez desconhecida no melhor preço" : `só US$ ${pt(v.askUsd, 0)} no melhor preço (mín. US$ ${k.minAskUsd})`;
    case "divergence": return v.divergence === null ? "sem preço justo confiável do mercado" : `modelo ${pt(Math.abs(v.divergence) * 100, 1)} pp ${v.divergence > 0 ? "acima" : "abaixo"} do mercado: provável erro, não oportunidade`;
    case "no_edge": return `EV líquido ${v.evNet === null ? "—" : pct(v.evNet)} não cobre a margem de ${pt(k.probBuffer * 100, 0)} pp de incerteza`;
  }
}

/** Chip-sized text of a reason (phone cards, R14); the full sentence goes in the title. */
export function finReasonShort(r: FinReason, v: Pick<FinVerdict, "odd" | "spread" | "askUsd" | "divergence" | "evNet">): string {
  switch (r) {
    case "lean": return "inclinação (p11)";
    case "not_qualified": return "palpite não qualificado";
    case "no_probability": return "sem % do modelo";
    case "market_unverified": return "mercado não verificado";
    case "start_mismatch": return "horário não confere";
    case "no_price": return "sem preço";
    case "odd_below_min": return `odd ${v.odd === null ? "—" : pt(v.odd)} < 1,60`;
    case "spread": return v.spread === null ? "spread desconhecido" : `spread ${pt(v.spread * 100, 0)} c`;
    case "thin_book": return v.askUsd === null ? "liquidez desconhecida" : `liquidez US$ ${pt(v.askUsd, 0)}`;
    case "divergence": return v.divergence === null ? "sem preço justo" : `modelo diverge ${pt(Math.abs(v.divergence) * 100, 0)} pp`;
    case "no_edge": return `EV líq. ${v.evNet === null ? "—" : pct(v.evNet)} < margem`;
  }
}

/** Display of a frozen verdict: short chip text and the full auditable explanation. */
export function financialLabel(v: FinVerdict): { eligible: boolean; short: string; title: string } {
  const rule = "Regra fin-v1 (simulação, separada do palpite): odd ≥ 1,60, mercado verificado, spread ≤ 5 centavos, US$ 10 cabem no melhor preço, modelo a até 15 pp do mercado e EV líquido da taxa da Polymarket (0,05 × p × (1 − p) por share) positivo mesmo tirando 3 pp da probabilidade. Avaliada com o preço do momento do registro. Nenhuma regra financeira está validada: a validação exige 150 entradas prospectivas com CLV líquido positivo.";
  if (v.eligible) {
    const ev = v.evNet === null ? "" : ` · EV líq. ${pct(v.evNet)}`;
    return { eligible: true, short: `entrada (simulação) @ ${v.odd === null ? "—" : pt(v.odd)}${ev}`,
      title: `Entrada financeira simulada no registro: odd ${v.odd === null ? "—" : pt(v.odd)} (${v.netOdd === null ? "—" : pt(v.netOdd)} após a taxa), EV líquido ${v.evNet === null ? "—" : pct(v.evNet)}, ${v.evNetLo === null ? "—" : pct(v.evNetLo)} com a margem de incerteza. ${rule}` };
  }
  const texts = v.reasons.map((r) => finReasonText(r, v));
  return { eligible: false, short: `sem entrada: ${v.reasons[0] ? finReasonShort(v.reasons[0], v) : "—"}`, title: `Sem entrada financeira; o palpite continua. Motivos: ${texts.join("; ")}. ${rule}` };
}
