import { createServerFn } from "@tanstack/react-start";
import { BANKS, BANK_START, CONTROLLED_DAILY_CAP, bankState, entryOdds, kickoffDay, type BankId, type BankState } from "@/lib/engine/bankrolls";
import { bootMeanCi, evidenceGate, netAsk, paperClvSummary, paperCutReasons, type CutReasons, type EvidenceGate } from "@/lib/engine/value-ledger";

/** Fictitious bankrolls for the home page and the Painel (owner decision
 * 2026-11-09; the product is private). Aggregates and fixture-level bets
 * only (team names, odds, stakes), read with the service role from the
 * admin-only `bank_bets`/`value_bets_paper`; cached 60 s per instance. */
export type BankBetView = { matchId: string; picked: string; opponent: string; odds: number; stake: number;
  outcome: "won" | "lost" | "void" | null; pnl: number | null; scheduledAt: string | null;
  /** Entry not priced from the live book with a known size (v1 only: old quote or unknown depth). */
  oldEntry: boolean };
export type BankView = { id: BankId; label: string; rule: string; active: boolean; start: number; state: BankState;
  curve: number[]; open: BankBetView[]; recent: BankBetView[];
  /** Bootstrap IC95 of the per-bet return (P&L / stake) of settled won/lost bets. */
  roi95: { lo: number; hi: number } | null;
  /** Settled P&L and ROI net of the Polymarket taker fee (display only: the bank rules and
   * balance stay gross, as registered for v2). */
  pnlNet: number | null; roiNet: number | null;
  /** Controlled bank only: stake on fixtures kicking off today (UTC) and the 6% cap. */
  today: { staked: number; cap: number } | null };
export type Bankrolls = { banks: BankView[]; meanClv: number | null; clvN: number; clvLo: number | null; clvHi: number | null;
  /** Mean CLV of the same bets after the taker fee. */
  netMeanClv: number | null;
  /** Comparison series `late_window` (T-90..T-30 min; never bet by the banks, never in the 150). */
  late: { n: number; meanClv: number | null; netMeanClv: number | null };
  /** Display-only NET rule (`wouldBetNet`: edge after the taker fee >= 3%, same guards), official
   * series: entries it marks, how many have a close (net counter toward 150), their net CLV and the
   * same 150 + IC95 gate. Reference only: the v2 banks follow the gross rule. */
  net: { entries: number; n: number; meanClv: number | null; lo: number | null; hi: number | null; gate: EvidenceGate };
  gate: EvidenceGate; cuts: CutReasons; checkedAt: string };

/** Freshness of the bankrolls payload (per isolate and in the shared cache). */
export const BANKROLLS_CACHE_MS = 60_000;

/** Public (landing) and identical for every visitor: service-role aggregates only.
 * Shared by every isolate through `shared_cache` (performance review round 2, 2026-11-09). */
export const getBankrolls = createServerFn({ method: "GET" }).handler(async (): Promise<Bankrolls> => {
  const { sharedCached } = await import("@/lib/shared-cache.server");
  return sharedCached("bankrolls:v1", { ttlMs: BANKROLLS_CACHE_MS }, loadBankrolls);
});

