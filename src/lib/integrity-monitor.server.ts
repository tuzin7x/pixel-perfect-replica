/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows of embedded selects */
/**
 * Server reader of the match-integrity monitor (policy p14). Read-only: it loads the public Polymarket fills the
 * wallet collector already stored (`wallet_trades`, linked to 7x fixtures by `match_market_links`) and runs the
 * pure engine (`engine/match-integrity.ts`). Nothing is written and no job is created here.
 */
import {
  analyzeIntegrity,
  unmatchedOnchainTrades,
  buildIntegrityTimeline,
  paperEntry,
  INTEGRITY_MODEL_VERSION,
  PAPER_RULE,
  type IntegrityInput,
  type IntegrityMarket,
  type IntegrityTrade,
  type MarketKind,
  type Side,
  type WalletHistory,
  type IntegrityUpdate,
  type PaperEntry,
} from "./engine/match-integrity";

type Db = any;

export interface IntegrityMatchRow {
  matchId: string;
  teamA: string;
  teamB: string;
  kickoffMs: number;
  status: string;
  tier: string | null;
  tournament: string | null;
  markets: number;
  team1Id?: string | null;
  team2Id?: string | null;
  /** Last change of the DB row (for a finished fixture: about when the official source closed it). */
  updatedMs?: number | null;
  /** Display only: when the 7x first saw the series ended (Polymarket, or a stuck fixture). */
  endedAtMs?: number | null;
  endedBy?: "polymarket" | "travado";
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(esports?|gaming|team|club)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/** How close an outcome name is to a team name (1 = same after normalization). */
export function nameScore(outcome: string, team: string): number {
  const a = norm(outcome),
    b = norm(team);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a))
    return (Math.min(a.length, b.length) / Math.max(a.length, b.length)) * 0.9 + 0.05;
  return 0;
}

/** Outcome index -> team side, by the outcome names seen in the fills. Ambiguity never links (R35 spirit). */
export function resolveOutcomeSides(
  outcomes: { index: number; name: string }[],
  teamA: string,
  teamB: string,
): [Side | null, Side | null] {
  const res: [Side | null, Side | null] = [null, null];
  for (const o of outcomes) {
    if (o.index !== 0 && o.index !== 1) continue;
    const sa = nameScore(o.name, teamA),
      sb = nameScore(o.name, teamB);
    if (Math.max(sa, sb) >= 0.5 && sa !== sb) res[o.index] = sa > sb ? "A" : "B";
  }
  if (res[0] && res[1] && res[0] === res[1]) return [null, null];
  if (res[0] && !res[1]) res[1] = res[0] === "A" ? "B" : "A";
  if (res[1] && !res[0]) res[0] = res[1] === "A" ? "B" : "A";
  return res;
}

export function marketKindOf(name: string): { kind: MarketKind; mapNumber: number | null } {
  const map = /Map\s*([1-5])\s*Winner/i.exec(name);
  if (map) return { kind: "map", mapNumber: Number(map[1]) };
  if (/handicap/i.test(name)) return { kind: "handicap", mapNumber: null };
  if (/total|o\/u|odd\/even/i.test(name)) return { kind: "totals", mapNumber: null };
  if (/\(BO\d\)|vs/i.test(name)) return { kind: "series", mapNumber: null };
  return { kind: "other", mapNumber: null };
}

function shortLabel(name: string, kind: MarketKind, mapNumber: number | null): string {
  if (kind === "series") return "Série (ML)";
  if (kind === "map") return `Mapa ${mapNumber}`;
  const h = /Handicap:\s*(.+)$/i.exec(name);
  if (kind === "handicap") return "Handicap " + (h ? h[1] : "");
  return name.replace(/^Counter-Strike:\s*/i, "").slice(0, 60);
}

/** Join dates already read from the public Polymarket profile (`wallet-intel-v1:*` rows), keyed by address. */
export async function joinedFromCache(db: Db, addresses: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const list = [...new Set(addresses.map((a) => a.toLowerCase()).filter((a) => /^0x[0-9a-f]{40}$/.test(a)))];
  for (let i = 0; i < list.length; i += 200) {
    const { data } = await db.from("shared_cache").select("key,payload").in("key", list.slice(i, i + 200).map((a) => `wallet-intel-v1:${a}`));
    for (const r of data ?? []) {
      const j = Number(r.payload?.joinedAt);
      if (Number.isFinite(j) && j > 0) out[String(r.key).slice("wallet-intel-v1:".length)] = j;
    }
  }
  for (const a of addresses) { const j = out[a.toLowerCase()]; if (j) out[a] = j; }
  return out;
}

export async function listIntegrityMatches(db: Db, now = Date.now()): Promise<IntegrityMatchRow[]> {
  const { fetchAllRows } = await import("./db-pages.server");
  const { data: links, error } = await fetchAllRows<any>((from, to) => db
    .from("match_market_links")
    .select("match_id,condition_id")
    .order("id", { ascending: true })
    .range(from, to));
  if (error) throw new Error("match_market_links: " + error.message);
  const byMatch = new Map<string, number>();
  for (const l of links ?? []) byMatch.set(l.match_id, (byMatch.get(l.match_id) ?? 0) + 1);
  const ids = [...byMatch.keys()];
  if (!ids.length) return [];
  const { data: ms, error: me } = await db
    .from("matches")
    .select(
      "id,scheduled_at,status,updated_at,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name,tier)",
    )
    .in("id", ids.slice(0, 300))
    .gte("scheduled_at", new Date(now - 14 * 86_400_000).toISOString())
    .lte("scheduled_at", new Date(now + 3 * 86_400_000).toISOString())
    .order("scheduled_at", { ascending: false })
    .limit(200);
  if (me) throw new Error("matches: " + me.message);
  return (ms ?? []).map((m: any) => ({
    matchId: m.id,
    teamA: m.team1?.name ?? "Time 1",
    teamB: m.team2?.name ?? "Time 2",
    kickoffMs: Date.parse(m.scheduled_at),
    status: m.status,
    tier: m.tournament?.tier ?? null,
    tournament: m.tournament?.name ?? null,
    markets: byMatch.get(m.id) ?? 0,
    team1Id: m.team1_id ?? null,
    team2Id: m.team2_id ?? null,
    updatedMs: m.updated_at ? Date.parse(m.updated_at) : null,
  }));
}

export interface LoadedIntegrity {
  input: IntegrityInput;
  match: IntegrityMatchRow & { winner: Side | null };
  gaps: string[];
}

