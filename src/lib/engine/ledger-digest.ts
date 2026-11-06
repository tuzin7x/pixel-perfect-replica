/**
 * Public tamper-evident ledger (pure). Every UTC day of recorded picks is
 * reduced to one SHA-256 digest of canonical lines, and digests are chained
 * (chain_n = sha256(chain_{n-1} + ":" + digest_n)). Anyone holding a past
 * chain value can detect a later edit, insertion or deletion of any pick from
 * that day or before. Only the pick content enters (never the later outcome).
 * A day is sealed only after every fixture recorded that day has started
 * (recording starts at T-24h, so day D is sealed from D+2 00:00 UTC).
 */
export type LedgerRow = {
  id: string; match_id: string; team1_id: string; team2_id: string; picked_team_id: string | null;
  kind: string; basis: string | null; scheduled_at: string; recorded_at: string; inputs: unknown;
};

export const LEDGER_GENESIS = "7x-ledger-genesis";

/** One canonical line per pick: fixed field order, ISO UTC times, 6-decimal probability. */
export function canonicalLine(r: LedgerRow): string {
  const raw = r.inputs && typeof r.inputs === "object" && !Array.isArray(r.inputs) ? (r.inputs as Record<string, unknown>)["probability1"] : null;
  const p = typeof raw === "number" && Number.isFinite(raw) ? raw.toFixed(6) : "";
  const iso = (s: string) => new Date(Date.parse(s)).toISOString();
  return [r.id, r.match_id, r.team1_id, r.team2_id, r.picked_team_id ?? "", r.kind, r.basis ?? "", iso(r.scheduled_at), iso(r.recorded_at), p].join("|");
}

/** Canonical text of one day: lines sorted by recorded_at then id, "\n"-joined. */
export function dayText(rows: readonly LedgerRow[]): string {
  return [...rows].sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at) || a.id.localeCompare(b.id))
    .map(canonicalLine).join("\n");
}

export function utcDay(iso: string | number): string {
  return new Date(typeof iso === "number" ? iso : Date.parse(iso)).toISOString().slice(0, 10);
}

/** Days that can be sealed now: strictly before (today - 1). */
export function sealableUntil(now: number): string {
  return utcDay(now - 2 * 86400_000);
}

export function nextDay(day: string): string {
  return utcDay(Date.parse(day + "T00:00:00Z") + 86400_000);
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sealDay(day: string, rows: readonly LedgerRow[], prevChain: string | null) {
  const text = dayText(rows);
  const digest = await sha256(text);
  const chain = await sha256((prevChain ?? LEDGER_GENESIS) + ":" + digest);
  return { day, count: rows.length, digest, chain, prevChain: prevChain ?? LEDGER_GENESIS };
}
