/**
 * One-time Liquipedia map-history backfill (owner-approved 2026-11-11, R09; tables in migration
 * 0174). The regular collector (`liquipedia-maps.server.ts`) keeps the last 200 days only, so
 * the ML training period had per-map results for 3% of its games. This step walks back through
 * the S/A/B/C tournament categories to August 2024 at the SAME pace as the regular collector:
 * official MediaWiki API only, shared DB gate (>= 2 s), at most 4 requests per run, never HTML
 * or action=parse. Its own queue, so the live one is untouched; rows already stored are never
 * overwritten (ON CONFLICT DO NOTHING). It stops by itself when the queue and the categories end
 * (`LIQUIPEDIA_BACKFILL=off` pauses it). Research data only: nothing here chooses a pick.
 * Source attribution: Liquipedia contributors, CC BY-SA 3.0.
 */
import { parseLiquipediaMatches, vetoTemplateCount, LIQUIPEDIA_MAPS_PARSER_VERSION } from "@/lib/providers/liquipedia-matches";

type Db = any;
type Query = (params: Record<string, string>) => Promise<any>;

export const BACKFILL_SINCE = "2024-08-01T00:00:00Z";
/** Category listings (newest first) stop here: an event of August 2024 was listed a few months before. */
export const BACKFILL_CATEGORY_END = "2024-05-01T00:00:00Z";
export const BACKFILL_CATEGORIES = [["S", "S-Tier Tournaments"], ["A", "A-Tier Tournaments"], ["B", "B-Tier Tournaments"], ["C", "C-Tier Tournaments"]] as const;
export const BACKFILL_MAX_REQUESTS = 4;
const CONTENT_BATCH = 4;
const MAX_ATTEMPTS = 3;
/** The research job has 25 s and normally uses 3-5 s: asking stops 12 s before its deadline (one
 * request may take the 2 s gate plus a 10 s answer), which gives two or three requests per run. */
const REQUEST_MARGIN_MS = 12_000;

