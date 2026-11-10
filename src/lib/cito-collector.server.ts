/**
 * CitoAPI steps of the research job (`scheduled-research.server.ts`, which already
 * holds the heavy-job queue slot of `job-queue.server.ts`). Two steps:
 *
 *  1. `runCitoLink` (owner-approved 2026-11-09, also on the FREE plan): reads
 *     `/cs2/matches/upcoming` at most once a day (every 15 min with CITO_PRO_ENABLED),
 *     links Cito series to our fixtures with `engine/cito-link.ts` (ambiguity never
 *     links) and stores ONLY the Cito series id in `external_ids` (source 'cito', with
 *     source_url and fetched_at), never the payload: the id is the minimum needed to
 *     join and holds no licensed content. Switches itself off when fewer than
 *     CITO_LINK_RESERVE (20) monthly requests remain. With Pro on, the odds embedded in
 *     that same response are appended for linked fixtures of the next 48h with a
 *     Polymarket market (no extra request).
 *  2. `runCitoProCollector` (only with CITO_PRO_ENABLED and a Pro key): vetoes of linked
 *     fixtures from T-2h to T+4h (accepted only by `vetoAcceptance`, stored as a dated
 *     observation), and per-map player lines of finished linked fixtures (as of that
 *     game; 24h embargo applied by every reader, `citoLinesAsOf`).
 *
 * Nothing here creates or changes a pick, gate, stake or model input.
 */
import { createHash } from "node:crypto";
import { linkCitoSeries, resolveCitoTeams, type CitoLink, type OurFixture } from "./engine/cito-link";
import {
  CITO_AUTOMATIC_RESERVE, CITO_LINK_RESERVE, CITO_PRO_TIERS, linkDue, parseCitoMapLines, parseCitoSchedule, parseCitoVeto,
  statsQueue, vetoAcceptance, vetoCanonical, vetoDue, freeVetoDue, freeVetoDailyBudget, freeStatsBudget, type CitoScheduled, type LinkedFixture,
} from "./engine/cito-pro";
import type { LocalTeam } from "./engine/team-identity";

type Db = any;
export const CITO_LINK_JOB = "cito_link";
export const CITO_COLLECT_JOB = "cito_collect";
/** Per-run request budgets of the Pro collector (one research run every ~5 min). */
export const CITO_MAX_VETO_CALLS = 4;
export const CITO_MAX_STATS_CALLS = 4;
export const CITO_VETO_EVERY_MS = 30 * 60_000;
const H = 3600_000;
const DAY = 24 * H;

async function pageAll(q: () => any, max = 60_000): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

let teamsMemo: { at: number; rows: LocalTeam[] } | null = null;
async function allTeams(db: Db, now: number): Promise<LocalTeam[]> {
  if (teamsMemo && now - teamsMemo.at < 6 * H) return teamsMemo.rows;
  const rows = await pageAll(() => db.from("teams").select("id,name,short_name").order("id"));
  teamsMemo = { at: now, rows };
  return rows;
}

/** Log row; `cito` source exists only after migration 0100, so fall back to the generic research source. */
async function logRun(db: Db, jobType: string, status: "success" | "error" | "skipped" | "partial", startedAt: number,
  details: Record<string, unknown>, error: string | null = null): Promise<void> {
  const row = { job_type: jobType, status, started_at: new Date(startedAt).toISOString(), finished_at: new Date().toISOString(),
    error_message: error, details, items_fetched: Number(details["series"] ?? details["requests"] ?? 0),
    items_upserted: Number(details["newLinks"] ?? details["stored"] ?? 0) };
  const { error: e } = await db.from("data_sync_logs").insert({ ...row, source_id: "cito" });
  if (e) await db.from("data_sync_logs").insert({ ...row, source_id: "pandascore", details: { ...details, logSource: "pandascore (migração 0100 pendente)" } });
}

