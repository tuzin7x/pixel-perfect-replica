/**
 * Liquipedia map-result collector (official MediaWiki API only, shared DB gate,
 * gzip + contact User-Agent via LiquipediaProvider, >= 2s between responses,
 * Retry-After honoured). Discovers recent S/A/B/C-tier tournament pages (one
 * category per run, in rotation, only when the 6h timer expired), links the
 * PandaScore S/A/B/C/D events of our fixtures by search (Polymarket-backed
 * events first), stores finished maps per series and the event type (LAN /
 * online) read from the infobox of pages it already downloads. Linked event
 * pages (and their root) still without a type go first in the first
 * multi-title content request (`eventTypeQueue`). Never HTML, never action=parse.
 * Since 2026-11-10 the same downloaded wikitext also gives the dated media
 * entries listed next to a team icon ({{ExternalMediaLink}}: interviews,
 * articles, videos), stored append-only in `liquipedia_media_links` (migration
 * 0170) for the news block of the match page: ZERO extra requests, display only.
 * Source attribution: Liquipedia contributors, CC BY-SA 3.0.
 */
import { LiquipediaProvider } from "@/lib/providers/liquipedia.server";
import { parseLiquipediaMatches, vetoTemplateCount, LIQUIPEDIA_MAPS_PARSER_VERSION } from "@/lib/providers/liquipedia-matches";
import { parseExternalMediaLinks, LIQUIPEDIA_MEDIA_PARSER_VERSION } from "@/lib/providers/liquipedia-media";
import { writeWithNewColumns } from "@/lib/provenance-write";
import { canonicalTeamNames, canonicalFromMainspace, TEAMSHORT_PREFIX } from "@/lib/providers/liquipedia-aliases";
import { discoveryTierIndex, eventTypeQueue, inYearWindow, linkedForEventType, linkedTitleRank, linkSearchBudget, linkStillValid, localTournamentLinks,
  orderContentQueue, parseInfoboxEventType, pickLinkCandidates, pickTournamentTitle, titleAncestors, tournamentSearchQuery, UPCOMING_LINK_MS,
  type EventTypePage, type LinkCandidate, type LinkRow } from "@/lib/providers/liquipedia-tournaments";
import { MAP_STATS_DAYS } from "@/lib/engine/map-stats";

type Db = any;
const DAY = 86400_000;
/** C-tier added 2026-11-06 (owner-approved big update): most fixtures without a
 * pick are tier C/D, so their teams need map history too. Since 2026-11-10 the
 * fetch queue reads the never-read pages of the tournaments our fixtures come
 * from first; the others keep S > A > B > C > D (`orderContentQueue`). */
const TIER_CATEGORIES = [["S", "S-Tier Tournaments"], ["A", "A-Tier Tournaments"], ["B", "B-Tier Tournaments"], ["C", "C-Tier Tournaments"]] as const;
/** D exists only for PandaScore events linked by search (Liquipedia has no D category). */
const LINK_TIERS = ["s", "a", "b", "c", "d"];
const DISCOVERY_EVERY_MS = 6 * 3600_000;
const REFETCH_AFTER_MS = 20 * 3600_000;
const KEEP_DAYS = 200;
const EMPTY_REFETCH_MS = 72 * 3600_000;
/** Tournaments with a series in the last 3 days are re-read every 45 min. */
const ONGOING_DAYS = 3;
const ONGOING_REFETCH_MS = 45 * 60_000;
const CONTENT_BATCH = 4;
/** Linked tournament pages still without a LAN/online type, read first in ONE
 * multi-title request (analyst review 2026-11-09: LAN/online coverage was 0%). */
const EVENT_TYPE_BATCH = 6;
/** PandaScore S/A/B/C/D tournaments searched on Liquipedia per run (1 request each). */
const LINK_PER_RUN = 3;
const LINK_LOOKBACK_DAYS = 180;
/** Links made per run from titles already stored (no request; see localTournamentLinks). */
const LOCAL_LINKS_PER_RUN = 25;

