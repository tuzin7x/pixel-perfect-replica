/**
 * Pure helpers to aim the Liquipedia map collector at the right tournament
 * pages: a year window for category discovery, and picking the Liquipedia
 * title that matches a PandaScore tournament name from search results.
 */
const ABBR: Record<string, string> = { iem: "intel extreme masters", epl: "esl pro league", ewc: "esports world cup" };

/** True when the title names a year within [nowYear-1, nowYear]. Titles without a year are excluded. */
export function inYearWindow(title: string, nowYear: number): boolean {
  const years = [...title.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  return years.length > 0 && years.every((y) => y >= nowYear - 1 && y <= nowYear);
}

/** "Season" is a filler word: Liquipedia often drops it ("NODWIN Gaming/Clutch
 * Series/14" for "NODWIN Clutch Series Season 14"); the number carries the identity. */
const STOP = new Set(["the", "of", "cs", "cs2", "counter", "strike", "season"]);
const norm = (s: string) => {
  // Diacritics folded ("Kraków" = "Krakow", "Série" = "Serie").
  let t = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_/\-:.,()#]/g, " ").replace(/\bcounter strike 2\b/g, " ").replace(/\s+/g, " ").trim();
  for (const [k, v] of Object.entries(ABBR)) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), v);
  return t;
};
/** Words compared between name and title. Edition numbers are left out: they
 * are compared exactly by `editionNumbers` (before 2026-11-09 one-digit numbers
 * were dropped and "#13" was a word that never matched, so "CCT Europe Series
 * #13 2026" scored 0.8 against "CCT/2026/Europe/Series 2"). */
const tokens = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w) && !/^\d{1,3}$/.test(w)));
const yearsOf = (s: string) => [...s.matchAll(/\b(20\d{2})\b/g)].map((m) => m[1]!);
const QUALIFIER = /\bqualif(?:ier|iers|ication)\b/;

/** Edition / series numbers of a name or title ("#13", "Season 59", "Series 8",
 * "Cup 11", ".../Clutch Series/14"): every standalone 1-3 digit number, sorted
 * and deduplicated. Years (20xx) and numbers glued to letters ("Dust2",
 * "United21", "5EPLAY", "Q4") never count. */
