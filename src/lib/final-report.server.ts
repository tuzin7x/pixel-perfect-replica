/**
 * Final reports of ended matches (owner 2026-11-24): built from what is already stored (fix_snapshots, wallet events
 * of suspicious wallets, elite entries, simulated entries, the official result). Nothing new is written; the alert
 * key `relatorio:<match>` makes each report reach the bell and Telegram once. Display / alerting only.
 */
import { finalReport, type FinalReport, type FinalReportInput } from "./engine/final-report";
import type { FixLevel } from "./engine/fix-score";

type Db = any;
type Side = "A" | "B";
export interface StoredFinalReport { report: FinalReport; at: number }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function readFinalReports(db: Db, now = Date.now(), opts: { hours?: number; matchIds?: string[] } = {}): Promise<StoredFinalReport[]> {
  const hours = opts.hours ?? 24;
  const { readPolymarketEnded, endedFirstSeen } = await import("./polymarket-ended.server");
  const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
  const { FIX_PAPER } = await import("./engine/fix-paper");
  const { FIX_BOT, matchPhases, seriesPriceAt } = await import("./engine/fix-bot");
  const [pm, seen, linksRes] = await Promise.all([
    readPolymarketEnded(db).catch(() => ({ ended: {} as Record<string, { leader: string | null; stale?: true; at?: number }> })),
    endedFirstSeen(db),
    (await import("@/lib/db-pages.server")).fetchAllRows<any>((from, to) => db.from("match_market_links").select("match_id").order("id", { ascending: true }).range(from, to)),
  ]);
  const linked = [...new Set<string>((linksRes.data ?? []).map((l: any) => l.match_id as string))];
  const wanted = opts.matchIds ? linked.filter((id) => opts.matchIds!.includes(id)) : linked;
  if (!wanted.length) return [];
  const sel = "id,status,updated_at,team1_id,team2_id,team1_score,team2_score,winner_team_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)";
  const ms: any[] = [];
  for (let k = 0; k < wanted.length; k += 200) {
    let q = db.from("matches").select(sel).in("id", wanted.slice(k, k + 200)).in("status", ["finished", "live"]);
    if (!opts.matchIds) q = q.gte("scheduled_at", new Date(now - (hours + 12) * 3_600_000).toISOString());
    const { data } = await q.limit(400);
    ms.push(...(data ?? []));
  }
  const ended = ms.map((m) => {
    const e = m.status === "live" ? pm.ended[m.id] : undefined;
    if (m.status === "live" && (!e || e.stale)) return null;
    const at = seen[m.id] ?? (m.status === "finished" ? Date.parse(m.updated_at) : now);
    return { m, e, at };
  }).filter((x): x is { m: any; e: any; at: number } => !!x && (!!opts.matchIds || now - x.at <= hours * 3_600_000)).slice(0, 40);
  if (!ended.length) return [];
  const ids = ended.map((x) => x.m.id as string);
  const [snaps, wev, elites, paper] = await Promise.all([
    db.from("fix_snapshots").select("match_id,as_of,score,level,side,reasons,total_usd").in("match_id", ids).eq("model_version", FIX_MODEL_VERSION).order("as_of", { ascending: true }).limit(5000),
    db.from("wallet_match_events").select("match_id,wallet,kind,side").in("match_id", ids).limit(5000),
    db.from("elite_entries").select("match_id,wallet,username,side,usd").in("match_id", ids).limit(2000),
    db.from("fix_paper_entries").select("match_id,version,side,stake_usd,price,fee_usd,entered_at").in("match_id", ids).in("version", [FIX_PAPER.version, FIX_BOT.version]).order("entered_at", { ascending: true }).limit(500),
  ]);
  for (const [n, r] of [["fix_snapshots", snaps], ["wallet_match_events", wev], ["elite_entries", elites], ["fix_paper_entries", paper]] as const)
    if (r.error) throw new Error(`${n}: ${r.error.message}`);
  const out: StoredFinalReport[] = [];
  for (const { m, e, at } of ended) {
    const teamA = m.team1?.name ?? "Time 1", teamB = m.team2?.name ?? "Time 2";
    let winner: Side | null = null, winnerSource: FinalReportInput["winnerSource"] = null;
    if (m.status === "finished" && m.winner_team_id) { winner = m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null; winnerSource = winner ? "oficial" : null; }
    else if (e?.leader) { const l = norm(e.leader); winner = l === norm(teamA) ? "A" : l === norm(teamB) ? "B" : null; winnerSource = winner ? "polymarket" : null; }
    const mine = (snaps.data ?? []).filter((s: any) => s.match_id === m.id);
    const peak = mine.reduce((b: any, s: any) => (!b || Number(s.score) > Number(b.score) ? s : b), null);
    const last = mine[mine.length - 1];
    const sus = { A: new Set<string>(), B: new Set<string>() };
    for (const w of wev.data ?? []) if (w.match_id === m.id && w.kind !== "saiu" && (w.side === "A" || w.side === "B")) sus[w.side as Side].add(w.wallet);
    const eliteBy = new Map<string, { username: string | null; side: Side | null; usd: number }>();
    for (const x of elites.data ?? []) if (x.match_id === m.id) {
      const cur = eliteBy.get(x.wallet) ?? { username: x.username ?? null, side: x.side === "A" || x.side === "B" ? x.side : null, usd: 0 };
      cur.usd += Number(x.usd) || 0; eliteBy.set(x.wallet, cur);
    }
    const pp = (paper.data ?? []).find((x: any) => x.match_id === m.id && x.version === FIX_PAPER.version);
    const bp = (paper.data ?? []).find((x: any) => x.match_id === m.id && x.version === FIX_BOT.version && (x.side === "A" || x.side === "B"));
    let bot: FinalReportInput["bot"] = null;
    if (bp) {
      // The match's fills (as stored now) give the money by phase and the odd at the start; a failure keeps the rest.
      // Cached per match (the bell reads these reports often); the match already ended, so its fills barely change.
      const { sharedCached } = await import("./shared-cache.server");
      const alertMs = Date.parse(bp.entered_at);
      const extra = await sharedCached(`final-bot-v1:${m.id}:${bp.side}:${at}`, { ttlMs: 15 * 60_000, staleMs: 24 * 3_600_000 }, async () => {
        const { loadIntegrityInput } = await import("./integrity-monitor.server");
        const loaded = await loadIntegrityInput(db, m.id, now).catch(() => null);
        return loaded ? { priceStart: seriesPriceAt(loaded.input, bp.side, loaded.input.kickoffMs), phases: matchPhases(loaded.input, alertMs, Math.min(now, at)) } : null;
      }).catch(() => null);
      bot = { side: bp.side, stakeUsd: Number(bp.stake_usd), price: Number(bp.price), feeUsd: Number(bp.fee_usd) || 0,
        priceStart: extra?.priceStart ?? null, phases: extra?.phases ?? [] };
    }
    const report = finalReport({
      matchId: m.id, teamA, teamB, winner, winnerSource,
      score: m.status === "finished" && m.team1_score != null && m.team2_score != null ? `${m.team1_score}–${m.team2_score}` : null,
      fixPeak: peak ? { score: Number(peak.score), level: peak.level as FixLevel, side: peak.side === "A" || peak.side === "B" ? peak.side : null,
        reasons: (Array.isArray(peak.reasons) ? peak.reasons : []).map((r: any) => (typeof r === "string" ? r : String(r?.text ?? ""))).filter(Boolean) } : null,
      totalUsd: last ? Number(last.total_usd) || null : null,
      suspicious: { A: sus.A.size, B: sus.B.size },
      elite: [...eliteBy.values()].sort((a, b) => b.usd - a.usd),
      bot,
      paper: pp && (pp.side === "A" || pp.side === "B") ? { side: pp.side, stakeUsd: Number(pp.stake_usd), price: Number(pp.price), feeUsd: Number(pp.fee_usd) || 0 } : null,
    });
    out.push({ report, at });
  }
  return out.sort((a, b) => b.at - a.at);
}