export async function loadIntegrityInput(
  db: Db,
  matchId: string,
  now = Date.now(),
  /** Only these wallets' trades (fast alert path, owner 2026-11-24): each wallet's tags depend on its own fills only. */
  onlyWallets?: string[],
): Promise<LoadedIntegrity | null> {
  const { data: m, error } = await db
    .from("matches")
    .select(
      "id,scheduled_at,status,team1_id,team2_id,winner_team_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name,tier)",
    )
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw new Error("matches: " + error.message);
  if (!m) return null;
  const teamA = m.team1?.name ?? "Time 1",
    teamB = m.team2?.name ?? "Time 2";
  const { data: links, error: le } = await db
    .from("match_market_links")
    .select("condition_id,market_name")
    .eq("match_id", matchId)
    .limit(50);
  if (le) throw new Error("match_market_links: " + le.message);
  const conds = [...new Set((links ?? []).map((l: any) => l.condition_id as string))];
  const gaps: string[] = [];
  const trades: IntegrityTrade[] = [];
  const outcomes = new Map<string, Map<number, string>>();
  const walletIds = new Map<string, string>();
  const PAGE = 1000,
    MAX = 500_000; // owner 2026-11-24: no practical cap (safety ceiling only)
  let walletIdFilter: string[] | null = null;
  if (onlyWallets) {
    const { data: wa } = onlyWallets.length ? await db.from("wallet_addresses").select("id").in("address", onlyWallets.map((w) => w.toLowerCase())) : { data: [] };
    walletIdFilter = (wa ?? []).map((r: any) => r.id as string);
  }
  if (conds.length && (!walletIdFilter || walletIdFilter.length)) {
    for (let from = 0; from < MAX; from += PAGE) {
      let wq = db
        .from("wallet_trades")
        .select(
          "id,wallet_id,condition_id,side,outcome,outcome_index,size,price,timestamp,received_at,transaction_hash,wallet:wallet_addresses(address,first_observed_at)",
        )
        .in("condition_id", conds)
        .lte("received_at", new Date(now).toISOString());
      if (walletIdFilter) wq = wq.in("wallet_id", walletIdFilter);
      const { data, error: te } = await wq
        .order("timestamp", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (te) throw new Error("wallet_trades: " + te.message);
      for (const r of data ?? []) {
        const address = r.wallet?.address ?? r.wallet_id;
        walletIds.set(address, r.wallet_id);
        const o = outcomes.get(r.condition_id) ?? new Map<number, string>();
        if (r.outcome != null && r.outcome_index != null) o.set(r.outcome_index, r.outcome);
        outcomes.set(r.condition_id, o);
        trades.push({
          id: r.id,
          wallet: address,
          conditionId: r.condition_id,
          side: r.side === "SELL" ? "SELL" : "BUY",
          outcomeIndex: Number(r.outcome_index ?? 0),
          size: Number(r.size),
          price: Number(r.price),
          ts: Date.parse(r.timestamp),
          receivedAt: Date.parse(r.received_at ?? r.timestamp),
          txHash: r.transaction_hash ?? null,
        });
      }
      if ((data ?? []).length < PAGE) break;
      if (from + PAGE >= MAX) gaps.push(`Leitura limitada às primeiras ${MAX} operações.`);
    }
  }
  // Preserve distinct logs even when several fills came from the same transaction.
  if (conds.length) {
    // Every on-chain fill of the match (a single request stopped at 1 000 rows; 21 matches had more).
    const { fetchAllRows } = await import("./db-pages.server");
    const { data: live, error: lfe } = await fetchAllRows<any>((from, to) => {
      let lq = db
      .from("live_fills")
      .select("tx_hash,log_index,wallet,condition_id,side,outcome_index,outcome,size,price,block_time,received_at")
      .in("condition_id", (conds as string[]).map((c) => c.toLowerCase()))
      .lte("received_at", new Date(now).toISOString());
      if (onlyWallets) lq = lq.in("wallet", onlyWallets.map((w) => w.toLowerCase()));
      return lq
      .order("block_time", { ascending: true })
      .order("log_index", { ascending: true })
      .range(from, to);
    });
    if (!lfe) {
      const onchain:IntegrityTrade[]=[];
      for (const r of live ?? []) {
        const cond = (conds as string[]).find((c) => c.toLowerCase() === r.condition_id) ?? r.condition_id;
        const o = outcomes.get(cond) ?? new Map<number, string>();
        if (r.outcome != null) o.set(r.outcome_index, r.outcome);
        outcomes.set(cond, o);
        const ts = Date.parse(r.block_time ?? r.received_at);
        onchain.push({
          id: `live:${r.tx_hash}:${r.log_index}`, wallet: r.wallet, conditionId: cond, side: r.side === "SELL" ? "SELL" : "BUY",
          outcomeIndex: Number(r.outcome_index ?? 0), size: Number(r.size), price: Number(r.price), ts,
          receivedAt: Date.parse(r.received_at), txHash: r.tx_hash,
        });
      }
      trades.push(...unmatchedOnchainTrades(trades,onchain));
      trades.sort((a, b) => a.ts - b.ts);
    }
  }
  const markets: IntegrityMarket[] = (links ?? []).map((l: any) => {
    const { kind, mapNumber } = marketKindOf(l.market_name ?? "");
    const os = [...(outcomes.get(l.condition_id) ?? new Map()).entries()].map(([index, name]) => ({
      index,
      name,
    }));
    const outcomeSide =
      kind === "totals" || kind === "other"
        ? ([null, null] as [null, null])
        : resolveOutcomeSides(os, teamA, teamB);
    if (kind !== "totals" && kind !== "other" && os.length && !outcomeSide[0])
      gaps.push(
        `Sem vínculo seguro de lado para "${l.market_name}" (nomes: ${os.map((o) => o.name).join(" / ")}).`,
      );
    return {
      conditionId: l.condition_id,
      kind,
      mapNumber,
      label: shortLabel(l.market_name ?? "", kind, mapNumber),
      outcomeSide,
      outcomeNames: [os.find((o) => o.index === 0)?.name ?? null, os.find((o) => o.index === 1)?.name ?? null] as [string | null, string | null],
    };
  });
  // Wallet history outside this match: first observation and earlier activity in other markets.
  const walletHistory: Record<string, WalletHistory> = {};
  const kickoffMs = Date.parse(m.scheduled_at);
  const ids = [...walletIds.values()].slice(0, 300);
  if (ids.length && conds.length) {
    const { data: prior, error: pe } = await db
      .from("wallet_trades")
      .select("wallet_id,condition_id")
      .in("wallet_id", ids)
      .not("condition_id", "in", "(" + conds.map((c) => `"${c}"`).join(",") + ")")
      .lt("timestamp", new Date(kickoffMs - 6 * 3_600_000).toISOString())
      .limit(5000);
    if (pe) gaps.push("Histórico das wallets indisponível: " + pe.message);
    else {
      const seen = new Map<string, Set<string>>();
      for (const r of prior ?? []) {
        const s = seen.get(r.wallet_id) ?? new Set<string>();
        s.add(r.condition_id);
        seen.set(r.wallet_id, s);
      }
      const firstObs = new Map<string, number>();
      for (const t of trades)
        firstObs.set(t.wallet, Math.min(firstObs.get(t.wallet) ?? Infinity, t.ts));
      for (const [address, id] of walletIds)
        walletHistory[address] = {
          firstSeenMs: firstObs.get(address) ?? kickoffMs,
          priorMatches: seen.get(id)?.size ?? 0,
        };
    }
  }
  if (!conds.length) gaps.push("Nenhum mercado da Polymarket vinculado a este jogo ainda.");
  // Real Polymarket account age (owner 2026-11-24) of the wallets whose public profile was already read (shared cache).
  // Elite reference (owner 2026-11-25): the shared hand-picked list and, from the cached ranking only, who bets like it.
  const [walletJoined, eliteRef] = await Promise.all([
    joinedFromCache(db, [...new Set(trades.map((t) => t.wallet))]).catch(() => ({} as Record<string, number>)),
    (async () => {
      const [{ readEliteSet }, { peekEliteLike }] = await Promise.all([import("./elite-wallets.server"), import("./elite-candidates.server")]);
      const [set, like] = await Promise.all([readEliteSet(db), peekEliteLike(db).catch(() => ({} as Record<string, number>))]);
      return { set, like };
    })().catch(() => ({ set: new Set<string>(), like: {} as Record<string, number> })),
  ]);
  const winner: Side | null = m.winner_team_id
    ? m.winner_team_id === m.team1_id
      ? "A"
      : m.winner_team_id === m.team2_id
        ? "B"
        : null
    : null;
  return {
    input: { matchId, teamA, teamB, kickoffMs, markets, trades, walletHistory, walletJoined, tier: m.tournament?.tier ?? null, elite: [...eliteRef.set], eliteLike: eliteRef.like },
    match: {
      matchId,
      teamA,
      teamB,
      kickoffMs,
      status: m.status,
      tier: m.tournament?.tier ?? null,
      tournament: m.tournament?.name ?? null,
      markets: markets.length,
      team1Id:m.team1_id??null,team2Id:m.team2_id??null,
      winner,
    },
    gaps,
  };
}

/** Polymarket's own volume for the linked conditions (one public Gamma read), to state coverage. Failure = unknown. */
export async function fetchSourceVolume(conditionIds: string[]): Promise<number | null> {
  if (!conditionIds.length) return null;
  try {
    const url =
      "https://gamma-api.polymarket.com/markets?limit=50&" +
      conditionIds
        .slice(0, 20)
        .map((c) => "condition_ids=" + encodeURIComponent(c))
        .join("&");
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: { accept: "application/json", "accept-encoding": "gzip" },
    }).finally(() => clearTimeout(t));
    if (!res.ok) return null;
    const rows = (await res.json()) as { volume?: string | number; volumeNum?: number }[];
    if (!Array.isArray(rows) || !rows.length) return null;
    return rows.reduce((s, r) => s + Number(r.volumeNum ?? r.volume ?? 0), 0) || null;
  } catch {
    return null;
  }
}

