/**
 * Pure parser of the {{ExternalMediaLink}} entries (interviews, articles,
 * videos) that Liquipedia tournament pages list next to a team icon:
 *   *{{TeamIcon|vitality}} {{ExternalMediaLink|date=2026-11-08|link=https://...|title=...|by=...|of=hltv|player=apEX|type=interview}}
 * Read from wikitext the map collector ALREADY downloads (no extra request,
 * never HTML). Display-only context: never a model input, a pick or a gate.
 * Source: Liquipedia contributors, CC BY-SA 3.0.
 */
import { closeOf, templateParams } from "./liquipedia-matches";

export const LIQUIPEDIA_MEDIA_PARSER_VERSION = "lp-media-v1";

export type LpMediaLink = {
  /** Calendar date of publication as written on the page ("AAAA-MM-DD"). */
  date: string;
  url: string;
  title: string;
  /** `|of=` (outlet / publisher key, e.g. "hltv"); null when the page gives none. */
  outlet: string | null;
  /** `|by=` (author). */
  author: string | null;
  player: string | null;
  /** `|type=` lower-case ("interview", "article", "video", ...). */
  kind: string | null;
  language: string | null;
  /** Team templates on the same list line (else the team heading above it), lower-case.
   * Empty = the page does not attribute the entry to a team. */
  teams: string[];
};

const TEAM_TEMPLATE = /\{\{\s*(?:TeamIcon|TeamShort|TeamBracket|TeamPart|Team2|Team)\s*\|\s*([^|{}]+?)\s*(?=\||\}\})/gi;
const validTeam = (n: string) => n.length > 0 && n.length <= 80 && !/[#<>[\]\r\n]/.test(n) && !/^(tbd|tba|bye)$/.test(n);

/** Team template names in a wikitext fragment, lower-case, in order, no duplicates. */
export function teamIcons(fragment: string): string[] {
  const out: string[] = [];
  TEAM_TEMPLATE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TEAM_TEMPLATE.exec(fragment))) {
    const n = m[1]!.trim().toLowerCase();
    if (validTeam(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Plain text of a template value: wiki links, bold/italic quotes, nested
 * templates, HTML tags and common entities removed; null when nothing is left. */
export function plainText(v: string | undefined, max: number): string | null {
  if (!v) return null;
  const s = v.replace(/\{\{!\}\}/g, "|")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1")
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/'{2,}/g, "")
    .replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/** "2026-11-08" (also "2026-11-8") -> "2026-11-08" when it is a real calendar date; else null. */
export function mediaDate(v: string | undefined): string | null {
  const m = (v ?? "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
  if (!m) return null;
  const y = +m[1]!, mo = +m[2]!, d = +m[3]!;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (y < 2012 || y > 2100 || t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

const validUrl = (u: string) => u.length <= 500 && /^https?:\/\/[^\s<>"{}|\\^`[\]]{4,}$/i.test(u);

/** Team icons of the nearest heading / ";" line above `lineStart` (a list
 * grouped by team). An icon-less heading ends the search: no attribution. */
function headingTeams(text: string, lineStart: number): string[] {
  let end = lineStart - 1;
  for (let i = 0; i < 60 && end > 0; i++) {
    const start = text.lastIndexOf("\n", end - 1) + 1;
    const line = text.slice(start, end).trim();
    if (/^=+.*=+$/.test(line) || line.startsWith(";")) return teamIcons(line);
    end = start - 1;
  }
  return [];
}

/** Every {{ExternalMediaLink}} with a real date, an http(s) link and a title. */
export function parseExternalMediaLinks(wikitext: string): LpMediaLink[] {
  const text = wikitext.replace(/<!--[\s\S]*?-->/g, "");
  const out: LpMediaLink[] = [];
  const seen = new Set<string>();
  const re = /\{\{\s*ExternalMediaLink\s*(?=\||\n)/gi;
  let m: RegExpExecArray | null, prevEnd = 0;
  while ((m = re.exec(text))) {
    const end = closeOf(text, m.index);
    if (end < 0) break;
    re.lastIndex = end;
    const p = templateParams(text.slice(m.index + 2, end - 2)).named;
    const lineStart = text.lastIndexOf("\n", m.index - 1) + 1;
    // Icons between the previous entry of the same line (if any) and this one.
    const own = teamIcons(text.slice(Math.max(lineStart, prevEnd), m.index));
    prevEnd = end;
    const date = mediaDate(p.get("date"));
    const url = (p.get("link") ?? p.get("url") ?? "").trim();
    const main = plainText(p.get("title"), 300);
    const translated = plainText(p.get("translatedtitle") ?? p.get("trans_title"), 200);
    const title = main && translated && translated !== main ? plainText(`${main} [${translated}]`, 300) : main ?? translated;
    if (!date || !validUrl(url) || !title) continue;
    const teams = own.length ? own : headingTeams(text, lineStart);
    const key = [url, date, title, teams.join(",")].join("\n");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date, url, title, outlet: plainText(p.get("of") ?? p.get("source"), 80), author: plainText(p.get("by") ?? p.get("author"), 120),
      player: plainText(p.get("player") ?? p.get("subject1"), 120), kind: plainText(p.get("type"), 40)?.toLowerCase() ?? null,
      language: plainText(p.get("language") ?? p.get("lang"), 20), teams });
  }
  return out;
}