export type MapCollectionResult = { requests: number; discovered: number; pagesFetched: number; matches: number; maps: number; aliasesResolved?: number;
  status: "success" | "partial" | "skipped" | "error"; message: string; sample?: string; vetoSample?: string; vetoes?: number;
  /** Veto templates seen in the raw text (re-audit item 19): with 0 vetoes parsed, a parser gap. */
  vetoTemplates?: number;
  /** Category read by this run's discovery (rotation), or null when the timer had not expired. */
  discoveryTier?: string | null; linked?: number; eventTypes?: number;
  /** Links made without a request (title already stored or among the last search's results). */
  linkedLocal?: number;
  /** Links replaced because they failed the current rules (e.g. edition number), with the old title (audit trail). */
  relinked?: { name: string; from: string; to: string | null }[];
  /** Tournaments with a fixture in the next 48h still without a valid link after this run. */
  upcomingUnlinked?: number;
  /** Linked-tournament pages read first for their LAN/online type this run. */
  eventTypeQueued?: number;
  /** Media entries (interviews / articles / videos per team) found in the pages read this run. */
  mediaFound?: number;
  /** True while migration 0170 (`liquipedia_media_links`) is not applied: entries found are not stored. */
  mediaPending?: boolean;
  /** Non-fatal failures (veto or event-type writes); surfaced in the sync log. */
  issues: string[] };