export interface ReportStep {
  seq: number; asOf: number; stage: IntegrityUpdate["stage"]; score: number; verdict: IntegrityUpdate["analysis"]["verdict"];
  newUsd: number | null; sections: IntegrityUpdate["sections"]; recorded: boolean;
}

/** Recorded snapshots first (what was known at that moment, migration 0185); a retrospective replay only
 * where nothing was recorded yet, and labelled as such. */
export async function readIntegrityReport(db: Db, matchId: string, now = Date.now()) {
  const loaded = await loadIntegrityInput(db, matchId, now);
  if (!loaded) return null;
  loaded.input.sourceVolumeUsd = await fetchSourceVolume(loaded.input.markets.map(m => m.conditionId));
  const timeline = buildIntegrityTimeline(loaded.input, now);
  const current = timeline[timeline.length - 1]!.analysis;
  const { data: snaps } = await db.from("integrity_snapshots").select("as_of,stage,score,verdict,total_usd,sections")
    .eq("match_id", matchId).eq("model_version", INTEGRITY_MODEL_VERSION).order("as_of", { ascending: true }).limit(500);
  const recorded: ReportStep[] = (snaps ?? []).map((r: any, i: number, all: any[]) => ({
    seq: i + 1, asOf: Date.parse(r.as_of), stage: r.stage, score: r.score, verdict: r.verdict,
    newUsd: i ? Math.max(0, Number(r.total_usd) - Number(all[i - 1].total_usd)) : null, sections: r.sections, recorded: true,
  }));
  const firstRecorded = recorded[0]?.asOf ?? Infinity;
  const replay: ReportStep[] = timeline.filter((u) => u.asOf < firstRecorded).map((u) => ({
    seq: 0, asOf: u.asOf, stage: u.stage, score: u.analysis.score, verdict: u.analysis.verdict, newUsd: u.newUsd, sections: u.sections, recorded: false,
  }));
  const steps = [...replay, ...recorded].map((s, i) => ({ ...s, seq: i + 1 }));
  const { data: entryRows } = await db.from("integrity_paper_entries").select("*").eq("match_id", matchId).eq("version", PAPER_RULE.version).limit(1);
  const stored = entryRows?.[0];
  const entry = stored ? storedEntry(stored, loaded.input.kickoffMs) : paperEntry(loaded.input, timeline, loaded.match.winner, now);
  return { version: INTEGRITY_MODEL_VERSION, match: loaded.match, gaps: loaded.gaps, steps, current, entry, entryRecorded: !!stored };
}

/** A stored entry in the shape of the engine's PaperEntry. */
export function storedEntry(r: any, kickoffMs: number): PaperEntry {
  const price = Number(r.price);
  const cost = price + PAPER_RULE.feeRate * price * (1 - price);
  const close = r.close_price == null ? null : Number(r.close_price);
  return {
    version: r.version, matchId: r.match_id, conditionId: r.condition_id, marketLabel: r.market_label, side: r.side, team: r.team,
    enteredAt: Date.parse(r.entered_at), stage: r.stage, score: r.score, price, stakeUsd: Number(r.stake_usd),
    closePrice: close, clv: close == null || Date.parse(r.entered_at) >= kickoffMs ? null : close / cost - 1,
    result: r.result === "void" ? "pending" : r.result, profitUsd: r.profit_usd == null ? null : Number(r.profit_usd),
  };
}

/** Board: the current reading of each linked match, with the recorded simulated entry when there is one. */
/** Runs `fn` over items with at most `n` in flight (the board used to read 40 fixtures one after another: ~11 s). */
export async function mapLimit<T, R>(items: readonly T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i]!); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/**
 * Same board for every admin (viewer-independent): shared cache, 20 s fresh, served stale up to 10 min while it
 * recomputes in the background, so a page never waits for the full computation (owner 2026-11-23: "rápido").
 */
export async function readIntegrityBoardCached(db: Db) {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached("integrity-board-v9", { ttlMs: 20_000, staleMs: 10 * 60_000 }, () => readIntegrityBoard(db));
}

export async function readIntegrityBoard(db: Db, now = Date.now()) {
  // Live first, then upcoming soonest first, then the most recent finished: the 40-row cap never hides a live game.
  const rank = (r: IntegrityMatchRow) => (r.status === "live" ? 0 : r.status === "finished" ? 2 : 1);
  // A series Polymarket already ended, or a fixture stuck "live" 12 h after kickoff, is shown as ended (display only,
  // R52; owner 2026-11-24): it leaves the live lists of every Fixers screen at once. The DB row is never touched.
  const { readPolymarketEnded, endedFirstSeen } = await import("./polymarket-ended.server");
  const [pm, seen] = await Promise.all([
    readPolymarketEnded(db).catch(() => ({ ended: {} as Record<string, { stale?: true; at?: number }> })),
    endedFirstSeen(db),
  ]);
  const listed: IntegrityMatchRow[] = (await listIntegrityMatches(db, now)).map((r) => {
    const e = r.status === "live" ? pm.ended[r.matchId] : undefined;
    if (e) return { ...r, status: "finished", endedBy: e.stale ? "travado" : "polymarket", endedAtMs: e.at ?? now };
    return r.status === "finished" ? { ...r, endedAtMs: seen[r.matchId] ?? r.updatedMs ?? null } : r;
  });
  const rows = listed.sort((a, b) =>
    rank(a) - rank(b) || (rank(a) === 2 ? b.kickoffMs - a.kickoffMs : a.kickoffMs - b.kickoffMs));
  // Live and upcoming in full; only the 12 most recent finished fixtures.
  const open = rows.filter((r) => r.status !== "finished");
  const picked = [...open, ...rows.filter((r) => r.status === "finished").slice(0, 12)].slice(0, 40);
  const ids = picked.map((r) => r.matchId);
  const { data: entries } = ids.length
    ? await db.from("integrity_paper_entries").select("*").in("match_id", ids).eq("version", PAPER_RULE.version)
    : { data: [] };
  const byMatch = new Map<string, any>((entries ?? []).map((e: any) => [e.match_id, e]));
  const { matchBettors, isSuspicious } = await import("./engine/match-bettors");
  const { radarStats } = await import("./engine/radar-stats");
  const { fixScore } = await import("./engine/fix-score");
  const sets = await readSuspiciousSets(db);
  const loadedAll = await mapLimit(picked, 8, (r) => loadIntegrityInput(db, r.matchId, now).catch(() => null));
  const ctx = await buildFixContexts(db, picked, loadedAll, now);
  const out = [];
  for (let k = 0; k < picked.length; k++) {
    const r = picked[k]!;
    const loaded = loadedAll[k];
    if (!loaded) continue;
    const a = analyzeIntegrity(loaded.input, now);
    const suspicious = matchBettors(loaded.input, now, sets.marked, sets.repeat).bettors.filter((b) => isSuspicious(b, sets.followed)).length;
    const stored = byMatch.get(r.matchId);
    out.push({
      ...r, winner: loaded.match.winner, score: a.score, verdict: a.verdict, stage: a.stage, focus: a.focus, totalUsd: a.totalUsd, directional: a.directional,
      wallets: new Set(loaded.input.trades.map((t) => t.wallet)).size, suspicious,
      topSignals: a.signals.filter(s => s.contribution > 0).slice(0, 3).map(s => s.label),
      radar: radarStats(loaded.input, now),
      fix: fixScore(loaded.input, now, ctx.get(r.matchId) ?? { tier: r.tier }),
      entry: stored ? storedEntry(stored, loaded.input.kickoffMs) : null, entryRecorded: !!stored,
    });
  }
  // Most intense first (spec: "mais intensas primeiro"); ties keep the most money on top.
  out.sort((a, b) => b.score - a.score || b.totalUsd - a.totalUsd);
  return { version: INTEGRITY_MODEL_VERSION, rows: out };
}

