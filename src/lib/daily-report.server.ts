/**
 * Daily results report reader (owner 2026-11-25): the linked matches scheduled inside one local day, with what is
 * already stored about each (fix index snapshots, wallet events, the owner's elite entries) and the official result.
 * Nothing is written. Display only.
 */
import { dailyReport, type DailyMatchInput } from "./engine/daily-report";
import type { FixLevel } from "./engine/fix-score";

type Db = any;
type Side = "A" | "B";
const reasonList = (r: unknown): { key: string; text: string; points: number }[] =>
  (Array.isArray(r) ? r : []).map((x: any) => (typeof x === "string" ? { key: "", text: x, points: 0 } : { key: String(x?.key ?? ""), text: String(x?.text ?? ""), points: Number(x?.points) || 0 }))
    .filter((x) => x.text);
const firstInt = (s: string | undefined) => { const m = /(\d+)/.exec(s ?? ""); return m ? Number(m[1]) : 0; };

export async function readDailyReport(db: Db, fromMs: number, toMs: number) {
  const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
  const sel = "id,status,scheduled_at,format,team1_id,team2_id,team1_score,team2_score,winner_team_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name),tournament:tournaments(name,tier)";
  const { data: ms, error } = await db.from("matches").select(sel)
    .gte("scheduled_at", new Date(fromMs).toISOString()).lt("scheduled_at", new Date(toMs).toISOString()).limit(1000);
  if (error) throw new Error("matches: " + error.message);
  const dayIds = (ms ?? []).map((m: any) => m.id as string);
  if (!dayIds.length) return { ...dailyReport([]), fromMs, toMs, bot: await readBotPicks(db, fromMs, toMs) };
  const linked = new Set<string>();
  for (let k = 0; k < dayIds.length; k += 200) {
    const { data } = await db.from("match_market_links").select("match_id").in("match_id", dayIds.slice(k, k + 200));
    for (const l of data ?? []) linked.add(l.match_id);
  }
  const ids = dayIds.filter((id: string) => linked.has(id));
  if (!ids.length) return { ...dailyReport([]), fromMs, toMs, bot: await readBotPicks(db, fromMs, toMs) };
  const { fetchAllRows } = await import("./db-pages.server");
  const { readEliteSet } = await import("./elite-wallets.server");
  const [snaps, wev, elites, eliteSet] = await Promise.all([
    fetchAllRows<any>((from, to) => db.from("fix_snapshots").select("match_id,model_version,as_of,score,level,side,open_price_a,total_usd,reasons")
      .in("match_id", ids).order("as_of", { ascending: true }).order("id", { ascending: true }).range(from, to)),
    fetchAllRows<any>((from, to) => db.from("wallet_match_events").select("match_id,wallet,kind,side,reasons").in("match_id", ids).order("id", { ascending: true }).range(from, to)),
    fetchAllRows<any>((from, to) => db.from("elite_entries").select("match_id,wallet,side,usd").in("match_id", ids).order("id", { ascending: true }).range(from, to)),
    readEliteSet(db),
  ]);
  for (const [n, r] of [["fix_snapshots", snaps], ["wallet_match_events", wev], ["elite_entries", elites]] as const) if (r.error) throw new Error(`${n}: ${r.error.message}`);
  // Pre-match reading of every finished match, as it stood at kickoff (only fills received by then). Immutable once the
  // match started, so each one is cached for 30 days; at most 4 at a time.
  const finished = (ms ?? []).filter((m: any) => linked.has(m.id) && m.status === "finished");
  const preById = new Map<string, { score: number; level: FixLevel; side: Side | null; openA: number | null } | null>();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, finished.length) }, async () => {
    while (next < finished.length) {
      const m = finished[next++]!;
      preById.set(m.id, await preMatchReading(db, m.id, Date.parse(m.scheduled_at), m.tournament?.tier ?? null, eliteSet).catch(() => null));
    }
  }));
  const inputs: DailyMatchInput[] = [];
  for (const m of ms ?? []) {
    if (!linked.has(m.id)) continue;
    const mine = snaps.data.filter((s: any) => s.match_id === m.id);
    // Current index version when it exists, otherwise the newest version recorded for this match.
    const version = mine.some((s: any) => s.model_version === FIX_MODEL_VERSION) ? FIX_MODEL_VERSION : mine[mine.length - 1]?.model_version;
    const v = mine.filter((s: any) => s.model_version === version);
    const peak = v.reduce((b: any, s: any) => (!b || Number(s.score) > Number(b.score) ? s : b), null);
    const last = v[v.length - 1];
    const reasons = peak ? reasonList(peak.reasons).sort((a, b) => b.points - a.points) : [];
    const side: Side | null = peak?.side === "A" || peak?.side === "B" ? peak.side : null;
    const nova: Record<Side, number> = { A: 0, B: 0 }, insider = { A: new Set<string>(), B: new Set<string>() };
    const novaN = firstInt(reasons.find((r) => r.key === "carteiras_novas")?.text);
    if (side && novaN) nova[side] = novaN;
    const trocou = new Set<string>();
    for (const e of wev.data) if (e.match_id === m.id) {
      if ((e.reasons ?? []).includes("insider") && (e.side === "A" || e.side === "B")) insider[e.side as Side].add(e.wallet);
      if (e.kind === "trocou_de_lado") trocou.add(e.wallet);
    }
    const trocouN = Math.max(trocou.size, firstInt(reasons.find((r) => r.key === "trocaram_de_lado")?.text));
    const elite: Record<Side, number> = { A: 0, B: 0 };
    // Only the owner's hand-picked elite (older automatic rows are ignored).
    for (const x of elites.data) if (x.match_id === m.id && (x.side === "A" || x.side === "B") && eliteSet.has(String(x.wallet).toLowerCase())) elite[x.side as Side] += Number(x.usd) || 0;
    const winner: Side | null = m.status === "finished" && m.winner_team_id ? (m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null) : null;
    inputs.push({
      matchId: m.id, teamA: m.team1?.name ?? "Time 1", teamB: m.team2?.name ?? "Time 2", tier: m.tournament?.tier ?? null, tournament: m.tournament?.name ?? null,
      format: m.format ?? null, kickoffMs: Date.parse(m.scheduled_at), status: m.status, winner,
      score: m.team1_score != null && m.team2_score != null ? `${m.team1_score}–${m.team2_score}` : null,
      peak: peak ? { score: Number(peak.score), level: peak.level as FixLevel, side, openA: peak.open_price_a == null ? null : Number(peak.open_price_a),
        totalUsd: last?.total_usd == null ? null : Number(last.total_usd), reasons: reasons.map((r) => r.text) } : null,
      pre: preById.get(m.id) ?? null,
      wallets: { nova, insider: { A: insider.A.size, B: insider.B.size }, trocou: trocouN },
      elite,
    });
  }
  return { ...dailyReport(inputs), fromMs, toMs, bot: await readBotPicks(db, fromMs, toMs) };
}

