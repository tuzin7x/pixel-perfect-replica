/**
 * Kickoff history (`fixture_schedule_changes`, migration 0071; admin-only,
 * append-only, server-stamped `observed_at`). Pure rule: one row each time a
 * stored fixture's `scheduled_at` changes in a provider write (PandaScore
 * schedule upsert or live refresh). First sightings are not changes.
 * Provenance (migration 0150): source_id, plus the fixture's provider URL and
 * the time the provider response was received, when the caller knows them.
 */
export type StoredSchedule = { status: string; scheduled_at: string | null };
export type NextSchedule = { id: string; status: string; scheduled_at: string | null;
  source_url?: string | null | undefined; fetched_at?: string | null | undefined };
export type ScheduleChangeRow = {
  match_id: string; old_scheduled_at: string | null; new_scheduled_at: string | null;
  old_status: string; status: string; source: string;
  source_id: string; source_url: string | null; fetched_at: string | null;
};

const ms = (v: string | null | undefined) => { const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
const iso = (v: string | null) => { const t = ms(v); return t === null ? null : new Date(t).toISOString(); };

/** Same instant (provider and DB format the same time differently); null only equals null. */
export function sameKickoff(a: string | null | undefined, b: string | null | undefined): boolean {
  return ms(a) === ms(b);
}

export function scheduleChangeRows(prev: ReadonlyMap<string, StoredSchedule>, next: readonly NextSchedule[],
  source = "pandascore"): ScheduleChangeRow[] {
  const out: ScheduleChangeRow[] = [];
  const seen = new Set<string>();
  for (const n of next) {
    const p = prev.get(n.id);
    if (!p || seen.has(n.id) || sameKickoff(p.scheduled_at, n.scheduled_at)) continue;
    seen.add(n.id);
    out.push({ match_id: n.id, old_scheduled_at: iso(p.scheduled_at), new_scheduled_at: iso(n.scheduled_at),
      old_status: p.status, status: n.status, source,
      source_id: source, source_url: n.source_url ?? null, fetched_at: n.fetched_at ?? null });
  }
  return out;
}
