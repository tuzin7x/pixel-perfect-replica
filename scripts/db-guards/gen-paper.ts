// Generates value_bets_paper inserts with the REAL TS writer rule (paperRow), plus tampered copies.
import { paperRow, type EntryBook } from "../../src/lib/value-ledger.server";

const T1 = "11111111-1111-1111-1111-111111111111", T2 = "22222222-2222-2222-2222-222222222222";
const M = "aaaaaaaa-0000-0000-0000-000000000001";
const now = Date.now();
const obs = new Date(now - 60_000).toISOString();
const book = (a1: number, b1: number, a2: number, b2: number, source: "live_book" | "odds_tick" = "live_book"): EntryBook =>
  ({ s1: { ask: a1, bid: b1 }, s2: { ask: a2, bid: b2 }, observedAt: obs, marketId: "mkt", source, size1: 100, size2: 100 });
type Case = { name: string; op: { id: string; p1: number; picked: string; basis: string }; b: EntryBook; policy?: "first_sight" | "late_window"; ref?: { mid: number; at: string } | null };
let n = 0;
const oid = () => `bbbbbbbb-0000-0000-0000-${String(++n).padStart(12, "0")}`;
const cases: Case[] = [
  { name: "bet_team1", op: { id: oid(), p1: 0.62, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.47, 0.45) },
  { name: "divergence_team2", op: { id: oid(), p1: 0.3, picked: T2, basis: "ml" }, b: book(0.52, 0.50, 0.50, 0.48) },
  { name: "spread", op: { id: oid(), p1: 0.62, picked: T1, basis: "consensus" }, b: book(0.56, 0.49, 0.47, 0.45) },
  { name: "late_line_against", op: { id: oid(), p1: 0.62, picked: T1, basis: "ensemble" }, b: book(0.55, 0.53, 0.47, 0.45), policy: "late_window", ref: { mid: 0.60, at: new Date(now - 3600_000).toISOString() } },
  { name: "late_ok_move", op: { id: oid(), p1: 0.62, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.47, 0.45), policy: "late_window", ref: { mid: 0.535, at: new Date(now - 3600_000).toISOString() } },
  { name: "small_edge", op: { id: oid(), p1: 0.56, picked: T1, basis: "moderate" }, b: book(0.55, 0.53, 0.47, 0.45) },
  { name: "odds_tick_bet", op: { id: oid(), p1: 0.62, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.47, 0.45, "odds_tick") },
  { name: "kelly_below_cap", op: { id: oid(), p1: 0.57, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.47, 0.45) },
  { name: "divergence_boundary_015", op: { id: oid(), p1: 0.65, picked: T1, basis: "model" }, b: book(0.51, 0.49, 0.51, 0.49) },
  { name: "negative_edge", op: { id: oid(), p1: 0.40, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.47, 0.45) },
  // 0141: no market fair (other side not executable) => no other side recorded, accepted.
  { name: "no_fair_other_side_wide", op: { id: oid(), p1: 0.62, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.60, 0.45) },
  { name: "odds_tick_no_fair", op: { id: oid(), p1: 0.62, picked: T1, basis: "model" }, b: book(0.55, 0.53, 0.60, 0.45, "odds_tick") },
  { name: "team2_with_opp", op: { id: oid(), p1: 0.38, picked: T2, basis: "model" }, b: book(0.47, 0.45, 0.55, 0.53) },
];
const q = (v: unknown) => v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : typeof v === "boolean" ? String(v) : `'${String(v)}'`;
const out: string[] = ["SET ROLE service_role; -- the paper writer is the service role"];
out.push(`INSERT INTO matches (id, team1_id, team2_id, scheduled_at, format, status) VALUES ('${M}', '${T1}', '${T2}', now() + interval '60 minutes', 'BO3', 'upcoming');`);
const cols = ["opinion_id", "match_id", "picked_team_id", "basis", "model_p", "market_id", "entry_ask", "entry_bid", "entry_observed_at", "entry_source",
  "entry_ask_size", "market_fair", "flag", "edge", "kelly_stake", "would_bet", "entry_policy", "line_ref_mid", "line_ref_at", "line_move",
  "entry_opp_ask", "entry_opp_bid"] as const; // other side of the book: migration 0130, required with a fair by 0141
