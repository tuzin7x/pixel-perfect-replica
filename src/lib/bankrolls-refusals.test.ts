import { describe, expect, it } from "vitest";
import { bankrollsStepOutput, classifyBankInsertError, placeBankBets, runBankrollsStep } from "./bankrolls.server";
import { v3Stake } from "./engine/bankrolls";
import { runResearchStep } from "./scheduled-research.server";

// Auditor v1 (D1, 2026-11-09): the old SKIP regex swallowed every rule refusal of guard_bank_bet
// (stale entry, market book, net value, stop rule, bank check...). Only real races stay silent now;
// any other refusal means the TS decided to bet and the SQL disagreed, and must reach the job log.
const NOW = Date.parse("2026-11-09T20:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const PAPER = {
  id: "p1", match_id: "m1", picked_team_id: "t1", entry_ask: 0.5, entry_bid: 0.49, entry_ask_size: 100,
  entry_source: "live_book", entry_observed_at: iso(NOW - 60_000), would_bet: false, kelly_stake: 0, edge: 0.01,
  market_fair: 0.495 / (0.495 + 0.51), recorded_at: iso(NOW - 60_000),
};
const MATCH = { id: "m1", status: "upcoming", scheduled_at: iso(NOW + 3 * 3600_000) };

type Err = { code?: string; message: string } | null;
/** Minimal supabase-js stand-in: chainable filters, results by table/operation. */
function mockDb(insertError: (row: any) => Err) {
  const inserts: any[] = [];
  const resolve = (st: { table: string; op: string; cols: string; row: any }) => {
    if (st.table === "bank_bets" && st.op === "insert") {
      inserts.push(st.row);
      const error = insertError(st.row);
      return error ? { data: null, error } : { data: [{ id: inserts.length }], error: null };
    }
    if (st.table === "value_bets_paper") {
      if (st.cols.startsWith("id,entry_opp")) return { data: [{ id: "p1", entry_opp_ask: 0.52, entry_opp_bid: 0.5 }], error: null };
      if (st.cols.startsWith("id,match_id")) return { data: [PAPER], error: null };
      return { data: [], error: null };
    }
    if (st.table === "matches") return { data: [MATCH], error: null };
    return { data: [], error: null };
  };
  const db = {
    from(table: string) {
      const st = { table, op: "select", cols: "", row: null as any };
      const b: any = {
        select(c?: string) { if (st.op === "select") st.cols = c ?? ""; return b; },
        insert(row: any) { st.op = "insert"; st.row = row; return b; },
        update() { st.op = "update"; return b; },
        then(ok: any, ko: any) { return Promise.resolve(resolve(st)).then(ok, ko); },
      };
      for (const m of ["is", "eq", "gte", "in", "order", "limit", "not"]) b[m] = () => b;
      return b;
    },
  };
  return { db, inserts };
}

