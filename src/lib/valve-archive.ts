/**
 * Official Valve VRS Global editions, verified against the repository
 * ValveSoftware/counter-strike_regional_standings (folders invitation/2024,
 * 2025, 2026) on 2026-11-05. Editions are monthly; 2024 ones were not always
 * on a Monday, so the archive uses this exact list and only guesses (Mondays)
 * for editions published after it.
 */
import { teamKey } from "@/lib/team-key";

export const VRS_KNOWN_EDITIONS: readonly string[] = [
  "2024-08-06", "2024-09-04", "2024-10-02", "2024-11-06", "2024-12-02",
  "2025-01-06", "2025-02-03", "2025-03-03", "2025-04-07", "2025-05-05", "2025-06-02",
  "2025-07-07", "2025-08-04", "2025-09-01", "2025-10-06", "2025-11-03", "2025-12-01",
  "2026-01-05", "2026-02-02", "2026-03-02", "2026-04-06", "2026-05-04", "2026-06-01",
  "2026-07-06", "2026-08-03", "2026-09-07", "2026-10-05", "2026-11-02",
];

export const VRS_RAW_ROOT = "https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/";

export function editionUrl(date: string): string {
  const [y, m, d] = date.split("-");
  return `${VRS_RAW_ROOT}invitation/${y}/standings_global_${y}_${m}_${d}.md`;
}

/** Mondays after the last known edition up to `now` (newer editions not in the list yet). */
export function newerEditionCandidates(now: number, known: readonly string[] = VRS_KNOWN_EDITIONS): string[] {
  const last = Date.parse(known[known.length - 1]! + "T00:00:00Z");
  const out: string[] = [];
  const d = new Date(last + 86400_000);
  while (d.getTime() <= now) {
    if (d.getUTCDay() === 1) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out.reverse(); // newest first
}

export type ArchiveEntry = { published_on: string; position: number; points: number; team_name: string; team_key: string; roster: string[]; source_url: string };

export type AsOfRank = { position: number; publishedOn: string; roster: string[] };

/**
 * Index of the archive for AS-OF lookups: the newest edition published strictly
 * before `at` (a kickoff), never one from the same day or later.
 */
export class VrsArchive {
  private editions: string[];
  private byEdition = new Map<string, Map<string, AsOfRank>>();
  constructor(rows: readonly Pick<ArchiveEntry, "published_on" | "position" | "team_key" | "roster">[]) {
    for (const r of rows) {
      const map = this.byEdition.get(r.published_on) ?? new Map<string, AsOfRank>();
      // Keep the best position if a key appears twice (several rosters of one org).
      const prev = map.get(r.team_key);
      if (!prev || r.position < prev.position) map.set(r.team_key, { position: r.position, publishedOn: r.published_on, roster: r.roster });
      this.byEdition.set(r.published_on, map);
    }
    this.editions = [...this.byEdition.keys()].sort();
  }
  get size() { return this.editions.length; }
  editionBefore(at: number): string | null {
    let found: string | null = null;
    for (const e of this.editions) { if (Date.parse(e + "T00:00:00Z") + 86400_000 <= at) found = e; else break; }
    return found;
  }
  rankAt(teamName: string, at: number): AsOfRank | null {
    const e = this.editionBefore(at);
    return e ? this.byEdition.get(e)?.get(teamKey(teamName)) ?? null : null;
  }
  /** Players that left vs the previous edition (roster change signal), null if unknown. */
  rosterChangesAt(teamName: string, at: number): number | null {
    const e = this.editionBefore(at);
    if (!e) return null;
    const idx = this.editions.indexOf(e);
    if (idx < 1) return null;
    const now = this.byEdition.get(e)?.get(teamKey(teamName));
    const prev = this.byEdition.get(this.editions[idx - 1]!)?.get(teamKey(teamName));
    if (!now || !prev || now.roster.length < 5 || prev.roster.length < 5) return null;
    const cur = new Set(now.roster.map((p) => p.toLowerCase()));
    return prev.roster.filter((p) => !cur.has(p.toLowerCase())).length;
  }
}
