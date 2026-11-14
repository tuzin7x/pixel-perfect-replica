/**
 * Pure parser for Liquipedia Counter-Strike tournament wikitext (Match2
 * templates). Extracts finished series with their maps and map scores.
 * Read via the official MediaWiki API (revisions content), never HTML.
 * Source: Liquipedia contributors, CC BY-SA 3.0.
 */
/** v4 (2026-11-09): best-of from the enclosing Matchlist/Bracket (or the map
 * slots when consistent with the score), tolerant MapVeto reading. */
export const LIQUIPEDIA_MAPS_PARSER_VERSION = "lp-match2-maps-v4";

export type LpMap = { index: number; name: string; score1: number; score2: number };
export type LpVeto = { team: 1 | 2; action: "pick" | "ban"; map: string; round: number };
export type LpMatch = {
  /** Stable within a page: date + both opponents + order of appearance. */
  key: string;
  team1: string; team2: string;
  playedAt: string | null; bestOf: number | null;
  maps: LpMap[];
  /** Map veto from {{MapVeto}} (decider excluded); empty when not recorded. */
  vetoes: LpVeto[];
};

/** Index of the matching "}}" for a "{{" at `start`, or -1. */
export function closeOf(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === "{" && text[i + 1] === "{") { depth++; i++; }
    else if (text[i] === "}" && text[i + 1] === "}") { depth--; i++; if (depth === 0) return i + 1; }
  }
  return -1;
}

/** Top-level `|name=value` params of a template body (nested templates/links kept intact). */
export function templateParams(body: string): { named: Map<string, string>; positional: string[] } {
  const named = new Map<string, string>(); const positional: string[] = [];
  let braces = 0, links = 0, cur = "", first = true;
  const push = () => {
    if (first) { first = false; cur = ""; return; }
    const eq = cur.indexOf("=");
    const nestedBefore = eq >= 0 && /\{\{|\[\[/.test(cur.slice(0, eq));
    if (eq > 0 && !nestedBefore) named.set(cur.slice(0, eq).trim().toLowerCase(), cur.slice(eq + 1).trim());
    else positional.push(cur.trim());
    cur = "";
  };
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === "{{") { braces++; cur += two; i++; continue; }
    if (two === "}}") { braces--; cur += two; i++; continue; }
    if (two === "[[") { links++; cur += two; i++; continue; }
    if (two === "]]") { links--; cur += two; i++; continue; }
    if (body[i] === "|" && braces === 0 && links === 0) { push(); continue; }
    cur += body[i];
  }
  push();
  return { named, positional };
}

const stripComments = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "");
/** Inner body of the first template named `name` in `value` (without braces), or null. */
function inner(value: string, name: RegExp): string | null {
  const m = value.match(/\{\{\s*([^|}]+)/);
  if (!m || !name.test(m[1]!.trim())) return null;
  const start = value.indexOf("{{"); const end = closeOf(value, start);
  return end < 0 ? null : value.slice(start + 2, end - 2);
}

const TZ: Record<string, number> = { UTC: 0, GMT: 0, CET: 1, CEST: 2, EET: 2, EEST: 3, MSK: 3, BST: 1, WET: 0, WEST: 1,
  EST: -5, EDT: -4, CST: -6, CDT: -5, PST: -8, PDT: -7, BRT: -3, SGT: 8, CST8: 8, KST: 9, JST: 9, AEST: 10, AEDT: 11, IST: 5.5 };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "November 6, 2026 - 14:30 {{Abbr/CET}}" -> ISO UTC; unknown zone -> UTC; date only -> 12:00 UTC. */
export function parseLpDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = stripComments(raw);
  const m = s.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})(?:\s*-\s*(\d{1,2}):(\d{2}))?/);
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
  let y: number, mo: number, d: number, h = 12, mi = 0, timed = false;
  if (m) {
    mo = MONTHS.indexOf(m[1]!.toLowerCase()); if (mo < 0) return null;
    y = +m[3]!; d = +m[2]!; if (m[4]) { h = +m[4]; mi = +m[5]!; timed = true; }
  } else if (iso) {
    y = +iso[1]!; mo = +iso[2]! - 1; d = +iso[3]!; if (iso[4]) { h = +iso[4]; mi = +iso[5]!; timed = true; }
  } else return null;
  const zone = s.match(/Abbr\/([A-Z0-9]+)/)?.[1] ?? s.match(/\b(UTC|GMT|CES?T|EES?T)\b/)?.[1];
  const off = timed && zone && zone in TZ ? TZ[zone]! : 0;
  const t = Date.UTC(y, mo, d, h, mi) - off * 3600_000;
  return Number.isFinite(t) && y >= 2012 && y <= 2100 ? new Date(t).toISOString() : null;
}

