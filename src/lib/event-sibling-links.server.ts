/**
 * Every market of a linked match (owner 2026-11-24: "mapa 1, mapa 2… mesmo depois de acabar"). A fixture is usually
 * linked through its series market only, so its map / totals / handicap markets were never collected. Evidence here is
 * the strongest Polymarket gives: the sibling sits in the SAME Gamma event as a market already verified for that
 * fixture. Append-only (`ignoreDuplicates`), never moves a condition already claimed by another fixture (unique
 * lower(condition_id) index), at most MAX_EVENTS Gamma reads per run.
 */
type Db = any;
const MAX_EVENTS = 12;
const MAX_MARKETS_PER_EVENT = 40;
const CONDITION = /^0x[0-9a-f]{64}$/;

const list = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") { try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } }
  return [];
};

export interface SiblingRow { condition_id: string; match_id: string; outcome_0_condition: string; outcome_1_condition: string; market_name: string }

/** Pure: the markets of one Gamma event that are not linked yet, as link rows for `matchId`. */
export function siblingRows(event: unknown, matchId: string, linked: Set<string>): SiblingRow[] {
  const ms: any[] = Array.isArray((event as any)?.markets) ? (event as any).markets : [];
  if (ms.length > MAX_MARKETS_PER_EVENT) return [];
  const own = ms.map((m) => String(m?.conditionId ?? "").toLowerCase());
  if (!own.some((c) => linked.has(c))) return []; // the event must hold a market already verified for this fixture
  const out: SiblingRow[] = [];
  for (const m of ms) {
    const c = String(m?.conditionId ?? "").toLowerCase();
    const names = list(m?.outcomes);
    const question = String(m?.question ?? "").trim();
    if (!CONDITION.test(c) || linked.has(c) || names.length !== 2 || !question) continue;
    out.push({ condition_id: c, match_id: matchId, outcome_0_condition: names[0]!, outcome_1_condition: names[1]!, market_name: question });
  }
  return out;
}

export async function linkEventSiblings(db: Db, now = Date.now()) {
  const from = new Date(now - 12 * 3_600_000).toISOString(), to = new Date(now + 24 * 3_600_000).toISOString();
  const { data: ms, error } = await db.from("matches").select("id").gte("scheduled_at", from).lte("scheduled_at", to).limit(1000);
  if (error) throw new Error("matches: " + error.message);
  const ids = (ms ?? []).map((m: any) => m.id as string);
  if (!ids.length) return { events: 0, linked: 0 };
  const links: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: le } = await db.from("match_market_links").select("match_id,condition_id,market_name").in("match_id", ids.slice(i, i + 200)).limit(3000);
    if (le) throw new Error("match_market_links: " + le.message);
    links.push(...(data ?? []));
  }
  const byMatch = new Map<string, Set<string>>();
  for (const l of links) {
    const s = byMatch.get(l.match_id) ?? new Set<string>();
    s.add(String(l.condition_id).toLowerCase());
    byMatch.set(l.match_id, s);
  }
  // Fixtures with a series link but no map link yet; the series title carries "(BO3)".
  const series = links.filter((l) => /\(BO\d\)/i.test(String(l.market_name ?? "")));
  const wanted = series.filter((l) => (byMatch.get(l.match_id)?.size ?? 0) <= 1).slice(0, MAX_EVENTS);
  let events = 0, linked = 0;
  for (const l of wanted) {
    const cond = String(l.condition_id).toLowerCase();
    const r = await fetch(`https://gamma-api.polymarket.com/markets?condition_ids=${cond}&closed=any`, { signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" } }).catch(() => null);
    if (!r?.ok) continue;
    const arr = await r.json().catch(() => []);
    const slug = String((Array.isArray(arr) ? arr[0] : null)?.events?.[0]?.slug ?? "");
    if (!/^[\w-]{3,200}$/.test(slug)) continue;
    const e = await fetch(`https://gamma-api.polymarket.com/events?slug=${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(5_000), headers: { accept: "application/json" } }).catch(() => null);
    if (!e?.ok) continue;
    const evs = await e.json().catch(() => []);
    events++;
    const rows = siblingRows(Array.isArray(evs) ? evs[0] : null, l.match_id, byMatch.get(l.match_id) ?? new Set([cond]));
    if (!rows.length) continue;
    const { error: we } = await db.from("match_market_links").upsert(rows, { onConflict: "match_id,condition_id", ignoreDuplicates: true });
    if (!we) linked += rows.length;
  }
  return { events, linked };
}
