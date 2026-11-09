/**
 * Appends kickoff changes to `fixture_schedule_changes` (migration 0071). Best
 * effort: the provider sync never fails because of this audit trail, and a
 * missing table (migration not applied yet) is reported, never thrown.
 */
import type { ScheduleChangeRow } from "@/lib/engine/schedule-changes";
import { errorText } from "@/lib/error-text";

type Db = any;

export async function recordScheduleChanges(db: Db, rows: readonly ScheduleChangeRow[]): Promise<{ recorded: number; error?: string }> {
  if (!rows.length) return { recorded: 0 };
  let recorded = 0;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { error } = await db.from("fixture_schedule_changes").insert(chunk);
      if (error) return { recorded, error: errorText(error) };
      recorded += chunk.length;
    }
  } catch (e) {
    return { recorded, error: errorText(e) };
  }
  return { recorded };
}