async function loadBankrolls(): Promise<Bankrolls> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: any = supabaseAdmin;
  const { data: rows, error } = await db.from("bank_bets")
    .select("bank,match_id,paper_bet_id,picked_team_id,entry_ask,stake,outcome,pnl,recorded_at,settled_at").order("recorded_at", { ascending: true }).limit(5000);
  if (error) throw new Error("Não foi possível ler as bancas fictícias.");
  const matchIds = [...new Set((rows ?? []).map((r: any) => r.match_id))];
  const { data: ms } = matchIds.length ? await db.from("matches")
    .select("id,scheduled_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", matchIds)
    : { data: [] };
  const byId = new Map<string, any>((ms ?? []).map((m: any) => [m.id, m]));
  const paperIds = [...new Set((rows ?? []).map((r: any) => r.paper_bet_id))];
  const { data: ps } = paperIds.length ? await db.from("value_bets_paper").select("id,entry_source,entry_ask_size").in("id", paperIds) : { data: [] };
  const live = new Set<string>((ps ?? []).filter((p: any) => p.entry_source === "live_book" && p.entry_ask_size !== null).map((p: any) => p.id));
  const view = (r: any): BankBetView => {
    const m = byId.get(r.match_id);
    const pickedIs1 = m && r.picked_team_id === m.team1_id;
    return { matchId: r.match_id, picked: (pickedIs1 ? m?.team1?.name : m?.team2?.name) ?? "Equipe",
      opponent: (pickedIs1 ? m?.team2?.name : m?.team1?.name) ?? "Equipe", odds: Math.round(entryOdds(Number(r.entry_ask)) * 100) / 100,
      stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), scheduledAt: m?.scheduled_at ?? null,
      oldEntry: !live.has(r.paper_bet_id) };
  };
  const banks: BankView[] = BANKS.map((b) => {
    const mine = (rows ?? []).filter((r: any) => r.bank === b.id);
    const state = bankState(b.id, mine.map((r: any) => ({ stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), recordedAt: r.recorded_at, settledAt: r.settled_at })));
    const settled = mine.filter((r: any) => r.outcome !== null).sort((x: any, y: any) => (x.settled_at ?? "").localeCompare(y.settled_at ?? ""));
    const curve = [BANK_START];
    for (const r of settled) curve.push(Math.round((curve[curve.length - 1]! + Number(r.pnl ?? 0)) * 100) / 100);
    const wl = settled.filter((r: any) => r.outcome === "won" || r.outcome === "lost");
    const rets = wl.map((r: any) => Number(r.pnl ?? 0) / Number(r.stake));
    // Net of the taker fee: the same stake buys stake / (ask + fee) shares.
    const pnlNet = wl.length ? Math.round(wl.reduce((n: number, r: any) => n + (r.outcome === "won"
      ? Number(r.stake) * (1 / netAsk(Number(r.entry_ask)) - 1) : -Number(r.stake)), 0) * 100) / 100 : null;
    const stakedWl = wl.reduce((n: number, r: any) => n + Number(r.stake), 0);
    const today = new Date().toISOString().slice(0, 10);
    const stakedToday = mine.filter((r: any) => kickoffDay(byId.get(r.match_id)?.scheduled_at) === today).reduce((n: number, r: any) => n + Number(r.stake), 0);
    return { id: b.id, label: b.label, rule: b.rule, active: b.active, start: BANK_START, state, curve,
      open: mine.filter((r: any) => r.outcome === null).map(view),
      recent: settled.slice(-6).reverse().map(view), roi95: bootMeanCi(rets),
      pnlNet, roiNet: pnlNet !== null && stakedWl > 0 ? pnlNet / stakedWl : null,
      today: b.id.startsWith("controlada") ? { staked: Math.round(stakedToday * 100) / 100, cap: Math.round(state.balance * CONTROLLED_DAILY_CAP * 100) / 100 } : null };
  });
  const { data: clvRows } = await db.from("value_bets_paper").select("clv,would_bet,outcome,entry_source,market_fair,entry_policy,entry_ask,closing_fair,model_p,entry_bid,flag,line_move")
    .not("clv", "is", null).limit(5000);
  // Only entries that count as evidence (live book, not void), bets only, official first-sight series: see paperClvSummary.
  const sum = paperClvSummary(clvRows ?? []);
  const clv = sum.bets;
  // Why recent live candidates did not become bets (last 7 days).
  const { data: candRows } = await db.from("value_bets_paper").select("entry_source,entry_ask,entry_ask_size,flag,would_bet,edge,model_p,entry_bid,market_fair,line_move,entry_policy")
    .eq("entry_policy", "first_sight").gte("recorded_at", new Date(Date.now() - 7 * 86400_000).toISOString()).limit(2000);
  const data: Bankrolls = { banks, clvN: clv.n, meanClv: clv.mean, clvLo: clv.lo, clvHi: clv.hi, gate: evidenceGate(clv),
    netMeanClv: clv.netMean ?? null,
    net: { entries: sum.net.entries, n: sum.net.n, meanClv: sum.net.mean, lo: sum.net.lo, hi: sum.net.hi, gate: evidenceGate(sum.net) },
    late: { n: sum.late.bets.n, meanClv: sum.late.bets.mean, netMeanClv: sum.late.bets.netMean ?? null },
    cuts: paperCutReasons(candRows ?? []), checkedAt: new Date().toISOString() };
  return data;
}
