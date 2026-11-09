/**
 * Appends kickoff changes to `fixture_schedule_changes` (migration 0071). Best
 * effort: the provider sync never fails because of this audit trail, and a
 * missing table (migration not applied yet) is reported, never thrown.
 */
import type { ScheduleChangeRow } from "@/lib/engine/schedule-changes";
import { writeWithNewColumns } from "@/lib/provenance-write";

type Db = any;

export async function recordScheduleChanges(db: Db, rows: readonly ScheduleChangeRow[]): Promise<{ recorded: number; error?: string }> {
  if (!rows.length) return { recorded: 0 };
  let recorded = 0;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      // source_id/source_url/fetched_at: migration 0150 (retried without them while it is pending).
      const { error } = await writeWithNewColumns(chunk, ["source_id", "source_url", "fetched_at"],
        (c) => db.from("fixture_schedule_changes").insert(c));
      if (error) return { recorded, error: String(error.message ?? error.code ?? "falha").slice(0, 160) };
      recorded += chunk.length;
    }
  } catch (e) {
    return { recorded, error: e instanceof Error ? e.message.slice(0, 160) : "falha" };
  }
  return { recorded };
}
