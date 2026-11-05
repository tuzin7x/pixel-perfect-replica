/** Pure extraction of MediaWiki wikitext obtained through the official API.
 * Squad/Person only: never follows citations or parses timeline prose as facts.
 * No model input: effective roster dates and knowledge timestamps stay distinct. */
import type { RosterHistoryDate, RosterHistoryEntry } from "./types";
export const LIQUIPEDIA_PARSER_VERSION = "squad-person-v1";
export const LIQUIPEDIA_TERMS = "https://liquipedia.net/api-terms-of-use";
export const LIQUIPEDIA_LICENSE = "https://creativecommons.org/licenses/by-sa/3.0/";
export const LIQUIPEDIA_ATTRIBUTION = "Liquipedia contributors — CC BY-SA 3.0. Modificações: extração e normalização; datas ambíguas preservadas sem inferência.";
export const validLiquipediaId = (id: string) => /^[1-9][0-9]{0,9}$/.test(id);
export const validLiquipediaTitle = (title: string) => title.length > 0 && title.length <= 200 && !/[|#<>{}\[\]:\r\n]/.test(title);

const stripRefs = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/<ref\b[^>]*\/>/gi, "").replace(/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, "");
/** Split only outside nested templates AND wiki links (both may contain pipes). */
function parts(text: string): string[] {
  const out: string[] = []; let braces = 0, links = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const pair = text.slice(i, i + 2);
    if (pair === "{{") { braces++; i++; }
    else if (pair === "}}") { braces--; i++; }
    else if (pair === "[[") { links++; i++; }
    else if (pair === "]]") { links--; i++; }
    else if (text[i] === "|" && !braces && !links) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start)); return out;
}
function templates(text: string): string[] {
  const stack: number[] = [], out: { at: number; text: string }[] = [];
  for (let i = 0; i < text.length - 1; i++) {
    const pair = text.slice(i, i + 2);
    if (pair === "{{") {
      if (stack.length >= 100) throw new Error("Wikitext Liquipedia excede a profundidade suportada.");
      stack.push(i); i++;
    } else if (pair === "}}" && stack.length) {
      const start = stack.pop()!; out.push({ at: start, text: text.slice(start + 2, i) }); i++;
    }
  }
  if (stack.length) throw new Error("Wikitext Liquipedia incompleto.");
  return out.sort((a, b) => a.at - b.at).map(x => x.text);
}
function fields(body: string) {
  const [name, ...params] = parts(body), values: Record<string, string> = {};
  for (const param of params) {
    const m = /^\s*([a-z_]+)\s*=([\s\S]*)$/i.exec(param);
    if (!m) continue;
    const key = m[1]!.toLowerCase(), value = m[2]!.trim();
    if (key in values && values[key] !== value) throw new Error("Campo Liquipedia duplicado e conflitante.");
    values[key] = value;
  }
  return { name: name?.trim().toLowerCase(), values };
}

export function liquipediaRosterDate(raw: string | undefined): RosterHistoryDate {
  const original = raw?.trim() || null;
  if (original && original.length > 1024) throw new Error("Campo de data Liquipedia grande demais.");
  const clean = stripRefs(original ?? "").trim();
  const result = (precision: RosterHistoryDate["precision"], date: string | null = null): RosterHistoryDate => ({ date, precision, raw: original });
  if (!clean) return result("unknown");
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const ms = Date.parse(clean + "T00:00:00Z");
    return !clean.startsWith("0000") && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === clean ? result("day", clean) : result("ambiguous");
  }
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(clean)) return result("month");
  if (/^\d{4}$/.test(clean)) return result("year");
  return result("ambiguous"); // abbr, loans, ranges, unknown days: never invent dates
}

export function parseLiquipediaRoster(wikitext: string): { entries: RosterHistoryEntry[]; status: "ok" | "empty" | "unsupported" } {
  if (wikitext.length > 1_000_000) throw new Error("Página Liquipedia excede o limite de pesquisa.");
  const text = stripRefs(wikitext);
  if (!/\{\{\s*Infobox team\b/i.test(text)) return { entries: [], status: "unsupported" };
  const squads = templates(text).filter(t => /^\s*squad\s*\|/i.test(t));
  const entries: RosterHistoryEntry[] = [];
  let rosterSquads = 0;
  for (const squad of squads) {
    const { values: s } = fields(squad);
    if (s.type?.toLowerCase() === "staff") continue;
    rosterSquads++;
    const children = templates(squad);
    if (children.some(t => /^\s*squad\s*\|/i.test(t))) return { entries: [], status: "unsupported" };
    for (const person of children.filter(t => /^\s*person\s*\|/i.test(t))) {
      const { values: p } = fields(person);
      const title = (p.link || p.id || "").trim();
      if (!validLiquipediaTitle(title)) return { entries: [], status: "unsupported" };
      const joined = liquipediaRosterDate(p.joindate), left = liquipediaRosterDate(p.leavedate), inactive = liquipediaRosterDate(p.inactivedate);
      const dateIssues: string[] = [];
      for (const [key, value] of Object.entries({ joined, left, inactive }))
        if (value.precision === "ambiguous") dateIssues.push(`${key}_ambiguous`);
      if (joined.date && left.date && left.date < joined.date) {
        dateIssues.push("leave_before_join"); joined.date = null; left.date = null; joined.precision = left.precision = "ambiguous";
      }
      if ((p.role?.length ?? 0) > 100 || (s.status?.length ?? 0) > 100) throw new Error("Papel Liquipedia inválido.");
      entries.push({ entryIndex: entries.length, playerExternalId: null, playerTitle: title, role: p.role || "Player",
        rosterStatus: s.status || "unknown", joined, left, inactive, dateIssues });
      if (entries.length > 300) throw new Error("Histórico Liquipedia excede 300 entradas.");
    }
  }
  return { entries, status: entries.length ? "ok" : rosterSquads ? "empty" : "unsupported" };
}

type Dict = Record<string, any>;
/** Canonical page identities only. No nickname matching or interwiki traversal. */
export function liquipediaPlayerIds(payload: Dict, requested: readonly string[]): Map<string, { id: string; title: string }> {
  const query = payload.query;
  if (!query || !Array.isArray(query.pages)) throw new Error("Identidades Liquipedia inválidas.");
  const moves = new Map<string, string>();
  for (const move of [...query.normalized ?? [], ...query.redirects ?? []])
    if (typeof move.from === "string" && typeof move.to === "string") moves.set(move.from, move.to);
  const pages = new Map<string, Dict>();
  for (const p of query.pages) if (p && typeof p.title === "string") pages.set(p.title, p);
  const result = new Map<string, { id: string; title: string }>();
  for (const original of requested) {
    let title = original; const seen = new Set<string>();
    while (moves.has(title) && !seen.has(title) && seen.size < 10) { seen.add(title); title = moves.get(title)!; }
    if (moves.has(title)) continue;
    const p = pages.get(title);
    if (!p || p.ns !== 0 || "missing" in p || "invalid" in p || p.pageprops?.disambiguation !== undefined ||
      !validLiquipediaId(String(p.pageid)) || !validLiquipediaTitle(title)) continue;
    result.set(original, { id: String(p.pageid), title });
  }
  return result;
}
