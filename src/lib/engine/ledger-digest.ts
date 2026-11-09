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

/** One link of a chain: digest of the day's canonical text, chained to the previous link. */
export async function chainLink(text: string, prevChain: string) {
  const digest = await sha256(text);
  return { digest, chain: await sha256(prevChain + ":" + digest) };
}

export async function sealDay(day: string, rows: readonly LedgerRow[], prevChain: string | null) {
  const { digest, chain } = await chainLink(dayText(rows), prevChain ?? LEDGER_GENESIS);
  return { day, count: rows.length, digest, chain, prevChain: prevChain ?? LEDGER_GENESIS };
}

/**
 * Pick chain v2 (auditor review 2026-11-09, round 2): the v1 line only carries
 * probability1, so a later edit of any other frozen input (Elo source, red
 * flags, ensemble number, policy version...) would not break a seal. v2 appends
 * the SHA-256 of the canonical `inputs` JSON (keys sorted at every level) to
 * every v1 line. It is a NEW chain with its own genesis that starts at
 * LEDGER_V2_START; the v1 chain keeps being sealed unchanged and is never
 * rewritten. Published at /api/public/ledger/<day>?v=2.
 */
export const LEDGER_V2_GENESIS = "7x-ledger-genesis-v2";
/** First UTC day of the v2 chain (first day not yet sealed by v1 when v2 was written). */
export const LEDGER_V2_START = "2026-11-08";

/** Canonical JSON: object keys sorted (UTF-16 order) at every level, no spaces,
 * JSON.stringify for scalars (non-finite numbers become null, undefined members dropped). */
export function canonicalJson(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return "[" + v.map((x) => (x === undefined ? "null" : canonicalJson(x))).join(",") + "]";
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort()
      .map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
  }
  if (typeof v === "number") return Number.isFinite(v) ? JSON.stringify(v) : "null";
  return JSON.stringify(v) ?? "null";
}

/** v2 line: the v1 line + "|" + sha256(canonicalJson(inputs)). */
export async function canonicalLineV2(r: LedgerRow): Promise<string> {
  return canonicalLine(r) + "|" + (await sha256(canonicalJson(r.inputs ?? null)));
}

/** Canonical v2 text of one day: same order as v1 (recorded_at, then id). */
export async function dayTextV2(rows: readonly LedgerRow[]): Promise<string> {
  const sorted = [...rows].sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at) || a.id.localeCompare(b.id));
  const lines: string[] = [];
  for (const r of sorted) lines.push(await canonicalLineV2(r));
  return lines.join("\n");
}

export async function sealDayV2(day: string, rows: readonly LedgerRow[], prevChain: string | null) {
  const { digest, chain } = await chainLink(await dayTextV2(rows), prevChain ?? LEDGER_V2_GENESIS);
  return { day, count: rows.length, digest, chain, prevChain: prevChain ?? LEDGER_V2_GENESIS };
}

/**
 * Second, independent chain (auditor review 2026-11-09): the RESULTS. Every
 * pick settled (won/lost/void) during UTC day D is reduced to one line
 * `id|outcome|winner_team_id|settled_at`, and the day is sealed from D+2 like
 * the pick chain (`ledger_outcome_digests`). settled_at is stamped by the DB
 * guard (server clock), so a result can never be backdated into a sealed day;
 * a later edit of a sealed result breaks that day's seal and every later one.
 * The pick chain above is unchanged.
 */
export type OutcomeRow = { id: string; outcome: string; winner_team_id: string | null; settled_at: string };

export const OUTCOME_LEDGER_GENESIS = "7x-outcome-ledger-genesis";
export const SETTLED_OUTCOMES = ["won", "lost", "void"] as const;

export function outcomeLine(r: OutcomeRow): string {
  return [r.id, r.outcome, r.winner_team_id ?? "", new Date(Date.parse(r.settled_at)).toISOString()].join("|");
}

/** Canonical text of one day of results: lines sorted by settled_at then id, "\n"-joined. */
export function outcomeDayText(rows: readonly OutcomeRow[]): string {
  return [...rows].sort((a, b) => Date.parse(a.settled_at) - Date.parse(b.settled_at) || a.id.localeCompare(b.id))
    .map(outcomeLine).join("\n");
}

export async function sealOutcomeDay(day: string, rows: readonly OutcomeRow[], prevChain: string | null) {
  const { digest, chain } = await chainLink(outcomeDayText(rows), prevChain ?? OUTCOME_LEDGER_GENESIS);
  return { day, count: rows.length, digest, chain, prevChain: prevChain ?? OUTCOME_LEDGER_GENESIS };
}

/** Anchor check (pure, used by the external anchor): given the published days of a chain
 * (ascending, each with the digest recomputed from its public text) and the rows already
 * anchored, returns the rows to append or the first inconsistency. Never rewrites history:
 * an anchored day whose published digest/chain differs is reported, not replaced. */
export type AnchorRow = { day: string; digest: string; chain: string };
/** One sealed day of either chain as served publicly (`/api/public/ledger-chain`, `/auditoria`). */
export type PublicChainDay = { day: string; count: number; digest: string; prev_chain: string; chain: string; sealed_at: string };
export type PublishedDay = AnchorRow & { prev_chain: string; recomputedDigest: string };
export async function anchorAppend(published: readonly PublishedDay[], anchored: readonly AnchorRow[], genesis: string):
  Promise<{ ok: true; append: AnchorRow[] } | { ok: false; day: string; reason: string }> {
  const pub = new Map(published.map((d) => [d.day, d]));
  for (const a of anchored) if (!pub.has(a.day)) return { ok: false, day: a.day, reason: "dia ancorado não está mais publicado" };
  const seen = new Map(anchored.map((a) => [a.day, a]));
  let prev = genesis;
  const append: AnchorRow[] = [];
  for (const d of [...published].sort((a, b) => a.day.localeCompare(b.day))) {
    if (d.recomputedDigest !== d.digest) return { ok: false, day: d.day, reason: "texto público não confere com o selo" };
    if (d.prev_chain !== prev) return { ok: false, day: d.day, reason: "elo anterior não confere" };
    if (await sha256(prev + ":" + d.digest) !== d.chain) return { ok: false, day: d.day, reason: "cadeia não confere" };
    const old = seen.get(d.day);
    if (old) {
      if (old.digest !== d.digest || old.chain !== d.chain) return { ok: false, day: d.day, reason: "selo publicado mudou depois de ancorado" };
    } else append.push({ day: d.day, digest: d.digest, chain: d.chain });
    prev = d.chain;
  }
  return { ok: true, append };
}

/** CSV used by the anchor branch: header `day,digest,chain`, one line per day. */
export const ANCHOR_HEADER = "day,digest,chain";
export function parseAnchorCsv(text: string): AnchorRow[] {
  return text.split("\n").map((l) => l.trim()).filter((l) => l && l !== ANCHOR_HEADER).map((l) => {
    const [day = "", digest = "", chain = ""] = l.split(",");
    return { day, digest, chain };
  });
}