export function editionNumbers(s: string): number[] {
  const t = norm(s);
  return [...new Set([...t.matchAll(/(?<![a-z0-9])(\d{1,3})(?![a-z0-9])/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
}

/** Best Liquipedia title for a PandaScore tournament name, or null.
 * - Edition numbers must be EXACTLY the same set ("#13" never links to
 *   "Series 2"; a "/Qualifier/1" or "/Stage 1" subpage is another event).
 * - Year: a title that names a year must name the name's year; a title without
 *   a year ("Stake Ranked/Episode 5", "ESEA/Season 59/...") is accepted only when
 *   the name has an edition number (the number then identifies the event).
 * - A qualifier and its main event are different events (venue may differ):
 *   the name and the title must both be, or both not be, a qualifier.
 * - Words: every word of the name is in the title (extra title words such as
 *   the organiser "NODWIN Gaming" are fine), or every word of a title with >= 3
 *   words is in the name ("PGL/2026/Masters" for "PGL Masters Bucharest
 *   2026"). When BOTH sides have a word the other lacks, it is another event:
 *   "ESL Challenger League Europe Cup #3" vs ".../North America/Cup 3", "CCT
 *   South America Series 4" vs ".../South America/Challengers 4" (the old >= 80%
 *   rule accepted both: simulation on the 338 stored titles, 2026-11-09).
 * - Best = most of the name's words, then the shallowest title; a tie between
 *   two different titles is ambiguous and returns null. */
export function pickTournamentTitle(pandascoreName: string, titles: readonly string[]): string | null {
  const wantAll = tokens(pandascoreName);
  const year = pandascoreName.match(/\b(20\d{2})\b/)?.[1];
  const editions = editionNumbers(pandascoreName).join(",");
  const nameIsQualifier = QUALIFIER.test(norm(pandascoreName));
  let best: { t: string; s: number } | null = null;
  let tie = false;
  for (const t of titles) {
    const tYears = yearsOf(t);
    if (year && (tYears.length ? !tYears.includes(year) : !editions)) continue;
    if (editionNumbers(t).join(",") !== editions) continue;
    if (nameIsQualifier !== QUALIFIER.test(norm(t))) continue;
    const have = tokens(t);
    // A title without a year cannot contain the name's year as a word.
    const want = year && !tYears.length ? new Set([...wantAll].filter((w) => w !== year)) : wantAll;
    const hit = [...want].filter((w) => have.has(w)).length / Math.max(1, want.size);
    const nameInTitle = want.size > 0 && hit === 1;
    // A hub title whose own words are all in the name; a title with a word the
    // name lacks (BLAST "Premier" vs "Rivals") is never accepted this way.
    const subset = have.size >= 3 && [...have].every((w) => want.has(w));
    // Prefer the most complete match, then the tournament root over deep subpages.
    const s = hit - (t.split("/").length - 1) * 0.02;
    if (!(nameInTitle || subset) || (best && t === best.t)) continue;
    if (!best || s > best.s + 1e-9) { best = { t, s }; tie = false; }
    else if (Math.abs(s - best.s) <= 1e-9) tie = true;
  }
  // Two different pages fit equally well ("PGL Masters Bucharest 2026": "PGL/2026/Masters"
  // and "PGL/2026/Bucharest"): ambiguous, never linked.
  return best && !tie ? best.t : null;
}

/** A stored link still passes the current matching rules (links written by an
 * older rule, e.g. "CCT Europe Series #13 2026" -> "CCT/2026/Europe/Series 2",
 * are ignored by readers and searched again). */
export function linkStillValid(pandascoreName: string, title: string | null | undefined): boolean {
  return typeof title === "string" && title.length > 0 && pickTournamentTitle(pandascoreName, [title]) === title;
}

/** Search query for the official MediaWiki search. Names with an edition
 * number require THAT number in the title (Liquipedia titles many numbered
 * leagues without the year: "NODWIN Gaming/Clutch Series/14", "Stake
 * Ranked/Episode 5"), with the year as a plain word; other names require the
 * year in the title. "Season" is left out (the page may not use the word). */
export function tournamentSearchQuery(pandascoreName: string): string {
  const year = pandascoreName.match(/\b(20\d{2})\b/)?.[1];
  // Diacritics folded ("Série" -> "serie", not "s rie").
  let t = pandascoreName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  for (const [k, v] of Object.entries(ABBR)) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), v);
  const words = t.replace(/\b20\d{2}\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const editions = editionNumbers(pandascoreName);
  if (editions.length) {
    const ed = String(editions[0]);
    const rest = words.split(" ").filter((w) => w && w !== "season" && w !== ed);
    return [`intitle:${ed}`, ...rest, ...(year ? [year] : [])].join(" ");
  }
  return year ? `intitle:${year} ${words}` : words;
}

export type EventType = "offline" | "online" | "hybrid";
/** `|type=` of the page's {{Infobox league}} (Offline / Online / Hybrid), read
 * from wikitext the collector already downloaded (no extra request). Null when
 * the page has no infobox or the value is not recognised. */
export function parseInfoboxEventType(wikitext: string): EventType | null {
  const text = wikitext.replace(/<!--[\s\S]*?-->/g, "");
  const at = text.search(/\{\{\s*Infobox[ _]league\b/i);
  if (at < 0) return null;
  const close = text.slice(at).search(/\n\s*\}\}/);
  const box = close < 0 ? text.slice(at, at + 6000) : text.slice(at, at + close);
  const raw = box.match(/^\s*\|\s*type\s*=\s*([^|\n}]*)/im)?.[1]?.trim().toLowerCase() ?? "";
  if (!raw) return null;
  const off = /\b(offline|lan)\b/.test(raw), on = /\bonline\b/.test(raw);
  if (/\bhybrid\b/.test(raw) || (off && on)) return "hybrid";
  return off ? "offline" : on ? "online" : null;
}

/** Tournament ancestors of a Liquipedia title, nearest first: strip one
 * "/segment" at a time while the rest still names a year and has >= 2
 * segments ("BLAST/Premier/2026/Fall/Playoffs" -> "BLAST/Premier/2026/Fall",
 * "BLAST/Premier/2026"). Liquipedia ROOT titles contain "/" too, so the first
 * segment alone ("BLAST") is a series hub, never the event. */
export function titleAncestors(title: string): string[] {
  const parts = title.split("/"), out: string[] = [];
  for (let n = parts.length - 1; n >= 2; n--) {
    const t = parts.slice(0, n).join("/");
    if (/\b20\d{2}\b/.test(t)) out.push(t);
  }
  return out;
}

export type EventTypePage = { title: string; tier: string; event_type: string | null; parent_title: string | null;
  last_fetched_at: string | null; last_status: string | null };
const isEventType = (v: unknown): v is EventType => v === "offline" || v === "online" || v === "hybrid";

/** LAN/online of a linked title: its own infobox type, else the stored parent
 * page's, else the nearest ancestor's (subpages such as "/Playoffs" have no
 * infobox). Null = "não encontrado". */
export function venueTypeOf(title: string, pages: ReadonlyMap<string, Pick<EventTypePage, "event_type" | "parent_title">>): EventType | null {
  return venuePageOf(title, pages)?.type ?? null;
}

/** Same lookup as `venueTypeOf`, plus WHICH stored page gave the type, so the
 * dossier can show that page's fetch date next to "LAN/online". */
export function venuePageOf(title: string, pages: ReadonlyMap<string, Pick<EventTypePage, "event_type" | "parent_title">>):
  { type: EventType; title: string } | null {
  const own = pages.get(title);
  if (isEventType(own?.event_type)) return { type: own!.event_type as EventType, title };
  const chain = [...(own?.parent_title ? [own.parent_title] : []), ...titleAncestors(title)];
  for (const t of chain) { const v = pages.get(t)?.event_type; if (isEventType(v)) return { type: v, title: t }; }
  return null;
}

export const EVENT_TYPE_RETRY_MS = 12 * 3600_000;
export const EVENT_TYPE_MISSING_RETRY_MS = 72 * 3600_000;
/** Pages to read FIRST so linked tournaments get a LAN/online type: for each
 * linked title without a type (own, parent or ancestor), the title itself and
 * its stored parent/ancestors, never read or not read in the last 12h (72h
 * after "missing"). A linked page already read without a type whose nearest
 * year-bearing ancestor is not stored yet gets that ancestor enqueued (the
 * event root usually holds the infobox), as does a linked title not stored
 * as a page; the caller stores `enqueue` and may read it in the same batch.
 * Order: linked order, nearest first. */
export function eventTypeQueue(linked: readonly { title: string; tier: string }[], pages: ReadonlyMap<string, EventTypePage>, now: number, n: number):
  { fetch: string[]; enqueue: { title: string; tier: string; parent_title: null }[] } {
  const fetch: string[] = [], enqueue: { title: string; tier: string; parent_title: null }[] = [];
  const seen = new Set<string>();
  const readable = (p: EventTypePage | undefined) => {
    if (!p) return false;
    const at = p.last_fetched_at ? Date.parse(p.last_fetched_at) : NaN;
    if (!Number.isFinite(at)) return true;
    return now - at >= (p.last_status === "missing" ? EVENT_TYPE_MISSING_RETRY_MS : EVENT_TYPE_RETRY_MS);
  };
  for (const { title, tier } of linked) {
    if (fetch.length >= n) break;
    if (venueTypeOf(title, pages)) continue;
    const own = pages.get(title);
    // Linked but never stored as a page (e.g. an older link): enqueue it.
    if (!own) { if (!enqueue.some((e) => e.title === title)) enqueue.push({ title, tier, parent_title: null }); continue; }
    const chain = [title, ...(own.parent_title ? [own.parent_title] : []), ...titleAncestors(title)];
    for (const t of chain) {
      if (seen.has(t) || fetch.length >= n) continue;
      seen.add(t);
      if (readable(pages.get(t))) fetch.push(t);
    }
    const nearest = own.parent_title ?? titleAncestors(title)[0];
    if (own.last_fetched_at && nearest && !pages.has(nearest) && !enqueue.some((e) => e.title === nearest))
      enqueue.push({ title: nearest, tier: own.tier, parent_title: null });
  }
  return { fetch, enqueue };
}

/** Category discovery reads ONE tier category per run, rotating S -> A -> B -> C
 * by run slot (default: the UTC hour), so every tier is refreshed in turn and
 * no tier starves the others. */
export function discoveryTierIndex(now: number, tiers: number, slotMs = 3600_000): number {
  return tiers > 0 ? Math.floor(now / slotMs) % tiers : 0;
}

/** `nextAt`: earliest kickoff of a not-finished fixture of this tournament
 * (upcoming / postponed / live), when there is one. */
export type LinkCandidate = { name: string; tier: string; market: boolean; lastAt: number; nextAt?: number | null;
  /** Teams with a fixture in the next 48h that played this tournament in the last 90 days: their
   * map history (criterion "maps per team, 90 days") lives on this tournament's page. */
  upcomingTeams?: number };
export type LinkRow = { pandascore_name: string; liquipedia_title: string | null; searched_at: string; tier?: string | null; candidates?: unknown };
/** Tournaments with a fixture in the next 48h are searched first (criterion
 * "LAN/online known for the games of the next 24h"): they had waited behind
 * the never-searched events of the last 180 days (272 of 288 on 2026-11-09,
 * 101 of them S/A/B/C). */
export const UPCOMING_LINK_MS = 48 * 3600_000;
const LINK_RETRY_MS = 12 * 3600_000;
const LOW_TIER_RETRY_MS = 7 * 86400_000;
const TIER_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3, D: 4 };
const upcoming = (c: LinkCandidate, now: number) => typeof c.nextAt === "number" && Number.isFinite(c.nextAt) && c.nextAt <= now + UPCOMING_LINK_MS;

/** Order of PandaScore tournaments to search on Liquipedia (1 request each):
 * 1) a fixture in the next 48h and no valid link (never searched, a link that
 *    fails the current rules, or unlinked and searched >= 12h ago), soonest first;
 * 2) never searched or invalid link; 3) unlinked retries (after 12h; 7 days for
 *    C/D events without a Polymarket market). Within 2 and 3: first the events
 *    where teams playing in the next 48h have series of the last 90 days (most
 *    teams first; on 2026-11-10, 185 of the 546 recent series of the next-24h
 *    teams with < 8 maps were in tournaments never searched), then events with a
 *    Polymarket market, then S > A > B > C > D, then the most recent fixture. */
export function pickLinkCandidates(names: readonly LinkCandidate[], linked: readonly LinkRow[], now: number, n: number): LinkCandidate[] {
  const byName = new Map(linked.map((r) => [r.pandascore_name, r]));
  const lowTier = (c: LinkCandidate) => c.tier === "C" || c.tier === "D";
  const groups = names.flatMap((c) => {
    const row = byName.get(c.name);
    const soon = upcoming(c, now);
    if (!row) return [{ c, g: soon ? 0 : 1 }];
    if (row.liquipedia_title) return linkStillValid(c.name, row.liquipedia_title) ? [] : [{ c, g: soon ? 0 : 1 }];
    const wait = soon ? LINK_RETRY_MS : lowTier(c) && !c.market ? LOW_TIER_RETRY_MS : LINK_RETRY_MS;
    const at = Date.parse(row.searched_at);
    return Number.isFinite(at) && now - at <= wait ? [] : [{ c, g: soon ? 0 : 2 }];
  });
  return groups.sort((x, y) => x.g - y.g ||
    (x.g === 0 ? (x.c.nextAt ?? 0) - (y.c.nextAt ?? 0) : 0) ||
    (y.c.upcomingTeams ?? 0) - (x.c.upcomingTeams ?? 0) ||
    Number(y.c.market) - Number(x.c.market) ||
    (TIER_RANK[x.c.tier] ?? 9) - (TIER_RANK[y.c.tier] ?? 9) || y.c.lastAt - x.c.lastAt).slice(0, Math.max(0, n)).map((x) => x.c);
}

export type LocalLink = { name: string; tier: string; title: string; from: string | null };
/** Links made WITHOUT a request: a tournament with an edition number and no
 * valid link whose page is already stored (category discovery of
 * `liquipedia_map_pages`, root pages) or among the titles its previous search
 * returned, by the same `pickTournamentTitle`. Names without an edition number
 * still go through the search (a hub title could match too many stored pages).
 * `from` = the invalid title it replaces, if any. Upcoming (48h) first. */
export function localTournamentLinks(names: readonly LinkCandidate[], linked: readonly LinkRow[], storedTitles: readonly string[], now: number, max: number): LocalLink[] {
  const byName = new Map(linked.map((r) => [r.pandascore_name, r]));
  const out: LocalLink[] = [];
  const seen = new Set<string>();
  const order = names.slice().sort((x, y) => Number(upcoming(y, now)) - Number(upcoming(x, now)) || (x.nextAt ?? Infinity) - (y.nextAt ?? Infinity));
  for (const c of order) {
    if (out.length >= max) break;
    if (seen.has(c.name) || !editionNumbers(c.name).length) continue;
    seen.add(c.name);
    const row = byName.get(c.name);
    if (row && linkStillValid(c.name, row.liquipedia_title)) continue;
    const prev = Array.isArray(row?.candidates) ? (row!.candidates as unknown[]).filter((t): t is string => typeof t === "string") : [];
    const title = pickTournamentTitle(c.name, [...storedTitles, ...prev]);
    if (title && title !== row?.liquipedia_title) out.push({ name: c.name, tier: c.tier, title, from: row?.liquipedia_title ?? null });
  }
  return out;
}

export type LinkedTournament = { pandascore_name: string; liquipedia_title: string | null; tier: string | null; searched_at: string | null };
/** Valid links in the order their pages are read for LAN/online: tournaments
 * with a fixture in the next 48h (soonest first), then the most recently
 * searched; one entry per title. Invalid links (see `linkStillValid`) are left out. */
export function linkedForEventType(links: readonly LinkedTournament[], nextAtByName: ReadonlyMap<string, number>, now: number): { title: string; tier: string }[] {
  const soon = (l: LinkedTournament) => { const t = nextAtByName.get(l.pandascore_name); return typeof t === "number" && t <= now + UPCOMING_LINK_MS ? t : Infinity; };
  const at = (l: LinkedTournament) => { const t = l.searched_at ? Date.parse(l.searched_at) : NaN; return Number.isFinite(t) ? t : -Infinity; };
  const valid = links.filter((l) => linkStillValid(l.pandascore_name, l.liquipedia_title))
    .sort((a, b) => soon(a) - soon(b) || at(b) - at(a));
  const out = new Map<string, { title: string; tier: string }>();
  for (const l of valid) if (!out.has(l.liquipedia_title!)) out.set(l.liquipedia_title!, { title: l.liquipedia_title!, tier: String(l.tier ?? "D").toUpperCase() });
  return [...out.values()];
}

/** Reading priority of every validly linked Liquipedia title (0 = first): the
 * tournaments with a fixture in the next 48h (soonest first), then the ones
 * where teams playing in the next 48h have recent series (most teams first),
 * then the most recent fixture. One entry per title. */
export function linkedTitleRank(names: readonly LinkCandidate[], linked: readonly LinkRow[], now: number): Map<string, number> {
  const byName = new Map(linked.map((r) => [r.pandascore_name, r]));
  const soon = (c: LinkCandidate) => (upcoming(c, now) ? (c.nextAt as number) : Infinity);
  const valid = names.filter((c) => linkStillValid(c.name, byName.get(c.name)?.liquipedia_title))
    .sort((a, b) => (soon(a) === soon(b) ? 0 : soon(a) < soon(b) ? -1 : 1) || (b.upcomingTeams ?? 0) - (a.upcomingTeams ?? 0) || b.lastAt - a.lastAt);
  const out = new Map<string, number>();
  for (const c of valid) { const t = byName.get(c.name)!.liquipedia_title!; if (!out.has(t)) out.set(t, out.size); }
  return out;
}

export type QueuePage = { title: string; tier: string; last_fetched_at: string | null };
/** Order in which the due pages are read by the content batches (after the
 * LAN/online-first pages). Before 2026-11-10 the queue was "never read first,
 * then tier S > A > B > C > D": the subpages of the tournaments our fixtures
 * come from (where the series often are: "/Group Stage", "/Play-In") waited
 * behind every unread category page (38 behind 140 that day), tier D last.
 * 1) never-read pages of OUR tournaments (a linked title or a subpage of it), by `linkedRank`;
 * 2) ongoing pages (fast refresh), in the given order;
 * 3) the other never-read pages, by tier (new maps before any re-read);
 * 4) due re-reads of our tournaments, by `linkedRank`, oldest read first;
 * 5) the other re-reads, by tier, oldest read first. One entry per title. */
export function orderContentQueue<T extends QueuePage>(pages: readonly T[], linkedRank: ReadonlyMap<string, number>, ongoing: ReadonlySet<string> = new Set()): T[] {
  const rankOf = (title: string): number => {
    const parts = title.split("/");
    for (let n = parts.length; n >= 1; n--) { const r = linkedRank.get(parts.slice(0, n).join("/")); if (r !== undefined) return r; }
    return Infinity;
  };
  const readAt = (p: QueuePage) => { const t = p.last_fetched_at ? Date.parse(p.last_fetched_at) : NaN; return Number.isFinite(t) ? t : -Infinity; };
  const seen = new Set<string>();
  const keyed = pages.filter((p) => (seen.has(p.title) ? false : (seen.add(p.title), true))).map((p, i) => {
    const rank = rankOf(p.title), unread = readAt(p) === -Infinity;
    const own = rank !== Infinity;
    const group = own && unread ? 0 : ongoing.has(p.title) ? 1 : unread ? 2 : own ? 3 : 4;
    return { p, i, group, rank, unread, at: readAt(p), tier: TIER_RANK[p.tier] ?? 9 };
  });
  const num = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);
  return keyed.sort((x, y) => x.group - y.group ||
    (x.group === 1 ? x.i - y.i : 0) ||
    (x.group === 2 || x.group === 4 ? x.tier - y.tier : num(x.rank, y.rank)) ||
    num(x.at, y.at) || x.i - y.i).map((k) => k.p);
}

/** Liquipedia searches a run may still make. The run keeps one request for the
 * content batch; when never-read pages of our tournaments are waiting it keeps
 * two (the first batch is taken by the LAN/online-first pages, so with three
 * searches those pages were never reached: 0-1 regular pages per run on 2026-11-10). */
export function linkSearchBudget(maxRequests: number, ownPagesUnread: number): number {
  return Math.max(0, maxRequests - (ownPagesUnread > 0 ? 2 : 1));
}
