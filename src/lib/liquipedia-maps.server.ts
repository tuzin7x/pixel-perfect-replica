/**
 * Liquipedia map-result collector (official MediaWiki API only, shared DB gate,
 * gzip + contact User-Agent via LiquipediaProvider, >= 2s between responses,
 * Retry-After honoured). Discovers recent S/A/B-tier tournament pages, their
 * subpages, and stores finished maps per series. Never HTML, never action=parse.
 * Source attribution: Liquipedia contributors, CC BY-SA 3.0.
 */
import { LiquipediaProvider } from "@/lib/providers/liquipedia.server";
import { parseLiquipediaMatches, LIQUIPEDIA_MAPS_PARSER_VERSION } from "@/lib/providers/liquipedia-matches";
import { canonicalTeamNames, canonicalFromMainspace, TEAMSHORT_PREFIX } from "@/lib/providers/liquipedia-aliases";
import { inYearWindow, pickTournamentTitle, tournamentSearchQuery } from "@/lib/providers/liquipedia-tournaments";

type Db = any;
const DAY = 86400_000;
/** C-tier added 2026-11-06 (owner-approved big update): most fixtures without a
 * pick are tier C/D, so their teams need map history too. The fetch queue is
 * still ordered S > A > B > C, so top-tier refreshes are never starved. */
const TIER_CATEGORIES = [["S", "S-Tier Tournaments"], ["A", "A-Tier Tournaments"], ["B", "B-Tier Tournaments"], ["C", "C-Tier Tournaments"]] as const;
const TIER_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };
const DISCOVERY_EVERY_MS = 6 * 3600_000;
const REFETCH_AFTER_MS = 20 * 3600_000;
const KEEP_DAYS = 200;
const EMPTY_REFETCH_MS = 72 * 3600_000;
/** Tournaments with a series in the last 3 days are re-read every 45 min. */
const ONGOING_DAYS = 3;
const ONGOING_REFETCH_MS = 45 * 60_000;
const CONTENT_BATCH = 4;
/** PandaScore S/A tournaments searched on Liquipedia per run (1 request each). */
const LINK_PER_RUN = 3;
const LINK_LOOKBACK_DAYS = 180;

export type MapCollectionResult = { requests: number; discovered: number; pagesFetched: number; matches: number; maps: number; aliasesResolved?: number;
  status: "success" | "partial" | "skipped" | "error"; message: string; sample?: string; vetoSample?: string; vetoes?: number };

