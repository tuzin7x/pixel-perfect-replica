/** Pure: canonical team-template names from a MediaWiki query over
 * `Template:TeamShort/<short>` titles with redirects=1. A redirect gives the
 * canonical name; an existing page without redirect is already canonical;
 * a missing page leaves the short name unresolved (not stored). */
export const TEAMSHORT_PREFIX = "Template:TeamShort/";
export function canonicalTeamNames(payload: any, shorts: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const redirects = new Map<string, string>((payload?.query?.redirects ?? []).map((r: any) => [String(r.from).toLowerCase(), String(r.to)]));
  const normalized = new Map<string, string>((payload?.query?.normalized ?? []).map((n: any) => [String(n.from).toLowerCase(), String(n.to)]));
  const pages = new Map<string, any>((payload?.query?.pages ?? []).map((p: any) => [String(p.title).toLowerCase(), p]));
  for (const s of shorts) {
    let title = TEAMSHORT_PREFIX + s;
    title = normalized.get(title.toLowerCase()) ?? title;
    const target = redirects.get(title.toLowerCase()) ?? title;
    const page = pages.get(target.toLowerCase());
    if (!page || "missing" in page || "invalid" in page || !target.startsWith(TEAMSHORT_PREFIX)) continue;
    const name = target.slice(TEAMSHORT_PREFIX.length).replace(/_/g, " ").trim().toLowerCase();
    if (name && name.length <= 120) out.set(s, name);
  }
  return out;
}

/** Fallback: a mainspace page for the short name ("GL") that redirects to a
 * non-disambiguation page ("GamerLegion"). Titles are queried upper-cased. */
export function canonicalFromMainspace(payload: any, shorts: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  const norm = new Map<string, string>((payload?.query?.normalized ?? []).map((n: any) => [String(n.from), String(n.to)]));
  const redirects = new Map<string, string>((payload?.query?.redirects ?? []).map((r: any) => [String(r.from), String(r.to)]));
  const pages = new Map<string, any>((payload?.query?.pages ?? []).map((p: any) => [String(p.title), p]));
  for (const s of shorts) {
    const asked = s.toUpperCase();
    const title = norm.get(asked) ?? asked;
    const target = redirects.get(title);
    if (!target) continue; // only a redirect is evidence of an abbreviation
    const page = pages.get(target);
    if (!page || "missing" in page || page.pageprops?.disambiguation !== undefined || page.ns !== 0) continue;
    const name = target.replace(/_/g, " ").replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
    if (name && name.length <= 120 && name !== s) out.set(s, name);
  }
  return out;
}