async function lastRun(db: Db, jobType: string, status?: string, limit = 12) {
  let q = db.from("data_sync_logs").select("started_at,status,details").eq("job_type", jobType);
  if (status) q = q.eq("status", status);
  const { data } = await q.order("started_at", { ascending: false }).limit(limit);
  return (data ?? []) as Array<{ started_at: string; status: string; details: any }>;
}

type MapLine = ReturnType<typeof parseCitoMapLines>[number];
/** Rows of `cito_map_player_stats` for one series (shared by the Pro and the free collector). */
function mapLineRows(lines: readonly MapLine[], f: LinkedFixture, sourceUrl: string) {
  const starts = lines.map((l) => Date.parse(l.mapStartedAt ?? "")).filter(Number.isFinite);
  const seriesStart = new Date(starts.length ? Math.min(...starts) : f.at).toISOString();
  return lines.map((l) => ({
    cito_match_id: l.citoMatchId, cito_map_id: l.citoMapId, match_id: f.matchId, map_number: l.mapNumber, map_name: l.mapName,
    series_started_at: seriesStart, map_started_at: l.mapStartedAt, map_ended_at: l.mapEndedAt, map_winner_cito_team_id: l.winnerTeamId,
    map_team1_score: l.team1Score, map_team2_score: l.team2Score, cito_player_id: l.playerId, cito_team_id: l.teamId,
    kills: l.kills, deaths: l.deaths, assists: l.assists, adr: l.adr, kast: l.kast, rating: l.rating, rating_version: l.ratingVersion,
    headshots: l.headshots, first_kills: l.firstKills, first_deaths: l.firstDeaths, source_url: sourceUrl,
  }));
}

const errCode = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "erro");
const truthy = (v: string | undefined) => /^(1|true|on|yes|sim)$/i.test((v ?? "").trim());

// ------------------------------------------------------------------ 1. link

export async function runCitoLink(db: Db, now = Date.now()): Promise<string> {
  const c = await import("./cito.server");
  if (truthy(process.env["CITO_LINK_DISABLED"])) return "desligado (CITO_LINK_DISABLED)";
  if (!c.hasCitoKey()) return "sem_chave";
  const proOn = c.citoProEnabled();
  const [last] = await lastRun(db, CITO_LINK_JOB, "success");
  if (!linkDue(last?.started_at ?? null, now, proOn)) return "aguardando";
  let call: Awaited<ReturnType<typeof c.citoUpcomingForLinking>>;
  try {
    call = await c.citoUpcomingForLinking({ reserve: CITO_LINK_RESERVE });
  } catch (e) {
    const code = errCode(e);
    // Quota/pause refusals sent nothing; record them as skipped so the panel shows why.
    const skipped = ["quota_reserve", "paused", "minute_budget"].includes(code);
    await logRun(db, CITO_LINK_JOB, skipped ? "skipped" : "error", now, { code, quota: c.citoProCounters().lastQuota },
      e instanceof Error ? e.message.slice(0, 200) : "falha");
    return (skipped ? "pausado: " : "erro: ") + code;
  }
  const series = parseCitoSchedule(call.data);
  const result = await linkSeries(db, series, call.sourceUrl, call.fetchedAt, now);
  let odds = 0;
  if (proOn && (CITO_PRO_TIERS as readonly string[]).includes(String(call.quota.tier ?? "").toUpperCase()))
    odds = await storeEmbeddedOdds(db, series, result.links, call.sourceUrl, now).catch(() => -1);
  const remaining = call.quota.monthlyRemaining;
  const details = { series: series.length, linked: result.linked, newLinks: result.inserted, alreadyLinked: result.already,
    odds, remaining, tier: call.quota.tier, lowQuota: remaining !== null && remaining < CITO_LINK_RESERVE, error: result.error };
  await logRun(db, CITO_LINK_JOB, result.error ? "partial" : "success", now, details, result.error);
  return `${result.inserted} novos/${result.linked} vinculados de ${series.length}` + (odds > 0 ? `; odds ${odds}` : "") +
    (remaining !== null ? `; cota ${remaining}` : "") + (result.error ? `; ${result.error}` : "");
}

