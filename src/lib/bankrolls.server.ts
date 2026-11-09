/**
 * Fictitious bankrolls (`bank_bets`, migrations 0040/0042/0130; rules in engine/bankrolls.ts).
 * Runs in the research job right after the paper ledger:
 *  - place: each paper entry still before kickoff, in recording order, gets a
 *    stake per bank from that bank's available balance (derived from its rows);
 *    controlada-v3 prices with the market fair of the same live book (beta0: p = m)
 *    and needs the other side of that book (`entry_opp_*`, migration 0130);
 *  - settle: copies the paper entry's official result and computes the P&L
 *    (controlada-v3: net of the Polymarket taker fee).
 * The DB trigger re-checks kickoff, minimum odds/stake, available balance and every v3 rule.
 */
import { ACTIVE_BANKS, bankPnl, bankStake, bankState, kellyOf, kickoffDay, v3Stake, type BankBetLite, type BankId } from "@/lib/engine/bankrolls";

type Db = any;

async function bankRows(db: Db, bank: BankId): Promise<(BankBetLite & { matchId: string })[]> {
  const { data, error } = await db.from("bank_bets").select("stake,outcome,pnl,recorded_at,settled_at,match_id").eq("bank", bank).limit(5000);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    stake: Number(r.stake), outcome: r.outcome, pnl: r.pnl === null ? null : Number(r.pnl),
    recordedAt: r.recorded_at, settledAt: r.settled_at, matchId: r.match_id,
  }));
}

const numOrNull = (x: unknown) => (x === null || x === undefined ? null : Number(x));

/** The other side of the entry's live book (migration 0130). Before the migration the columns do
 * not exist: controlada-v3 then has no candidate (null map) and the v2 banks are unaffected. */
async function oppSides(db: Db, ids: string[]): Promise<Map<string, { ask: number | null; bid: number | null }> | null> {
  const { data, error } = await db.from("value_bets_paper").select("id,entry_opp_ask,entry_opp_bid").in("id", ids);
  if (error) { console.warn("[bancas] controlada-v3 sem o outro lado do livro (migração 0130?)", error.message); return null; }
  return new Map((data ?? []).map((r: any) => [r.id, { ask: numOrNull(r.entry_opp_ask), bid: numOrNull(r.entry_opp_bid) }]));
}

/** Real races between concurrent runs only (another run placed the same bet, spent the balance or took
 * the fixture first): skipped silently, the next run recomputes. Auditor v1 (2026-11-09): every other
 * refusal of `guard_bank_bet` / a CHECK means the TS decided to bet and the SQL disagreed (stale entry,
 * market book, net value, stop rule, bank check, ...), so it is counted and reported, never swallowed. */
const RACE = /duplicate key|bank_bet_over_available_balance|bank_bet_one_per_fixture/;

export type BankInsertFailure = { kind: "race" } | { kind: "refused"; reason: string } | { kind: "error" };

/** Pure: what a failed `bank_bets` insert means. */
export function classifyBankInsertError(e: { code?: unknown; message?: unknown } | null | undefined): BankInsertFailure {
  const msg = String(e?.message ?? ""), code = String(e?.code ?? "");
  if (code === "23505" || RACE.test(msg)) return { kind: "race" };
  const named = /\bbank_bets?_[a-z0-9_]+/.exec(msg)?.[0];
  if (named) return { kind: "refused", reason: named };
  if (code === "23514") return { kind: "refused", reason: "23514" };
  return { kind: "error" };
}

export type PlaceResult = { placed: number; refused: Record<string, number> };

