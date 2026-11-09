/**
 * Applies a `data_sources` patch from engine/sync-observability.ts. Best
 * effort: a status row must never fail the job that collected the data.
 */
import type { SourcePatch } from "@/lib/engine/sync-observability";

type Db = any;

export async function applySourcePatch(db: Db, id: string, patch: SourcePatch | null): Promise<void> {
  if (!patch) return;
  try { await db.from("data_sources").update(patch).eq("id", id); } catch { /* diagnostic only */ }
}