async function linkSeries(db: Db, series: CitoScheduled[], sourceUrl: string, fetchedAt: string, now: number) {
  const out = { linked: 0, inserted: 0, already: 0, error: null as string | null, links: [] as CitoLink[] };
  if (!series.length) return out;
  const fixtures = (await pageAll(() => db.from("matches").select("id,scheduled_at,team1_id,team2_id")
    .gte("scheduled_at", new Date(now - 14 * DAY).toISOString()).lte("scheduled_at", new Date(now + 9 * DAY).toISOString())
    .not("team1_id", "is", null).not("team2_id", "is", null).not("scheduled_at", "is", null).order("id"), 20_000))
    .map((m: any): OurFixture => ({ id: m.id, at: Date.parse(m.scheduled_at), team1Id: m.team1_id, team2Id: m.team2_id }));
  const teams = await allTeams(db, now);
  const teamOf = resolveCitoTeams(series, teams, fixtures);
  const links = linkCitoSeries(series, teamOf, fixtures);
  out.linked = links.length;
  out.links = links;
  if (!links.length) return out;
  const { data: existing, error } = await db.from("external_ids").select("entity_id,external_id")
    .eq("source_id", "cito").eq("entity_type", "match").in("external_id", links.map((l) => l.citoId));
  if (error) { out.error = "leitura external_ids: " + (error.code ?? "erro"); return out; }
  const { data: existingByMatch } = await db.from("external_ids").select("entity_id,external_id")
    .eq("source_id", "cito").eq("entity_type", "match").in("entity_id", links.map((l) => l.matchId));
  const seenCito = new Set((existing ?? []).map((r: any) => r.external_id));
  const seenMatch = new Set((existingByMatch ?? []).map((r: any) => r.entity_id));
  // Never re-point an existing link: a Cito id or a fixture already linked is left alone.
  const fresh = links.filter((l) => !seenCito.has(l.citoId) && !seenMatch.has(l.matchId));
  out.already = links.length - fresh.length;
  if (!fresh.length) return out;
  const { error: insErr } = await db.from("external_ids").upsert(fresh.map((l) => ({
    source_id: "cito", entity_type: "match", entity_id: l.matchId, external_id: l.citoId,
    source_url: sourceUrl, fetched_at: fetchedAt,
  })), { onConflict: "source_id,entity_type,external_id", ignoreDuplicates: true });
  if (insErr) { out.error = insErr.code === "PGRST204" || insErr.code === "23503" ? "migração 0100 pendente" : "gravação external_ids: " + (insErr.code ?? "erro"); return out; }
  out.inserted = fresh.length;
  return out;
}

async function linkedMap(db: Db, citoIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < citoIds.length; i += 200) {
    const { data } = await db.from("external_ids").select("entity_id,external_id").eq("source_id", "cito").eq("entity_type", "match")
      .in("external_id", citoIds.slice(i, i + 200));
    for (const r of data ?? []) out.set(r.external_id, r.entity_id);
  }
  return out;
}

