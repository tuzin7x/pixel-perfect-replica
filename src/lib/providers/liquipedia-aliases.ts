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
