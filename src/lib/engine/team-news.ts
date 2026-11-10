/**
 * News of the two teams of ONE fixture (pure). Rows come from
 * `liquipedia_media_links` (interviews / articles / videos that Liquipedia
 * tournament pages list next to a team icon). DISPLAY ONLY: never a model
 * input, a pick, a tier or a gate. A headline is not a verified fact.
 * Source: Liquipedia contributors, CC BY-SA 3.0.
 */
export const TEAM_NEWS_WINDOW_DAYS = 30;
export const TEAM_NEWS_MAX_ITEMS = 8;
export const TEAM_NEWS_ATTRIBUTION = "Liquipedia, CC BY-SA 3.0";

export type TeamNewsRow = {
  team_name: string; published_on: string; url: string; title: string;
  outlet: string | null; author: string | null; player: string | null; kind: string | null; language: string | null;
  page_title: string; source_url: string; fetched_at: string;
};
export type TeamNewsItem = {
  /** Civil date of publication ("AAAA-MM-DD"), as written on the Liquipedia page. */
  date: string;
  /** Outlet shown to the reader (the page's `of=`, else the link's host). */
  outlet: string;
  title: string; url: string;
  /** Team of the fixture the page attributes the item to (both names when both). */
  teamName: string;
  author: string | null; player: string | null;
  /** pt-BR label of the entry type ("entrevista", "vídeo", ...), null when unknown. */
  kind: string | null;
  language: string | null;
  /** Liquipedia page that lists the item, its revision URL and when we read it. */
  pageTitle: string; sourceUrl: string; fetchedAt: string;
};
export type TeamNews = {
  /** "loading" exists only in the browser, while the request is pending. */
  status: "found" | "empty" | "error" | "loading";
  windowDays: number;
  /** Declared window, civil dates (UTC): [kickoff - windowDays, kickoff day]. */
  from: string; to: string;
  /** Newest first, at most TEAM_NEWS_MAX_ITEMS. */
  items: TeamNewsItem[];
  /** Items in the window before the cap. */
  total: number;
  checkedAt: string;
};

const DAY = 86400_000;
const CIVIL = /^\d{4}-\d{2}-\d{2}$/;
const civilDay = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : "");

/** Declared window of the news block: the `windowDays` days before kickoff, kickoff day included. */
export function teamNewsWindow(kickoffMs: number, windowDays = TEAM_NEWS_WINDOW_DAYS): { from: string; to: string } {
  return { from: civilDay(kickoffMs - windowDays * DAY), to: civilDay(kickoffMs) };
}

const OUTLETS: Record<string, string> = {
  hltv: "HLTV.org", "hltv.org": "HLTV.org", youtube: "YouTube", twitter: "X (Twitter)", x: "X (Twitter)", twitch: "Twitch", reddit: "Reddit",
  dust2: "Dust2.us", "dust2.us": "Dust2.us", "dust2.dk": "Dust2.dk", "dust2.in": "Dust2.in", "dust2.com.br": "Dust2 Brasil",
  esl: "ESL", blast: "BLAST", pgl: "PGL", starladder: "StarLadder", dexerto: "Dexerto", pley: "Pley.gg", draft5: "Draft5",
  cybersport: "Cybersport.ru", escorenews: "EscoreNews", liquipedia: "Liquipedia",
};
/** Outlet label: the page's `of=` (known keys spelled out), else the link's host. */
export function outletLabel(outlet: string | null | undefined, url: string): string {
  const raw = (outlet ?? "").trim();
  if (raw) return OUTLETS[raw.toLowerCase()] ?? raw;
  try { return new URL(url).hostname.replace(/^www\./, "") || "veículo não informado"; } catch { return "veículo não informado"; }
}

const KINDS: Record<string, string> = {
  interview: "entrevista", article: "artigo", news: "notícia", video: "vídeo", podcast: "podcast", preview: "prévia", recap: "resumo",
  review: "análise", feature: "reportagem", documentary: "documentário", announcement: "anúncio", statement: "comunicado", blog: "blog",
  highlights: "melhores momentos",
};
export const newsKindLabel = (kind: string | null | undefined): string | null => (kind ? KINDS[kind.trim().toLowerCase()] ?? null : null);

