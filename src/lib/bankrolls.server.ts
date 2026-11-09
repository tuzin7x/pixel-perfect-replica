/**
 * Fictitious bankrolls (`bank_bets`, migrations 0040/0042; rules in engine/bankrolls.ts).
 * Runs in the research job right after the paper ledger:
 *  - place: each paper entry still before kickoff, in recording order, gets a
 *    stake per bank from that bank's available balance (derived from its rows);
 *  - settle: copies the paper entry's official result and computes the P&L.
 * The DB trigger re-checks kickoff, minimum odds/stake and available balance.
 */
import { ACTIVE_BANKS, bankPnl, bankStake, bankState, kickoffDay, type BankBetLite, type BankId } from "@/lib/engine/bankrolls";

type Db = any;

async function bankRows(db: Db, bank: BankId): Promise<(BankBetLite & { matchId: string })[]> {
  const { data, error } = await db.from("bank_bets").select("stake,outcome,pnl,recorded_at,settled_at,match_id").eq("bank", bank).limit(5000);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl),
    recordedAt: r.recorded_at, settledAt: r.settled_at, matchId: r.match_id }));
}

/** Only active (v2) banks place bets; archived v1 bets still settle below. */
export async function placeBankBets(db: Db, now = Date.now()): Promise<number> {
  const { data: paper, error } = await db.from("value_bets_paper")
    .select("id,match_id,picked_team_id,entry_ask,entry_ask_size,entry_source,entry_observed_at,would_bet,kelly_stake,edge,recorded_at").is("outcome", null)
    // The banks read only the official first-sight entries (the late-window series is a comparison;
    // betting it would change the v2 rules). The DB trigger (migration 0055) re-checks it.
    .eq("entry_policy", "first_sight")
    // A stake needs a live-book entry <= 30 min old (DB trigger), so only recent entries can
    // ever be placed; old postponed ones must not crowd them out of the page (bankroll review).
    .gte("recorded_at", new Date(now - 6 * 3600_000).toISOString())
    .order("recorded_at", { ascending: true }).limit(300);
  if (error) throw error;
  if (!paper?.length) return 0;
  const { data: ms, error: mErr } = await db.from("matches").select("id,status,scheduled_at")
    .in("id", [...new Set(paper.map((p: any) => p.match_id))]);
  if (mErr) throw mErr;
  const kickOf = new Map<string, string>((ms ?? []).map((m: any) => [m.id, m.scheduled_at]));
  const open = new Set((ms ?? []).filter((m: any) => m.status === "upcoming" && Date.parse(m.scheduled_at ?? "") > now + 60_000).map((m: any) => m.id));
  const candidates = paper.filter((p: any) => open.has(p.match_id));
  if (!candidates.length) return 0;
  let placed = 0;
  for (const { id: bank } of ACTIVE_BANKS) {
    const { data: done, error: dErr } = await db.from("bank_bets").select("paper_bet_id").eq("bank", bank)
      .in("paper_bet_id", candidates.map((p: any) => p.id));
    if (dErr) throw dErr;
    const have = new Set((done ?? []).map((r: any) => r.paper_bet_id));
    const rows = await bankRows(db, bank);
    // Kickoff day of every bet already in this bank (for the controlled bank's daily cap).
    const missing = [...new Set(rows.map((r) => r.matchId).filter((id) => !kickOf.has(id)))];
    if (missing.length) {
      const { data: more, error: kErr } = await db.from("matches").select("id,scheduled_at").in("id", missing);
      if (kErr) throw kErr;
      for (const m of more ?? []) kickOf.set(m.id, m.scheduled_at);
    }
    const dayStaked = new Map<string, number>();
    for (const r of rows) { const d = kickoffDay(kickOf.get(r.matchId)); dayStaked.set(d, (dayStaked.get(d) ?? 0) + r.stake); }
    const st = bankState(bank, rows);
    let available = st.available, inPlay = st.open;
    for (const p of candidates) {
      if (have.has(p.id)) continue;
      const day = kickoffDay(kickOf.get(p.match_id));
      const stake = bankStake(bank, available, {
        entryAsk: Number(p.entry_ask), kellyStake: Number(p.kelly_stake), edge: Number(p.edge),
        askSize: p.entry_ask_size === null || p.entry_ask_size === undefined ? null : Number(p.entry_ask_size),
        source: p.entry_source, observedAt: p.entry_observed_at, wouldBet: p.would_bet,
      }, { now, balance: st.balance, open: inPlay, dayStaked: dayStaked.get(day) ?? 0 });
      if (stake === null) continue;
      const { data: ins, error: iErr } = await db.from("bank_bets").insert({
        bank, paper_bet_id: p.id, match_id: p.match_id, picked_team_id: p.picked_team_id,
        entry_ask: p.entry_ask, stake, available_before: available,
      }).select("id");
      if (iErr) {
        // A concurrent run may have placed it or spent the balance: skip, the next run recomputes.
        if (/duplicate key|bank_bet_over_available_balance|bank_bet_exposure|bank_bet_daily_cap|bank_bet_stale_entry/.test(String(iErr.message))) continue;
        throw iErr;
      }
      placed += (ins ?? []).length;
      available = Math.floor((available - stake) * 100) / 100;
      inPlay = Math.round((inPlay + stake) * 100) / 100;
      dayStaked.set(day, (dayStaked.get(day) ?? 0) + stake);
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
