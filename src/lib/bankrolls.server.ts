/**
 * Fictitious bankrolls (`bank_bets`, migration 0040; rules in engine/bankrolls.ts).
 * Runs in the research job right after the paper ledger:
 *  - place: each paper entry still before kickoff, in recording order, gets a
 *    stake per bank from that bank's available balance (derived from its rows);
 *  - settle: copies the paper entry's official result and computes the P&L.
 * The DB trigger re-checks kickoff, minimum odds/stake and available balance.
 */
import { BANKS, bankPnl, bankStake, bankState, type BankBetLite, type BankId } from "@/lib/engine/bankrolls";

type Db = any;

async function bankRows(db: Db, bank: BankId): Promise<BankBetLite[]> {
  const { data, error } = await db.from("bank_bets").select("stake,outcome,pnl,recorded_at").eq("bank", bank).limit(5000);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl), recordedAt: r.recorded_at }));
}

export async function placeBankBets(db: Db, now = Date.now()): Promise<number> {
  const { data: paper, error } = await db.from("value_bets_paper")
    .select("id,match_id,picked_team_id,entry_ask,entry_ask_size,kelly_stake,edge,recorded_at").is("outcome", null)
    .order("recorded_at", { ascending: true }).limit(300);
  if (error) throw error;
  if (!paper?.length) return 0;
  const { data: ms, error: mErr } = await db.from("matches").select("id,status,scheduled_at")
    .in("id", [...new Set(paper.map((p: any) => p.match_id))]);
  if (mErr) throw mErr;
  const open = new Set((ms ?? []).filter((m: any) => m.status === "upcoming" && Date.parse(m.scheduled_at ?? "") > now + 60_000).map((m: any) => m.id));
  const candidates = paper.filter((p: any) => open.has(p.match_id));
  if (!candidates.length) return 0;
  let placed = 0;
  for (const { id: bank } of BANKS) {
    const { data: done, error: dErr } = await db.from("bank_bets").select("paper_bet_id").eq("bank", bank)
      .in("paper_bet_id", candidates.map((p: any) => p.id));
    if (dErr) throw dErr;
    const have = new Set((done ?? []).map((r: any) => r.paper_bet_id));
    let available = bankState(bank, await bankRows(db, bank)).available;
    for (const p of candidates) {
      if (have.has(p.id)) continue;
      const stake = bankStake(bank, available, { entryAsk: Number(p.entry_ask), kellyStake: Number(p.kelly_stake), edge: Number(p.edge),
        askSize: p.entry_ask_size === null || p.entry_ask_size === undefined ? null : Number(p.entry_ask_size) });
      if (stake === null) continue;
      const { data: ins, error: iErr } = await db.from("bank_bets").insert({
        bank, paper_bet_id: p.id, match_id: p.match_id, picked_team_id: p.picked_team_id,
        entry_ask: p.entry_ask, stake, available_before: available,
      }).select("id");
      if (iErr) {
        // A concurrent run may have placed it or spent the balance: skip, the next run recomputes.
        if (/duplicate key|bank_bet_over_available_balance/.test(String(iErr.message))) continue;
        throw iErr;
      }
      placed += (ins ?? []).length;
      available = Math.floor((available - stake) * 100) / 100;
    }
  }
  return placed;
}

export async function settleBankBets(db: Db): Promise<number> {
  const { data: open, error } = await db.from("bank_bets").select("id,paper_bet_id,stake,entry_ask").is("outcome", null).limit(1000);
  if (error) throw error;
  if (!open?.length) return 0;
  const { data: paper, error: pErr } = await db.from("value_bets_paper").select("id,outcome")
    .in("id", [...new Set(open.map((r: any) => r.paper_bet_id))]).not("outcome", "is", null);
  if (pErr) throw pErr;
  const res = new Map<string, "won" | "lost" | "void">((paper ?? []).map((p: any) => [p.id, p.outcome]));
  let settled = 0;
  for (const r of open) {
    const out = res.get(r.paper_bet_id);
    if (!out) continue;
    const { data: up, error: uErr } = await db.from("bank_bets")
      .update({ outcome: out, pnl: bankPnl(out, Number(r.stake), Number(r.entry_ask)), settled_at: new Date().toISOString() })
      .eq("id", r.id).is("outcome", null).select("id");
    if (uErr) throw uErr;
    settled += (up ?? []).length;
  }
  return settled;
}
