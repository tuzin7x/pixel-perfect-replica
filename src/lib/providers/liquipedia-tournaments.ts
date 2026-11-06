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
 * Requires the same year (when the name has one) and >= 80% of the name's words. */
export function pickTournamentTitle(pandascoreName: string, titles: readonly string[]): string | null {
  const want = tokens(pandascoreName);
  const year = pandascoreName.match(/\b(20\d{2})\b/)?.[1];
  let best: { t: string; s: number } | null = null;
  for (const t of titles) {
    if (year && !t.includes(year)) continue;
    const have = tokens(t);
    const hit = [...want].filter((w) => have.has(w)).length / Math.max(1, want.size);
    // Prefer the tournament root over deep subpages.
    const s = hit - (t.split("/").length - 1) * 0.02;
    if (hit >= 0.8 && (!best || s > best.s)) best = { t, s };
  }
  return best?.t ?? null;
}
