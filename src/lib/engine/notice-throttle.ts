/**
 * On-screen notices without flooding (friend of the owner, 2026-11-24: "em partida de tier 1 não para de pipocar,
 * nem dá pra mexer na parte de baixo"). Pure rules: the moves of the same match become ONE notice, a match pops at
 * most once every 10 min, at most 2 notices per batch, and the viewer can choose "só importantes" or turn them off
 * (or mute for 1 h). Everything still goes to the bell and Alertas; this only decides what pops on screen.
 */
export type NoticeMode = "todos" | "importantes" | "desligado";
export interface NoticePrefs { mode: NoticeMode; muteUntil: number }
export interface NoticeMove { key: string; matchKey: string; kind: string; usd: number; at: number }
export interface NoticeGroup<T extends NoticeMove> { matchKey: string; items: T[]; usd: number; at: number }

export const NOTICE_COOLDOWN_MS = 10 * 60_000;
export const NOTICE_MAX_PER_BATCH = 2;
export const IMPORTANT_USD = 1_000;
export const DEFAULT_NOTICE_PREFS: NoticePrefs = { mode: "todos", muteUntil: 0 };

export const isImportant = (m: NoticeMove) => m.kind === "elite" || m.usd >= IMPORTANT_USD;

export function planNotices<T extends NoticeMove>(fresh: T[], lastShown: Map<string, number>, now: number, prefs: NoticePrefs) {
  if (prefs.mode === "desligado" || prefs.muteUntil > now) return { show: [] as NoticeGroup<T>[], held: fresh.length };
  const eligible = prefs.mode === "importantes" ? fresh.filter(isImportant) : fresh;
  const byMatch = new Map<string, T[]>();
  for (const m of eligible) byMatch.set(m.matchKey, [...(byMatch.get(m.matchKey) ?? []), m]);
  const groups: NoticeGroup<T>[] = [];
  for (const [matchKey, items] of byMatch) {
    const last = lastShown.get(matchKey);
    if (last !== undefined && now - last < NOTICE_COOLDOWN_MS) continue;
    groups.push({ matchKey, items: items.sort((a, b) => b.usd - a.usd), usd: items.reduce((s, x) => s + x.usd, 0), at: Math.max(...items.map((x) => x.at)) });
  }
  // Biggest money first: with many games live, the ones that matter most pop.
  const show = groups.sort((a, b) => b.usd - a.usd).slice(0, NOTICE_MAX_PER_BATCH);
  return { show, held: fresh.length - show.reduce((s, g) => s + g.items.length, 0) };
}
