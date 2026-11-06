/**
 * Seals sealable UTC days of recorded picks into the public chained ledger
 * (`ledger_digests`, append-only). Runs inside the research job; at most
 * `maxDays` per run, oldest first, so a backlog catches up in a few runs.
 */
import { dayText, nextDay, sealDay, sealableUntil, utcDay, type LedgerRow } from "@/lib/engine/ledger-digest";

const COLS = "id,match_id,team1_id,team2_id,picked_team_id,kind,basis,scheduled_at,recorded_at,inputs";

async function rowsOfDay(db: any, day: string): Promise<LedgerRow[]> {
  const out: LedgerRow[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from("pregame_opinions").select(COLS)
      .gte("recorded_at", day + "T00:00:00Z").lt("recorded_at", nextDay(day) + "T00:00:00Z")
      .order("recorded_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error("leitura dos palpites falhou");
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function sealLedgerDays(db: any, now = Date.now(), maxDays = 5): Promise<string> {
  const { data: last } = await db.from("ledger_digests").select("day,chain").order("day", { ascending: false }).limit(1);
  let prev: string | null = last?.[0]?.chain ?? null;
  let day: string;
  if (last?.[0]?.day) day = nextDay(String(last[0].day));
  else {
    const { data: first } = await db.from("pregame_opinions").select("recorded_at").order("recorded_at", { ascending: true }).limit(1);
    if (!first?.[0]) return "sem_palpites";
    day = utcDay(first[0].recorded_at);
  }
  const until = sealableUntil(now);
  let sealed = 0;
  while (day <= until && sealed < maxDays) {
    const rows = await rowsOfDay(db, day);
    const s = await sealDay(day, rows, prev);
    const { error } = await db.from("ledger_digests").insert({ day, opinions_count: s.count, digest: s.digest, prev_chain: s.prevChain, chain: s.chain });
    if (error) throw new Error("gravação do selo falhou: " + error.message.slice(0, 60));
    prev = s.chain; day = nextDay(day); sealed++;
  }
  return String(sealed);
}

/** Public read: chain + per-day canonical text for independent verification. */
export async function publicLedger(db: any, limit = 90) {
  const { data } = await db.from("ledger_digests").select("day,opinions_count,digest,prev_chain,chain,sealed_at")
    .order("day", { ascending: false }).limit(limit);
  return (data ?? []) as { day: string; opinions_count: number; digest: string; prev_chain: string; chain: string; sealed_at: string }[];
}

export async function publicLedgerDayText(db: any, day: string, now = Date.now()): Promise<string | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > sealableUntil(now)) return null;
  return dayText(await rowsOfDay(db, day));
}
