/**
 * Telegram chart card of a bot pick (owner 2026-11-25, "gerar as imagens no server"): one 1000×560 SVG with the odds
 * line of the chosen side, the money traded per hour, the alert and start marks, and a side panel (money side, money of
 * the 6 h before, odds before → alert → start, result). The site builds the SVG; the owner's Stockholm server only turns
 * it into a PNG (services/charts). Pure, no fonts or images embedded (DejaVu Sans on the server).
 */
export interface ChartCardInput {
  kind: "palpite" | "resultado";
  match: string;
  subtitle: string | null;
  team: string;
  /** Chosen side's price (0-1) over time. */
  line: { t: number; p: number }[];
  /** Money traded (US$, both sides) per bucket. */
  bars: { t: number; usd: number }[];
  alertMs: number;
  kickoffMs: number | null;
  endMs: number;
  entryPrice: number;
  priceBefore: number | null;
  priceStart: number | null;
  money6h: { total: number; wallets: number; sideShare: number | null };
  stakeUsd: number;
  result: { won: boolean; profit: number; score: string | null } | null;
  footer: string;
}

const W = 1000, H = 560;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const hhmm = (t: number) => {
  const d = new Date(t - 3 * 3_600_000); // Brasília
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/** Hourly buckets of money between `from` and `to`. */
export function hourlyBars(trades: { ts: number; usd: number }[], from: number, to: number, bucketMs = 3_600_000): { t: number; usd: number }[] {
  const n = Math.max(1, Math.min(48, Math.ceil((to - from) / bucketMs)));
  const out = Array.from({ length: n }, (_, i) => ({ t: from + i * bucketMs, usd: 0 }));
  for (const t of trades) {
    if (t.ts < from || t.ts >= to) continue;
    const i = Math.min(n - 1, Math.floor((t.ts - from) / bucketMs));
    out[i]!.usd += t.usd;
  }
  return out;
}

export function chartCardSvg(c: ChartCardInput): string {
  const X0 = 40, X1 = 650, Y0 = 130, Y1 = 470;
  const t0 = Math.min(c.line[0]?.t ?? c.alertMs, c.bars[0]?.t ?? c.alertMs, c.alertMs - 3_600_000);
  const t1 = Math.max(c.endMs, c.line[c.line.length - 1]?.t ?? c.endMs);
  const span = t1 - t0 || 1;
  const x = (t: number) => X0 + ((t - t0) / span) * (X1 - X0);
  // Odds axis: the price range seen, padded, so small moves stay visible.
  const ps = c.line.map((q) => q.p).concat(c.entryPrice);
  let lo = Math.max(0.01, Math.min(...ps) - 0.05), hi = Math.min(0.99, Math.max(...ps) + 0.05);
  if (hi - lo < 0.1) { const m = (hi + lo) / 2; lo = Math.max(0.01, m - 0.05); hi = Math.min(0.99, m + 0.05); }
  const y = (p: number) => Y0 + (1 - (p - lo) / (hi - lo)) * (Y1 - Y0);
  const maxBar = Math.max(1, ...c.bars.map((b) => b.usd));
  const bw = c.bars.length > 1 ? Math.max(2, (x(c.bars[1]!.t) - x(c.bars[0]!.t)) * 0.7) : 12;
  const bars = c.bars.map((b) => {
    const h = (b.usd / maxBar) * 110;
    return h > 0.5 ? `<rect x="${(x(b.t) + 1).toFixed(1)}" y="${(Y1 - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="#7c3aed" opacity="0.35"/>` : "";
  }).join("");
  const path = c.line.map((q, i) => `${i ? "L" : "M"}${x(q.t).toFixed(1)},${y(q.p).toFixed(1)}`).join(" ");
  const grid = [0.25, 0.5, 0.75].map((f) => {
    const p = lo + (hi - lo) * f;
    return `<line x1="${X0}" x2="${X1}" y1="${y(p).toFixed(1)}" y2="${y(p).toFixed(1)}" stroke="#262637" stroke-dasharray="3 5"/><text x="${X1 + 6}" y="${(y(p) + 4).toFixed(1)}" font-size="12" fill="#8b8ba3">${odd(p)}</text>`;
  }).join("");
  const ax = x(c.alertMs), ay = y(c.entryPrice);
  const alertMark = `<line x1="${ax.toFixed(1)}" x2="${ax.toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#ef4444" stroke-dasharray="5 4"/>`
    + `<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="6" fill="#ef4444"/>`
    + `<rect x="${(ax - 58).toFixed(1)}" y="${(ay - 34).toFixed(1)}" width="116" height="22" rx="6" fill="#ef4444"/>`
    + `<text x="${ax.toFixed(1)}" y="${(ay - 18).toFixed(1)}" font-size="13" font-weight="bold" fill="#fff" text-anchor="middle">ALERTA @ ${odd(c.entryPrice)}</text>`;
  const startMark = c.kickoffMs !== null && c.kickoffMs >= t0 && c.kickoffMs <= t1
    ? `<line x1="${x(c.kickoffMs).toFixed(1)}" x2="${x(c.kickoffMs).toFixed(1)}" y1="${Y0}" y2="${Y1}" stroke="#38bdf8" stroke-dasharray="5 4"/><text x="${(x(c.kickoffMs) + 5).toFixed(1)}" y="${Y0 + 14}" font-size="12" fill="#38bdf8">início</text>` : "";
  // Side panel.
  const PX = 735;
  const rows: [string, string, string?][] = [
    ["LADO DO DINHEIRO", `${cut(c.team, 18)} @ ${odd(c.entryPrice)}`],
    ["DINHEIRO 6 H ANTES", `${usd(c.money6h.total)} · ${c.money6h.wallets} carteiras`],
    ["NO LADO DO DINHEIRO", c.money6h.sideShare === null ? "—" : `${Math.round(c.money6h.sideShare * 100)}%`],
    ["ODD ANTES → ALERTA → INÍCIO", `${c.priceBefore ? odd(c.priceBefore) : "—"} → ${odd(c.entryPrice)} → ${c.priceStart ? odd(c.priceStart) : "—"}`],
    ["UNIDADE", usd(c.stakeUsd)],
  ];
  const panel = rows.map(([k, v], i) => `<text x="${PX}" y="${145 + i * 54}" font-size="12" fill="#8b8ba3" letter-spacing="1">${esc(k)}</text><text x="${PX}" y="${167 + i * 54}" font-size="18" font-weight="bold" fill="#f4f4f8">${esc(v)}</text>`).join("");
  const res = c.result
    ? `<text x="${PX}" y="440" font-size="36" font-weight="bold" fill="${c.result.won ? "#34d399" : "#f87171"}">${c.result.won ? "GANHOU" : "PERDEU"}</text>`
      + `<text x="${PX}" y="470" font-size="18" font-weight="bold" fill="${c.result.won ? "#34d399" : "#f87171"}">${esc(`${c.result.score ? c.result.score + " · " : ""}${c.result.profit >= 0 ? "+" : "−"}${usd(Math.abs(c.result.profit))} (${c.result.profit >= 0 ? "+" : "−"}${Math.abs(Math.round((c.result.profit / c.stakeUsd) * 100))}%)`)}</text>`
    : `<text x="${PX}" y="455" font-size="30" font-weight="bold" fill="#a78bfa">ENTRAR AGORA</text>`;
  const head = c.kind === "palpite" ? "PALPITE DO BOT · DINHEIRO INCOMUM" : "RESULTADO DO PALPITE";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans, Arial, sans-serif">`
    + `<rect width="${W}" height="${H}" fill="#0b0b12"/><rect x="0" y="0" width="${W}" height="4" fill="#7c3aed"/>`
    + `<text x="40" y="38" font-size="15" font-weight="bold" fill="#a78bfa" letter-spacing="2">7X INTELLIGENCE</text>`
    + `<text x="${W - 30}" y="38" font-size="14" font-weight="bold" fill="#ef4444" text-anchor="end" letter-spacing="1">${head}</text>`
    + `<text x="40" y="80" font-size="30" font-weight="bold" fill="#f4f4f8">${esc(cut(c.match, 42))}</text>`
    + (c.subtitle ? `<text x="40" y="106" font-size="14" fill="#8b8ba3">${esc(cut(c.subtitle, 80))}</text>` : "")
    + `<text x="${X0}" y="${Y0 - 6}" font-size="12" fill="#8b8ba3">odd de ${esc(cut(c.team, 24))} · barras = dinheiro por hora</text>`
    + grid + bars + startMark
    + `<path d="${path}" fill="none" stroke="#fb923c" stroke-width="3" stroke-linejoin="round"/>`
    + alertMark
    + `<text x="${X0}" y="${Y1 + 22}" font-size="12" fill="#8b8ba3">${hhmm(t0)}</text><text x="${X1}" y="${Y1 + 22}" font-size="12" fill="#8b8ba3" text-anchor="end">${hhmm(t1)} (Brasília)</text>`
    + `<line x1="${PX - 18}" x2="${PX - 18}" y1="125" y2="480" stroke="#262637"/>`
    + panel + res
    + `<rect x="0" y="${H - 44}" width="${W}" height="44" fill="#12121c"/>`
    + `<text x="40" y="${H - 16}" font-size="14" fill="#a1a1b5">${esc(cut(c.footer, 110))}</text>`
    + `</svg>`;
}
