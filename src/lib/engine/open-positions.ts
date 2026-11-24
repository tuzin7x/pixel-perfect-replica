/**
 * Open CS2 positions of the viewer's own Polymarket account, read from the public Data API v2 by address
 * (owner 2026-11-24: "quando tiver uma posição aberta, aparece na tela… placar, comprar mais ou vender").
 * Pure parsing; the address is public (never a key, R59).
 */
export interface OpenPosition {
  tokenId: string;
  conditionId: string;
  title: string;
  outcome: string;
  size: number;
  avgPrice: number;
  curPrice: number;
  valueUsd: number;
  pnlUsd: number;
  pnlPct: number | null;
  eventSlug: string;
}

const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? NaN));

/** CS2 market of the Polymarket catalogue (title "Counter-Strike: …" or event slug "cs2-…"). */
export const isCs2 = (title: string, slug: string) => /^counter-strike\b/i.test(title) || /^cs2-/i.test(slug);

export function parseOpenPositions(raw: unknown): OpenPosition[] {
  const rows: any[] = Array.isArray((raw as any)?.data) ? (raw as any).data : [];
  const out: OpenPosition[] = [];
  for (const p of rows) {
    const status = String(p?.status ?? "").toUpperCase();
    const size = n(p?.current_size);
    const tokenId = String(p?.token_id ?? "");
    const title = String(p?.title ?? "");
    const eventSlug = String(p?.event_slug ?? "");
    if (status !== "OPEN" || !(size >= 0.01) || !/^\d{10,90}$/.test(tokenId) || !isCs2(title, eventSlug)) continue;
    const cost = n(p?.total_cost_usdc);
    const pnl = n(p?.total_pnl);
    out.push({
      tokenId, conditionId: String(p?.condition_id ?? "").toLowerCase(), title: title.replace(/^Counter-Strike:\s*/i, ""),
      outcome: String(p?.outcome ?? "").trim(), size, avgPrice: n(p?.avg_price) || 0, curPrice: n(p?.current_price) || 0,
      valueUsd: n(p?.current_value) || 0, pnlUsd: Number.isFinite(pnl) ? pnl : 0,
      pnlPct: Number.isFinite(cost) && cost > 0 && Number.isFinite(pnl) ? pnl / cost : null, eventSlug,
    });
  }
  return out.sort((a, b) => b.valueUsd - a.valueUsd);
}

/** Limit price of an immediate sale: the best bid less a small slack, never below 1¢. */
export const sellLimit = (bestBid: number | null, slack = 0.02) =>
  bestBid !== null && bestBid > 0 && bestBid < 1 ? Math.max(0.01, Math.round((bestBid - slack) * 100) / 100) : null;