function opponentName(v: string | undefined): string | null {
  if (!v) return null;
  const body = inner(stripComments(v), /^TeamOpponent$/i);
  if (body === null) return null;
  const p = templateParams(body);
  const name = (p.positional[0] ?? p.named.get("template") ?? "").trim();
  return name && !/^(tbd|tba|bye|)$/i.test(name) ? name.toLowerCase() : null;
}

const int = (v: string | undefined) => (v !== undefined && /^\s*\d{1,3}\s*$/.test(v) ? Number(v) : null);

function parseMap(v: string, index: number): LpMap | null {
  const body = inner(stripComments(v), /^Map$/i);
  if (body === null) return null;
  const p = templateParams(body).named;
  const name = (p.get("map") ?? "").trim();
  // Liquipedia CS stores half scores (t1t/t1ct/t2t/t2ct) plus overtime halves
  // (o1t1t, o1t1ct, ...); an explicit score1/score2 wins when present.
  const half = (team: 1 | 2) => {
    const base = [int(p.get(`t${team}t`)), int(p.get(`t${team}ct`))];
    if (base.some(x => x === null)) return null;
    let total = base[0]! + base[1]!;
    for (let o = 1; o <= 10; o++) {
      const a = int(p.get(`o${o}t${team}t`)), b = int(p.get(`o${o}t${team}ct`));
      if (a === null && b === null) break;
      total += (a ?? 0) + (b ?? 0);
    }
    return total;
  };
  const s1 = int(p.get("score1")) ?? half(1), s2 = int(p.get("score2")) ?? half(2);
  if (!name || /^(tbd|tba|default|unknown|)$/i.test(name) || s1 === null || s2 === null || s1 === s2) return null;
  if (p.has("finished") && !/^(true|1|yes)$/i.test(p.get("finished")!)) return null;
  return { index, name: mapName(name), score1: s1, score2: s2 };
}

const mapName = (n: string) => n.replace(/^de_/i, "").replace(/_/g, " ").trim().replace(/\b\w/g, c => c.toUpperCase());

const VETO_ACTION: Record<string, "pick" | "ban"> = { pick: "pick", picked: "pick", ban: "ban", banned: "ban", remove: "ban", removed: "ban" };

/** {{MapVeto|firstpick=1|types=ban,ban,pick,pick,ban,ban,decider|t1map1=..|t2map1=..}} -> per-team actions.
 * Tolerant of the variants seen on Liquipedia: `vetoes`/`veto` as template
 * names, action words with capitals or past tense, `t1map1` or `map1t1`
 * keys, and a round where only one team acted. The decider is excluded. */
export function parseMapVeto(v: string | undefined): LpVeto[] {
  if (!v) return [];
  const body = inner(stripComments(v), /^(Map ?Veto|Veto|Vetoes)$/i);
  if (body === null) return [];
  const p = templateParams(body).named;
  const types = (p.get("types") ?? p.get("type") ?? "").split(",").map(x => x.trim().toLowerCase());
  const out: LpVeto[] = [];
  types.forEach((t, i) => {
    const action = VETO_ACTION[t];
    if (!action) return;
    for (const team of [1, 2] as const) {
      const m = (p.get(`t${team}map${i + 1}`) ?? p.get(`map${i + 1}t${team}`) ?? "").trim();
      if (m && !/^(tbd|tba|)$/i.test(m) && !/[{}\[\]|]/.test(m)) out.push({ team, action, map: mapName(m), round: i + 1 });
    }
  });
  return out;
}