export type TeamNewsOptions = {
  team1: string; team2: string;
  /** Our key of each team (`teamKey(name)`); the fixture's identity. */
  key1: string; key2: string;
  /** Liquipedia team name -> our key (same identity as the map stats: `loadLiquipediaKeyOf`). */
  keyOf: (liquipediaName: string) => string;
  kickoffMs: number; checkedAt: string;
  windowDays?: number; max?: number;
};

/** Items of the two teams inside the declared window, newest first. One item
 * per link (a link listed on several pages, or re-read after a correction,
 * keeps the most recently fetched row); a link attributed to both teams names both. */
export function selectTeamNews(rows: readonly TeamNewsRow[], o: TeamNewsOptions): TeamNews {
  const windowDays = o.windowDays ?? TEAM_NEWS_WINDOW_DAYS, max = o.max ?? TEAM_NEWS_MAX_ITEMS;
  const { from, to } = teamNewsWindow(o.kickoffMs, windowDays);
  const byUrl = new Map<string, { row: TeamNewsRow; sides: Set<1 | 2> }>();
  if (o.key1 && o.key2 && o.key1 !== o.key2) for (const r of rows) {
    if (!r || typeof r.team_name !== "string" || !r.team_name || typeof r.title !== "string" || !r.title.trim()) continue;
    if (typeof r.published_on !== "string" || !CIVIL.test(r.published_on) || r.published_on < from || r.published_on > to) continue;
    if (typeof r.url !== "string" || !/^https?:\/\//i.test(r.url)) continue;
    const k = o.keyOf(r.team_name);
    const side = k === o.key1 ? 1 : k === o.key2 ? 2 : 0;
    if (!side) continue;
    const cur = byUrl.get(r.url);
    if (!cur) byUrl.set(r.url, { row: r, sides: new Set([side]) });
    else { cur.sides.add(side); if (String(r.fetched_at) > String(cur.row.fetched_at)) cur.row = r; }
  }
  const all: TeamNewsItem[] = [...byUrl.values()].map(({ row, sides }) => ({
    date: row.published_on, outlet: outletLabel(row.outlet, row.url), title: row.title.trim(), url: row.url,
    teamName: sides.size === 2 ? `${o.team1} e ${o.team2}` : sides.has(1) ? o.team1 : o.team2,
    author: row.author || null, player: row.player || null, kind: newsKindLabel(row.kind), language: row.language || null,
    pageTitle: row.page_title, sourceUrl: row.source_url, fetchedAt: row.fetched_at,
  })).sort((a, b) => b.date.localeCompare(a.date) || String(b.fetchedAt).localeCompare(String(a.fetchedAt)) || a.title.localeCompare(b.title));
  return { status: all.length ? "found" : "empty", windowDays, from, to, items: all.slice(0, Math.max(0, max)), total: all.length, checkedAt: o.checkedAt };
}

/** Block state without items (request pending or failed, in the browser or on the server). */
export function teamNewsState(status: "loading" | "error" | "empty", kickoffMs: number, checkedAt: string): TeamNews {
  return { status, windowDays: TEAM_NEWS_WINDOW_DAYS, ...teamNewsWindow(kickoffMs), items: [], total: 0, checkedAt };
}

/** What the match page puts in the news block for the state of its news request:
 * the server answer once it arrived; a loading or error state meanwhile; nothing
 * when the server says the fixture gets no pre-game reading (null). */
export function newsForDossier(q: { data: { teamNews: TeamNews } | null | undefined; isError: boolean; isPending: boolean },
  kickoffMs: number, nowIso: string): TeamNews | undefined {
  if (q.data) return q.data.teamNews;
  if (q.data === null) return undefined;
  if (q.isError) return teamNewsState("error", kickoffMs, nowIso);
  return q.isPending ? teamNewsState("loading", kickoffMs, nowIso) : undefined;
}
