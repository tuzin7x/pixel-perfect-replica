/* eslint-disable @typescript-eslint/no-explicit-any -- untyped PostgREST rows */
/**
 * Records the integrity monitor AS IT WAS KNOWN at each run (migration 0185, append-only):
 * - one `integrity_snapshots` row per linked fixture when something changed (new money, stage change or a
 *   different index), each with the five report sections;
 * - one `integrity_paper_entries` row per fixture (integrity-paper-v1) the first time the index reaches the
 *   pre-registered threshold, settled once later.
 * Runs as a step of the managed research job; never a pick, never an order.
 */
import {
  INTEGRITY_MODEL_VERSION, PAPER_RULE, analyzeIntegrity, buildUpdate, takerFeeOf, type IntegrityAnalysis, type Side,
} from "./engine/match-integrity";
import { loadIntegrityInput } from "./integrity-monitor.server";

type Db = any;
const WINDOW_BEFORE_MS = 24 * 3_600_000;
const WINDOW_AFTER_MS = 8 * 3_600_000;

/** A snapshot is worth recording when the reading moved, or as a heartbeat per stage cadence. */
export function snapshotDue(prev: { as_of: string; stage: string; score: number; total_usd: number } | null, a: IntegrityAnalysis): boolean {
  if (!prev) return a.tradesUsed > 0;
  const age = a.asOf - Date.parse(prev.as_of);
  const cadence = a.stage === "live" ? 5 * 60_000 : a.stage === "pre_minutes" ? 10 * 60_000 : 60 * 60_000;
  return prev.stage !== a.stage || prev.score !== a.score || (Math.abs(Number(prev.total_usd) - a.totalUsd) >= 1 && age >= cadence);
}

