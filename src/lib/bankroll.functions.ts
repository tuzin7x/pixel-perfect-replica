import { createServerFn } from "@tanstack/react-start";
import {
  BANKS, BANK_START, bankClv, bankState, bankToday, bootRatioCi, entryOdds, kickoffDay,
  type BankClv, type BankDef, type BankId, type BankState,
} from "@/lib/engine/bankrolls";
import { evidenceGate, netAsk, paperClvSummary, paperCutReasons, type CutReasons, type EvidenceGate } from "@/lib/engine/value-ledger";

/** Fictitious bankrolls for the home page and the Painel (owner decision
 * 2026-11-09; the product is private). Aggregates and fixture-level bets
 * only (team names, odds, stakes), read with the service role from the
 * admin-only `bank_bets`/`value_bets_paper`; cached 60 s per instance. */
export type BankBetView = { matchId: string; picked: string; opponent: string; odds: number; stake: number;
  outcome: "won" | "lost" | "void" | null; pnl: number | null; scheduledAt: string | null;
  /** Entry not priced from the live book with a known size (v1 only: old quote or unknown depth). */
  oldEntry: boolean };
export type BankView = { id: BankId; label: string; rule: string; active: boolean; start: number; state: BankState;
  short: string; tag: string | null; control: boolean; stopEnforced: boolean;
  curve: number[]; open: BankBetView[]; recent: BankBetView[];
  /** Bootstrap IC95 (paired per bet) of the ROI ratio sum(P&L) / sum(stake) of settled won/lost bets. */
  roi95: { lo: number; hi: number } | null;
  /** Settled P&L and ROI net of the Polymarket taker fee (v2: display only, the bank rules and balance
   * stay gross, as registered; controlada-v3: its own balance, already net) and the ratio IC95. */
  pnlNet: number | null; roiNet: number | null; roiNet95: { lo: number; hi: number } | null;
  /** CLV of this bank's own bets (gross and net); for controlada-v3 its own 150 counter (net). */
  clv: BankClv;
  /** Banks with a declared `dailyCap` only: stake on fixtures kicking off today (UTC) and the cap. */
  today: { staked: number; cap: number } | null };
export type Bankrolls = { banks: BankView[]; meanClv: number | null; clvN: number; clvLo: number | null; clvHi: number | null;
  /** Mean CLV of the same bets after the taker fee. */
  netMeanClv: number | null;
  /** Comparison series `late_window` (T-90..T-30 min; never bet by the banks, never in the 150). */
  late: { n: number; meanClv: number | null; netMeanClv: number | null };
  /** Display-only NET rule (`wouldBetNet`: edge after the taker fee >= 3%, same guards), official
   * series: entries it marks, how many have a close (net counter toward 150), their net CLV and the
   * same 150 + IC95 gate. Since round 2 THIS is the series that decides real money (`gate`). */
  net: { entries: number; n: number; meanClv: number | null; lo: number | null; hi: number | null; gate: EvidenceGate };
  /** Real-money rule (bank manager round 2): 150 + IC95 > 0 on the NET series. */
  gate: EvidenceGate;
  /** Same rule on the gross series: shown, labelled "não decide". */
  grossGate: EvidenceGate;
  cuts: CutReasons; checkedAt: string };

/** Freshness of the bankrolls payload (per isolate and in the shared cache). */
export const BANKROLLS_CACHE_MS = 60_000;

const num = (x: unknown) => Number(x ?? 0);

/** Strict paging (Gestor de Banca D4, same rule as `pageStrict` in model-lab): pages of 1000 of a query
 * ordered by a unique key (the caller ends with `.order("id")`); at the cap it FAILS with a visible
 * error instead of computing balances, exposure and ROI from a silently truncated history (the
 * API also returns at most 1000 rows per answer by default, so `.limit(5000)` could never read 5000). Exported for tests. */
export async function pageBankrolls(q: () => any, max: number, what: string): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    if (from >= max) throw new Error(`Bancas fictícias: ${what} acima do teto de ${max} linhas; saldo e ROI não foram calculados para não cortar o histórico em silêncio.`);
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(`Não foi possível ler as bancas fictícias (${what}).`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}
/** `.in("id", ids)` in chunks of 200 ids (each answer < 1000 rows, short URLs); fails on any error. */
async function byIds(ids: readonly string[], q: (chunk: string[]) => any, what: string): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await q(ids.slice(i, i + 200));
    if (error) throw new Error(`Não foi possível ler as bancas fictícias (${what}).`);
    out.push(...(data ?? []));
  }
  return out;
}
/** P&L of one settled bet net of the taker fee (controlada-v3 rows already are). */
const netPnlOf = (def: BankDef, r: any) => (def.netPnl ? num(r.pnl)
  : r.outcome === "won" ? num(r.stake) * (1 / netAsk(num(r.entry_ask)) - 1) : r.outcome === "lost" ? -num(r.stake) : 0);

/** Public (landing) and identical for every visitor: service-role aggregates only.
 * Shared by every isolate through `shared_cache` (performance review round 2, 2026-11-09). */
export const getBankrolls = createServerFn({ method: "GET" }).handler(async (): Promise<Bankrolls> => {
  const { sharedCached } = await import("@/lib/shared-cache.server");
  return sharedCached("bankrolls:v2", { ttlMs: BANKROLLS_CACHE_MS, staleMs: 10 * 60_000 }, loadBankrolls);
});