/**
 * Bot picks (fix-bot-v1, owner 2026-11-25): the picks entered in the day, and the score of the day, the last 7 and the
 * last 30 days ending at `toMs` (unit US$ 100, official winner only).
 */
export async function readBotPicks(db: Db, fromMs: number, toMs: number) {
  const { FIX_BOT, botScore } = await import("./engine/fix-bot");
  const since = toMs - 30 * 86_400_000;
  const { data: rows, error } = await db.from("fix_paper_entries").select("match_id,side,team,price,stake_usd,fee_usd,entered_at,stage,analysis")
    .eq("version", FIX_BOT.version).gte("entered_at", new Date(since).toISOString()).lt("entered_at", new Date(toMs).toISOString()).order("entered_at", { ascending: true }).limit(2000);
  if (error) throw new Error("fix_paper_entries: " + error.message);
  const ids = [...new Set((rows ?? []).map((r: any) => r.match_id as string))];
  const ms = new Map<string, any>();
  for (let k = 0; k < ids.length; k += 200) {
    const { data } = await db.from("matches").select("id,status,team1_id,team2_id,winner_team_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").in("id", ids.slice(k, k + 200));
    for (const m of data ?? []) ms.set(m.id, m);
  }
  // The bot's moves on its picks (bot-brain-v1: one reinforcement, one sale) change the result of each pick.
  const movesBy = new Map<string, any[]>();
  for (let k = 0; k < ids.length; k += 200) {
    const { data } = await db.from("bot_moves").select("match_id,kind,usd,price,shares,fee_usd,at,reason").in("match_id", ids.slice(k, k + 200)).eq("version", "bot-brain-v1");
    for (const m of data ?? []) movesBy.set(m.match_id, [...(movesBy.get(m.match_id) ?? []), { kind: m.kind, usd: Number(m.usd), price: Number(m.price), shares: Number(m.shares), feeUsd: Number(m.fee_usd) || 0, at: Date.parse(m.at), reason: m.reason }]);
  }
  const picks = (rows ?? []).filter((r: any) => r.side === "A" || r.side === "B").map((r: any) => {
    const m = ms.get(r.match_id);
    const winner: Side | null = m?.status === "finished" && m.winner_team_id ? (m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null) : null;
    return { matchId: r.match_id as string, match: m ? `${m.team1?.name ?? "?"} x ${m.team2?.name ?? "?"}` : "Partida", side: r.side as Side, team: String(r.team),
      price: Number(r.price), stakeUsd: Number(r.stake_usd), feeUsd: Number(r.fee_usd) || 0, enteredAt: Date.parse(r.entered_at), stage: String(r.stage),
      winner, finished: m?.status === "finished", analysis: r.analysis ?? null, moves: movesBy.get(r.match_id) ?? [] };
  });
  const within = (d: number) => picks.filter((p: { enteredAt: number }) => p.enteredAt >= toMs - d * 86_400_000);
  const day = picks.filter((p: { enteredAt: number }) => p.enteredAt >= fromMs);
  // Trajectory of the bot (owner 2026-11-25): each settled pick of the 30 days in order, with the running profit.
  const { botProfit } = await import("./engine/fix-bot");
  let run = 0;
  const curve = [...picks].sort((x: any, y: any) => x.enteredAt - y.enteredAt).flatMap((x: any) => {
    const pr = botProfit(x);
    if (pr === null) return [];
    run += pr;
    return [{ at: x.enteredAt as number, match: x.match as string, team: x.team as string, profit: Math.round(pr * 100) / 100, cum: Math.round(run * 100) / 100 }];
  });
  return { picks: day.reverse(), day: botScore(day), d7: botScore(within(7)), d30: botScore(picks), curve, learning: await readBotLearning(db).catch(() => []) };
}

