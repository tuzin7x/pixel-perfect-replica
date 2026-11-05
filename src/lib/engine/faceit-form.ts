/**
 * Recent individual form from FACEIT's official per-player match stats
 * (`/players/{id}/games/cs2/stats`). These are FACEIT matches (pugs/leagues on
 * the platform), NOT official pro matches: shown as an individual form signal.
 * Pure parser/summary.
 */
export type FaceitRecentForm = { matches: number; winRate: number | null; kd: number | null; adr: number | null; hs: number | null; lastMatchAt: string | null };

const num = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN; return Number.isFinite(n) ? n : null; };

export function summarizeFaceitRecent(raw: unknown): FaceitRecentForm | null {
  const items = raw && typeof raw === "object" && Array.isArray((raw as any).items) ? (raw as any).items : null;
  if (!items) return null;
  let n = 0, wins = 0, kills = 0, deaths = 0, adrSum = 0, adrN = 0, hsSum = 0, hsN = 0, last: number | null = null;
  for (const it of items.slice(0, 30)) {
    const s = it?.stats && typeof it.stats === "object" ? it.stats : null;
    if (!s) continue;
    n++;
    if (String(s.Result ?? "") === "1") wins++;
    const k = num(s.Kills), d = num(s.Deaths), a = num(s.ADR), h = num(s["Headshots %"]);
    if (k !== null && d !== null) { kills += k; deaths += d; }
    if (a !== null) { adrSum += a; adrN++; }
    if (h !== null) { hsSum += h; hsN++; }
    const t = num(s["Match Finished At"]) ?? (typeof s["Updated At"] === "string" ? Date.parse(s["Updated At"]) : null);
    if (t !== null && Number.isFinite(t)) last = Math.max(last ?? 0, t > 1e12 ? t : t * 1000);
  }
  if (!n) return { matches: 0, winRate: null, kd: null, adr: null, hs: null, lastMatchAt: null };
  const r = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  return { matches: n, winRate: r(wins / n, 3), kd: deaths > 0 ? r(kills / deaths) : null, adr: adrN ? r(adrSum / adrN, 1) : null,
    hs: hsN ? r(hsSum / hsN, 1) : null, lastMatchAt: last ? new Date(last).toISOString() : null };
}
