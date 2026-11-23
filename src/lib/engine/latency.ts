/**
 * Measured latency (7x NEXT, seção 8), never a green dot: each delay is a percentile of real timestamps.
 * - fonte: event time on the chain/provider -> the collector received it (`received_at - timestamp`);
 * - coletor: received -> stored (`created_at - received_at`);
 * - alerta: last fill of the movement -> alert recorded (`detected_at - details.lastTradeAt`).
 */
export interface Pct { p50: number | null; p95: number | null; n: number }

export function percentile(xs: number[], q: number): number | null {
  const v = xs.filter((x) => Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1));
  return v[i]!;
}
export function pct(xs: number[]): Pct {
  const v = xs.filter((x) => Number.isFinite(x) && x >= 0);
  return { p50: percentile(v, 0.5), p95: percentile(v, 0.95), n: v.length };
}

/** Human duration in pt-BR: "2 s", "9 min", "1 h 5 min". */
export function humanMs(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
}