/** Money-flow narrative of one match ("onde entrou o dinheiro"), from the same stored fills as the index. */
export async function readMoneyFlow(db: Db, matchId: string, now = Date.now()) {
  const { summarizeMoneyFlow } = await import("./engine/money-flow");
  const loaded = await loadIntegrityInput(db, matchId, now);
  if (!loaded) return null;
  return { match: loaded.match, gaps: loaded.gaps, flow: summarizeMoneyFlow(loaded.input, now) };
}

/** Performance & Validation (seção 13): monitor vs official results, and the simulated entries' scoreboard. */
export async function readMonitorValidation(db: Db) {
  const { validateMonitor } = await import("./engine/monitor-validation");
  const { data: snaps, error } = await db.from("integrity_snapshots").select("match_id,as_of,score,verdict,focus")
    .eq("model_version", INTEGRITY_MODEL_VERSION).limit(20000);
  if (error) throw new Error("Verificações indisponíveis.");
  const ids = [...new Set((snaps ?? []).map((s: any) => s.match_id as string))];
  const results: { id: string; winnerSide: "A" | "B" | null }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("matches").select("id,status,winner_team_id,team1_id,team2_id").in("id", ids.slice(i, i + 200)).eq("status", "finished");
    for (const m of data ?? []) results.push({ id: m.id, winnerSide: m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null });
  }
  const { data: entries } = await db.from("integrity_paper_entries").select("result,profit_usd").eq("version", PAPER_RULE.version);
  const e = entries ?? [];
  const settled = e.filter((x: any) => x.result === "won" || x.result === "lost");
  return {
    version: INTEGRITY_MODEL_VERSION,
    checkedMatches: ids.length,
    finished: results.length,
    bands: validateMonitor(snaps ?? [], results),
    paper: {
      version: PAPER_RULE.version, total: e.length, won: settled.filter((x: any) => x.result === "won").length, lost: settled.filter((x: any) => x.result === "lost").length,
      pending: e.length - settled.length, profitUsd: settled.reduce((s: number, x: any) => s + (Number(x.profit_usd) || 0), 0), target: 150,
    },
  };
}

/** Admin-marked suspicious wallets and followed wallets, lowercased. */
export async function readSuspiciousSets(db: Db) {
  const [s, f, repeat] = await Promise.all([
    db.from("suspicious_wallets").select("address,note"),
    db.from("wallet_addresses").select("address").eq("is_watched", true).limit(500),
    readRepeatOffenders(db).catch(() => new Set<string>()),
  ]);
  return {
    repeat,
    marked: new Set<string>((s.data ?? []).map((r: any) => String(r.address).toLowerCase())),
    notes: new Map<string, string>((s.data ?? []).map((r: any) => [String(r.address).toLowerCase(), r.note ?? ""])),
    followed: new Set<string>((f.data ?? []).map((r: any) => String(r.address).toLowerCase())),
  };
}

/** Repeat offenders (owner 2026-11-24): genuinely suspicious in 2+ matches or in 1 "Suspeita alta" match, 60 days. Shared 60 s. */
export async function readRepeatOffenders(db: Db, now = Date.now()): Promise<Set<string>> {
  const { sharedCached } = await import("./shared-cache.server");
  const list = await sharedCached("repeat-offenders-v2", { ttlMs: 60_000, staleMs: 10 * 60_000 }, async () => {
    const since = new Date(now - 60 * 86_400_000).toISOString();
    const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
    const [{ data: ev, error }, { data: hi }] = await Promise.all([
      import("./db-pages.server").then(({ fetchAllRows }) => fetchAllRows<any>((from, to) => db.from("wallet_match_events").select("wallet,match_id,reasons,side").gte("event_at", since).order("event_at", { ascending: true }).order("id", { ascending: true }).range(from, to))),
      // Only the current index version counts (the v3 rows over-fired, owner 2026-11-24), on the side it pointed to.
      db.from("fix_snapshots").select("match_id,side,as_of").eq("level", "alta").eq("model_version", FIX_MODEL_VERSION).gte("as_of", since).order("as_of", { ascending: true }).limit(5000),
    ]);
    if (error) throw new Error("wallet_match_events: " + error.message);
    const { repeatOffenders } = await import("./engine/match-bettors");
    const high = new Map<string, string | null>();
    for (const r of hi ?? []) high.set(r.match_id, r.side ?? null);
    return [...repeatOffenders(ev ?? [], high)];
  });
  return new Set(list);
}

/** Every match where a wallet was flagged as suspicious, with the reasons, money, side and how the match ended. */
export async function readWalletSuspicionHistory(db: Db, address: string) {
  const w = address.toLowerCase();
  const { genuineSuspicion } = await import("./engine/match-bettors");
  const { data: ev, error } = await db.from("wallet_match_events").select("match_id,kind,team,side,market,usd,reasons,event_at").eq("wallet", w).order("event_at", { ascending: false }).limit(1000);
  if (error) throw new Error("Histórico indisponível.");
  const by = new Map<string, any>();
  for (const e of ev ?? []) {
    const m = by.get(e.match_id) ?? { matchId: e.match_id, first: e.event_at, last: e.event_at, usd: 0, events: 0, reasons: new Set<string>(), kinds: new Set<string>(), teams: new Set<string>(), markets: new Set<string>(), genuine: false };
    m.events++; m.usd += Number(e.usd) || 0; m.first = e.event_at < m.first ? e.event_at : m.first; m.last = e.event_at > m.last ? e.event_at : m.last;
    for (const r of e.reasons ?? []) m.reasons.add(r);
    m.kinds.add(e.kind); if (e.team) m.teams.add(e.team); if (e.market) m.markets.add(e.market);
    if (genuineSuspicion(e.reasons ?? [])) m.genuine = true;
    by.set(e.match_id, m);
  }
  const ids = [...by.keys()];
  const info = new Map<string, any>();
  const peak = new Map<string, { score: number; level: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const [{ data: ms }, { data: fx }] = await Promise.all([
      db.from("matches").select("id,status,scheduled_at,winner_team_id,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name)").in("id", chunk),
      db.from("fix_snapshots").select("match_id,score,level").in("match_id", chunk).eq("model_version", (await import("./engine/fix-score")).FIX_MODEL_VERSION).limit(5000),
    ]);
    for (const m of ms ?? []) info.set(m.id, m);
    for (const f of fx ?? []) { const p = peak.get(f.match_id); if (!p || f.score > p.score) peak.set(f.match_id, { score: f.score, level: f.level }); }
  }
  const matches = [...by.values()].map((m) => {
    const x = info.get(m.matchId);
    const winner = x?.winner_team_id ? (x.winner_team_id === x.team1_id ? x.team1?.name : x.winner_team_id === x.team2_id ? x.team2?.name : null) : null;
    return {
      matchId: m.matchId, match: x ? `${x.team1?.name ?? "?"} x ${x.team2?.name ?? "?"}` : "Partida", tournament: x?.tournament?.name ?? null,
      status: x?.status ?? null, kickoff: x?.scheduled_at ?? null, winner, first: m.first, last: m.last, usd: m.usd, events: m.events,
      reasons: [...m.reasons].filter((r) => r !== "reincidente" && r !== "seguida"), kinds: [...m.kinds], teams: [...m.teams], markets: [...m.markets],
      genuine: m.genuine, fix: peak.get(m.matchId) ?? null,
      backedWinner: winner ? [...m.teams].includes(winner) : null,
    };
  }).sort((a, b) => Date.parse(b.last) - Date.parse(a.last));
  const repeat = await readRepeatOffenders(db);
  return { address: w, repeatOffender: repeat.has(w), matches, genuineMatches: matches.filter((m) => m.genuine).length };
}