describe("bankroll insert refusals (Auditor v1, D1)", () => {
  it("counts a rule refusal by bank and reason and reports it as an issue instead of skipping it", async () => {
    const { db, inserts } = mockDb(() => ({ code: "23514", message: "bank_bet_stale_entry" }));
    const r = await placeBankBets(db, NOW);
    expect(inserts.map((i) => i.bank)).toEqual(["agressiva-v2"]);
    expect(r).toEqual({ placed: 0, refused: { "agressiva-v2 bank_bet_stale_entry": 1 } });
    const step = await runBankrollsStep(mockDb(() => ({ code: "23514", message: "bank_bet_market_book" })).db, NOW);
    expect(step.text).toBe("0/0 recusas: agressiva-v2 bank_bet_market_book=1");
    expect(step.issues).toEqual(["recusa do banco (divergência TS/SQL) agressiva-v2 bank_bet_market_book x1"]);
  });

  it("keeps only real races silent", async () => {
    for (const e of [{ code: "23505", message: "duplicate key value violates unique constraint" },
      { code: "23514", message: "bank_bet_over_available_balance" }, { code: "23514", message: "bank_bet_one_per_fixture" }]) {
      const r = await placeBankBets(mockDb(() => e).db, NOW);
      expect(r).toEqual({ placed: 0, refused: {} });
    }
  });

  it("classifies every former SKIP reason except the races as a counted refusal", () => {
    for (const reason of ["bank_bet_exposure", "bank_bet_daily_cap", "bank_bet_stale_entry", "bank_bet_stop_drawdown",
      "bank_bet_no_net_value", "bank_bet_market_book", "bank_bets_bank_check"])
      expect(classifyBankInsertError({ code: "23514", message: `new row ... ${reason}` })).toEqual({ kind: "refused", reason });
    expect(classifyBankInsertError({ code: "23514", message: "check constraint without a name we know" })).toEqual({ kind: "refused", reason: "23514" });
    expect(classifyBankInsertError({ code: "42501", message: "permission denied for table bank_bets" })).toEqual({ kind: "error" });
    expect(classifyBankInsertError({ code: "57014", message: "canceling statement due to statement timeout" })).toEqual({ kind: "error" });
  });

  it("still throws on an error that is not a guard refusal", async () => {
    await expect(placeBankBets(mockDb(() => ({ code: "57014", message: "canceling statement due to statement timeout" })).db, NOW))
      .rejects.toMatchObject({ code: "57014" });
  });

  it("controlada-v3 with beta0 is never attempted (p = m <= mid/0,98 <= ask/0,98, so the net edge stays < 3%)", async () => {
    const { db, inserts } = mockDb(() => null);
    await placeBankBets(db, NOW);
    expect(inserts.some((i) => i.bank === "controlada-v3")).toBe(false);
    const ctx = { now: NOW, balance: 50, open: 0, dayStaked: 0, fixtureTaken: false, maxDrawdown: 0 };
    for (let a = 0.05; a <= 0.66; a += 0.01)
      for (const s of [0, 0.01, 0.03, 0.05])
        for (const oppMid of [0.98 - (a - s / 2), 1 - (a - s / 2), 1.02 - (a - s / 2)]) {
          const bid = a - s, oa = oppMid + 0.005, ob = oppMid - 0.005;
          if (!(bid > 0 && ob > 0 && oa < 1)) continue;
          expect(v3Stake(50, { entryAsk: a, entryBid: bid, oppAsk: oa, oppBid: ob, kellyStake: 0, edge: 0, askSize: 1000,
            source: "live_book", observedAt: iso(NOW - 60_000), wouldBet: false, marketFair: null }, ctx)).toBeNull();
        }
  });

  it("step output lists refusals sorted, and none when there are none", () => {
    expect(bankrollsStepOutput({ placed: 2, refused: {} }, 1)).toEqual({ text: "2/1", issues: [] });
    expect(bankrollsStepOutput({ placed: 0, refused: { "controlada-v3 bank_bet_no_net_value": 1, "agressiva-v2 23514": 2 } }, 0).text)
      .toBe("0/0 recusas: agressiva-v2 23514=2, controlada-v3 bank_bet_no_net_value=1");
  });
});

describe("research step runner (Auditor v1, D4)", () => {
  it("keeps the code and message of a plain database error (the `mercado` step logged a bare 'erro: falha')", async () => {
    const steps: Record<string, string> = {}, issues: string[] = [];
    await runResearchStep(steps, issues, "mercado", async () => {
      throw { code: "PGRST205", message: "Could not find the table 'public.market_kickoff_snapshots'" };
    }, NOW + 60_000, () => NOW);
    expect(steps["mercado"]).toBe("erro: PGRST205 Could not find the table 'public.market_kickoff_snapshots'");
    expect(issues).toEqual([]);
  });

  it("routes step issues into the job issues and marks out-of-time steps", async () => {
    const steps: Record<string, string> = {}, issues: string[] = [];
    await runResearchStep(steps, issues, "bancas", async () => ({ text: "0/0 recusas: x=1", issues: ["recusa x"] }), NOW + 60_000, () => NOW);
    await runResearchStep(steps, issues, "tarde", async () => "nunca", NOW + 1_000, () => NOW);
    expect(steps).toEqual({ bancas: "0/0 recusas: x=1", tarde: "sem_tempo" });
    expect(issues).toEqual(["bancas: recusa x"]);
  });
});
