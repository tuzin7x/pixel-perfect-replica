/**
 * Reads of the free-data coverage report (re-audit item 19, 2026-11-14; admin only, service role, R11).
 * One read of the frozen coverage matrices of the last `days` (pregame_analyses, ~80 rows a day) plus the
 * tier of those fixtures; nothing else is fetched and no provider is called (no quota is spent).
 */
import { coverageDrift, coverageTable, type CoverageCell, type CoverageDrift, type CoverageInputRow } from "./engine/data-coverage";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type DataCoverageReport = { cells: CoverageCell[]; drift: CoverageDrift[]; fixtures: number; from: string; to: string };

/** Null when a read fails: the admin then shows "sem leitura", never a coverage figure. */
export async function loadDataCoverage(db: Db, now: number, opts: { days?: number; periodDays?: number } = {}): Promise<DataCoverageReport | null> {
  const days = opts.days ?? 28, periodDays = opts.periodDays ?? 7;
  const from = new Date(now - days * 86400_000).toISOString(), to = new Date(now).toISOString();
  const { data, error } = await db.from("pregame_analyses").select("match_id,scheduled_at,coverage")
    .gte("scheduled_at", from).lte("scheduled_at", to).order("scheduled_at", { ascending: true }).limit(5000);
  if (error) return null;
  // One matrix per fixture: the newest analysis version wins (a fixture is analysed once per version).
  const byMatch = new Map<string, { scheduled_at: string; coverage: unknown }>();
  for (const r of (data ?? []) as { match_id: string; scheduled_at: string; coverage: unknown }[]) byMatch.set(r.match_id, r);
  const ids = [...byMatch.keys()];
  const tier = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data: ms, error: mErr } = await db.from("matches").select("id,tournament:tournaments(tier)").in("id", ids.slice(i, i + 150));
    if (mErr) return null;
    for (const m of (ms ?? []) as { id: string; tournament?: { tier?: string | null } | null }[]) tier.set(m.id, m.tournament?.tier ?? null);
  }
  const rows: CoverageInputRow[] = ids.map((id) => {
    const r = byMatch.get(id)!;
    const factors = (r.coverage as { factors?: { id: string; status: string }[] } | null)?.factors ?? null;
    return { scheduled_at: r.scheduled_at, tier: tier.get(id) ?? null, factors };
  });
  const cells = coverageTable(rows, { now, periodDays, periods: Math.ceil(days / periodDays) });
  return { cells, drift: coverageDrift(cells), fixtures: rows.length, from, to };
}