export async function recordIntegrity(db: Db, now = Date.now(), deadline = now + 15_000, options: { snapshotsOnly?: boolean } = {}) {
  const out = { matches: 0, snapshots: 0, entries: 0, settled: 0, fixSnapshots: 0, errors: [] as string[] };
  // Module switches (Ajustes › Terminal e coleta, migration 0187). Settlement always runs.
  const { readFlags } = await import("./ops-control.server");
  const flags = await readFlags(db);
  if (!flags.integrity_recorder) {
    out.errors.push("desligado");
    out.settled = await settleIntegrityEntries(db, now, deadline).catch(() => 0);
    return out;
  }
  const { data: links, error } = await (await import("@/lib/db-pages.server")).fetchAllRows<any>((from, to) => db.from("match_market_links").select("match_id").order("id", { ascending: true }).range(from, to));
  if (error) throw new Error("match_market_links: " + error.message);
  const ids = [...new Set((links ?? []).map((l: any) => l.match_id as string))];
  if (!ids.length) return out;
  const { data: ms, error: me } = await db.from("matches").select("id,scheduled_at,status").in("id", ids.slice(0, 500))
    .gte("scheduled_at", new Date(now - WINDOW_AFTER_MS).toISOString()).lte("scheduled_at", new Date(now + WINDOW_BEFORE_MS).toISOString());
  if (me) throw new Error("matches: " + me.message);
  const loadedForFix: { id: string; loaded: NonNullable<Awaited<ReturnType<typeof loadIntegrityInput>>>; stage: string }[] = [];
  for (const m of ms ?? []) {
    if (Date.now() > deadline - 2_000) { out.errors.push("sem_tempo"); break; }
    try {
      const loaded = await loadIntegrityInput(db, m.id, now);
      if (!loaded) continue;
      out.matches++;
      const a = analyzeIntegrity(loaded.input, now);
      loadedForFix.push({ id: m.id, loaded, stage: a.stage });
      const { data: last } = await db.from("integrity_snapshots").select("as_of,stage,score,total_usd")
        .eq("match_id", m.id).eq("model_version", INTEGRITY_MODEL_VERSION).order("as_of", { ascending: false }).limit(1);
      const prevRow = last?.[0] ?? null;
      if (snapshotDue(prevRow, a)) {
        const prev = prevRow ? analyzeIntegrity(loaded.input, Date.parse(prevRow.as_of)) : null;
        const u = buildUpdate(0, a, prev);
        const { error: ie } = await db.from("integrity_snapshots").upsert({
          match_id: m.id, model_version: INTEGRITY_MODEL_VERSION, as_of: new Date(now).toISOString(), stage: a.stage, score: a.score,
          verdict: a.verdict, focus: a.focus, total_usd: a.totalUsd, trades_used: a.tradesUsed, coverage: a.coverage,
          signals: a.signals.map((s) => ({ key: s.key, label: s.label, strength: s.strength, contribution: s.contribution, facts: s.facts })),
          sections: u.sections, fetched_at: new Date(now).toISOString(),
        }, { onConflict: "match_id,model_version,as_of", ignoreDuplicates: true });
        if (ie) out.errors.push(`snapshot ${m.id}: ${ie.message}`); else out.snapshots++;
      }
      // Simulated entry: first time the index reaches the threshold (decision-time price only).
      if (!options.snapshotsOnly && flags.integrity_paper && a.score >= PAPER_RULE.minScore && a.focus) {
        const { data: has } = await db.from("integrity_paper_entries").select("id").eq("match_id", m.id).eq("version", PAPER_RULE.version).limit(1);
        if (!has?.length) {
          const e = paperEntryNow(loaded.input, a, now);
          if (e) {
            const { error: pe } = await db.from("integrity_paper_entries").upsert({ ...e, match_id: m.id, fetched_at: new Date(now).toISOString() },
              { onConflict: "match_id,version", ignoreDuplicates: true });
            if (pe) out.errors.push(`entrada ${m.id}: ${pe.message}`); else out.entries++;
          }
        }
      }
    } catch (e) {
      out.errors.push(`${m.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  out.fixSnapshots = await recordFixSnapshots(db, loadedForFix, now, options.snapshotsOnly===true).catch((e) => { out.errors.push("fix: " + String(e)); return 0; });
  out.settled = await settleIntegrityEntries(db, now, deadline).catch((e) => { out.errors.push("liquidação: " + String(e)); return 0; });
  return out;
}

/** Fix index history (migration 0195): a row when the level or score changed, or every 15 min while live. */
export function fixSnapshotDue(prev: { as_of: string; score: number; level: string } | null, score: number, level: string, stage: string, now: number): boolean {
  if (!prev) return score > 0;
  if (prev.level !== level || prev.score !== score) return true;
  return (stage === "live" || level==="alta") && now - Date.parse(prev.as_of) >= 4 * 60_000;
}

export async function recordLiveFix(db:Db,matchId:string,now=Date.now()){
  const {readFlags}=await import("./ops-control.server");
  if(!(await readFlags(db)).integrity_recorder)return 0;
  const loaded=await loadIntegrityInput(db,matchId,now);
  if(!loaded||!["upcoming","live"].includes(loaded.match.status))return 0;
  const stage=loaded.match.status==="live"?"live":loaded.match.kickoffMs-now<=30*60_000?"pre_minutes":"pre_hours";
  return recordFixSnapshots(db,[{id:matchId,loaded,stage}],now,true,true);
}

async function recordFixSnapshots(db: Db, items: { id: string; loaded: NonNullable<Awaited<ReturnType<typeof loadIntegrityInput>>>; stage: string }[], now: number, snapshotsOnly: boolean, liveOnly=false): Promise<number> {
  if (!items.length) return 0;
  const { fixScore, FIX_MODEL_VERSION } = await import("./engine/fix-score");
  const { buildFixContexts, listIntegrityMatches } = await import("./integrity-monitor.server");
  const rows = snapshotsOnly?items.map(item=>item.loaded.match):
    (await listIntegrityMatches(db, now)).filter((r) => items.some((i) => i.id === r.matchId));
  const ctx = await buildFixContexts(db, rows, rows.map((r) => items.find((i) => i.id === r.matchId)?.loaded ?? null), now,snapshotsOnly);
  let n = 0;
  const live: { input: (typeof items)[number]["loaded"]["input"]; preA: number | null }[] = [];
  for (const it of items) {
    const row = rows.find((r) => r.matchId === it.id);
    if(snapshotsOnly){
      const {data,error}=await db.rpc("sevenx_fix_score_history",{p_id:it.id,p_at:new Date(now).toISOString()});
      if(error)throw new Error("Placar Cito: "+error.message);
      it.loaded.input.citoScore=(data??[]).map((s:any)=>({
        at:Date.parse(s.captured_at),knownAt:Date.parse(s.known_at),map:s.map_number,roundsA:s.rounds_a,roundsB:s.rounds_b,
        mapsA:s.maps_a,mapsB:s.maps_b,bestOf:s.best_of,
      }));
    }
    const f = fixScore(it.loaded.input, now, ctx.get(it.id) ?? { tier: row?.tier ?? null });
    if (it.stage === "live") live.push({ input: it.loaded.input, preA: f.openA });
    const { data: last } = await db.from("fix_snapshots").select("as_of,score,level").eq("match_id", it.id).eq("model_version", FIX_MODEL_VERSION)
      .order("as_of", { ascending: false }).limit(1);
    const baseline=snapshotsOnly&&!last?.length&&f.totalUsd>0;
    if (!baseline&&!fixSnapshotDue(last?.[0] ?? null, f.score, f.level, it.stage, now)) continue;
    const { error } = await db.from("fix_snapshots").insert({
      match_id: it.id, model_version: FIX_MODEL_VERSION, as_of: new Date(now).toISOString(), stage: it.stage, score: f.score, level: f.level,
      side: f.side, reasons: f.reasons, total_usd: Math.round(f.totalUsd * 100) / 100, open_price_a: f.openA, fetched_at: new Date(now).toISOString(),
    });
    if (error) throw new Error(`fix_snapshots ${it.id}: ${error.message}`); // never a silent refusal
    n++;
    // Simulated entry (migration 0196): first time the match reaches "Suspeita alta", US$ 10 on the money side.
    if (!snapshotsOnly && f.level === "alta" && f.side) {
      const { FIX_PAPER, fixPaperEntryNow } = await import("./engine/fix-paper");
      const { data: has } = await db.from("fix_paper_entries").select("id").eq("match_id", it.id).eq("version", FIX_PAPER.version).limit(1);
      const e = has?.length ? null : fixPaperEntryNow(it.loaded.input, f.side, now);
      if (e) {
        const { error: pe } = await db.from("fix_paper_entries").upsert({
          match_id: it.id, version: FIX_PAPER.version, side: e.side, team: e.team, condition_id: e.conditionId, market_label: e.marketLabel,
          price: e.price, stake_usd: e.stakeUsd, fee_usd: e.feeUsd, score: f.score, stage: it.stage, entered_at: new Date(now).toISOString(),
          fetched_at: new Date(now).toISOString(),
        }, { onConflict: "match_id,version", ignoreDuplicates: true });
        if (pe) throw new Error(`fix_paper_entries ${it.id}: ${pe.message}`);
      }
      // Bot pick (owner 2026-11-25, `fix-bot-v1`, migration 0207): one US$ 100 unit on the same side, with the why.
      const { FIX_BOT, botEntryNow } = await import("./engine/fix-bot");
      const { data: hasBot } = await db.from("fix_paper_entries").select("id").eq("match_id", it.id).eq("version", FIX_BOT.version).limit(1);
      const reasons = [...f.reasons].sort((x, y) => y.points - x.points).map((r) => r.text).filter(Boolean);
      const { data: hasObs } = hasBot?.length ? { data: hasBot } : await db.from("fix_paper_entries").select("id").eq("match_id", it.id).eq("version", `${FIX_BOT.version}-observado`).limit(1);
      const b = hasBot?.length || hasObs?.length ? null : botEntryNow(it.loaded.input, f.side, now, reasons);
      if (b) {
        // Who entered (elite, new account, biggest) and the learning (aprendizado-v1): a group that has been losing
        // beyond chance only observes (recorded outside the ROI, no alert) until its results improve.
        const { whoEntered } = await import("./engine/fix-bot");
        const { readEliteList } = await import("./elite-wallets.server");
        const { readBotLearning } = await import("./daily-report.server");
        const { blockedFor } = await import("./engine/bot-learning");
        const elite = new Map<string, string | null>((await readEliteList(db).catch(() => [])).map((e: any) => [e.address, e.username || e.note || null]));
        const who = whoEntered(it.loaded.input, b.side, now, elite);
        const tier = row?.tier ?? null;
        const blocked: { label: string }[] = blockedFor(await readBotLearning(db).catch(() => []), { price: b.price, stage: it.stage, tier,
          elite: who.some((w) => w.kind === "elite"), nova: who.some((w) => w.kind === "nova") });
        // Fear of losing (bot-brain-v1): at −US$ 200 in the day (Brasília), it stops entering until tomorrow.
        const { readBotPicks } = await import("./daily-report.server");
        const { BRAIN } = await import("./engine/bot-brain");
        const BRT = 3 * 3_600_000;
        const dayStart = Math.floor((now - BRT) / 86_400_000) * 86_400_000 + BRT;
        const dayProfit = await readBotPicks(db, dayStart, now).then((r) => r.day.profit).catch(() => 0);
        if (dayProfit <= BRAIN.stopDayUsd) blocked.push({ label: `stop do dia (${Math.round(dayProfit)} US$)` });
        const { error: be } = await db.from("fix_paper_entries").upsert({
          match_id: it.id, version: blocked.length ? `${FIX_BOT.version}-observado` : FIX_BOT.version, side: b.side, team: b.team, condition_id: b.conditionId, market_label: b.marketLabel,
          price: b.price, stake_usd: b.stakeUsd, fee_usd: b.feeUsd, score: f.score, stage: it.stage, entered_at: new Date(now).toISOString(),
          analysis: { ...b.analysis, who, tier, ...(blocked.length ? { blockedBy: blocked.map((g) => g.label) } : {}) }, fetched_at: new Date(now).toISOString(),
        }, { onConflict: "match_id,version", ignoreDuplicates: true });
        if (be) throw new Error(`fix_paper_entries bot ${it.id}: ${be.message}`);
      }
    }
  }
  // "Placar × preço" in test (migration 0199): one row per live match per run; a failure never stops the fix history.
  if (live.length&&!liveOnly) {
    const { recordScorePrice } = await import("./score-price.server");
    await recordScorePrice(db, live, now).catch(() => 0);
  }
  return n;
}

/** The entry rule of integrity-paper-v1 at the recording instant (same rule as `paperEntry`). */
export function paperEntryNow(input: Parameters<typeof analyzeIntegrity>[0], a: IntegrityAnalysis, now: number) {
  const side = a.focus as Side;
  const byMarket = new Map<string, number>();
  for (const s of a.stages) for (const bm of s.byMarket) if (bm.kind === "series" || bm.kind === "map") byMarket.set(bm.conditionId, (byMarket.get(bm.conditionId) ?? 0) + bm.directional[side]);
  const best = [...byMarket.entries()].sort((x, y) => y[1] - x[1])[0];
  if (!best) return null;
  const market = input.markets.find((x) => x.conditionId === best[0]);
  if (!market) return null;
  const fills = input.trades.filter((t) => t.conditionId === market.conditionId && (t.receivedAt ?? t.ts) <= now && t.price > 0 && t.price < 1).sort((x, y) => x.ts - y.ts);
  const lastFill = fills[fills.length - 1];
  if (!lastFill) return null;
  const team = market.outcomeSide[lastFill.outcomeIndex === 1 ? 1 : 0];
  if (!team) return null;
  const last = team === side ? lastFill.price : 1 - lastFill.price;
  const price = Math.min(0.99, last + PAPER_RULE.slippage);
  if (price > PAPER_RULE.maxPrice || price <= 0) return null;
  return {
    version: PAPER_RULE.version, condition_id: market.conditionId, market_label: market.label, side, team: side === "A" ? input.teamA : input.teamB,
    entered_at: new Date(now).toISOString(), stage: a.stage, score: a.score, price, stake_usd: PAPER_RULE.stakeUsd,
  };
}

/** Settle pending entries once: series by the official winner, maps by the resolved price; void if cancelled. */
export async function settleIntegrityEntries(db: Db, now = Date.now(), deadline = now + 10_000): Promise<number> {
  const { data: rows, error } = await db.from("integrity_paper_entries").select("*").eq("result", "pending").limit(100);
  if (error) throw new Error(error.message);
  let n = 0;
  for (const r of rows ?? []) {
    if (Date.now() > deadline - 1_000) break;
    const loaded = await loadIntegrityInput(db, r.match_id, now);
    if (!loaded) continue;
    const market = loaded.input.markets.find((x) => x.conditionId === r.condition_id);
    const sideP = (at: number) => {
      const fills = loaded.input.trades.filter((t) => t.conditionId === r.condition_id && t.ts <= at && t.price > 0 && t.price < 1).sort((x, y) => x.ts - y.ts);
      const f = fills[fills.length - 1];
      if (!f || !market) return null;
      const team = market.outcomeSide[f.outcomeIndex === 1 ? 1 : 0];
      return team ? (team === r.side ? f.price : 1 - f.price) : null;
    };
    let result: "won" | "lost" | "void" | null = null;
    if (loaded.match.status === "cancelled") result = "void";
    else if (market?.kind === "series" && loaded.match.winner) result = loaded.match.winner === r.side ? "won" : "lost";
    else {
      const p = sideP(now);
      if (p != null && p >= 0.97) result = "won"; else if (p != null && p <= 0.03) result = "lost";
    }
    if (!result) continue;
    const price = Number(r.price);
    const cost = price + takerFeeOf(price);
    const shares = Number(r.stake_usd) / cost;
    const close = Date.parse(r.entered_at) < loaded.input.kickoffMs ? sideP(loaded.input.kickoffMs - 1) : null;
    const { error: ue } = await db.from("integrity_paper_entries").update({
      result, settled_at: new Date(now).toISOString(),
      profit_usd: result === "void" ? 0 : result === "won" ? shares - Number(r.stake_usd) : -Number(r.stake_usd),
      close_price: close != null && close > 0 && close < 1 ? close : null,
    }).eq("id", r.id).eq("result", "pending");
    if (!ue) n++;
  }
  return n;
}