const validTitle = (t: unknown): t is string => typeof t === "string" && t.length > 0 && t.length <= 200 && !/[#<>{}\[\]|\r\n]/.test(t);

export async function collectLiquipediaMaps(db: Db, opts: { deadline: number; maxRequests?: number; ongoingOnly?: boolean }): Promise<MapCollectionResult> {
  const res: MapCollectionResult = { requests: 0, discovered: 0, pagesFetched: 0, matches: 0, maps: 0, status: "success", message: "" };
  if (opts.deadline - Date.now() < 4_000) return { ...res, status: "skipped", message: "Sem tempo para a coleta de mapas." };
  const lp = new LiquipediaProvider(db, { deadline: opts.deadline, maxRequests: opts.maxRequests ?? 4 });
  try {
    const { data: aliasRows } = await db.from("liquipedia_team_aliases").select("short_name,canonical_name").limit(5000);
    const alias = new Map<string, string>((aliasRows ?? []).map((r: any) => [r.short_name, r.canonical_name]));
    const canon = (n: string) => alias.get(n) ?? n;
    // 1) Discovery of recent tier pages (cheap, every 6h).
    const { data: last } = await db.from("liquipedia_map_pages").select("discovered_at").order("discovered_at", { ascending: false }).limit(1);
    const lastAt = last?.[0]?.discovered_at ? Date.parse(last[0].discovered_at) : 0;
    const { count: dueCount } = await db.from("liquipedia_map_pages").select("title", { count: "exact", head: true }).is("last_fetched_at", null);
    if (!opts.ongoingOnly && (Date.now() - lastAt > DISCOVERY_EVERY_MS || !dueCount)) {
      for (const [tier, cat] of TIER_CATEGORIES) {
        if (lp.requests >= (opts.maxRequests ?? 4) - 1) break;
        // Category timestamps reflect recategorisation, not the event date: keep only
        // titles naming the current or previous year (future/old events are skipped).
        const q = await lp.query({ list: "categorymembers", cmtitle: "Category:" + cat, cmnamespace: "0", cmsort: "timestamp", cmdir: "desc", cmlimit: "500", cmprop: "title|timestamp" });
        const year = new Date().getUTCFullYear();
        const rows = (q.query?.categorymembers ?? []).filter((m: any) => validTitle(m.title) && inYearWindow(m.title, year))
          .map((m: any) => ({ title: m.title, tier, parent_title: null }));
        if (rows.length) {
          const { error } = await db.from("liquipedia_map_pages").upsert(rows, { onConflict: "title", ignoreDuplicates: true });
          if (error) throw new Error("Falha ao registrar páginas de campeonatos.");
          res.discovered += rows.length;
        }
      }
    }
    // 1b) Aim at the events our fixtures actually come from: search Liquipedia for
    //     PandaScore S/A tournaments of the last 180 days not linked yet.
    if (!opts.ongoingOnly && lp.requests < (opts.maxRequests ?? 4) - 1) {
      const since = new Date(Date.now() - LINK_LOOKBACK_DAYS * DAY).toISOString();
      const { data: recentT } = await db.from("matches").select("scheduled_at,tournament:tournaments(name,tier)")
        .gte("scheduled_at", since).not("tournament_id", "is", null).order("scheduled_at", { ascending: false }).limit(5000);
      const names = new Map<string, string>();
      for (const m of recentT ?? []) {
        const t = (m as any).tournament;
        if (t?.name && ["s", "a", "b"].includes(String(t.tier ?? "").toLowerCase()) && !names.has(t.name)) names.set(t.name, String(t.tier).toUpperCase());
      }
      // Linked names are done; unlinked ones are retried after 12h.
      const { data: linked } = await db.from("liquipedia_tournament_links").select("pandascore_name,liquipedia_title,searched_at").in("pandascore_name", [...names.keys()].slice(0, 300));
      const done = new Set((linked ?? []).filter((r: any) => r.liquipedia_title || Date.parse(r.searched_at) > Date.now() - 12 * 3600_000).map((r: any) => r.pandascore_name));
      for (const [name, tier] of [...names].filter(([n]) => !done.has(n)).slice(0, LINK_PER_RUN)) {
        if (lp.requests >= (opts.maxRequests ?? 4) - 1) break;
        const q = await lp.query({ list: "search", srsearch: tournamentSearchQuery(name), srnamespace: "0", srlimit: "20", srprop: "" });
        const titles = (q.query?.search ?? []).map((r: any) => r.title).filter(validTitle);
        const title = pickTournamentTitle(name, titles);
        await db.from("liquipedia_tournament_links").upsert({ pandascore_name: name, tier, liquipedia_title: title, searched_at: new Date().toISOString(), candidates: titles.slice(0, 10) });
        if (title) {
          await db.from("liquipedia_map_pages").upsert([{ title, tier, parent_title: null }], { onConflict: "title", ignoreDuplicates: true });
          res.discovered += 1;
        }
      }
    }
    // 2) Fetch due pages' content (batched), store maps, enqueue subpages from links.
    const now = Date.now();
    // Ongoing events first (fast refresh), then the regular queue.
    const { data: ongoing } = await db.from("liquipedia_map_pages").select("title,tier,last_fetched_at,matches_found")
      .gt("latest_match_at", new Date(now - ONGOING_DAYS * DAY).toISOString())
      .lt("last_fetched_at", new Date(now - ONGOING_REFETCH_MS).toISOString())
      .order("last_fetched_at", { ascending: true }).limit(8);
    const { data: dueRaw, error: dueErr } = opts.ongoingOnly ? { data: [], error: null } : await db.from("liquipedia_map_pages").select("title,tier,last_fetched_at,matches_found")
      .or(`last_fetched_at.is.null,last_fetched_at.lt.${new Date(now - REFETCH_AFTER_MS).toISOString()}`)
      .gt("discovered_at", new Date(now - KEEP_DAYS * DAY).toISOString())
      .or("last_status.is.null,last_status.neq.old")
      .order("last_fetched_at", { ascending: true, nullsFirst: true }).limit(60);
    if (dueErr) throw new Error("Falha ao ler a fila de páginas.");
    // Pages that had no finished series (future brackets) are re-read every 72h only.
    const seenT = new Set((ongoing ?? []).map((o: any) => o.title));
    const regular = ((dueRaw ?? []) as any[]).filter((d: any) => !seenT.has(d.title))
      .sort((x: any, y: any) => (TIER_RANK[x.tier] ?? 9) - (TIER_RANK[y.tier] ?? 9));
    const due = [...(ongoing ?? []), ...regular];
    const ready = due.filter((d: any) => !d.last_fetched_at || d.matches_found > 0 ||
      Date.parse(d.last_fetched_at) < now - EMPTY_REFETCH_MS);
    for (let i = 0; i < ready.length && lp.requests < (opts.maxRequests ?? 4); i += CONTENT_BATCH) {
      const batch = ready.slice(i, i + CONTENT_BATCH);
      const q = await lp.query({ titles: batch.map((b: any) => b.title).join("|"), prop: "revisions|links", rvprop: "ids|content", rvslots: "main",
        plnamespace: "0", pllimit: "max" });
      for (const page of q.query?.pages ?? []) {
        const meta = batch.find((b: any) => b.title === page.title);
        if (!meta) continue;
        const rev = page.revisions?.[0]; const content = rev?.slots?.main?.content;
        const fetchedAt = new Date().toISOString();
        if ("missing" in page || typeof content !== "string") {
          await db.from("liquipedia_map_pages").update({ last_fetched_at: fetchedAt, last_status: "missing" }).eq("title", page.title);
          continue;
        }
        const matches = parseLiquipediaMatches(content);
        if (!matches.length && /\{\{\s*Match\s*\|/.test(content) && !res.sample) {
          const at = content.search(/\{\{\s*Match\s*\|/); res.sample = content.slice(at, at + 900);
        }
        if (!res.vetoSample && matches.length && !matches.some(m => m.vetoes.length)) {
          const at = content.search(/veto/i);
          if (at >= 0) res.vetoSample = content.slice(Math.max(0, at - 200), at + 700);
        }
        const sourceUrl = `https://liquipedia.net/counterstrike/index.php?curid=${page.pageid}&oldid=${rev.revid}`;
        const rows = matches.filter(m => m.playedAt && Date.parse(m.playedAt) > Date.now() - KEEP_DAYS * DAY).flatMap(m => m.maps.map(x => ({ page_title: page.title, match_key: m.key, played_at: m.playedAt,
          team1_name: canon(m.team1), team2_name: canon(m.team2), best_of: m.bestOf, map_index: x.index, map_name: x.name, score1: x.score1, score2: x.score2,
          revision_id: String(rev.revid), source_url: sourceUrl, parser_version: LIQUIPEDIA_MAPS_PARSER_VERSION, fetched_at: fetchedAt })));
        for (let k = 0; k < rows.length; k += 200) {
          const { error } = await db.from("liquipedia_map_results").upsert(rows.slice(k, k + 200), { onConflict: "page_title,match_key,map_index" });
          if (error) throw new Error("Falha ao gravar resultados de mapas.");
        }
        const vetoRows = matches.filter(m => m.playedAt && Date.parse(m.playedAt) > Date.now() - KEEP_DAYS * DAY).flatMap(m => m.vetoes.map(v => ({
          page_title: page.title, match_key: m.key, played_at: m.playedAt, team_name: canon(v.team === 1 ? m.team1 : m.team2),
          opponent_name: canon(v.team === 1 ? m.team2 : m.team1), action: v.action, map_name: v.map, round: v.round, fetched_at: fetchedAt })));
        res.vetoes = (res.vetoes ?? 0) + vetoRows.length;
        for (let k = 0; k < vetoRows.length; k += 200) {
          const { error } = await db.from("liquipedia_map_vetoes").upsert(vetoRows.slice(k, k + 200), { onConflict: "page_title,match_key,team_name,round,action" });
          if (error && !["42P01", "PGRST205"].includes(error.code ?? "")) throw new Error("Falha ao gravar vetos de mapas.");
        }
        // Subpages of this tournament (e.g. "/Group_Stage", "/Playoffs") join the queue.
        const subs = (page.links ?? []).map((l: any) => l.title).filter((t: unknown) => validTitle(t) && (t as string).startsWith(page.title + "/"))
          .slice(0, 20).map((t: string) => ({ title: t, tier: meta.tier, parent_title: page.title }));
        if (subs.length) await db.from("liquipedia_map_pages").upsert(subs, { onConflict: "title", ignoreDuplicates: true });
        // Events whose newest series is older than the window are never re-read.
        const newest = Math.max(0, ...matches.map(m => (m.playedAt ? Date.parse(m.playedAt) : 0)));
        const old = matches.length > 0 && newest < Date.now() - KEEP_DAYS * DAY;
        await db.from("liquipedia_map_pages").update({ last_fetched_at: fetchedAt, page_id: String(page.pageid), revision_id: String(rev.revid),
          matches_found: matches.length, last_status: old ? "old" : "ok", latest_match_at: newest ? new Date(newest).toISOString() : null }).eq("title", page.title);
        res.pagesFetched++; res.matches += matches.length; res.maps += rows.length;
      }
    }
    // 3) Resolve team-template short names ("fnc" -> "fnatic"), 50 per request,
    //    and re-key stored rows. Unresolvable names are stored as themselves.
    if (lp.requests < (opts.maxRequests ?? 4)) {
      const { data: recent } = await db.from("liquipedia_map_results").select("team1_name,team2_name").order("fetched_at", { ascending: false }).limit(3000);
      const known = new Set([...alias.keys(), ...alias.values()]);
      const todo = [...new Set((recent ?? []).flatMap((r: any) => [r.team1_name, r.team2_name]))]
        .filter((n): n is string => typeof n === "string" && !known.has(n) && n.length <= 80 && !/[#<>{}\[\]|]/.test(n)).slice(0, 50);
      if (todo.length) {
        const q = await lp.query({ titles: todo.map(n => TEAMSHORT_PREFIX + n).join("|"), redirects: "1", prop: "info" });
        const found = canonicalTeamNames(q, todo);
        const rest = todo.filter(n => !found.has(n));
        if (rest.length && lp.requests < (opts.maxRequests ?? 4)) {
          const q2 = await lp.query({ titles: rest.map(n => n.toUpperCase()).join("|"), redirects: "1", prop: "pageprops", ppprop: "disambiguation" });
          for (const [k, v] of canonicalFromMainspace(q2, rest)) found.set(k, v);
        }
        const rows = todo.map(n => ({ short_name: n, canonical_name: found.get(n) ?? n }));
        const { error } = await db.from("liquipedia_team_aliases").upsert(rows, { onConflict: "short_name" });
        if (error) throw new Error("Falha ao gravar apelidos de equipes.");
        for (const r of rows) if (r.canonical_name !== r.short_name) {
          await db.from("liquipedia_map_results").update({ team1_name: r.canonical_name }).eq("team1_name", r.short_name);
          await db.from("liquipedia_map_results").update({ team2_name: r.canonical_name }).eq("team2_name", r.short_name);
          await db.from("liquipedia_map_vetoes").update({ team_name: r.canonical_name }).eq("team_name", r.short_name);
          await db.from("liquipedia_map_vetoes").update({ opponent_name: r.canonical_name }).eq("opponent_name", r.short_name);
        }
        res.aliasesResolved = found.size;
      }
    }
    res.message = `Mapas Liquipedia: ${res.pagesFetched} páginas lidas, ${res.matches} séries, ${res.maps} mapas.`;
  } catch (e) {
    res.status = res.pagesFetched || res.discovered ? "partial" : "error";
    res.message = e instanceof Error ? e.message : "Falha na coleta de mapas.";
  }
  res.requests = lp.requests;
  return res;
}
