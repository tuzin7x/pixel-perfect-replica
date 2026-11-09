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

const tokens = (s: string) => {
  let t = s.toLowerCase().replace(/[_/\-:.,()]/g, " ").replace(/\s+/g, " ").trim();
  for (const [k, v] of Object.entries(ABBR)) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), v);
  return new Set(t.split(" ").filter((w) => w.length > 1 && !["the", "of", "cs", "cs2", "counter", "strike"].includes(w)));
};

/** Best Liquipedia title for a PandaScore tournament name, or null.
 * Requires the same year (when the name has one) and >= 80% of the name's words,
 * or a title whose words (>= 3) are all contained in the name. */
export function pickTournamentTitle(pandascoreName: string, titles: readonly string[]): string | null {
  const want = tokens(pandascoreName);
  const year = pandascoreName.match(/\b(20\d{2})\b/)?.[1];
  let best: { t: string; s: number } | null = null;
  for (const t of titles) {
    if (year && !t.includes(year)) continue;
    const have = tokens(t);
    const hit = [...want].filter((w) => have.has(w)).length / Math.max(1, want.size);
    // Prefer the tournament root over deep subpages.
    // Also accept a hub title whose own words are all in the name (e.g.
    // "PGL/2026/Masters" for "PGL Masters Bucharest 2026"); a title with a word
    // the name lacks (BLAST "Premier" vs "Rivals") is never accepted this way.
    const subset = have.size >= 3 && [...have].every((w) => want.has(w));
    const s = hit - (t.split("/").length - 1) * 0.02;
    if ((hit >= 0.8 || subset) && (!best || s > best.s)) best = { t, s };
  }
  return best?.t ?? null;
}

/** Search query for the official MediaWiki search: the year must be in the title. */
export function tournamentSearchQuery(pandascoreName: string): string {
  const year = pandascoreName.match(/\b(20\d{2})\b/)?.[1];
  let t = pandascoreName.toLowerCase();
  for (const [k, v] of Object.entries(ABBR)) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), v);
  const words = t.replace(/\b20\d{2}\b/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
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

/** Category discovery reads ONE tier category per run, rotating S -> A -> B -> C
 * by run slot (default: the UTC hour), so every tier is refreshed in turn and
 * no tier starves the others. */
export function discoveryTierIndex(now: number, tiers: number, slotMs = 3600_000): number {
  return tiers > 0 ? Math.floor(now / slotMs) % tiers : 0;
}

export type LinkCandidate = { name: string; tier: string; market: boolean; lastAt: number };
export type LinkRow = { pandascore_name: string; liquipedia_title: string | null; searched_at: string };
/** Order of PandaScore tournaments to search on Liquipedia (1 request each):
 * never-searched first, then unlinked retries (after 12h; 7 days for C/D
 * events without a Polymarket market). Within each group: events with a
 * Polymarket market, then S > A > B > C > D, then the most recent fixture. */
export function pickLinkCandidates(names: readonly LinkCandidate[], linked: readonly LinkRow[], now: number, n: number): LinkCandidate[] {
  const byName = new Map(linked.map((r) => [r.pandascore_name, r]));
  const rank: Record<string, number> = { S: 0, A: 1, B: 2, C: 3, D: 4 };
  const lowTier = (c: LinkCandidate) => c.tier === "C" || c.tier === "D";
  const groups = names.flatMap((c) => {
    const row = byName.get(c.name);
    if (!row) return [{ c, g: 0 }];
    if (row.liquipedia_title) return [];
    const wait = lowTier(c) && !c.market ? 7 * 86400_000 : 12 * 3600_000;
    const at = Date.parse(row.searched_at);
    return Number.isFinite(at) && now - at <= wait ? [] : [{ c, g: 1 }];
  });
  return groups.sort((x, y) => x.g - y.g || Number(y.c.market) - Number(x.c.market) ||
    (rank[x.c.tier] ?? 9) - (rank[y.c.tier] ?? 9) || y.c.lastAt - x.c.lastAt).slice(0, Math.max(0, n)).map((x) => x.c);
}