async function loadBankrolls(): Promise<Bankrolls> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: any = supabaseAdmin;
  const rows = await pageBankrolls(() => db.from("bank_bets")
    .select("id,bank,match_id,paper_bet_id,picked_team_id,entry_ask,stake,outcome,pnl,recorded_at,settled_at")
    .order("recorded_at", { ascending: true }).order("id", { ascending: true }), 20_000, "apostas das bancas");
  const matchIds = [...new Set(rows.map((r: any) => String(r.match_id)))];
  const ms = await byIds(matchIds, (ids) => db.from("matches")
    .select("id,scheduled_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", ids), "jogos");
  const byId = new Map<string, any>(ms.map((m: any) => [m.id, m]));
  const paperIds = [...new Set(rows.map((r: any) => String(r.paper_bet_id)))];
  // Each bank's own CLV needs its bets' paper entries (close and evidence columns).
  const ps = await byIds(paperIds, (ids) => db.from("value_bets_paper")
    .select("id,entry_source,entry_ask_size,clv,would_bet,outcome,market_fair,entry_policy,entry_ask,closing_fair").in("id", ids), "entradas de papel");
  const paperById = new Map<string, any>(ps.map((p: any) => [p.id, p]));
  const live = new Set<string>(ps.filter((p: any) => p.entry_source === "live_book" && p.entry_ask_size !== null).map((p: any) => p.id));
  const view = (r: any): BankBetView => {
    const m = byId.get(r.match_id);
    const pickedIs1 = m && r.picked_team_id === m.team1_id;
    return {
      matchId: r.match_id, picked: (pickedIs1 ? m?.team1?.name : m?.team2?.name) ?? "Equipe",
      opponent: (pickedIs1 ? m?.team2?.name : m?.team1?.name) ?? "Equipe", odds: Math.round(entryOdds(Number(r.entry_ask)) * 100) / 100,
      stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), scheduledAt: m?.scheduled_at ?? null,
      oldEntry: !live.has(r.paper_bet_id),
    };
  };
  const banks: BankView[] = BANKS.map((b) => {
    const mine = rows.filter((r: any) => r.bank === b.id);
    const state = bankState(b.id, mine.map((r: any) => ({
      stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), recordedAt: r.recorded_at, settledAt: r.settled_at,
    })));
    const settled = mine.filter((r: any) => r.outcome !== null).sort((x: any, y: any) => (x.settled_at ?? "").localeCompare(y.settled_at ?? ""));
    const curve = [BANK_START];
    for (const r of settled) curve.push(Math.round((curve[curve.length - 1]! + Number(r.pnl ?? 0)) * 100) / 100);
    const wl = settled.filter((r: any) => r.outcome === "won" || r.outcome === "lost");
    const stakes = wl.map((r: any) => num(r.stake));
    const netPnls = wl.map((r: any) => netPnlOf(b, r));
    const pnlNet = wl.length ? Math.round(netPnls.reduce((n: number, x: number) => n + x, 0) * 100) / 100 : null;
    const stakedWl = stakes.reduce((n: number, x: number) => n + x, 0);
    const today = new Date().toISOString().slice(0, 10);
    const stakedToday = mine.filter((r: any) => kickoffDay(byId.get(r.match_id)?.scheduled_at) === today).reduce((n: number, r: any) => n + Number(r.stake), 0);
    return {
      id: b.id, label: b.label, rule: b.rule, active: b.active, start: BANK_START, state, curve,
      short: b.short ?? b.label, tag: b.tag ?? null, control: !!b.control, stopEnforced: !!b.stopEnforced,
      open: mine.filter((r: any) => r.outcome === null).map(view),
      recent: settled.slice(-6).reverse().map(view),
      roi95: bootRatioCi(wl.map((r: any) => num(r.pnl)), stakes),
      pnlNet, roiNet: pnlNet !== null && stakedWl > 0 ? pnlNet / stakedWl : null, roiNet95: bootRatioCi(netPnls, stakes),
      clv: bankClv(mine.map((r: any) => paperById.get(r.paper_bet_id)).filter(Boolean)),
      // Only banks whose daily cap the trigger enforces (BANKS.dailyCap), never the archived controlada-v1 (D3).
      today: bankToday(b, state.balance, stakedToday),
    };
  });
  const clvRows = await pageBankrolls(() => db.from("value_bets_paper").select("id,clv,would_bet,outcome,entry_source,market_fair,entry_policy,entry_ask,closing_fair,model_p,entry_bid,flag,line_move")
    .not("clv", "is", null).order("id", { ascending: true }), 20_000, "entradas de papel com fechamento");
  // Only entries that count as evidence (live book, not void), bets only, official first-sight series: see paperClvSummary.
  const sum = paperClvSummary(clvRows);
  const clv = sum.bets;
  // Why recent live candidates did not become bets (last 7 days).
  const candRows = await pageBankrolls(() => db.from("value_bets_paper").select("id,entry_source,entry_ask,entry_ask_size,flag,would_bet,edge,model_p,entry_bid,market_fair,line_move,entry_policy")
    .eq("entry_policy", "first_sight").gte("recorded_at", new Date(Date.now() - 7 * 86400_000).toISOString()).order("id", { ascending: true }), 10_000, "candidatas dos últimos 7 dias");
  const netGate = evidenceGate(sum.net);
  const data: Bankrolls = {
    banks, clvN: clv.n, meanClv: clv.mean, clvLo: clv.lo, clvHi: clv.hi,
    // Real money is decided by the NET series only (bank manager round 2); the gross one does not decide.
    gate: netGate, grossGate: evidenceGate(clv),
    netMeanClv: clv.netMean ?? null,
    net: { entries: sum.net.entries, n: sum.net.n, meanClv: sum.net.mean, lo: sum.net.lo, hi: sum.net.hi, gate: netGate },
    late: { n: sum.late.bets.n, meanClv: sum.late.bets.mean, netMeanClv: sum.late.bets.netMean ?? null },
    cuts: paperCutReasons(candRows), checkedAt: new Date().toISOString() };
  return data;
}
