/**
 * Server-side, idempotent settlement of Prediction Arena picks. Runs inside
 * `settlePendingLedgers` with the service-role client. Writes only the
 * fill-once outcome columns (the DB trigger rejects anything else and any
 * second settlement). Postponed fixtures keep waiting; cancelled, rescheduled
 * or re-paired fixtures are void; W/L only from a consistent official score.
 */
import { arenaSettlement } from "./arena/ledger-rules";
import { pendingLedgerPages } from "./pending-ledger-pages";

type Db = any;
const MATCH_COLS = "id,status,format,scheduled_at,team1_id,team2_id,team1_score,team2_score";
const PICK_COLS = "id,match_id,team1_id,team2_id,picked_team_id,scheduled_at,created_at";

export type ArenaSettleResult = { settled: number; voided: number; waiting: number };

async function apply(db: Db, rows: any[], matches: any[], out: ArenaSettleResult) {
  const byId = new Map<string, any>(matches.map((m) => [m.id, m]));
  for (const p of rows) {
    const m = byId.get(p.match_id);
    if (!m) { out.waiting++; continue; }
    const d = arenaSettlement(p, m);
    if (d.action === "wait") { out.waiting++; continue; }
    const patch = d.action === "void"
      ? { outcome: "void", settle_reason: d.reason, settled_at: new Date().toISOString() }
      : { outcome: d.outcome, winner_team_id: d.winnerTeamId, settle_reason: "official_result", settled_at: new Date().toISOString() };
    // `.eq("outcome","pending")` makes concurrent runs harmless: only one wins.
    const { data, error } = await db.from("arena_picks").update(patch).eq("id", p.id).eq("outcome", "pending").select("id");
    if (error) throw new Error("Falha ao liquidar palpite da Arena.");
    if (!data?.length) continue;
    if (d.action === "void") out.voided++; else out.settled++;
  }
}

export async function settleArenaPicks(db: Db, now = new Date().toISOString()): Promise<ArenaSettleResult> {
  const out: ArenaSettleResult = { settled: 0, voided: 0, waiting: 0 };
  // Past kickoff: official result, postponement or changes decide.
  for await (const open of pendingLedgerPages<any>(() => db.from("arena_picks").select(PICK_COLS)
    .eq("outcome", "pending"), "scheduled_at", now, 300)) {
    const { data, error } = await db.from("matches").select(MATCH_COLS).in("id", [...new Set(open.map((o: any) => o.match_id))]);
    if (error) throw new Error("Falha ao conferir resultados das partidas da Arena.");
    await apply(db, open, data ?? [], out);
  }
  // Before kickoff only an official cancellation voids (never a W/L).
  const { data: future, error } = await db.from("arena_picks").select(PICK_COLS)
    .eq("outcome", "pending").gt("scheduled_at", now).order("scheduled_at", { ascending: true }).limit(1000);
  if (error) throw new Error("Falha ao listar palpites futuros da Arena.");
  if (future?.length) {
    const { data: cancelled, error: e2 } = await db.from("matches").select(MATCH_COLS)
      .in("id", [...new Set(future.map((o: any) => o.match_id))]).eq("status", "cancelled");
    if (e2) throw new Error("Falha ao conferir cancelamentos da Arena.");
    const ids = new Set((cancelled ?? []).map((m: any) => m.id));
    await apply(db, future.filter((f: any) => ids.has(f.match_id)), cancelled ?? [], out);
  }
  return out;
}