/** "Quem está apostando" in one match: every observed wallet, its side and money, tags and entry/exit timeline. */
export async function readMatchBettors(db: Db, matchId: string, now = Date.now()) {
  const { matchBettors, isSuspicious } = await import("./engine/match-bettors");
  const loaded = await loadIntegrityInput(db, matchId, now);
  if (!loaded) return null;
  const sets = await readSuspiciousSets(db);
  let r = matchBettors(loaded.input, now, sets.marked, sets.repeat);
  // Account age of every bettor of US$ 50+ (up to 40, public profile, 6 h shared cache).
  const missing = r.bettors.filter((b) => b.usd >= 50 && b.joinedAt === null).slice(0, 40).map((b) => b.wallet);
  if (missing.length) {
    // First view never waits for up to 40 profile reads at Polymarket (several seconds, owner 2026-11-25): they run in
    // the background (shared 6 h cache) and the next read, a few seconds later, already shows every account age.
    const { walletIntelMany } = await import("./fix-context.server");
    const work = walletIntelMany(missing).catch(() => new Map());
    const { responseWaitUntil } = await import("./shared-cache.server").catch(() => ({ responseWaitUntil: null as any }));
    const wu = typeof responseWaitUntil === "function" ? await responseWaitUntil().catch(() => null) : null;
    if (wu) wu(work); else void work;
  }
  const addrs = r.bettors.map((b) => b.wallet);
  const ws: any[] = [];
  for (let i = 0; i < addrs.length; i += 300) {
    const { data } = await db.from("wallet_addresses").select("address,alias").in("address", addrs.slice(i, i + 300));
    ws.push(...(data ?? []));
  }
  const alias = new Map<string, string | null>((ws ?? []).map((w: any) => [w.address, w.alias ?? null]));
  const bettors = r.bettors.map((b) => ({ ...b, alias: alias.get(b.wallet) ?? null, suspicious: isSuspicious(b, sets.followed), note: sets.notes.get(b.wallet.toLowerCase()) ?? null, followed: sets.followed.has(b.wallet.toLowerCase()) }));
  const susp = new Set(bettors.filter((b) => b.suspicious).map((b) => b.wallet));
  return {
    match: loaded.match, leader: r.leader, total: r.bettors.length, bettors,
    events: r.events.slice(0, 60).map((e) => ({ ...e, suspicious: susp.has(e.wallet), alias: alias.get(e.wallet) ?? null })),
  };
}

export async function setSuspiciousWallet(db: Db, userId: string, address: string, on: boolean, note = "") {
  const a = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) throw new Error("Endereço inválido.");
  const { error } = on
    ? await db.from("suspicious_wallets").upsert({ address: a, note: note.slice(0, 300), marked_by: userId }, { onConflict: "address" })
    : await db.from("suspicious_wallets").delete().eq("address", a);
  if (error) throw new Error("Não foi possível salvar a marcação.");
  return { ok: true, address: a, marked: on };
}

/**
 * Runs after each collection (every 5 min): for live matches and those starting in the next 6 h, records when a
 * suspicious wallet enters, adds, leaves or switches side. Each event once (event_key). Feeds the alert center
 * and Telegram.
 */
export async function detectWalletMatchEvents(db: Db, now = Date.now(), deadline = now + 20_000, onlyMatches?: string[], walletsByMatch?: Map<string, string[]>) {
  const { matchBettors, isSuspicious } = await import("./engine/match-bettors");
  // Every minute (owner 2026-11-23: "tempo real"): only fixtures whose markets received new fills in the last 3 min.
  let freshMatches: Set<string>;
  if (onlyMatches?.length) freshMatches = new Set(onlyMatches);
  else {
    const since = new Date(now - 3 * 60_000).toISOString();
    const [{ data: fresh }, { data: freshLive }] = await Promise.all([
      db.from("wallet_trades").select("condition_id").gte("received_at", since).limit(5000),
      db.from("live_fills").select("match_id").gte("received_at", since).limit(5000),
    ]);
    const freshConds = new Set((fresh ?? []).map((t: any) => String(t.condition_id).toLowerCase()));
    freshMatches = new Set((freshLive ?? []).map((r: any) => r.match_id as string).filter(Boolean));
    if (freshConds.size) {
      const { data: links } = await (await import("@/lib/db-pages.server")).fetchAllRows<any>((from, to) => db.from("match_market_links").select("match_id,condition_id").order("id", { ascending: true }).range(from, to));
      for (const l of links ?? []) if (freshConds.has(String(l.condition_id).toLowerCase())) freshMatches.add(l.match_id as string);
    }
    if (!freshMatches.size) return { matches: 0, recorded: 0, elite: 0 };
  }
  const rows = (await listIntegrityMatches(db, now)).filter((r) => freshMatches.has(r.matchId) && (r.status === "live" || (r.status !== "finished" && r.kickoffMs > now && r.kickoffMs - now < 6 * 3_600_000)));
  const sets = await readSuspiciousSets(db);
  let recorded = 0, elite = 0;
  for (const row of rows) {
    if (Date.now() > deadline - 2_000) break;
    const only = walletsByMatch?.get(row.matchId);
    if (walletsByMatch && !only?.length) continue;
    const loaded = await loadIntegrityInput(db, row.matchId, now, only);
    if (!loaded) continue;
    const r = matchBettors(loaded.input, now, sets.marked, sets.repeat);
    const byWallet = new Map(r.bettors.map((b) => [b.wallet, b]));
    // One event per fill: a side switch, exit or entry outranks the "aumentou" of the same fill.
    const PRI: Record<string, number> = { trocou_de_lado: 0, saiu: 1, entrou: 2, aumentou: 3 };
    const best = new Map<string, (typeof r.events)[number]>();
    for (const e of r.events.filter((x) => x.ts >= now - 20 * 60_000 && x.usd >= 50)) {
      const k = `${e.wallet}:${e.ts}`;
      const cur = best.get(k);
      if (!cur || (PRI[e.kind] ?? 9) < (PRI[cur.kind] ?? 9)) best.set(k, e);
    }
    const recent = [...best.values()];
    const out = recent.flatMap((e) => {
      const b = byWallet.get(e.wallet);
      // Elite candidates entering a match are recorded too (owner 2026-11-25), tagged "candidata_elite".
      const candidate = (loaded.input.eliteLike?.[e.wallet.toLowerCase()] ?? 0) >= 60;
      if (!b || (!isSuspicious(b, sets.followed) && !candidate)) return [];
      const reasons = [...b.tags, ...(sets.followed.has(e.wallet.toLowerCase()) ? ["seguida"] : []), ...(candidate ? ["candidata_elite"] : [])];
      return [{
        event_key: `${row.matchId}:${e.wallet}:${e.kind}:${e.ts}`, match_id: row.matchId, wallet: e.wallet.toLowerCase(), kind: e.kind,
        side: e.side, team: e.side === "A" ? loaded.match.teamA : loaded.match.teamB, market: e.market, usd: Math.round(e.usd * 100) / 100,
        reasons, event_at: new Date(e.ts).toISOString(),
      }];
    });
    if (out.length) {
      const { error } = await db.from("wallet_match_events").upsert(out, { onConflict: "event_key", ignoreDuplicates: true });
      if (!error) recorded += out.length;
    }
    // Smart money (owner 2026-11-23): buys of US$ 300+ by elite wallets (public Polymarket profit), recorded once.
    if (!walletsByMatch) elite += await recordEliteEntries(db, row.matchId, loaded, now).catch(() => 0);
  }
  return { matches: rows.length, recorded, elite };
}