/** Only active banks place bets; archived v1 bets still settle below. */
export async function placeBankBets(db: Db, now = Date.now()): Promise<PlaceResult> {
  const refused: Record<string, number> = {};
  const res = (placed: number): PlaceResult => ({ placed, refused });
  const { data: paper, error } = await db.from("value_bets_paper")
    .select("id,match_id,picked_team_id,entry_ask,entry_bid,entry_ask_size,entry_source,entry_observed_at,would_bet,kelly_stake,edge,market_fair,recorded_at").is("outcome", null)
    // The banks read only the official first-sight entries (the late-window series is a comparison;
    // betting it would change the v2 rules). The DB trigger (migration 0055) re-checks it.
    .eq("entry_policy", "first_sight")
    // A stake needs a live-book entry <= 30 min old (DB trigger), so only recent entries can
    // ever be placed; old postponed ones must not crowd them out of the page (bankroll review).
    .gte("recorded_at", new Date(now - 6 * 3600_000).toISOString())
    .order("recorded_at", { ascending: true }).limit(300);
  if (error) throw error;
  if (!paper?.length) return res(0);
  const { data: ms, error: mErr } = await db.from("matches").select("id,status,scheduled_at")
    .in("id", [...new Set(paper.map((p: any) => p.match_id))]);
  if (mErr) throw mErr;
  const kickOf = new Map<string, string>((ms ?? []).map((m: any) => [m.id, m.scheduled_at]));
  const open = new Set((ms ?? []).filter((m: any) => m.status === "upcoming" && Date.parse(m.scheduled_at ?? "") > now + 60_000).map((m: any) => m.id));
  const candidates = paper.filter((p: any) => open.has(p.match_id));
  if (!candidates.length) return res(0);
  let placed = 0;
  for (const { id: bank } of ACTIVE_BANKS) {
    const v3 = bank === "controlada-v3";
    const opp = v3 ? await oppSides(db, candidates.map((p: any) => p.id)) : null;
    if (v3 && !opp) continue;
    const { data: done, error: dErr } = await db.from("bank_bets").select("paper_bet_id").eq("bank", bank)
      .in("paper_bet_id", candidates.map((p: any) => p.id));
    if (dErr) throw dErr;
    const have = new Set((done ?? []).map((r: any) => r.paper_bet_id));
    const rows = await bankRows(db, bank);
    const taken = new Set(rows.map((r) => r.matchId));
    // Kickoff day of every bet already in this bank (for the controlled banks' daily cap).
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
      const o = opp?.get(p.id);
      const e = {
        // Kelly only from rows the paper ledger marked as bets (legacy rows carry Kelly > 0 without it).
        entryAsk: Number(p.entry_ask), kellyStake: kellyOf(p), edge: Number(p.edge),
        askSize: numOrNull(p.entry_ask_size), source: p.entry_source, observedAt: p.entry_observed_at, wouldBet: p.would_bet,
        entryBid: numOrNull(p.entry_bid), oppAsk: o?.ask ?? null, oppBid: o?.bid ?? null, marketFair: numOrNull(p.market_fair),
      };
      const c = { now, balance: st.balance, open: inPlay, dayStaked: dayStaked.get(day) ?? 0,
        fixtureTaken: taken.has(p.match_id), maxDrawdown: st.maxDrawdown };
      const d = v3 ? v3Stake(available, e, c) : null;
      const stake = v3 ? d?.stake ?? null : bankStake(bank, available, e, c);
      if (stake === null) continue;
      const row: Record<string, unknown> = {
        bank, paper_bet_id: p.id, match_id: p.match_id, picked_team_id: p.picked_team_id,
        entry_ask: p.entry_ask, stake, available_before: available,
      };
      if (d) Object.assign(row, { p_used: d.p, market_p: d.m, beta_version: d.betaVersion });
      const { data: ins, error: iErr } = await db.from("bank_bets").insert(row).select("id");
      if (iErr) {
        const f = classifyBankInsertError(iErr);
        // A concurrent run may have placed it or spent the balance: skip, the next run recomputes.
        if (f.kind === "race") continue;
        if (f.kind === "error") throw iErr;
        // The TS decided to bet and the guard refused: count it (step result + job issues), go on.
        const key = `${bank} ${f.reason}`;
        refused[key] = (refused[key] ?? 0) + 1;
        console.warn("[bancas] recusa do banco (divergência TS/SQL)", key, String(iErr.message).slice(0, 160));
        continue;
      }
      placed += (ins ?? []).length;
      available = Math.floor((available - stake) * 100) / 100;
      inPlay = Math.round((inPlay + stake) * 100) / 100;
      dayStaked.set(day, (dayStaked.get(day) ?? 0) + stake);
      taken.add(p.match_id);
    }
  }
  return res(placed);
}

export async function settleBankBets(db: Db): Promise<number> {
  const { data: open, error } = await db.from("bank_bets").select("id,bank,paper_bet_id,stake,entry_ask").is("outcome", null).limit(1000);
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
      .update({ outcome: out, pnl: bankPnl(out, Number(r.stake), Number(r.entry_ask), r.bank), settled_at: new Date().toISOString() })
      .eq("id", r.id).is("outcome", null).select("id");
    if (uErr) throw uErr;
    settled += (up ?? []).length;
  }
  return settled;
}

/** Pure: text and issues of the research step `bancas` ("placed/settled", then refusals by reason). */
export function bankrollsStepOutput(p: PlaceResult, settled: number): { text: string; issues: string[] } {
  const keys = Object.keys(p.refused).sort();
  const text = `${p.placed}/${settled}` + (keys.length ? ` recusas: ${keys.map((k) => `${k}=${p.refused[k]}`).join(", ")}` : "");
  return { text, issues: keys.map((k) => `recusa do banco (divergência TS/SQL) ${k} x${p.refused[k]}`) };
}

/** Research step `bancas`: place on the fresh paper entries, then settle. */
export async function runBankrollsStep(db: Db, now = Date.now()): Promise<{ text: string; issues: string[] }> {
  const p = await placeBankBets(db, now);
  return bankrollsStepOutput(p, await settleBankBets(db));
}
