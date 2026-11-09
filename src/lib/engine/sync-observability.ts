/**
 * Observability of the sync sub-steps (integrations review 2026-11-09). Pure:
 * turns sub-step results into log issues and `data_sources` patches, so a
 * failing Valve archive / alias resolution is visible in `data_sync_logs`
 * (status partial) and source rows show when a collection really ran.
 */
export type SourcePatch = { status?: "connected"; enabled?: boolean; last_sync_at?: string; last_error?: string | null };

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);
const text = (v: unknown, max = 160) => (typeof v === "string" && v ? v.slice(0, max) : null);

/** Sub-step results -> issue strings: `{ error }` is a failure, `{ unavailable: true }` a missing table. */
export function subtaskIssues(parts: readonly { label: string; value: unknown }[]): string[] {
  const out: string[] = [];
  for (const p of parts) {
    const o = obj(p.value);
    if (!o) continue;
    const err = text(o.error);
    if (err) out.push(`Falha em ${p.label}: ${err}`);
    else if (o.unavailable === true) out.push(`${p.label} indisponível (tabela ausente)`);
  }
  return out;
}

/** Liquipedia map collection result -> data_sources patch. Only a run that made requests counts as a sync. */
export function liquipediaSourcePatch(r: unknown, nowIso: string): SourcePatch | null {
  const o = obj(r);
  if (!o) return null;
  const err = text(o.error);
  if (err) return { last_error: err };
  const requests = typeof o.requests === "number" ? o.requests : 0;
  if (o.status === "error") return { last_error: text(o.message) ?? "Falha na coleta de mapas." };
  if ((o.status === "success" || o.status === "partial") && requests > 0)
    return { status: "connected", last_sync_at: nowIso, last_error: o.status === "partial" ? text(o.message) : null };
  return null;
}

/** FACEIT discovery result -> data_sources patch: a run that queried FACEIT marks it connected. */
export function faceitSourcePatch(r: { scanned: number; failures: number; quotaBlocked?: boolean; reason: string | null }, nowIso: string): SourcePatch | null {
  if (r.quotaBlocked) return { last_error: "FACEIT recusou a chave ou atingiu o limite de chamadas." };
  if (!(r.scanned > 0)) return null;
  return { status: "connected", enabled: true, last_sync_at: nowIso, last_error: r.failures ? text(r.reason) : null };
}