/** Elite entries of one match (migration 0196): big recent buys by a wallet the owner marked as elite (2026-11-25). */
export async function recordEliteEntries(db: Db, matchId: string, loaded: LoadedIntegrity, now = Date.now()): Promise<number> {
  const { recentBigBuys } = await import("./engine/elite-entries");
  const { readEliteSet } = await import("./elite-wallets.server");
  const { walletIntelMany } = await import("./fix-context.server");
  const eliteSet = await readEliteSet(db);
  const buys = recentBigBuys(loaded.input, now).filter((b) => eliteSet.has(b.wallet.toLowerCase())).slice(0, 15);
  if (!buys.length) return 0;
  const intel = await walletIntelMany(buys.map((b) => b.wallet), 5).catch(() => new Map());
  const rows = buys.map((b) => {
    const i = intel.get(b.wallet) ?? { username: null, pnl: null, rankPnl: null };
    const team = b.side === "A" ? loaded.match.teamA : b.side === "B" ? loaded.match.teamB : null;
    return {
      entry_key: b.key, match_id: matchId, wallet: b.wallet, username: i.username, pnl: i.pnl, rank_pnl: i.rankPnl === null ? null : Math.round(i.rankPnl),
      condition_id: b.conditionId, market: b.market, outcome: team, side: b.side, team, usd: Math.round(b.usd * 100) / 100,
      price: Math.min(0.999, Math.max(0.001, Math.round(b.price * 1000) / 1000)), entered_at: new Date(b.ts).toISOString(),
      source_url: `https://polymarket.com/profile/${b.wallet}`, fetched_at: new Date(now).toISOString(),
    };
  });
  if (!rows.length) return 0;
  const { error } = await db.from("elite_entries").upsert(rows, { onConflict: "entry_key", ignoreDuplicates: true });
  if (error) throw new Error("elite_entries: " + error.message);
  return rows.length;
}

/**
 * Fixers decision card (owner 2026-11-23): everything the card needs for one match in one read. The live price and
 * the live score come from the browser's book/sports feed; the read itself is computed by `engine/money-read.ts`.
 */
export async function readMatchDecision(db: Db, matchId: string, now = Date.now()) {
  const { summarizeMoneyFlow } = await import("./engine/money-flow");
  const { matchBettors, isSuspicious } = await import("./engine/match-bettors");
  const loaded = await loadIntegrityInput(db, matchId, now);
  if (!loaded) return null;
  const a = analyzeIntegrity(loaded.input, now);
  const flow = summarizeMoneyFlow(loaded.input, now);
  const sets = await readSuspiciousSets(db);
  const mb = matchBettors(loaded.input, now, sets.marked, sets.repeat);
  const [{ data: m }, { data: elo }] = await Promise.all([
    db.from("matches").select("team1_id,format").eq("id", matchId).maybeSingle(),
    db.from("shadow_forecasts").select("team1_id,team1_prob,created_at").eq("match_id", matchId).eq("model_version", "elo-series-v1/k24")
      .order("created_at", { ascending: false }).limit(1),
  ]);
  const e = elo?.[0];
  const eloA = e && m && e.team1_prob != null ? (e.team1_id === m.team1_id ? Number(e.team1_prob) : 1 - Number(e.team1_prob)) : null;
  const susp = mb.bettors.filter((b) => isSuspicious(b, sets.followed));
  const addrs = mb.bettors.slice(0, 40).map((b) => b.wallet);
  const { data: ws } = addrs.length ? await db.from("wallet_addresses").select("address,alias").in("address", addrs) : { data: [] };
  const alias = new Map<string, string | null>((ws ?? []).map((w: any) => [w.address, w.alias ?? null]));
  const series = a.prices.find((p) => p.kind === "series") ?? a.prices[0] ?? null;
  // Last observed trade of that market (on-chain collector or Data API): the live price, with its age.
  const { directionalFills } = await import("./engine/match-integrity");
  const lastFill = series ? directionalFills(loaded.input, now).filter((f) => f.conditionId === series.conditionId).reduce<{ ts: number; pA: number } | null>((x, f) => (!x || f.ts > x.ts ? { ts: f.ts, pA: f.pA } : x), null) : null;
  const w15 = flow.windows.find((w) => w.minutes === 15)?.split ?? { A: 0, B: 0 };
  // Money on each side per market (owner 2026-11-24: "eu seleciono no filtro mapa 1, ML"); settlement trades out.
  const perMarket = new Map<string, { key: string; label: string; order: number; A: number; B: number }>();
  for (const f of directionalFills(loaded.input, now)) {
    if (!(f.pA > 0.03 && f.pA < 0.97)) continue;
    const mk = loaded.input.markets.find((x) => x.conditionId === f.conditionId);
    const label = mk?.kind === "series" ? "Série (ML)" : mk?.kind === "map" && mk.mapNumber ? `Mapa ${mk.mapNumber}` : (mk?.label ?? f.marketLabel);
    const order = mk?.kind === "series" ? 0 : mk?.kind === "map" ? (mk.mapNumber ?? 9) : 20;
    const row = perMarket.get(f.conditionId) ?? { key: f.conditionId, label, order, A: 0, B: 0 };
    row[f.toward] += f.usd;
    perMarket.set(f.conditionId, row);
  }
  const { marketHolders } = await import("./engine/market-holders");
  const mh = marketHolders(loaded.input, now, 30);
  const byMarket = mh.map((mk) => ({
    key: mk.conditionId, label: mk.label,
    A: Math.round((mk.sides[0]?.buyUsd ?? 0) * 100) / 100,
    B: Math.round((mk.sides[1]?.buyUsd ?? 0) * 100) / 100,
    sides: mk.sides.map((sd) => ({
      name: sd.name, side: sd.side, usd: Math.round(sd.buyUsd * 100) / 100,
      top: sd.top.slice(0, 30).map((h) => ({ wallet: h.wallet, alias: alias.get(h.wallet) ?? null, usd: Math.round(h.cost * 100) / 100 })),
    })),
  }));
  // Top 10 holders of each side per market (owner 2026-12-04: rank 1-10 com filtro ML / mapa 1 / mapa 2).
  const marketTop = marketHolders(loaded.input, now, 30).map((m) => ({ key: m.conditionId,
    label: m.kind === "series" ? "Série (ML)" : m.kind === "map" && m.mapNumber ? `Mapa ${m.mapNumber}` : m.label,
    sides: m.sides.map((sd) => ({ side: sd.side, name: sd.name, top: sd.top.map((h) => ({ wallet: h.wallet, alias: alias.get(h.wallet) ?? null, usd: Math.round(h.cost * 100) / 100, shares: Math.round(h.shares * 100) / 100 })) })) }));
  return {
    byMarket, marketTop,
    match: { ...loaded.match, format: m?.format ?? null },
    score: a.score, verdict: a.verdict, stage: a.stage, totalUsd: a.totalUsd,
    overall: { A: flow.overall.A, B: flow.overall.B }, last15: { A: w15.A, B: w15.B },
    windows: flow.windows.map((w) => ({ minutes: w.minutes, A: w.split.A, B: w.split.B, fills: w.fills })),
    priceOpenA: series?.openA ?? null, priceNowA: series?.lastA ?? null, eloA,
    lastTrade: lastFill ? { at: lastFill.ts, pA: lastFill.pA, market: series!.label } : null,
    suspiciousOn: { A: susp.filter((b) => b.holding === "A").length, B: susp.filter((b) => b.holding === "B").length },
    signals: a.signals.filter((s) => Math.abs(s.contribution) > 0.05).sort((x, y) => y.contribution - x.contribution).slice(0, 6)
      .map((s) => ({ key: s.key, label: s.label, up: s.contribution > 0, interpretation: s.interpretation })),
    topWallets: mb.bettors.slice(0, 30).map((b) => ({ wallet: b.wallet, alias: alias.get(b.wallet) ?? null, holding: b.holding, usd: b.usd, status: b.status, tags: b.tags, markets: b.markets, toA: b.toA, toB: b.toB, suspicious: isSuspicious(b, sets.followed) })),
    walletCount: mb.bettors.length, suspiciousCount: susp.length,
    // Every hand-picked elite wallet in this match, not only the top 8 (owner 2026-11-26: "ver se wallet elite comprou").
    eliteWallets: await (async () => {
      const { readEliteSet } = await import("./elite-wallets.server");
      const elite = await readEliteSet(db).catch(() => new Set<string>());
      return mb.bettors.filter((b) => elite.has(String(b.wallet).toLowerCase())).slice(0, 12)
        .map((b) => ({ wallet: b.wallet, alias: alias.get(b.wallet) ?? null, holding: b.holding, usd: b.usd, toA: b.toA, toB: b.toB }));
    })(),
    // Wallets on each side (holding now), for "quantas pessoas de cada lado".
    sideCounts: { A: mb.bettors.filter((b) => b.holding === "A").length, B: mb.bettors.filter((b) => b.holding === "B").length },
    lastEvents: mb.events.slice(0, 6).map((ev) => ({ ...ev, suspicious: susp.some((b) => b.wallet === ev.wallet), alias: alias.get(ev.wallet) ?? null })),
    gaps: loaded.gaps,
  };
}

