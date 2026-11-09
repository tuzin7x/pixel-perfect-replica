/**
 * Imports the official monthly VRS Global editions into valve_ranking_entries
 * (raw.githubusercontent.com only: no GitHub API quota). Bounded per run;
 * already stored editions are skipped, so repeated runs finish the archive.
 */
import { parseValveRankingDocument } from "@/lib/valve-ranking.server";
import { editionUrl, newerEditionCandidates, VRS_KNOWN_EDITIONS } from "@/lib/valve-archive";
import { teamKey } from "@/lib/team-key";
import { writeWithNewColumns } from "@/lib/provenance-write";

type Db = any;

export async function importValveArchive(db: Db, opts: { maxEditions?: number; deadline?: number | undefined; now?: number } = {}) {
  const now = opts.now ?? Date.now();
  const { data: stored, error } = await db.from("valve_ranking_entries").select("published_on").eq("position", 1).limit(500);
  if (error) {
    const missing = /valve_ranking_entries/.test(String(error.message ?? "")) || error.code === "42P01" || error.code === "PGRST205";
    if (missing) return { imported: 0, pending: VRS_KNOWN_EDITIONS.length, unavailable: true as const };
    throw new Error("Falha ao ler o arquivo de rankings Valve.");
  }
  const have = new Set<string>((stored ?? []).map((r: any) => String(r.published_on).slice(0, 10)));
  const known = VRS_KNOWN_EDITIONS.filter((e) => !have.has(e)).reverse(); // newest first
  // Newer editions: only the newest Monday that exists counts; stop at the first hit.
  const newer = newerEditionCandidates(now).filter((e) => !have.has(e));
  let imported = 0;
  const tryEdition = async (date: string): Promise<boolean> => {
    const url = editionUrl(date);
    let text: string | null = null;
    try {
      const r = await fetch(url, { headers: { Accept: "text/plain", "User-Agent": "CS2-Intelligence" }, signal: AbortSignal.timeout(15000) });
      text = r.ok ? await r.text() : null;
    } catch { text = null; }
    if (!text || text.length > 400_000) return false;
    const teams = parseValveRankingDocument(text);
    if (teams.length < 20) return false;
    const rows = teams.map((t) => ({ published_on: date, position: t.position, points: t.points, team_name: t.name,
      team_key: teamKey(t.name), roster: t.roster, source_id: "valve", source_url: url, fetched_at: new Date().toISOString() }));
    for (let i = 0; i < rows.length; i += 500) {
      // source_id: migration 0150 (retried without it while that migration is pending).
      const { error: insErr } = await writeWithNewColumns(rows.slice(i, i + 500), ["source_id"],
        (chunk) => db.from("valve_ranking_entries").upsert(chunk, { onConflict: "published_on,position" }));
      if (insErr) throw new Error("Falha ao gravar edição do ranking Valve.");
    }
    return true;
  };
  const max = opts.maxEditions ?? 2;
  for (const c of newer) {
    if (imported >= max || (opts.deadline && Date.now() > opts.deadline)) break;
    if (await tryEdition(c)) { imported++; break; }
  }
  for (const e of known) {
    if (imported >= max || (opts.deadline && Date.now() > opts.deadline)) break;
    if (await tryEdition(e)) imported++;
  }
  return { imported, pending: Math.max(0, known.length - imported) };
}