/**
 * What the bot learned (aprendizado-v1, owner 2026-11-25): every settled entry of the same trigger (first "Suspeita
 * alta", money side) — the US$ 10 simulation fix-paper-v1, the bot picks and the picks it only observed because a
 * group was blocked — grouped by odd, moment, tier, elite and new account. Cached 10 min.
 */
export async function readBotLearning(db: Db) {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached("bot-learning-v1", { ttlMs: 10 * 60_000, staleMs: 60 * 60_000 }, async () => {
    const { learn } = await import("./engine/bot-learning");
    const { FIX_BOT } = await import("./engine/fix-bot");
    const { fetchAllRows } = await import("./db-pages.server");
    const { data: rows, error } = await fetchAllRows<any>((from, to) => db.from("fix_paper_entries").select("id,match_id,version,side,price,stake_usd,fee_usd,stage,analysis")
      .in("version", ["fix-paper-v1", FIX_BOT.version, `${FIX_BOT.version}-observado`]).order("id", { ascending: true }).range(from, to));
    if (error) throw new Error("fix_paper_entries: " + error.message);
    const ids = [...new Set((rows ?? []).map((r: any) => r.match_id as string))];
    const ms = new Map<string, any>();
    for (let k = 0; k < ids.length; k += 200) {
      const { data } = await db.from("matches").select("id,status,team1_id,team2_id,winner_team_id,tournament:tournaments(tier)").in("id", ids.slice(k, k + 200));
      for (const m of data ?? []) ms.set(m.id, m);
    }
    return learn((rows ?? []).filter((r: any) => r.side === "A" || r.side === "B").map((r: any) => {
      const m = ms.get(r.match_id);
      const winner = m?.status === "finished" && m.winner_team_id ? (m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null) : null;
      const who: { kind?: string }[] | null = Array.isArray(r.analysis?.who) ? r.analysis.who : null;
      return { price: Number(r.price), won: winner ? winner === r.side : null, stakeUsd: 100, feeUsd: (Number(r.fee_usd) || 0) * (100 / (Number(r.stake_usd) || 100)),
        stage: String(r.stage), tier: m?.tournament?.tier ?? r.analysis?.tier ?? null,
        elite: who ? who.some((w) => w.kind === "elite") : null, nova: who ? who.some((w) => w.kind === "nova") : null };
    }));
  });
}

/** The fix index exactly as it stood at kickoff (fills received by then only), cached 30 days per match. */
async function preMatchReading(db: Db, matchId: string, kickoffMs: number, tier: string | null, elite: Set<string>) {
  const { sharedCached } = await import("./shared-cache.server");
  return sharedCached(`prematch-read-v1:${matchId}:${kickoffMs}`, { ttlMs: 30 * 86_400_000, staleMs: 60 * 86_400_000 }, async () => {
    const { loadIntegrityInput } = await import("./integrity-monitor.server");
    const { fixScore } = await import("./engine/fix-score");
    const loaded = await loadIntegrityInput(db, matchId, kickoffMs);
    if (!loaded || !loaded.input.trades.length) return null;
    const f = fixScore(loaded.input, kickoffMs, { tier, elite });
    return { score: f.score, level: f.level, side: f.side, openA: f.openA };
  });
}
