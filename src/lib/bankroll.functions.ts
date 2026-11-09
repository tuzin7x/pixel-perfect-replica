import { createServerFn } from "@tanstack/react-start";
import { BANKS, BANK_START, bankState, entryOdds, type BankId, type BankState } from "@/lib/engine/bankrolls";

/** Fictitious bankrolls for the home page and the Painel (owner decision
 * 2026-11-09; the product is private). Aggregates and fixture-level bets
 * only (team names, odds, stakes), read with the service role from the
 * admin-only `bank_bets`/`value_bets_paper`; cached 60 s per instance. */
export type BankBetView = { matchId: string; picked: string; opponent: string; odds: number; stake: number;
  outcome: "won" | "lost" | "void" | null; pnl: number | null; scheduledAt: string | null };
export type BankView = { id: BankId; label: string; rule: string; start: number; state: BankState;
  curve: number[]; open: BankBetView[]; recent: BankBetView[] };
export type Bankrolls = { banks: BankView[]; meanClv: number | null; clvN: number; checkedAt: string };

let cache: { at: number; data: Bankrolls } | null = null;

export const getBankrolls = createServerFn({ method: "GET" }).handler(async (): Promise<Bankrolls> => {
  if (cache && Date.now() - cache.at < 60_000) return cache.data;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db: any = supabaseAdmin;
  const { data: rows, error } = await db.from("bank_bets")
    .select("bank,match_id,picked_team_id,entry_ask,stake,outcome,pnl,recorded_at,settled_at").order("recorded_at", { ascending: true }).limit(5000);
  if (error) throw new Error("Não foi possível ler as bancas fictícias.");
  const matchIds = [...new Set((rows ?? []).map((r: any) => r.match_id))];
  const { data: ms } = matchIds.length ? await db.from("matches")
    .select("id,scheduled_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", matchIds)
    : { data: [] };
  const byId = new Map<string, any>((ms ?? []).map((m: any) => [m.id, m]));
  const view = (r: any): BankBetView => {
    const m = byId.get(r.match_id);
    const pickedIs1 = m && r.picked_team_id === m.team1_id;
    return { matchId: r.match_id, picked: (pickedIs1 ? m?.team1?.name : m?.team2?.name) ?? "Equipe",
      opponent: (pickedIs1 ? m?.team2?.name : m?.team1?.name) ?? "Equipe", odds: Math.round(entryOdds(Number(r.entry_ask)) * 100) / 100,
      stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), scheduledAt: m?.scheduled_at ?? null };
  };
  const banks: BankView[] = BANKS.map((b) => {
    const mine = (rows ?? []).filter((r: any) => r.bank === b.id);
    const state = bankState(b.id, mine.map((r: any) => ({ stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), recordedAt: r.recorded_at })));
    const settled = mine.filter((r: any) => r.outcome !== null).sort((x: any, y: any) => (x.settled_at ?? "").localeCompare(y.settled_at ?? ""));
    const curve = [BANK_START];
    for (const r of settled) curve.push(Math.round((curve[curve.length - 1]! + Number(r.pnl ?? 0)) * 100) / 100);
    return { id: b.id, label: b.label, rule: b.rule, start: BANK_START, state, curve,
      open: mine.filter((r: any) => r.outcome === null).map(view),
      recent: settled.slice(-6).reverse().map(view) };
  });
  const { data: clvRows } = await db.from("value_bets_paper").select("clv").not("clv", "is", null).limit(5000);
  const clvs = (clvRows ?? []).map((r: any) => Number(r.clv)).filter(Number.isFinite);
  const data: Bankrolls = { banks, clvN: clvs.length, meanClv: clvs.length ? clvs.reduce((a: number, b: number) => a + b, 0) / clvs.length : null,
    checkedAt: new Date().toISOString() };
  cache = { at: Date.now(), data };
  return data;
});