/** Per-market money, % of wallets and top holders of each side, for every market of the match (owner 2026-11-23). */
/** Ended / winner of each market from the public Gamma read, shared 30 s per set of markets (viewer-independent). */
export async function marketStatuses(conds: string[]) {
  const ids = [...new Set(conds.map((c) => c.toLowerCase()))].filter((c) => /^0x[0-9a-f]{64}$/.test(c)).sort().slice(0, 40);
  if (!ids.length) return new Map<string, import("./polymarket/event-markets").MarketStatus>();
  const { sharedCached } = await import("./shared-cache.server");
  const { marketStatusOf } = await import("./polymarket/event-markets");
  const { createHash } = await import("node:crypto");
  const key = "market-status-v1:" + createHash("sha256").update(ids.join(",")).digest("hex").slice(0, 24);
  const rows = await sharedCached(key, { ttlMs: 30_000, staleMs: 5 * 60_000 }, async () => {
    const out: [string, import("./polymarket/event-markets").MarketStatus][] = [];
    for (let i = 0; i < ids.length; i += 20) {
      const r = await fetch(`https://gamma-api.polymarket.com/markets?closed=any&limit=50&${ids.slice(i, i + 20).map((c) => `condition_ids=${c}`).join("&")}`, { signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" } });
      if (!r.ok) throw new Error(`gamma ${r.status}`);
      const arr = await r.json();
      for (const m of Array.isArray(arr) ? arr : []) out.push([String(m?.conditionId ?? "").toLowerCase(), marketStatusOf(m)]);
    }
    return out;
  });
  return new Map(rows);
}

export async function readMatchMarkets(db: Db, matchId: string, now = Date.now()) {
  const { marketHolders } = await import("./engine/market-holders");
  const loaded = await loadIntegrityInput(db, matchId, now);
  if (!loaded) return null;
  const markets = marketHolders(loaded.input, now, 100);
  const addrs = [...new Set(markets.flatMap((m) => m.sides.flatMap((s) => [...s.top.map((h) => h.wallet), ...s.entries.map((e) => e.wallet)])))];
  const aliasRows = (async () => {
    const out: any[] = [];
    for (let i = 0; i < addrs.length; i += 300) { const { data } = await db.from("wallet_addresses").select("address,alias").in("address", addrs.slice(i, i + 300)); out.push(...(data ?? [])); }
    return { data: out };
  })();
  const [{ data: ws }, sets] = await Promise.all([aliasRows, readSuspiciousSets(db)]);
  const alias = new Map<string, string | null>((ws ?? []).map((w: any) => [w.address, w.alias ?? null]));
  const status = await marketStatuses(markets.map((m) => m.conditionId)).catch(() => new Map<string, import("./polymarket/event-markets").MarketStatus>());
  return {
    match: { teamA: loaded.match.teamA, teamB: loaded.match.teamB },
    markets: markets.map((m) => ({ ...m, ended: status.get(m.conditionId.toLowerCase())?.ended ?? false, winnerIndex: status.get(m.conditionId.toLowerCase())?.winnerIndex ?? null,
      sides: m.sides.map((s) => ({ ...s,
      top: s.top.map((h) => ({ ...h, alias: alias.get(h.wallet) ?? null, marked: sets.marked.has(h.wallet.toLowerCase()) })),
      entries: s.entries.map((e) => ({ ...e, alias: alias.get(e.wallet) ?? null, marked: sets.marked.has(e.wallet.toLowerCase()) })) })) })),
  };
}

/**
 * Fix index v3 context of several matches (board and recorder): tier baselines from the same batch, team history
 * of suspicious matches and the public reputation of the biggest wallets (only for live / near-kickoff matches,
 * so the free Data API is asked little; 6 h shared cache per wallet).
 */
export async function buildFixContexts(db: Db, rows: IntegrityMatchRow[], loadedAll: (LoadedIntegrity | null)[], now = Date.now(), native=false) {
  const { tierBaseline, suspiciousByTeam, teamHistoryOf, intelCandidates, walletIntelMany } = await import("./fix-context.server");
  const { matchBettors } = await import("./engine/match-bettors");
  const totals = rows.map((r, k) => ({ matchId: r.matchId, tier: r.tier, status: r.status, totalUsd: loadedAll[k] ? loadedAll[k]!.input.trades.filter((t) => t.price > 0.03 && t.price < 0.97).reduce((s, t) => s + t.size * t.price, 0) : 0 }));
  const byTeam = await suspiciousByTeam(db, now).catch(() => new Map<string, Set<string>>());
  const wanted = new Map<string, string[]>();
  rows.forEach((r, k) => {
    const near = r.status === "live" || (r.kickoffMs >= now - 3 * 3_600_000 && r.kickoffMs <= now + 12 * 3_600_000);
    if (near && loadedAll[k]) wanted.set(r.matchId, intelCandidates(matchBettors(loadedAll[k]!.input, now).bettors));
  });
  const addresses=[...new Set([...wanted.values()].flat())];
  const [intel, eliteSet, baselines] = await Promise.all([
    native&&addresses.length?db.from("shared_cache").select("key,payload").in("key",addresses.map(a=>"wallet-intel-v1:"+a.toLowerCase()))
      .gte("computed_at",new Date(now-24*3_600_000).toISOString())
      .then(({data}:any)=>new Map((data??[]).map((r:any)=>[r.key.slice("wallet-intel-v1:".length),r.payload]))):
      walletIntelMany(addresses).catch(() => new Map()),
    import("./elite-wallets.server").then(({ readEliteSet }) => readEliteSet(db)),
    native?db.rpc("sevenx_fix_baselines").then(({data}:any)=>new Map((data??[]).map((r:any)=>[r.tier,Number(r.volume)]))):Promise.resolve(new Map()),
  ]);
  const out = new Map<string, import("./engine/fix-score").FixContext>();
  for (const [k, r] of rows.entries()) {
    const c: import("./engine/fix-score").FixContext = {
      tier: r.tier,
      winner: loadedAll[k]?.match.winner ?? null,
      baselineUsd: native?(baselines.get(r.tier??"?")??null):tierBaseline(totals, r.matchId, r.tier),
      teamHistory: teamHistoryOf(byTeam, r.matchId, r.team1Id ?? null, r.team2Id ?? null),
      elite: eliteSet,
    };
    if (wanted.has(r.matchId)) c.intel = new Map(wanted.get(r.matchId)!.map((w) => [w.toLowerCase(), intel.get(w.toLowerCase())]).filter((e): e is [string, any] => !!e[1]));
    out.set(r.matchId, c);
  }
  return out;
}

/** Fix index validation: peak level per finished match (fix_snapshots) against the official winner. */
export async function readFixValidation(db: Db) {
  const { validateFix } = await import("./engine/fix-validation");
  const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
  const { fetchAllRows } = await import("./db-pages.server");
  const { data: snaps, error } = await fetchAllRows<any>((from, to) => db.from("fix_snapshots").select("match_id,score,level,side,open_price_a").eq("model_version", FIX_MODEL_VERSION).order("id", { ascending: true }).range(from, to));
  if (error) throw new Error("Histórico do índice indisponível.");
  const peak = new Map<string, any>();
  for (const s of snaps ?? []) { const p = peak.get(s.match_id); if (!p || s.score > p.score) peak.set(s.match_id, s); }
  const ids = [...peak.keys()];
  const outcomes: { matchId: string; winner: "A" | "B" | null }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("matches").select("id,status,winner_team_id,team1_id,team2_id").in("id", ids.slice(i, i + 200)).eq("status", "finished");
    for (const m of data ?? []) outcomes.push({ matchId: m.id, winner: m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null });
  }
  const peaks = [...peak.values()].map((s) => ({ matchId: s.match_id, score: s.score, level: s.level, side: s.side ?? null, openA: s.open_price_a === null ? null : Number(s.open_price_a) }));
  return { version: FIX_MODEL_VERSION, recorded: peaks.length, ...validateFix(peaks, outcomes) };
}

/** "Carteiras para seguir": elite wallets seen in CS2 (30 days), their entries and how the series bets ended. */
export async function readEliteWallets(db: Db, now = Date.now()) {
  // Only wallets on the shared hand-picked list (2026-11-25); older automatic rows stay stored but are not shown.
  const { readEliteSet } = await import("./elite-wallets.server");
  const eliteSet = await readEliteSet(db);
  const { data: allRows, error } = await db.from("elite_entries").select("id,match_id,wallet,username,pnl,rank_pnl,market,side,team,usd,price,entered_at")
    .gte("entered_at", new Date(now - 30 * 86_400_000).toISOString()).order("entered_at", { ascending: false }).limit(3000);
  if (error) throw new Error("Entradas de elite indisponíveis.");
  const rows = (allRows ?? []).filter((r: any) => eliteSet.has(String(r.wallet).toLowerCase()));
  const ids = [...new Set((rows ?? []).map((r: any) => r.match_id as string))];
  const res = new Map<string, { status: string; winner: "A" | "B" | null; name: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("matches").select("id,status,winner_team_id,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", ids.slice(i, i + 200));
    for (const m of data ?? []) res.set(m.id, { status: m.status, winner: m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null, name: `${m.team1?.name ?? "?"} x ${m.team2?.name ?? "?"}` });
  }
  const by = new Map<string, any>();
  for (const r of rows ?? []) {
    const w = by.get(r.wallet) ?? { wallet: r.wallet, username: r.username, pnl: r.pnl === null ? null : Number(r.pnl), rankPnl: r.rank_pnl, entries: 0, usd: 0, won: 0, lost: 0, matches: new Set<string>(), last: null as any };
    w.entries++; w.usd += Number(r.usd); w.matches.add(r.match_id);
    const m = res.get(r.match_id);
    // Settled only for the series market (map markets resolve per map; not counted).
    if (m && m.status === "finished" && m.winner && r.side && /série/i.test(r.market ?? "")) { if (m.winner === r.side) w.won++; else w.lost++; }
    if (!w.last) w.last = { matchId: r.match_id, match: m?.name ?? null, team: r.team, market: r.market, usd: Number(r.usd), price: Number(r.price), at: Date.parse(r.entered_at) };
    by.set(r.wallet, w);
  }
  const wallets = [...by.values()].map((w) => ({ ...w, matches: w.matches.size })).sort((a, b) => (b.pnl ?? 0) - (a.pnl ?? 0));
  const recent = (rows ?? []).slice(0, 30).map((r: any) => ({ id: r.id, matchId: r.match_id, match: res.get(r.match_id)?.name ?? null, wallet: r.wallet, username: r.username,
    pnl: r.pnl === null ? null : Number(r.pnl), team: r.team, market: r.market, usd: Number(r.usd), price: Number(r.price), at: Date.parse(r.entered_at) }));
  return { wallets, recent };
}

/** "Se você tivesse seguido o índice": simulated entries of fix-paper-v1 with results from the official winner. */
export async function readFixPaper(db: Db) {
  const { fixPaperResults, FIX_PAPER } = await import("./engine/fix-paper");
  const { data: rows, error } = await db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,score,entered_at,market_label").eq("version", FIX_PAPER.version).order("entered_at", { ascending: false }).limit(2000);
  if (error) throw new Error("Simulação indisponível.");
  const ids = [...new Set((rows ?? []).map((r: any) => r.match_id as string))];
  const outcomes: { matchId: string; status: string; winner: "A" | "B" | null }[] = [];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("matches").select("id,status,winner_team_id,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", ids.slice(i, i + 200));
    for (const m of data ?? []) {
      outcomes.push({ matchId: m.id, status: m.status, winner: m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null });
      names.set(m.id, `${m.team1?.name ?? "?"} x ${m.team2?.name ?? "?"}`);
    }
  }
  const r = fixPaperResults((rows ?? []).map((x: any) => ({ matchId: x.match_id, side: x.side, price: Number(x.price), stakeUsd: Number(x.stake_usd), feeUsd: Number(x.fee_usd) })), outcomes);
  return { version: FIX_PAPER.version, ...r, list: r.list.slice(0, 30).map((x, k) => ({ ...x, match: names.get(x.matchId) ?? null, team: rows![k]?.team ?? null, at: Date.parse(rows![k]?.entered_at) })) };
}