/** Odds embedded in the schedule, for linked fixtures of the next 48h that have a Polymarket market (ticks in the last 6h). */
async function storeEmbeddedOdds(db: Db, series: CitoScheduled[], links: CitoLink[], sourceUrl: string, now: number): Promise<number> {
  const withOdds = series.filter((s) => s.odds.length && s.at - now <= 48 * H && s.at > now - 4 * H);
  if (!withOdds.length) return 0;
  const stored = await linkedMap(db, withOdds.map((s) => s.id));
  // Orientation comes from this run's link (`swapped`); a quote is kept only when this run's
  // link agrees with the stored external_ids row (a disagreement means "do not trust either").
  const thisRun = new Map(links.map((l) => [l.citoId, l]));
  const linked = new Map<string, string>();
  for (const [citoId, matchId] of stored) if (thisRun.get(citoId)?.matchId === matchId) linked.set(citoId, matchId);
  const matchIds = [...new Set(linked.values())];
  if (!matchIds.length) return 0;
  const [{ data: fixtures }, { data: ticks }] = await Promise.all([
    db.from("matches").select("id,status,scheduled_at").in("id", matchIds),
    db.from("polymarket_odds_ticks").select("match_id").in("match_id", matchIds).gte("observed_at", new Date(now - 6 * H).toISOString()).limit(2000),
  ]);
  const withMarket = new Set((ticks ?? []).map((t: any) => t.match_id));
  const byId = new Map((fixtures ?? []).map((m: any) => [m.id, m]));
  const rows: any[] = [];
  for (const s of withOdds) {
    const m: any = byId.get(linked.get(s.id) ?? "");
    if (!m || !withMarket.has(m.id) || !["upcoming", "postponed"].includes(m.status)) continue;
    const swapped = thisRun.get(s.id)!.swapped;
    for (const q of s.odds) {
      if (Date.parse(q.capturedAt) >= Date.parse(m.scheduled_at) + 4 * H) continue;
      rows.push({ cito_match_id: s.id, match_id: m.id, odds_key: q.oddsKey, provider: q.provider, market: q.market,
        team1_odds: q.team1Odds, team2_odds: q.team2Odds, team1_implied: q.team1Implied, team2_implied: q.team2Implied,
        best_bid: q.bestBid, best_ask: q.bestAsk, spread: q.spread, liquidity_usd: q.liquidityUsd, market_status: q.marketStatus,
        swapped, captured_at: q.capturedAt, scheduled_at: m.scheduled_at, source_url: sourceUrl });
    }
  }
  let inserted = 0;
  // One by one: the trigger refuses a fixture that started meanwhile without failing the others.
  for (const r of rows.slice(0, 120)) {
    const { error } = await db.from("cito_odds_observations").upsert(r, { onConflict: "cito_match_id,odds_key,captured_at", ignoreDuplicates: true });
    if (!error) inserted++;
  }
  return inserted;
}

// ------------------------------------------------------------------ 2. Pro collector

