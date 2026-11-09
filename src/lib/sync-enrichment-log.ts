/**
 * Compact, log-safe copy of the enrichment steps a scheduled sync runs after
 * the feed (Liquipedia maps, Valve VRS archive, team aliases), plus their
 * failures as issues. Pure. Long wikitext samples are cut (they are only a
 * parser diagnostic; Liquipedia text is CC BY-SA 3.0).
 */
const SAMPLE_MAX = 600;
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
const errOf = (v: Record<string, unknown> | null): string | null => (v && typeof v["error"] === "string" ? String(v["error"]).slice(0, 160) : null);

export type EnrichmentLog = { liquipediaMaps: Record<string, unknown> | null; valveArchive: Record<string, unknown> | null;
  teamAliases: Record<string, unknown> | null; issues: string[] };

export function enrichmentLog(result: Record<string, unknown> | null | undefined): EnrichmentLog {
  const issues: string[] = [];
  const lp = obj(result?.["liquipediaMaps"]);
  let liquipediaMaps: Record<string, unknown> | null = null;
  if (lp) {
    liquipediaMaps = { ...lp };
    for (const k of ["sample", "vetoSample"]) if (typeof lp[k] === "string") liquipediaMaps[k] = String(lp[k]).slice(0, SAMPLE_MAX);
    const e = errOf(lp);
    if (e) issues.push("Mapas Liquipedia: " + e);
    else if (lp["status"] === "error" || lp["status"] === "partial") issues.push("Mapas Liquipedia (" + lp["status"] + "): " + String(lp["message"] ?? "").slice(0, 160));
    if (Array.isArray(lp["issues"])) for (const x of lp["issues"].slice(0, 5)) if (typeof x === "string") issues.push("Mapas Liquipedia: " + x.slice(0, 160));
  }
  const va = obj(result?.["valveArchive"]), ta = obj(result?.["teamAliases"]);
  if (errOf(va)) issues.push("Arquivo VRS: " + errOf(va));
  if (errOf(ta)) issues.push("Identidade de equipes: " + errOf(ta));
  return { liquipediaMaps, valveArchive: va, teamAliases: ta, issues };
}
