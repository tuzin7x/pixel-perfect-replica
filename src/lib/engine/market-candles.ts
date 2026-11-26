/**
 * Price candles and money-by-hour heat map of one match (owner 2026-11-26, approved image: "velas e mapa de calor"),
 * from the stored fills of its series market. Price is always team A's side (0-1). Display only, Fixers.
 */
export interface Fill { ts: number; price: number; usd: number }
export interface Candle { t: number; o: number; h: number; l: number; c: number; usd: number }

/** Up to `max` candles over the fills' span (bucket rounded to 5, 15, 30, 60, 120, 240 or 480 minutes). */
export function candlesFrom(fills: Fill[], max = 48): { bucketMin: number; candles: Candle[] } {
  const xs = fills.filter((f) => f.price > 0.01 && f.price < 0.99 && Number.isFinite(f.ts)).sort((a, b) => a.ts - b.ts);
  if (!xs.length) return { bucketMin: 0, candles: [] };
  const span = Math.max(1, xs[xs.length - 1]!.ts - xs[0]!.ts);
  const bucketMin = [5, 15, 30, 60, 120, 240, 480].find((m) => span / (m * 60_000) <= max) ?? 480;
  const B = bucketMin * 60_000;
  const out: Candle[] = [];
  let prev: number | null = null;
  for (const f of xs) {
    const t = Math.floor(f.ts / B) * B;
    let c = out[out.length - 1];
    if (!c || c.t !== t) {
      // Each candle opens at the previous close, so gaps never show fake jumps.
      const o = prev ?? f.price;
      c = { t, o, h: Math.max(o, f.price), l: Math.min(o, f.price), c: f.price, usd: 0 };
      out.push(c);
    }
    c.h = Math.max(c.h, f.price); c.l = Math.min(c.l, f.price); c.c = f.price; c.usd += f.usd;
    prev = f.price;
  }
  return { bucketMin, candles: out.slice(-max) };
}

/** Money by day × hour (local offset in minutes, e.g. -180 for Brasília), last `days` days ending at `nowMs`. */
export function moneyHeat(fills: Fill[], nowMs: number, offsetMin = -180, days = 6): { days: string[]; cells: number[][]; max: number } {
  const day = (ms: number) => Math.floor((ms + offsetMin * 60_000) / 86_400_000);
  const today = day(nowMs);
  const cells = Array.from({ length: days }, () => Array<number>(24).fill(0));
  for (const f of fills) {
    const d = today - day(f.ts);
    if (d < 0 || d >= days) continue;
    const h = Math.floor((((f.ts + offsetMin * 60_000) % 86_400_000) + 86_400_000) % 86_400_000 / 3_600_000);
    cells[days - 1 - d]![h]! += f.usd;
  }
  const labels = Array.from({ length: days }, (_, i) => {
    const ms = (today - (days - 1 - i)) * 86_400_000 - offsetMin * 60_000 + 12 * 3_600_000;
    const dt = new Date(ms);
    return `${String(dt.getUTCDate()).padStart(2, "0")}/${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
  });
  return { days: labels, cells, max: Math.max(0, ...cells.flat()) };
}