const CONTAINER = /\{\{\s*(Matchlist|MatchList|Bracket|SingleMatch)\s*(?=\||\n|\})/g;
/** [start, end, bestof] of every Matchlist/Bracket container (top-level `bestof=`). */
function containers(text: string): { start: number; end: number; bestOf: number | null }[] {
  const out: { start: number; end: number; bestOf: number | null }[] = [];
  CONTAINER.lastIndex = 0; let m: RegExpExecArray | null;
  while ((m = CONTAINER.exec(text))) {
    const end = closeOf(text, m.index);
    if (end < 0) continue;
    const bo = int(templateParams(text.slice(m.index + 2, end - 2)).named.get("bestof"));
    out.push({ start: m.index, end, bestOf: bo && [1, 3, 5].includes(bo) ? bo : null });
  }
  return out;
}

/** Best-of: the Match's own `bestof`, else the innermost container's, else the
 * number of map slots when it is 1/3/5 AND the winner's map count fits it
 * (2-0 or 2-1 in 3 slots); otherwise unknown (null), never guessed. */
export function seriesBestOf(own: number | null, container: number | null, slots: number, maps: readonly LpMap[]): number | null {
  for (const bo of [own, container]) if (bo && [1, 3, 5].includes(bo)) return bo;
  if (![1, 3, 5].includes(slots)) return null;
  const w1 = maps.filter(x => x.score1 > x.score2).length, w2 = maps.length - w1;
  return Math.max(w1, w2) === (slots + 1) / 2 && Math.min(w1, w2) < (slots + 1) / 2 ? slots : null;
}

/** Veto templates present in the raw page text (re-audit item 19, 2026-11-14): 0 veto rows were ever stored
 * from 936 pages, so the collectors log this next to the parsed vetoes. Templates seen with 0 parsed =
 * a parser gap; no template = the source page carries no inline veto. Counts only; no extra request. */
export function vetoTemplateCount(wikitext: string): number {
  return (stripComments(wikitext).match(/\{\{\s*(Map ?Veto|Vetoes)\b|\|\s*(map)?veto\s*=/gi) ?? []).length;
}

/** Every Match template with two named opponents and at least one finished map. */
export function parseLiquipediaMatches(wikitext: string): LpMatch[] {
  const text = stripComments(wikitext);
  const out: LpMatch[] = []; const seen = new Map<string, number>();
  const boxes = containers(text);
  const re = /\{\{\s*Match\s*(?=\||\n)/g; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = closeOf(text, m.index);
    if (end < 0) break;
    const p = templateParams(text.slice(m.index + 2, end - 2)).named;
    re.lastIndex = end;
    const team1 = opponentName(p.get("opponent1")), team2 = opponentName(p.get("opponent2"));
    if (!team1 || !team2 || team1 === team2) continue;
    const maps: LpMap[] = [];
    for (let i = 1; i <= 7; i++) { const v = p.get("map" + i); if (v) { const x = parseMap(v, i); if (x) maps.push(x); } }
    if (!maps.length) continue;
    const vetoes = parseMapVeto(p.get("mapveto") ?? p.get("veto"));
    const playedAt = parseLpDate(p.get("date"));
    const own = int(p.get("bestof"));
    const box = boxes.filter(b => b.start < m!.index && b.end >= end).sort((a, b) => b.start - a.start)[0];
    let slots = 0; for (let i = 1; i <= 7; i++) if (p.has("map" + i)) slots = i;
    const bo = seriesBestOf(own, box?.bestOf ?? null, slots, maps);
    const base = `${playedAt?.slice(0, 16) ?? "nodate"}|${team1}|${team2}`;
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    out.push({ key: `${base}|${n}`, team1, team2, playedAt, bestOf: bo, maps, vetoes });
  }
  return out;
}