const validTitle = (t: unknown): t is string => typeof t === "string" && t.length > 0 && t.length <= 200 && !/[#<>{}\[\]|\r\n]/.test(t);

/** A category title is read unless it NAMES only years before the backfill (a title without a
 * year, e.g. "ESEA/Season 51/Advanced/Europe", is read: its listing date is already recent). */
export function backfillTitleWanted(title: string, nowYear: number, sinceYear = new Date(BACKFILL_SINCE).getUTCFullYear()): boolean {
  const years = [...title.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  return years.length === 0 || years.some((y) => y >= sinceYear && y <= nowYear);
}

/** `ok` = has series inside the window; `old` = every series is older (subpages are not read);
 * `empty` = no finished series on this page (its subpages may hold them). */
export function backfillPageStatus(playedAt: readonly (string | null)[], sinceMs: number, now: number): "ok" | "old" | "empty" {
  const at = playedAt.map((p) => (p ? Date.parse(p) : NaN)).filter((t) => Number.isFinite(t));
  if (!at.length) return "empty";
  return at.some((t) => t >= sinceMs && t <= now) ? "ok" : "old";
}

export async function runLiquipediaBackfill(db: Db, now = Date.now(), deadline = now + 20_000,
  deps?: { query?: Query; disabled?: boolean }): Promise<string> {
  if (deps?.disabled ?? process.env.LIQUIPEDIA_BACKFILL === "off") return "pausado";
  const { data: st, error: sErr } = await db.from("liquipedia_backfill_state").select("key,cursor,done");
  if (sErr) return "migração 0174 pendente";
  const state = new Map<string, { cursor: string | null; done: boolean }>(((st ?? []) as any[]).map((r) => [r.key, { cursor: r.cursor ?? null, done: r.done === true }]));
  const pendingCats = BACKFILL_CATEGORIES.filter(([tier]) => !state.get(tier)?.done);
  const readQueue = async () => {
    const { data, error } = await db.from("liquipedia_backfill_pages").select("title,tier,attempts").is("fetched_at", null)
      .order("discovered_at", { ascending: true }).order("title", { ascending: true }).limit(BACKFILL_MAX_REQUESTS * CONTENT_BATCH);
    if (error) throw new Error("fila " + (error.code ?? ""));
    return (data ?? []) as { title: string; tier: string | null; attempts: number }[];
  };
  let queue = await readQueue();
  if (!queue.length && !pendingCats.length) return "concluído";

  let query = deps?.query;
  if (!query) {
    const { LiquipediaProvider } = await import("@/lib/providers/liquipedia.server");
    const lp = new LiquipediaProvider(db, { deadline: deadline - 1_000, maxRequests: BACKFILL_MAX_REQUESTS });
    query = (p) => lp.query(p);
  }
  let asked = 0, discovered = 0, pages = 0, series = 0, maps = 0, vetoes = 0, vetoTemplates = 0;
  const canAsk = () => asked < BACKFILL_MAX_REQUESTS && Date.now() < deadline - REQUEST_MARGIN_MS;
  const sinceMs = Date.parse(BACKFILL_SINCE);
  let stopped = "";
  try {
    // 1) Discovery: one category page (500 titles) when the queue is short.
    if (queue.length < 2 * CONTENT_BATCH && pendingCats.length && canAsk()) {
      const [tier, cat] = pendingCats[0]!;
      const cursor = state.get(tier)?.cursor ?? null;
      asked++;
      const q = await query({ list: "categorymembers", cmtitle: "Category:" + cat, cmnamespace: "0", cmsort: "timestamp", cmdir: "desc",
        cmend: BACKFILL_CATEGORY_END, cmlimit: "500", cmprop: "title|timestamp", ...(cursor ? { cmcontinue: cursor } : {}) });
      const year = new Date(now).getUTCFullYear();
      const rows = ((q?.query?.categorymembers ?? []) as any[]).filter((m) => validTitle(m?.title) && backfillTitleWanted(m.title, year))
        .map((m) => ({ title: m.title as string, tier, parent_title: null }));
      for (let i = 0; i < rows.length; i += 250) {
        const { error } = await db.from("liquipedia_backfill_pages").upsert(rows.slice(i, i + 250), { onConflict: "title", ignoreDuplicates: true });
        if (error) throw new Error("fila não gravada " + (error.code ?? ""));
      }
      const next = typeof q?.continue?.cmcontinue === "string" && q.continue.cmcontinue.length <= 400 ? q.continue.cmcontinue : null;
      const { error } = await db.from("liquipedia_backfill_state").upsert({ key: tier, cursor: next, done: !next, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) throw new Error("estado não gravado " + (error.code ?? ""));
      discovered = rows.length;
      if (!next) pendingCats.shift();
      if (!queue.length) queue = await readQueue();
    }
    // 2) Content: batches of 4 titles per request.
    let alias: Map<string, string> | null = null;
    for (let i = 0; i < queue.length && canAsk(); i += CONTENT_BATCH) {
      const batch = queue.slice(i, i + CONTENT_BATCH);
      if (!alias) {
        const { data } = await db.from("liquipedia_team_aliases").select("short_name,canonical_name").limit(5000);
        alias = new Map<string, string>(((data ?? []) as any[]).map((r) => [r.short_name, r.canonical_name]));
      }
      const canon = (n: string) => alias!.get(n) ?? n;
      asked++;
      const q = await query({ titles: batch.map((b) => b.title).join("|"), prop: "revisions|links", rvprop: "ids|content", rvslots: "main", plnamespace: "0", pllimit: "max" });
      const seen = new Set<string>();
      for (const page of (q?.query?.pages ?? []) as any[]) {
        const meta = batch.find((b) => b.title === page?.title);
        if (!meta) continue;
        const rev = page.revisions?.[0], content = rev?.slots?.main?.content;
        const fetchedAt = new Date().toISOString();
        if (page.missing === true || "missing" in page) {
          seen.add(meta.title);
          await mark(db, meta.title, { fetched_at: fetchedAt, status: "missing" });
          continue;
        }
        // No content in this answer (a multi-title answer can be cut): tried again, at most 3 times.
        if (typeof content !== "string") continue;
        seen.add(meta.title);
        const matches = parseLiquipediaMatches(content);
        vetoTemplates += vetoTemplateCount(content);
        const status = backfillPageStatus(matches.map((m) => m.playedAt), sinceMs, Date.now());
        const sourceUrl = `https://liquipedia.net/counterstrike/index.php?curid=${page.pageid}&oldid=${rev.revid}`;
        const wanted = matches.filter((m) => m.playedAt && Date.parse(m.playedAt) >= sinceMs && Date.parse(m.playedAt) <= Date.now());
        const rows = wanted.flatMap((m) => m.maps.map((x) => ({ page_title: meta.title, match_key: m.key, played_at: m.playedAt,
          team1_name: canon(m.team1), team2_name: canon(m.team2), best_of: m.bestOf, map_index: x.index, map_name: x.name, score1: x.score1, score2: x.score2,
          revision_id: String(rev.revid), source_id: "liquipedia", source_url: sourceUrl, parser_version: LIQUIPEDIA_MAPS_PARSER_VERSION, fetched_at: fetchedAt })));
        for (let k = 0; k < rows.length; k += 200) {
          const { error } = await db.from("liquipedia_map_results").upsert(rows.slice(k, k + 200), { onConflict: "page_title,match_key,map_index", ignoreDuplicates: true });
          if (error) throw new Error("mapas não gravados " + (error.code ?? ""));
        }
        const vetoRows = wanted.flatMap((m) => m.vetoes.map((v) => ({ page_title: meta.title, match_key: m.key, played_at: m.playedAt,
          team_name: canon(v.team === 1 ? m.team1 : m.team2), opponent_name: canon(v.team === 1 ? m.team2 : m.team1), action: v.action, map_name: v.map, round: v.round,
          source_id: "liquipedia", source_url: sourceUrl, fetched_at: fetchedAt })));
        for (let k = 0; k < vetoRows.length; k += 200) {
          const { error } = await db.from("liquipedia_map_vetoes").upsert(vetoRows.slice(k, k + 200), { onConflict: "page_title,match_key,team_name,round,action", ignoreDuplicates: true });
          if (error) throw new Error("vetos não gravados " + (error.code ?? ""));
        }
        // Subpages ("/Group Stage", "/Playoffs") join the queue, except under an event that is all older.
        if (status !== "old") {
          const subs = ((page.links ?? []) as any[]).map((l) => l?.title).filter((t): t is string => validTitle(t) && t.startsWith(meta.title + "/"))
            .slice(0, 20).map((t) => ({ title: t, tier: meta.tier, parent_title: meta.title }));
          if (subs.length) {
            const { error } = await db.from("liquipedia_backfill_pages").upsert(subs, { onConflict: "title", ignoreDuplicates: true });
            if (error) throw new Error("subpáginas não gravadas " + (error.code ?? ""));
          }
        }
        await mark(db, meta.title, { fetched_at: fetchedAt, status, matches_found: matches.length, maps_stored: rows.length,
          page_id: String(page.pageid), revision_id: String(rev.revid), source_url: sourceUrl });
        pages++; series += wanted.length; maps += rows.length; vetoes += vetoRows.length;
      }
      // A title the answer did not bring (renamed, or cut by the answer size) never loops forever.
      for (const b of batch) if (!seen.has(b.title)) {
        const attempts = (b.attempts ?? 0) + 1;
        await mark(db, b.title, attempts >= MAX_ATTEMPTS ? { attempts, fetched_at: new Date().toISOString(), status: "skipped" } : { attempts });
      }
    }
  } catch (e) {
    stopped = e instanceof Error ? e.message.slice(0, 90) : "falha";
  }
  const left = await db.from("liquipedia_backfill_pages").select("title", { count: "exact", head: true }).is("fetched_at", null);
  const text = `${asked} pedidos, ${pages} páginas, ${series} séries, ${maps} mapas, ${vetoes} vetos (${vetoTemplates} modelos de veto no texto)` + (discovered ? `, ${discovered} títulos novos` : "") +
    `; fila ${left?.count ?? "?"}, categorias pendentes ${pendingCats.length}`;
  return stopped ? `${text}; parou: ${stopped}` : text;
}

async function mark(db: Db, title: string, values: Record<string, unknown>): Promise<void> {
  const { error } = await db.from("liquipedia_backfill_pages").update(values).eq("title", title);
  if (error) throw new Error("página não marcada " + (error.code ?? ""));
}