export async function runCitoProCollector(db: Db, now = Date.now(), deadline = now + 20_000): Promise<string> {
  const c = await import("./cito.server");
  // Flag off: nothing runs, nothing is read, nothing is sent.
  if (!c.citoProEnabled()) return "desligado";
  if (!c.hasCitoKey()) return "aguardando_chave";
  let tier: string | null = null;
  try { tier = (await c.citoQuota()).tier; } catch { return "erro: cota indisponível"; }
  if (!tier || !(CITO_PRO_TIERS as readonly string[]).includes(tier.toUpperCase())) return "aguardando_plano (" + (tier ?? "?") + ")";
  const started = now;
  const fixtures = await pageAll(() => db.from("matches").select("id,status,scheduled_at,team1_id,team2_id")
    .gte("scheduled_at", new Date(now - 14 * DAY).toISOString()).lte("scheduled_at", new Date(now + 48 * H).toISOString())
    .not("team1_id", "is", null).not("team2_id", "is", null).order("id"), 20_000);
  const ids = fixtures.map((m: any) => m.id);
  const citoOf = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("external_ids").select("entity_id,external_id").eq("source_id", "cito").eq("entity_type", "match").in("entity_id", ids.slice(i, i + 200));
    if (error) return "erro: external_ids " + (error.code ?? "");
    for (const r of data ?? []) citoOf.set(r.entity_id, r.external_id);
  }
  const linked: LinkedFixture[] = fixtures.filter((m: any) => citoOf.has(m.id)).map((m: any) => ({
    matchId: m.id, citoId: citoOf.get(m.id)!, at: Date.parse(m.scheduled_at), status: m.status, team1Id: m.team1_id, team2Id: m.team2_id }));
  if (!linked.length) return "0 vinculados";
  const citoIds = linked.map((f) => f.citoId);
  const [{ data: vetoRows, error: vErr }, { data: statRows, error: sErr }] = await Promise.all([
    db.from("cito_series_vetoes").select("cito_match_id").in("cito_match_id", citoIds),
    db.from("cito_map_player_stats").select("cito_match_id").in("cito_match_id", citoIds).limit(5000),
  ]);
  if (vErr || sErr) return "migração 0100 pendente";
  const hasVeto = new Set((vetoRows ?? []).map((r: any) => r.cito_match_id));
  const hasStats = new Set<string>((statRows ?? []).map((r: any) => r.cito_match_id));
  const recent = (await lastRun(db, CITO_COLLECT_JOB, undefined, 30)).filter((r) => now - Date.parse(r.started_at) < 2 * H);
  const tried = new Set<string>(recent.flatMap((r) => (Array.isArray(r.details?.statsTried) ? r.details.statsTried : [])));
  // A fixture's veto is asked at most every 30 min (<= 12 calls over the T-2h..T+4h window).
  const vetoTriedRecently = new Set<string>(recent.filter((r) => now - Date.parse(r.started_at) < CITO_VETO_EVERY_MS)
    .flatMap((r) => (Array.isArray(r.details?.vetoTried) ? r.details.vetoTried : [])));
  const upcomingTeams = new Set<string>(linked.filter((f) => f.at > now && f.at - now <= 48 * H).flatMap((f) => [f.team1Id, f.team2Id]));

  const d = { requests: 0, vetoes: { accepted: 0, rejected: {} as Record<string, number> }, stats: { series: 0, lines: 0 },
    statsTried: [] as string[], vetoTried: [] as string[], errors: [] as string[], stored: 0, remaining: null as number | null };
  const stop = () => Date.now() > deadline - 3_000;
  const call = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    if (stop()) return null;
    d.requests++;
    try { return await fn(); } catch (e) { d.errors.push(errCode(e)); return null; }
  };
  const halted = () => d.errors.some((e) => ["rate_limited", "paused", "quota_reserve", "minute_budget"].includes(e));

  for (const f of linked.filter((x) => vetoDue(x, now, hasVeto.has(x.citoId)) && !vetoTriedRecently.has(x.citoId))
    .sort((a, b) => a.at - b.at).slice(0, CITO_MAX_VETO_CALLS)) {
    if (halted()) break;
    d.vetoTried.push(f.citoId);
    const r = await call(() => c.citoProVeto(f.citoId, { reserve: CITO_AUTOMATIC_RESERVE }));
    if (!r) continue;
    d.remaining = r.quota.monthlyRemaining;
    const v = parseCitoVeto(r.data);
    if (!v || v.citoMatchId !== f.citoId) { d.vetoes.rejected["id"] = (d.vetoes.rejected["id"] ?? 0) + 1; continue; }
    const ok = vetoAcceptance(v);
    if (!ok.ok) { d.vetoes.rejected[ok.reason] = (d.vetoes.rejected[ok.reason] ?? 0) + 1; continue; }
    const { error } = await db.from("cito_series_vetoes").upsert({
      cito_match_id: v.citoMatchId, match_id: f.matchId, best_of: v.bestOf, cito_team1_id: v.team1Id, cito_team2_id: v.team2Id,
      series_status: v.seriesStatus ?? "unknown", steps: v.steps, veto_hash: createHash("sha256").update(vetoCanonical(v)).digest("hex"),
      provider_announced_at: v.announcedAt, kickoff_seen_at: new Date(f.at).toISOString(), source_url: r.sourceUrl,
    }, { onConflict: "cito_match_id,veto_hash", ignoreDuplicates: true });
    if (error) d.errors.push("veto_db_" + (error.code ?? "")); else { d.vetoes.accepted++; d.stored++; }
  }

  for (const f of statsQueue(linked, hasStats, tried, upcomingTeams, now, CITO_MAX_STATS_CALLS)) {
    if (halted()) break;
    d.statsTried.push(f.citoId);
    const r = await call(() => c.citoProMaps(f.citoId, { reserve: CITO_AUTOMATIC_RESERVE }));
    if (!r) continue;
    d.remaining = r.quota.monthlyRemaining;
    const lines = parseCitoMapLines(r.data, f.citoId);
    if (!lines.length) continue;
    const rows = mapLineRows(lines, f, r.sourceUrl);
    const { error } = await db.from("cito_map_player_stats").upsert(rows, { onConflict: "cito_map_id,cito_player_id", ignoreDuplicates: true });
    if (error) d.errors.push("stats_db_" + (error.code ?? "")); else { d.stats.series++; d.stats.lines += rows.length; d.stored += rows.length; }
  }
  const status = d.errors.length ? "partial" : "success";
  await logRun(db, CITO_COLLECT_JOB, status, started, d, d.errors.length ? d.errors.slice(0, 5).join(", ") : null);
  return `veto ${d.vetoes.accepted}; mapas ${d.stats.series} (${d.stats.lines} linhas); req ${d.requests}` + (d.errors.length ? `; erros ${d.errors.slice(0, 3).join(",")}` : "");
}

