/**
 * Seals sealable UTC days of recorded picks into the public chained ledger
 * (`ledger_digests`, append-only). Runs inside the research job; at most
 * `maxDays` per run, oldest first, so a backlog catches up in a few runs.
 */
import { dayText, dayTextV2, nextDay, outcomeDayText, sealDay, sealDayV2, sealOutcomeDay, sealableUntil, utcDay, SETTLED_OUTCOMES,
  LEDGER_V2_START, type LedgerRow, type OutcomeRow, type PublicChainDay } from "@/lib/engine/ledger-digest";

const COLS = "id,match_id,team1_id,team2_id,picked_team_id,kind,basis,scheduled_at,recorded_at,inputs";

async function rowsOfDay(db: any, day: string): Promise<LedgerRow[]> {
  const out: LedgerRow[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from("pregame_opinions").select(COLS)
      .gte("recorded_at", day + "T00:00:00Z").lt("recorded_at", nextDay(day) + "T00:00:00Z")
      .order("recorded_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error("leitura dos palpites falhou: " + [error.code, error.message].filter(Boolean).join(" ").slice(0, 100));
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function settledOfDay(db: any, day: string): Promise<OutcomeRow[]> {
  const out: OutcomeRow[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db.from("pregame_opinions").select("id,outcome,winner_team_id,settled_at")
      .in("outcome", [...SETTLED_OUTCOMES])
      .gte("settled_at", day + "T00:00:00Z").lt("settled_at", nextDay(day) + "T00:00:00Z")
      .order("settled_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error("leitura dos resultados falhou: " + [error.code, error.message].filter(Boolean).join(" ").slice(0, 100));
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** First day of both chains: the UTC day of the first recorded pick (a result can never precede it). */
async function firstLedgerDay(db: any): Promise<string | null> {
  const { data: first } = await db.from("pregame_opinions").select("recorded_at").order("recorded_at", { ascending: true }).limit(1);
  return first?.[0] ? utcDay(first[0].recorded_at) : null;
}

/** Seals sealable UTC days of RESULTS (settled_at in D) into `ledger_outcome_digests`. */
export async function sealOutcomeDays(db: any, now = Date.now(), maxDays = 5): Promise<number> {
  const { data: last, error: lErr } = await db.from("ledger_outcome_digests").select("day,chain").order("day", { ascending: false }).limit(1);
  if (lErr) throw new Error("leitura dos selos de resultado falhou: " + [lErr.code, lErr.message].filter(Boolean).join(" ").slice(0, 100));
  let prev: string | null = last?.[0]?.chain ?? null;
  let day: string | null = last?.[0]?.day ? nextDay(String(last[0].day)) : await firstLedgerDay(db);
  if (!day) return 0;
  const until = sealableUntil(now);
  let sealed = 0;
  while (day <= until && sealed < maxDays) {
    const s = await sealOutcomeDay(day, await settledOfDay(db, day), prev);
    const { error } = await db.from("ledger_outcome_digests").insert({ day, settled_count: s.count, digest: s.digest, prev_chain: s.prevChain, chain: s.chain });
    if (error) throw new Error("gravação do selo de resultado falhou: " + error.message.slice(0, 60));
    prev = s.chain; day = nextDay(day); sealed++;
  }
  return sealed;
}

/** Table not created yet (migration 0112 pending): PostgREST / Postgres codes. */
const missingTable = (e: { code?: string } | null | undefined) => !!e && ["42P01", "PGRST205"].includes(e.code ?? "");

/** Seals sealable UTC days of the pick chain v2 (`ledger_digests_v2`, inputs hash per line),
 * from LEDGER_V2_START. Returns the count, or "v2_pendente" while migration 0112 is not applied. */
export async function sealPickDaysV2(db: any, now = Date.now(), maxDays = 5): Promise<string> {
  const { data: last, error: lErr } = await db.from("ledger_digests_v2").select("day,chain").order("day", { ascending: false }).limit(1);
  if (missingTable(lErr)) return "v2_pendente";
  if (lErr) throw new Error("leitura dos selos v2 falhou: " + [lErr.code, lErr.message].filter(Boolean).join(" ").slice(0, 100));
  let prev: string | null = last?.[0]?.chain ?? null;
  let day: string = last?.[0]?.day ? nextDay(String(last[0].day)) : LEDGER_V2_START;
  const until = sealableUntil(now);
  let sealed = 0;
  while (day <= until && sealed < maxDays) {
    const s = await sealDayV2(day, await rowsOfDay(db, day), prev);
    const { error } = await db.from("ledger_digests_v2").insert({ day, opinions_count: s.count, digest: s.digest, prev_chain: s.prevChain, chain: s.chain });
    if (error) throw new Error("gravação do selo v2 falhou: " + error.message.slice(0, 60));
    prev = s.chain; day = nextDay(day); sealed++;
  }
  return String(sealed);
}

/** Seals every chain: picks v1 (unchanged), results, then picks v2. Returns "picks/results/picksV2". */
export async function sealLedgerDays(db: any, now = Date.now(), maxDays = 5): Promise<string> {
  const picks = await sealPickDays(db, now, maxDays);
  const results = await sealOutcomeDays(db, now, maxDays);
  const picksV2 = await sealPickDaysV2(db, now, maxDays);
  return `${picks}/${results}/${picksV2}`;
}

async function sealPickDays(db: any, now: number, maxDays: number): Promise<string> {
  const { data: last } = await db.from("ledger_digests").select("day,chain").order("day", { ascending: false }).limit(1);
  let prev: string | null = last?.[0]?.chain ?? null;
  let day: string;
  if (last?.[0]?.day) day = nextDay(String(last[0].day));
  else {
    const first = await firstLedgerDay(db);
    if (!first) return "sem_palpites";
    day = first;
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

/** Canonical text of one sealable day. `version` 2 = chain v2 (inputs hash per line), only from LEDGER_V2_START. */
export async function publicLedgerDayText(db: any, day: string, now = Date.now(), version: 1 | 2 = 1): Promise<string | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > sealableUntil(now)) return null;
  if (version === 2) return day < LEDGER_V2_START ? null : dayTextV2(await rowsOfDay(db, day));
  return dayText(await rowsOfDay(db, day));
}

/** Public read of the pick chain v2 ([] while migration 0112 is not applied). */
export async function publicLedgerV2(db: any, limit = 90): Promise<PublicChainDay[]> {
  const { data, error } = await db.from("ledger_digests_v2").select("day,opinions_count,digest,prev_chain,chain,sealed_at")
    .order("day", { ascending: false }).limit(limit);
  if (error && !missingTable(error)) throw new Error("leitura dos selos v2 falhou");
  return (data ?? []).map((d: any) => ({ day: d.day, count: d.opinions_count, digest: d.digest, prev_chain: d.prev_chain, chain: d.chain, sealed_at: d.sealed_at }));
}


/** Public read of the result chain. */
export async function publicOutcomeLedger(db: any, limit = 90): Promise<PublicChainDay[]> {
  const { data } = await db.from("ledger_outcome_digests").select("day,settled_count,digest,prev_chain,chain,sealed_at")
    .order("day", { ascending: false }).limit(limit);
  return (data ?? []).map((d: any) => ({ day: d.day, count: d.settled_count, digest: d.digest, prev_chain: d.prev_chain, chain: d.chain, sealed_at: d.sealed_at }));
}

export async function publicOutcomeDayText(db: any, day: string, now = Date.now()): Promise<string | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > sealableUntil(now)) return null;
  return outcomeDayText(await settledOfDay(db, day));
}

/** All chains (picks v1, results, picks v2), oldest first, for the external anchor (`.github/workflows/ledger-anchor.yml`). */
export async function publicChains(db: any): Promise<{ picks: PublicChainDay[]; outcomes: PublicChainDay[]; picksV2: PublicChainDay[] }> {
  const picks = (await publicLedger(db, 2000)).map((d) => ({ day: d.day, count: d.opinions_count, digest: d.digest, prev_chain: d.prev_chain, chain: d.chain, sealed_at: d.sealed_at }));
  const outcomes = await publicOutcomeLedger(db, 2000);
  const picksV2 = await publicLedgerV2(db, 2000);
  return { picks: picks.reverse(), outcomes: outcomes.reverse(), picksV2: picksV2.reverse() };
}
