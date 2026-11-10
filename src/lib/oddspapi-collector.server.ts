/**
 * OddsPapi free collector (rules in engine/oddspapi.ts, tables in migration 0172). One step of
 * the research job, idle without ODDSPAPI_API_KEY. Inside 250 requests a month:
 *   1. once a day, ONE fixtures list of the last 24 h links the provider's fixtures to ours
 *      (same two teams, start within 3 h; ambiguity never links);
 *   2. each run, ONE finished linked fixture gets ONE `/v4/historical-odds` request
 *      (Pinnacle, bet365, one .bet.br book): the whole pre-kickoff history of the winner price.
 * Every request is logged in `oddspapi_requests`, where the monthly quota is counted.
 * Evaluation only (closing price / CLV): odds never feed a pick model (R04).
 */
import {
  ODDSPAPI_BOOKMAKERS, ODDSPAPI_SPORT_CS2, linkOddspapiFixtures, oddspapiBudgetToday, oddspapiHistoryQueue,
  parseOddspapiFixtures, parseOddspapiHistory, type OurFixture, type PendingHistory,
} from "./engine/oddspapi";

type Db = any;
const H = 3600_000;
const secondIso = (t: number) => new Date(Math.floor(t / 1000) * 1000).toISOString().replace(".000Z", "Z");
/** One history request per run (the job runs every 5 min): two in a row got HTTP 429 from the
 * provider on the first production run (2026-11-10). */
const MAX_HISTORY_PER_RUN = 1;