/** Monthly requests the free veto collector never touches (the daily link job needs its own). */
export const CITO_FREE_VETO_RESERVE = 30;
/**
 * Free-plan veto collector (2026-11-10; `freeVetoDue`). Runs only while CITO_PRO_ENABLED is
 * off (the Pro collector covers the same fixtures otherwise). Same storage and acceptance
 * rule as Pro: `cito_series_vetoes`, `vetoAcceptance`, `known_at` = our server clock.
 * Evaluation only: nothing here feeds a pick, gate, stake or model (R50).
 */
export async function runCitoFreeVeto(db: Db, now = Date.now(), deadline = now + 10_000): Promise<string> {
  const c = await import("./cito.server");
  if (c.citoProEnabled()) return "pro ligado";
  if (!c.hasCitoKey()) return "aguardando_chave";
  // Only fixtures inside the two request windows are read (kickoff from 45 min ago to 12 min ahead).
  const { data: fixtures, error: fErr } = await db.from("matches").select("id,status,scheduled_at,team1_id,team2_id")
    .gte("scheduled_at", new Date(now - 45 * 60_000).toISOString()).lte("scheduled_at", new Date(now + 12 * 60_000).toISOString())
    .not("team1_id", "is", null).not("team2_id", "is", null).limit(200);
  if (fErr) return "erro: matches " + (fErr.code ?? "");
  if (!fixtures?.length) return "0 na janela";
  const { data: links, error: lErr } = await db.from("external_ids").select("entity_id,external_id")
    .eq("source_id", "cito").eq("entity_type", "match").in("entity_id", fixtures.map((m: any) => m.id));
  if (lErr) return "erro: external_ids " + (lErr.code ?? "");
  const citoOf = new Map<string, string>((links ?? []).map((r: any) => [r.entity_id, r.external_id]));
  const linked: LinkedFixture[] = fixtures.filter((m: any) => citoOf.has(m.id)).map((m: any) => ({
    matchId: m.id, citoId: citoOf.get(m.id)!, at: Date.parse(m.scheduled_at), status: m.status, team1Id: m.team1_id, team2Id: m.team2_id }));
  if (!linked.length) return "0 vinculados na janela";
  const { data: vetoRows, error: vErr } = await db.from("cito_series_vetoes").select("cito_match_id").in("cito_match_id", linked.map((f) => f.citoId));
  if (vErr) return "migração 0100 pendente";
  const hasVeto = new Set((vetoRows ?? []).map((r: any) => r.cito_match_id));
  const recent = (await lastRun(db, CITO_COLLECT_JOB, undefined, 60)).filter((r) => r.details?.mode === "free" && now - Date.parse(r.started_at) < 24 * H);
  const triedToday = recent.flatMap((r) => (Array.isArray(r.details?.vetoTried) ? (r.details.vetoTried as string[]) : []));
  const triesOf = (id: string) => triedToday.filter((x) => x === id).length;
  const due = linked.filter((f) => freeVetoDue(f, now, hasVeto.has(f.citoId), triesOf(f.citoId))).sort((a, b) => a.at - b.at);
  if (!due.length) return "nada a pedir";
  let quota;
  try { quota = await c.citoQuota(); } catch { return "erro: cota indisponível"; }
  const budget = freeVetoDailyBudget(quota.remaining, CITO_FREE_VETO_RESERVE, quota.resetsAt, now) - triedToday.length;
  if (budget <= 0) return `cota do dia usada (restam ${quota.remaining ?? "?"} no mês)`;
  const started = now;
  const d = { mode: "free", requests: 0, vetoes: { accepted: 0, rejected: {} as Record<string, number> }, vetoTried: [] as string[],
    errors: [] as string[], stored: 0, remaining: quota.remaining as number | null };
  for (const f of due.slice(0, Math.min(budget, 3))) {
    if (Date.now() > deadline - 3_000) break;
    d.vetoTried.push(f.citoId); d.requests++;
    let r;
    if (!/^[A-Za-z0-9_-]{3,60}$/.test(f.citoId)) { d.errors.push("bad_id"); continue; }
    try { r = await c.citoProRequest("/cs2/matches/" + f.citoId + "/veto", { reserve: CITO_FREE_VETO_RESERVE, requirePro: false }); }
    catch (e) { d.errors.push(errCode(e)); if (["rate_limited", "paused", "quota_reserve", "minute_budget"].includes(errCode(e))) break; continue; }
    d.remaining = r.quota.monthlyRemaining;
    const v = parseCitoVeto(r.data);
    if (!v || v.citoMatchId !== f.citoId) { d.vetoes.rejected["id"] = (d.vetoes.rejected["id"] ?? 0) + 1; continue; }
    const ok = vetoAcceptance(v);
    if (!ok.ok) { d.vetoes.rejected[ok.reason] = (d.vetoes.rejected[ok.reason] ?? 0) + 1; continue; }
    const { error } = await db.from("cito_series_vetoes").upsert({
      cito_match_id: v.citoMatchId, match_id: f.matchId, best_of: v.bestOf, cito_team1_id: v.team1Id, cito_team2_id: v.team2Id,
      series_status: v.seriesStatus ?? "unknown", steps: v.steps, veto_hash: createHash("sha256").update(vetoCanonical(v)).digest("hex"),
      provider_announced_at: v.announcedAt, kickoff_seen_at: new Date(f.at).toISOString(), source_url: r.sourceUrl,
    }, { onConflict: "cito_match_id,veto_hash", ignoreDuplicates: true });
    if (error) d.errors.push("veto_db_" + (error.code ?? "")); else { d.vetoes.accepted++; d.stored++; }
  }
  await logRun(db, CITO_COLLECT_JOB, d.errors.length ? "partial" : "success", started, d, d.errors.length ? d.errors.slice(0, 5).join(", ") : null);
  return `veto grátis ${d.vetoes.accepted}/${d.requests}` + (d.errors.length ? `; erros ${d.errors.slice(0, 3).join(",")}` : "") + `; restam ${d.remaining ?? "?"}`;
}