/** PostgREST / Postgres "relation does not exist" (the table's migration is not applied yet). */
const mediaTableMissing = (e: any) => e?.code === "PGRST205" || e?.code === "42P01";
const validTitle = (t: unknown): t is string => typeof t === "string" && t.length > 0 && t.length <= 200 && !/[#<>{}\[\]|\r\n]/.test(t);

export async function collectLiquipediaMaps(db: Db, opts: { deadline: number; maxRequests?: number; ongoingOnly?: boolean }): Promise<MapCollectionResult> {
  const res: MapCollectionResult = { requests: 0, discovered: 0, pagesFetched: 0, matches: 0, maps: 0, status: "success", message: "", issues: [] };
  if (opts.deadline - Date.now() < 4_000) return { ...res, status: "skipped", message: "Sem tempo para a coleta de mapas." };
  const max = opts.maxRequests ?? 4;
  const lp = new LiquipediaProvider(db, { deadline: opts.deadline, maxRequests: max });
  try {
    const { data: aliasRows } = await db.from("liquipedia_team_aliases").select("short_name,canonical_name").limit(5000);
    const alias = new Map<string, string>((aliasRows ?? []).map((r: any) => [r.short_name, r.canonical_name]));
    const canon = (n: string) => alias.get(n) ?? n;
    // 1) Discovery of recent tier pages: ONLY when the 6h timer expired (before
    //    2026-11-09 it also ran whenever no page was unfetched, i.e. every run,
    //    and its S+A reads used the whole budget, so B was never re-read and C
    //    never read). One category per run, rotating S -> A -> B -> C.
    // Timer = newest ROOT page (subpages of ongoing events are inserted all the time).
    // A category read that finds nothing new does not reset it, so the next run
    // reads the next category of the rotation (1 request per run at most).
    const { data: last } = await db.from("liquipedia_map_pages").select("discovered_at").is("parent_title", null).order("discovered_at", { ascending: false }).limit(1);
    const lastAt = last?.[0]?.discovered_at ? Date.parse(last[0].discovered_at) : 0;
    res.discoveryTier = null;
    if (!opts.ongoingOnly && Date.now() - lastAt > DISCOVERY_EVERY_MS && lp.requests < max - 1) {
      const [tier, cat] = TIER_CATEGORIES[discoveryTierIndex(Date.now(), TIER_CATEGORIES.length)]!;
      res.discoveryTier = tier;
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
    // 1b) Aim at the events our fixtures actually come from: link the PandaScore
    //     S/A/B/C/D tournaments of the last 180 days (and the upcoming ones) to
    //     their Liquipedia page. Tournaments with a fixture in the next 48h go
    //     first (pickLinkCandidates); a link that fails the current rules (edition
    //     number, year) is ignored and replaced, the old title kept in `relinked`.
    let nextAtByName = new Map<string, number>();
    // Reading priority of the linked tournaments and their due pages (see orderContentQueue).
    let linkRank = new Map<string, number>();
    let ownDue: any[] = [];
    if (!opts.ongoingOnly) {
      const plan = await linkCandidates(db);
      nextAtByName = plan.nextAtByName;
      const linkedRows = new Map<string, LinkRow>(plan.linked.map((r) => [r.pandascore_name, r]));
      const relinked: { name: string; from: string; to: string | null }[] = [];
      res.linked = 0; res.linkedLocal = 0; res.relinked = relinked;
      const note = (name: string, from: string | null | undefined, to: string | null) => {
        if (from && from !== to && relinked.length < 10) relinked.push({ name, from, to });
      };
      // 1b-i) No request: numbered events whose page is already stored (category
      //       discovery) or was among the titles of their previous search.
      const stored = await storedRootTitles(db);
      for (const l of localTournamentLinks(plan.names, plan.linked, stored, Date.now(), LOCAL_LINKS_PER_RUN)) {
        const prev = linkedRows.get(l.name)?.candidates;
        const row: LinkRow = { pandascore_name: l.name, tier: l.tier, liquipedia_title: l.title, searched_at: new Date().toISOString(),
          candidates: Array.isArray(prev) && prev.length ? prev : [l.title] };
        const { error } = await db.from("liquipedia_tournament_links").upsert(row);
        if (error) { res.issues.push("Vínculo local não gravado: " + String(error.code ?? "") + " " + String(error.message ?? "").slice(0, 80)); break; }
        await db.from("liquipedia_map_pages").upsert([{ title: l.title, tier: l.tier, parent_title: null }], { onConflict: "title", ignoreDuplicates: true });
        linkedRows.set(l.name, row); note(l.name, l.from, l.title); res.linkedLocal += 1;
      }
      // Pages of the tournaments our fixtures come from that are due: when never-read
      // ones are waiting, the searches leave TWO requests to the content batches.
      linkRank = linkedTitleRank(plan.names, [...linkedRows.values()], Date.now());
      ownDue = await linkedDuePages(db, [...linkRank.keys()], Date.now(), res.issues);
      const searchCap = linkSearchBudget(max, ownDue.filter((p) => !p.last_fetched_at).length);
      // 1b-ii) Official search, 1 request each, within the run budget.
      if (lp.requests < searchCap) {
        const todo = pickLinkCandidates(plan.names, [...linkedRows.values()], Date.now(), LINK_PER_RUN);
        for (const { name, tier } of todo) {
          if (lp.requests >= searchCap) break;
          const q = await lp.query({ list: "search", srsearch: tournamentSearchQuery(name), srnamespace: "0", srlimit: "20", srprop: "" });
          const titles = (q.query?.search ?? []).map((r: any) => r.title).filter(validTitle);
          const title = pickTournamentTitle(name, titles);
          const row: LinkRow = { pandascore_name: name, tier, liquipedia_title: title, searched_at: new Date().toISOString(), candidates: titles.slice(0, 20) };
          await db.from("liquipedia_tournament_links").upsert(row);
          note(name, linkedRows.get(name)?.liquipedia_title, title);
          linkedRows.set(name, row);
          if (title) {
            await db.from("liquipedia_map_pages").upsert([{ title, tier, parent_title: null }], { onConflict: "title", ignoreDuplicates: true });
            res.discovered += 1; res.linked += 1;
          }
        }
      }
      const now0 = Date.now();
      linkRank = linkedTitleRank(plan.names, [...linkedRows.values()], now0);
      res.upcomingUnlinked = plan.names.filter((c) => typeof c.nextAt === "number" && c.nextAt <= now0 + UPCOMING_LINK_MS &&
        !linkStillValid(c.name, linkedRows.get(c.name)?.liquipedia_title)).length;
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
    const ongoingSet = new Set<string>((ongoing ?? []).map((o: any) => o.title));
    const due = [...(ongoing ?? []), ...ownDue, ...((dueRaw ?? []) as any[])];
    const ready = due.filter((d: any) => !d.last_fetched_at || d.matches_found > 0 ||
      Date.parse(d.last_fetched_at) < now - EMPTY_REFETCH_MS);
    // 2a) First batch: pages of linked tournaments (liquipedia_tournament_links)
    //     that still have no LAN/online type (own, parent or ancestor), so the
    //     per-fixture venue can leave "não encontrado". Same request, same gate.
    const typeFirst = opts.ongoingOnly ? [] : await eventTypeFirst(db, now, res.issues, nextAtByName);
    const typeSet = new Set(typeFirst.map((t) => t.title));
    // The rest of that first request is filled with the regular queue (no request wasted):
    // never-read pages of our tournaments, ongoing events, the other never-read pages by tier,
    // our re-reads, then the other re-reads by tier.
    let rest = orderContentQueue(ready.filter((d: any) => !typeSet.has(d.title)), linkRank, ongoingSet);
    const batches: any[][] = [];
    if (typeFirst.length) {
      const fill = Math.max(0, Math.min(CONTENT_BATCH, EVENT_TYPE_BATCH) - typeFirst.length);
      batches.push([...typeFirst, ...rest.slice(0, fill)]); rest = rest.slice(fill);
    }
    for (let i = 0; i < rest.length; i += CONTENT_BATCH) batches.push(rest.slice(i, i + CONTENT_BATCH));
    res.eventTypeQueued = typeFirst.length;
    let eventTypeIssue = false;
    let mediaStopped = false;
    for (let bi = 0; bi < batches.length && lp.requests < max; bi++) {
      const batch = batches[bi]!;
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
        res.vetoTemplates = (res.vetoTemplates ?? 0) + vetoTemplateCount(content);
        // LAN / online from the infobox of a page already downloaded (no extra request).
        const eventType = parseInfoboxEventType(content);
        if (eventType && !eventTypeIssue) {
          const { error } = await db.from("liquipedia_map_pages").update({ event_type: eventType }).eq("title", page.title);
          if (error) { eventTypeIssue = true; res.issues.push("Tipo do evento (LAN/online) não gravado: " + (error.code ?? "") + " " + String(error.message ?? "").slice(0, 80)); }
          else res.eventTypes = (res.eventTypes ?? 0) + 1;
        }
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
          revision_id: String(rev.revid), source_id: "liquipedia", source_url: sourceUrl, parser_version: LIQUIPEDIA_MAPS_PARSER_VERSION, fetched_at: fetchedAt })));
        for (let k = 0; k < rows.length; k += 200) {
          // source_id: migration 0150 (retried without it while that migration is pending).
          const { error } = await writeWithNewColumns(rows.slice(k, k + 200), ["source_id"],
            (chunk) => db.from("liquipedia_map_results").upsert(chunk, { onConflict: "page_title,match_key,map_index" }));
          if (error) throw new Error("Falha ao gravar resultados de mapas.");
        }
        const vetoRows = matches.filter(m => m.playedAt && Date.parse(m.playedAt) > Date.now() - KEEP_DAYS * DAY).flatMap(m => m.vetoes.map(v => ({
          page_title: page.title, match_key: m.key, played_at: m.playedAt, team_name: canon(v.team === 1 ? m.team1 : m.team2),
          opponent_name: canon(v.team === 1 ? m.team2 : m.team1), action: v.action, map_name: v.map, round: v.round,
          source_id: "liquipedia", source_url: sourceUrl, fetched_at: fetchedAt })));
        res.vetoes = (res.vetoes ?? 0) + vetoRows.length;
        for (let k = 0; k < vetoRows.length; k += 200) {
          const { error } = await writeWithNewColumns(vetoRows.slice(k, k + 200), ["source_id", "source_url"],
            (chunk) => db.from("liquipedia_map_vetoes").upsert(chunk, { onConflict: "page_title,match_key,team_name,round,action" }));
          // Never silently dropped (vetoes stayed at 0 rows unnoticed): reported as an issue.
          if (error) { res.issues.push("Vetos não gravados (" + page.title.slice(0, 60) + "): " + (error.code ?? "") + " " + String(error.message ?? "").slice(0, 80)); break; }
        }
        // Media entries next to a team icon (same wikitext, no extra request): one row
        // per team, short names resolved like the map rows. Append-only: an entry
        // already stored is ignored (ON CONFLICT DO NOTHING), never updated.
        const mediaSince = new Date(Date.now() - KEEP_DAYS * DAY).toISOString().slice(0, 10);
        const mediaRows = mediaStopped ? [] : parseExternalMediaLinks(content).filter((x) => x.date >= mediaSince)
          .flatMap((x) => (x.teams.length ? x.teams : [""]).map((team) => ({ page_title: page.title, team_name: team ? canon(team) : "", published_on: x.date,
            url: x.url, title: x.title, outlet: x.outlet, author: x.author, player: x.player, kind: x.kind, language: x.language,
            revision_id: String(rev.revid), parser_version: LIQUIPEDIA_MEDIA_PARSER_VERSION, source_id: "liquipedia", source_url: sourceUrl, fetched_at: fetchedAt })));
        res.mediaFound = (res.mediaFound ?? 0) + mediaRows.length;
        for (let k = 0; k < mediaRows.length && !mediaStopped; k += 200) {
          const { error } = await db.from("liquipedia_media_links").upsert(mediaRows.slice(k, k + 200), { onConflict: "page_title,item_key", ignoreDuplicates: true });
          if (!error) continue;
          mediaStopped = true;
          // Table not created yet (deploy before migration 0170): reported as pending, once.
          if (mediaTableMissing(error)) res.mediaPending = true;
          else res.issues.push("Notícias (Liquipedia) não gravadas (" + page.title.slice(0, 60) + "): " + String(error.code ?? "") + " " + String(error.message ?? "").slice(0, 80));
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
    if (lp.requests < max) {
      const { data: recent } = await db.from("liquipedia_map_results").select("team1_name,team2_name").order("fetched_at", { ascending: false }).limit(3000);
      const known = new Set([...alias.keys(), ...alias.values()]);
      const todo = [...new Set((recent ?? []).flatMap((r: any) => [r.team1_name, r.team2_name]))]
        .filter((n): n is string => typeof n === "string" && !known.has(n) && n.length <= 80 && !/[#<>{}\[\]|]/.test(n)).slice(0, 50);
      if (todo.length) {
        const q = await lp.query({ titles: todo.map(n => TEAMSHORT_PREFIX + n).join("|"), redirects: "1", prop: "info" });
        const found = canonicalTeamNames(q, todo);
        const rest = todo.filter(n => !found.has(n));
        if (rest.length && lp.requests < max) {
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
    res.message = `Mapas Liquipedia: ${res.pagesFetched} páginas lidas, ${res.matches} séries, ${res.maps} mapas, ${res.vetoes ?? 0} vetos (${res.vetoTemplates ?? 0} modelos de veto no texto).`;
    if (res.issues.length) res.status = "partial";
  } catch (e) {
    res.status = res.pagesFetched || res.discovered ? "partial" : "error";
    res.message = e instanceof Error ? e.message : "Falha na coleta de mapas.";
  }
  res.requests = lp.requests;
  return res;
}

/** Linked tournament pages (and their stored parent / year-bearing ancestor)
 * still without a LAN/online type: tournaments with a fixture in the next 48h
 * first (soonest first), then the most recently linked (`linkedForEventType`;
 * links failing the current rules are skipped); a missing ancestor or linked
 * page is stored first so the batch can update it. Failure = [] (reported). */
async function eventTypeFirst(db: Db, now: number, issues: string[], nextAtByName: ReadonlyMap<string, number>): Promise<{ title: string; tier: string }[]> {
  try {
    const { data: links, error } = await db.from("liquipedia_tournament_links").select("pandascore_name,liquipedia_title,tier,searched_at")
      .not("liquipedia_title", "is", null).order("searched_at", { ascending: false }).limit(300);
    if (error) throw error;
    const linked = linkedForEventType(((links ?? []) as any[]).filter((l) => validTitle(l.liquipedia_title)), nextAtByName, now);
    if (!linked.length) return [];
    const want = [...new Set(linked.flatMap((l) => [l.title, ...titleAncestors(l.title)]))];
    const pages = new Map<string, EventTypePage>();
    const cols = "title,tier,event_type,parent_title,last_fetched_at,last_status";
    for (let i = 0; i < want.length; i += 150) {
      const { data, error: e } = await db.from("liquipedia_map_pages").select(cols).in("title", want.slice(i, i + 150));
      if (e) throw e;
      for (const p of data ?? []) pages.set(p.title, p);
    }
    const parents = [...new Set([...pages.values()].map((p) => p.parent_title).filter((t): t is string => !!t && !pages.has(t)))];
    if (parents.length) {
      const { data } = await db.from("liquipedia_map_pages").select(cols).in("title", parents.slice(0, 150));
      for (const p of data ?? []) pages.set(p.title, p);
    }
    const q = eventTypeQueue(linked, pages, now, EVENT_TYPE_BATCH);
    const enqueue = q.enqueue.filter((e) => validTitle(e.title));
    if (enqueue.length) {
      const { error: e } = await db.from("liquipedia_map_pages").upsert(enqueue, { onConflict: "title", ignoreDuplicates: true });
      if (e) throw e;
    }
    const tierOf = new Map<string, string>([...enqueue.map((e) => [e.title, e.tier] as const), ...[...pages.values()].map((p) => [p.title, p.tier] as const)]);
    return [...new Set([...q.fetch, ...enqueue.map((e) => e.title)])].slice(0, EVENT_TYPE_BATCH)
      .map((title) => ({ title, tier: tierOf.get(title) ?? "D" }));
  } catch (e: any) {
    issues.push("Fila LAN/online não lida: " + String(e?.code ?? "") + " " + String(e?.message ?? "").slice(0, 80));
    return [];
  }
}

/** Due pages (never read, or read more than 20h ago) of the linked tournaments:
 * the linked title itself and the subpages stored under it. The regular window
 * (60 rows, never read first) did not reach them behind the unread category
 * pages. Failure = [] and an issue in the sync log (the regular queue still runs). */
async function linkedDuePages(db: Db, titles: string[], now: number, issues: string[]): Promise<any[]> {
  const out = new Map<string, any>();
  try {
    const dueFilter = `last_fetched_at.is.null,last_fetched_at.lt.${new Date(now - REFETCH_AFTER_MS).toISOString()}`;
    const keep = new Date(now - KEEP_DAYS * DAY).toISOString();
    const list = titles.filter(validTitle);
    for (let i = 0; i < list.length; i += 100) for (const col of ["title", "parent_title"]) {
      const { data, error } = await db.from("liquipedia_map_pages").select("title,tier,last_fetched_at,matches_found")
        .in(col, list.slice(i, i + 100)).or(dueFilter).gt("discovered_at", keep).or("last_status.is.null,last_status.neq.old").limit(300);
      if (error) throw error;
      for (const p of data ?? []) out.set(p.title, p);
    }
  } catch (e: any) {
    issues.push("Fila dos nossos torneios não lida: " + String(e?.code ?? "") + " " + String(e?.message ?? "").slice(0, 80));
  }
  return [...out.values()];
}

/** Root titles already stored (category discovery and earlier links), for the
 * zero-request links. Failure = [] (the search still runs). */
async function storedRootTitles(db: Db): Promise<string[]> {
  const { data, error } = await db.from("liquipedia_map_pages").select("title").is("parent_title", null)
    .gt("discovered_at", new Date(Date.now() - KEEP_DAYS * DAY).toISOString()).limit(3000);
  return error ? [] : ((data ?? []) as any[]).map((r) => r.title).filter(validTitle);
}

const OPEN_STATUSES = new Set(["upcoming", "postponed", "live"]);
/** PandaScore tournaments (tier S..D) of the fixtures of the last 180 days and
 * the upcoming ones, with a flag for events that had a Polymarket market
 * (kickoff snapshot or odds tick), the earliest open fixture (`nextAt`) and
 * their stored link rows. Paged: a single read was capped at 1000 fixtures. */
async function linkCandidates(db: Db): Promise<{ names: LinkCandidate[]; linked: LinkRow[]; nextAtByName: Map<string, number> }> {
  const now = Date.now();
  const since = new Date(now - LINK_LOOKBACK_DAYS * DAY).toISOString();
  const fixtures: { id: string; at: number; tid: string; open: boolean; teams: string[] }[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db.from("matches").select("id,scheduled_at,tournament_id,status,team1_id,team2_id")
      .gte("scheduled_at", since).not("tournament_id", "is", null).order("scheduled_at", { ascending: false }).range(from, from + 999);
    if (error) throw new Error("Falha ao ler os campeonatos recentes.");
    // A live game may have started a few hours ago; finished/cancelled never count as upcoming.
    for (const m of data ?? []) {
      const at = Date.parse(m.scheduled_at);
      fixtures.push({ id: m.id, at, tid: m.tournament_id, open: OPEN_STATUSES.has(String(m.status)) && at >= now - 6 * 3600_000,
        teams: [m.team1_id, m.team2_id].filter((t: unknown): t is string => typeof t === "string" && !!t) });
    }
    if (!data || data.length < 1000) break;
  }
  const tids = [...new Set(fixtures.map((f) => f.tid))];
  const tour = new Map<string, { name: string; tier: string }>();
  for (let i = 0; i < tids.length; i += 200) {
    const { data } = await db.from("tournaments").select("id,name,tier").in("id", tids.slice(i, i + 200));
    for (const t of data ?? []) if (t.name && LINK_TIERS.includes(String(t.tier ?? "").toLowerCase())) tour.set(t.id, { name: t.name, tier: String(t.tier).toUpperCase() });
  }
  const market = new Set<string>();
  const [{ data: snaps }, { data: ticks }] = await Promise.all([
    db.from("market_kickoff_snapshots").select("match_id").gte("scheduled_at", since).limit(1000),
    db.from("polymarket_odds_ticks").select("match_id").gte("scheduled_at", new Date(Date.now() - DAY).toISOString()).limit(1000),
  ]);
  for (const r of [...(snaps ?? []), ...(ticks ?? [])]) if (r?.match_id) market.add(r.match_id);
  // Teams that play in the next 48h, and the tournaments where they played in the
  // map-stats window (90 days): those pages hold the maps the next dossiers need.
  const soonTeams = new Set<string>();
  for (const f of fixtures) if (f.open && f.at <= now + UPCOMING_LINK_MS) for (const t of f.teams) soonTeams.add(t);
  const recentTeams = new Map<string, Set<string>>();
  const byName = new Map<string, LinkCandidate>();
  for (const f of fixtures) {
    const t = tour.get(f.tid); if (!t) continue;
    if (f.at <= now && f.at >= now - MAP_STATS_DAYS * DAY) for (const id of f.teams) if (soonTeams.has(id)) {
      const set = recentTeams.get(t.name) ?? new Set<string>(); set.add(id); recentTeams.set(t.name, set);
    }
    const cur: LinkCandidate = byName.get(t.name) ?? { name: t.name, tier: t.tier, market: false, lastAt: f.at, nextAt: null };
    cur.market = cur.market || market.has(f.id); cur.lastAt = Math.max(cur.lastAt, f.at);
    if (f.open && Number.isFinite(f.at)) cur.nextAt = cur.nextAt == null ? f.at : Math.min(cur.nextAt, f.at);
    byName.set(t.name, cur);
  }
  for (const c of byName.values()) c.upcomingTeams = recentTeams.get(c.name)?.size ?? 0;
  const names = [...byName.keys()];
  const linked: LinkRow[] = [];
  for (let i = 0; i < names.length; i += 100) {
    const { data } = await db.from("liquipedia_tournament_links").select("pandascore_name,liquipedia_title,searched_at,candidates").in("pandascore_name", names.slice(i, i + 100));
    linked.push(...(data ?? []));
  }
  const nextAtByName = new Map<string, number>();
  for (const c of byName.values()) if (typeof c.nextAt === "number") nextAtByName.set(c.name, c.nextAt);
  return { names: [...byName.values()], linked, nextAtByName };
}