const ins = (label: string, r: Record<string, unknown>, expectOk: boolean) =>
  out.push(`SELECT expect_paper(${q(label)}, $sql$INSERT INTO value_bets_paper (${cols.join(",")}) VALUES (${cols.map((c) => q(r[c])).join(",")})$sql$, ${expectOk});`);
for (const c of cases) {
  out.push(`INSERT INTO pregame_opinions (id, match_id, team1_id, team2_id, picked_team_id, basis, inputs, scheduled_at) VALUES ('${c.op.id}', '${M}', '${T1}', '${T2}', '${c.op.picked}', '${c.op.basis}', '{"probability1": ${c.op.p1}, "eloSource": "x"}', now() + interval '60 minutes');`);
  const row = paperRow({ id: c.op.id, match_id: M, team1_id: T1, team2_id: T2, picked_team_id: c.op.picked, basis: c.op.basis, inputs: { probability1: c.op.p1 } },
    c.b, now, { policy: c.policy ?? "first_sight", ref: c.ref ?? null });
  if (!row) { out.push(`-- ${c.name}: TS returned null`); continue; }
  out.push(`-- ${c.name}: flag=${row.flag} would_bet=${row.would_bet} kelly=${row.kelly_stake} edge=${row.edge}`);
  ins(c.name + ":ts", row, true);
}
// Tampered copies of the bet case (fresh opinions so the unique key never interferes).
const base = cases[0]!;
const tamper = (name: string, f: (r: any) => void, b: EntryBook = base.b) => {
  const id = oid();
  out.push(`INSERT INTO pregame_opinions (id, match_id, team1_id, team2_id, picked_team_id, basis, inputs, scheduled_at) VALUES ('${id}', '${M}', '${T1}', '${T2}', '${T1}', 'model', '{"probability1": ${base.op.p1}}', now() + interval '60 minutes');`);
  const r: any = paperRow({ id, match_id: M, team1_id: T1, team2_id: T2, picked_team_id: T1, basis: "model", inputs: { probability1: base.op.p1 } }, b, now);
  f(r); ins(name, r, false);
};
// 0141: a market fair without the other side of the same book (live book or tick).
tamper("tamper:opp_missing_live_book", (r) => { r.entry_opp_ask = null; r.entry_opp_bid = null; });
tamper("tamper:opp_missing_odds_tick", (r) => { r.entry_opp_ask = null; r.entry_opp_bid = null; }, book(0.55, 0.53, 0.47, 0.45, "odds_tick"));
tamper("tamper:opp_half", (r) => { r.entry_opp_bid = null; });
tamper("tamper:opp_other_book", (r) => { r.entry_opp_ask = 0.50; r.entry_opp_bid = 0.48; });
tamper("tamper:edge", (r) => { r.edge = r.edge + 0.01; });
tamper("tamper:model_p", (r) => { r.model_p = 0.7; r.edge = 0.7 / r.entry_ask - 1; });
tamper("tamper:kelly_over", (r) => { r.kelly_stake = 0.015; });
tamper("tamper:would_bet_false", (r) => { r.would_bet = false; r.kelly_stake = 0; });
tamper("tamper:flag_added", (r) => { r.flag = "divergence"; r.would_bet = false; r.kelly_stake = 0; });
tamper("tamper:pick_quote", (r) => { r.entry_source = "pick_quote"; });
tamper("tamper:basis", (r) => { r.basis = "ml"; });
tamper("tamper:line_move", (r) => { r.line_move = 0.01; r.line_ref_mid = 0.5; r.line_ref_at = obs; });
tamper("tamper:spread_wide", (r) => { r.entry_bid = 0.40; });
// Divergence-flagged TS row turned into a bet.
{
  const id = oid();
  out.push(`INSERT INTO pregame_opinions (id, match_id, team1_id, team2_id, picked_team_id, basis, inputs, scheduled_at) VALUES ('${id}', '${M}', '${T1}', '${T2}', '${T2}', 'ml', '{"probability1": 0.3}', now() + interval '60 minutes');`);
  const r: any = paperRow({ id, match_id: M, team1_id: T1, team2_id: T2, picked_team_id: T2, basis: "ml", inputs: { probability1: 0.3 } }, cases[1]!.b, now);
  r.flag = null; r.would_bet = true; r.kelly_stake = 0.02; ins("tamper:divergence_as_bet", r, false);
}
console.log(out.join("\n"));