export async function runOddspapiCollector(db: Db, now = Date.now(), deadline = now + 20_000,
  deps?: { fetchJson?: (path: string) => Promise<{ status: number; json: unknown | null }>; hasKey?: () => boolean; keyOf?: (name: string) => string; ourKey?: (name: string) => string }): Promise<string> {
  const api = await import("./providers/oddspapi.server");
  if (!(deps?.hasKey ?? api.hasOddspapiKey)()) return "aguardando_chave";
  const fetchJson = deps?.fetchJson ?? ((p: string) => api.oddspapiJson(p));

  const monthStart = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1)).toISOString();
  const { data: reqs, error: rErr } = await db.from("oddspapi_requests").select("kind,fixture_ref,http_status,items,requested_at")
    .gte("requested_at", monthStart).order("requested_at", { ascending: false }).limit(400);
  if (rErr) return "migração 0172 pendente";
  const requests = (reqs ?? []) as Array<{ kind: string; fixture_ref: string | null; http_status: number; items: number; requested_at: string }>;
  const dayStart = Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
  const usedToday = requests.filter((r) => Date.parse(r.requested_at) >= dayStart).length;
  let budget = oddspapiBudgetToday(requests.length, usedToday, now);
  const log = async (kind: "fixtures" | "historical", status: number, items: number, fixtureRef?: string, matchId?: string) => {
    budget--;
    const { error } = await db.from("oddspapi_requests").insert({ kind, http_status: status, items, fixture_ref: fixtureRef ?? null, match_id: matchId ?? null });
    if (error) throw new Error("oddspapi_requests " + (error.code ?? error.message ?? ""));
  };
  const out: string[] = [];

  // 1. Daily fixtures list (only when there is budget for it AND for at least one history).
  const lastList = requests.find((r) => r.kind === "fixtures");
  const noTime = () => Date.now() > deadline - 16_000; // one request may take 15 s; the next run retries
  if ((!lastList || now - Date.parse(lastList.requested_at) >= 23 * H) && budget >= 2) {
    if (noTime()) return "adiado (tempo)";
    const from = secondIso(now - 26 * H), to = secondIso(now - 2 * H);
    const { data: ours, error: mErr } = await db.from("matches").select("id,scheduled_at,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .gte("scheduled_at", new Date(now - 29 * H).toISOString()).lte("scheduled_at", new Date(now + H).toISOString())
      .in("status", ["finished", "live"]).not("team1_id", "is", null).not("team2_id", "is", null).limit(300);
    if (mErr) return "erro: matches " + (mErr.code ?? "");
    const path = `/v4/fixtures?sportId=${ODDSPAPI_SPORT_CS2}&from=${from}&to=${to}`;
    const r = await fetchJson(path);
    const theirs = parseOddspapiFixtures(r.json);
    await log("fixtures", r.status, theirs.length);
    if (r.status !== 200 || r.json === null) out.push(`lista: HTTP ${r.status}`);
    else {
      let theirKey = deps?.keyOf, ourKey = deps?.ourKey;
      if (!theirKey || !ourKey) {
        const md = await import("./polymarket/market-data");
        const aliases = await (await import("./polymarket/market-data.server")).loadPolymarketAliases();
        theirKey = theirKey ?? ((name: string) => md.labelKey(name, aliases));
        ourKey = ourKey ?? ((name: string) => md.normalizedTeam(name));
      }
      const mine: OurFixture[] = (ours ?? []).filter((m: any) => m.team1?.name && m.team2?.name && m.scheduled_at)
        .map((m: any) => ({ id: m.id, team1Name: m.team1.name, team2Name: m.team2.name, scheduledAt: m.scheduled_at }));
      const linked = linkOddspapiFixtures(theirs, mine, theirKey, ourKey);
      if (linked.links.length) {
        const { error } = await db.from("oddspapi_fixture_links").upsert(linked.links.map((l) => ({
          match_id: l.matchId, fixture_ref: l.fixture.fixtureId, participant1_name: l.fixture.participant1Name, participant2_name: l.fixture.participant2Name,
          swapped: l.swapped, start_time: l.fixture.startTime, true_start_time: l.fixture.trueStartTime, tournament_ref: l.fixture.tournamentId,
          source_url: api.oddspapiSourceUrl(path),
        })), { onConflict: "match_id", ignoreDuplicates: true });
        if (error) return "erro: vínculos " + (error.code ?? "");
      }
      out.push(`lista: ${theirs.length} da fonte, ${linked.links.length} vinculados, ${linked.unmatched} sem par, ${linked.ambiguous} ambíguos`);
    }
  }

  // 2. Price history of finished linked fixtures (fixtures with an official pick first).
  if (budget <= 0) return (out.length ? out.join("; ") + "; " : "") + "cota do dia usada";
  const { data: links, error: lErr } = await db.from("oddspapi_fixture_links").select("match_id,fixture_ref,swapped,start_time,true_start_time")
    .gte("fetched_at", new Date(now - 4 * 24 * H).toISOString()).order("fetched_at", { ascending: false }).limit(200);
  if (lErr) return "erro: vínculos " + (lErr.code ?? "");
  if (!links?.length) return out.length ? out.join("; ") : "nada vinculado";
  const ids = links.map((l: any) => l.match_id);
  const [{ data: ms, error: e1 }, { data: ops, error: e2 }] = await Promise.all([
    db.from("matches").select("id,status,scheduled_at").in("id", ids),
    db.from("pregame_opinions").select("match_id").in("match_id", ids).not("picked_team_id", "is", null),
  ]);
  if (e1 || e2) return "erro: leitura " + ((e1 ?? e2).code ?? "");
  const matchOf = new Map<string, any>((ms ?? []).map((m: any) => [m.id, m]));
  const picked = new Set<string>((ops ?? []).map((o: any) => o.match_id));
  const histOf = (ref: string) => requests.filter((r) => r.kind === "historical" && r.fixture_ref === ref);
  const pending: PendingHistory[] = links.map((l: any) => {
    // A 429 (asked too fast) says nothing about the fixture: it spends quota, not one of its tries.
    const m = matchOf.get(l.match_id), tries = histOf(l.fixture_ref).filter((t) => t.http_status !== 429);
    return { matchId: l.match_id, fixtureRef: l.fixture_ref, finished: m?.status === "finished", hasPick: picked.has(l.match_id),
      startedAt: Date.parse(m?.scheduled_at ?? l.start_time), tries: tries.length, done: tries.some((t) => t.http_status === 200) };
  });
  const queue = oddspapiHistoryQueue(pending, Math.min(MAX_HISTORY_PER_RUN, budget));
  let points = 0, dropped = 0, asked = 0;
  for (const q of queue) {
    if (noTime()) { out.push("adiado (tempo)"); break; }
    const link = links.find((l: any) => l.match_id === q.matchId)!, m = matchOf.get(q.matchId);
    const path = `/v4/historical-odds?fixtureId=${q.fixtureRef}&bookmakers=${ODDSPAPI_BOOKMAKERS.join(",")}`;
    const r = await fetchJson(path);
    asked++;
    // Pre-kickoff only: the earliest of our start and the provider's real (or planned) start.
    const cutoff = Math.min(Date.parse(m.scheduled_at), Date.parse(link.true_start_time ?? link.start_time));
    const parsed = r.status === 200 && r.json !== null ? parseOddspapiHistory(r.json, link.swapped === true, cutoff) : { points: [], dropped: 0 };
    await log("historical", r.status === 200 && r.json === null ? 0 : r.status, parsed.points.length, q.fixtureRef, q.matchId);
    if (r.status === 429) { out.push("limite de velocidade da fonte (429)"); break; }
    if (!parsed.points.length) continue;
    for (let i = 0; i < parsed.points.length; i += 500) {
      const { error } = await db.from("oddspapi_price_points").upsert(parsed.points.slice(i, i + 500).map((p) => ({
        match_id: q.matchId, fixture_ref: q.fixtureRef, bookmaker: p.bookmaker, observed_at: p.observedAt, team1_price: p.team1Price, team2_price: p.team2Price,
        active: p.active, swapped: link.swapped === true, scheduled_at: new Date(cutoff).toISOString(), source_url: api.oddspapiSourceUrl(path),
      })), { onConflict: "match_id,bookmaker,observed_at", ignoreDuplicates: true });
      if (error) throw new Error("oddspapi_price_points " + (error.code ?? error.message ?? ""));
    }
    points += parsed.points.length;
    dropped += parsed.dropped;
  }
  out.push(asked ? `histórico: ${asked} jogos, ${points} pontos${dropped ? `, ${dropped} acima do teto` : ""}` : "histórico: nada a pedir");
  return out.join("; ");
}