/**
 * Free-plan post-game collector (2026-11-10): per-map player lines of linked fixtures that
 * finished in the last 3 days (who really played, on which maps, with which numbers). One
 * request per series, only with what the veto leaves of the day's budget (`freeStatsBudget`).
 * Same table and reader as Pro (`cito_map_player_stats`, `citoLinesAsOf`, 24h embargo).
 */
export async function runCitoFreeStats(db: Db, now = Date.now(), deadline = now + 10_000): Promise<string> {
  const c = await import("./cito.server");
  if (c.citoProEnabled()) return "pro ligado";
  if (!c.hasCitoKey()) return "aguardando_chave";
  const recent = (await lastRun(db, CITO_COLLECT_JOB, undefined, 80)).filter((r) => r.details?.mode === "free" && now - Date.parse(r.started_at) < 24 * H);
  const count = (key: string) => recent.reduce((n, r) => n + (Array.isArray(r.details?.[key]) ? r.details[key].length : 0), 0);
  const triedStats = new Set<string>(recent.flatMap((r) => (Array.isArray(r.details?.statsTried) ? (r.details.statsTried as string[]) : [])));
  let quota;
  try { quota = await c.citoQuota(); } catch { return "erro: cota indisponível"; }
  const daily = freeVetoDailyBudget(quota.remaining, CITO_FREE_VETO_RESERVE, quota.resetsAt, now);
  const budget = freeStatsBudget(daily, count("vetoTried"), count("statsTried"), new Date(now).getUTCHours());
  if (budget <= 0) return "sem sobra de cota hoje";
  const { data: fixtures, error: fErr } = await db.from("matches").select("id,status,scheduled_at,team1_id,team2_id")
    .eq("status", "finished").gte("scheduled_at", new Date(now - 3 * DAY).toISOString()).lte("scheduled_at", new Date(now - H).toISOString())
    .not("team1_id", "is", null).not("team2_id", "is", null).order("scheduled_at", { ascending: false }).limit(400);
  if (fErr) return "erro: matches " + (fErr.code ?? "");
  if (!fixtures?.length) return "0 terminados";
  const ids = fixtures.map((m: any) => m.id);
  const citoOf = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("external_ids").select("entity_id,external_id").eq("source_id", "cito").eq("entity_type", "match").in("entity_id", ids.slice(i, i + 200));
    if (error) return "erro: external_ids " + (error.code ?? "");
    for (const r of data ?? []) citoOf.set(r.entity_id, r.external_id);
  }
  const linked: LinkedFixture[] = fixtures.filter((m: any) => citoOf.has(m.id)).map((m: any) => ({
    matchId: m.id, citoId: citoOf.get(m.id)!, at: Date.parse(m.scheduled_at), status: m.status, team1Id: m.team1_id, team2Id: m.team2_id }));
  if (!linked.length) return "0 vinculados terminados";
  const { data: statRows, error: sErr } = await db.from("cito_map_player_stats").select("cito_match_id").in("cito_match_id", linked.map((f) => f.citoId)).limit(5000);
  if (sErr) return "migração 0100 pendente";
  const have = new Set<string>((statRows ?? []).map((r: any) => r.cito_match_id));
  const queue = linked.filter((f) => !have.has(f.citoId) && !triedStats.has(f.citoId) && /^[A-Za-z0-9_-]{3,60}$/.test(f.citoId)).slice(0, Math.min(budget, 2));
  if (!queue.length) return "nada a pedir";
  const started = now;
  const d = { mode: "free", requests: 0, stats: { series: 0, lines: 0 }, statsTried: [] as string[], errors: [] as string[], stored: 0, remaining: quota.remaining as number | null };
  for (const f of queue) {
    if (Date.now() > deadline - 3_000) break;
    d.statsTried.push(f.citoId); d.requests++;
    let r;
    try { r = await c.citoProRequest("/cs2/matches/" + f.citoId + "/maps", { reserve: CITO_FREE_VETO_RESERVE, requirePro: false }); }
    catch (e) { d.errors.push(errCode(e)); if (["rate_limited", "paused", "quota_reserve", "minute_budget"].includes(errCode(e))) break; continue; }
    d.remaining = r.quota.monthlyRemaining;
    const lines = parseCitoMapLines(r.data, f.citoId);
    if (!lines.length) continue;
    const rows = mapLineRows(lines, f, r.sourceUrl);
    const { error } = await db.from("cito_map_player_stats").upsert(rows, { onConflict: "cito_map_id,cito_player_id", ignoreDuplicates: true });
    if (error) d.errors.push("stats_db_" + (error.code ?? "")); else { d.stats.series++; d.stats.lines += rows.length; d.stored += rows.length; }
  }
  await logRun(db, CITO_COLLECT_JOB, d.errors.length ? "partial" : "success", started, d, d.errors.length ? d.errors.slice(0, 5).join(", ") : null);
  return `mapas grátis ${d.stats.series}/${d.requests} (${d.stats.lines} linhas)` + (d.errors.length ? `; erros ${d.errors.slice(0, 3).join(",")}` : "") + `; restam ${d.remaining ?? "?"}`;
}

