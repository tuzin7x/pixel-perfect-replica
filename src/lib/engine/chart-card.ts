/**
 * Telegram card of a bot pick (owner 2026-11-25: "melhora a qualidade e design da imagem", "botão de BETAR e o time"):
 * one 1200×675 SVG (16:9) with the two teams, the live state, the odds line of the chosen side with the money per hour,
 * the alert and start marks, and a "BETAR <team> @ odd" panel (or GANHOU / PERDEU with the profit once settled). The site
 * builds the SVG; the owner's Stockholm server only turns it into a PNG (services/charts). Pure; DejaVu Sans, no emoji.
 */
export interface ChartCardInput {
  kind: "palpite" | "resultado";
  teamA: string;
  teamB: string;
  side: "A" | "B";
  subtitle: string | null;
  /** "AO VIVO · MAPA 2 · 1–0", "ANTES DO JOGO" or "ENCERRADO". */
  status: string | null;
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
  /** Who put money on the chosen side up to the alert (elite, new account, biggest). */
  who?: { name: string; kind: "elite" | "nova" | "grande"; usd: number }[];
  /** Why it won or lost (result card). */
  why?: string[];
}

const W = 1200, H = 780;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const f = (n: number) => n.toFixed(1);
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

const pillW = (text: string) => Math.round(text.length * 10.4 + 32);
function pill(xEnd: number, y: number, text: string, fill: string, color: string): string {
  const w = pillW(text), x0 = xEnd - w;
  return `<rect x="${x0}" y="${y - 22}" width="${w}" height="32" rx="16" fill="${fill}"/>`
    + `<text x="${x0 + w / 2}" y="${y}" font-size="14" font-weight="bold" fill="${color}" text-anchor="middle" letter-spacing="1.5">${esc(text)}</text>`;
}

const WHO: Record<"elite" | "nova" | "grande", { label: string; fill: string; color: string }> = {
  elite: { label: "ELITE", fill: "#facc15", color: "#1a1400" },
  nova: { label: "CONTA NOVA", fill: "#fb923c", color: "#1f0d00" },
  grande: { label: "BALEIA", fill: "#334155", color: "#e2e8f0" },
};

/** Bottom strip: who entered (pick card) or why it won / lost (result card). */
function strip(c: ChartCardInput): string {
  const Y = 580;
  const box = `<rect x="40" y="${Y}" width="${W - 80}" height="108" rx="20" fill="#0e0e17" stroke="#1d1d2c"/>`;
  if (c.result) {
    const why = (c.why ?? []).slice(0, 3);
    return box + `<text x="68" y="${Y + 32}" font-size="13" font-weight="bold" fill="${c.result.won ? "#34d399" : "#fb7185"}" letter-spacing="2">${c.result.won ? "POR QUE GANHOU" : "POR QUE PERDEU"}</text>`
      + (why.length ? why : ["Sem movimento relevante do dinheiro depois do alerta."]).map((t, i) => `<text x="68" y="${Y + 58 + i * 22}" font-size="16" fill="#d4d4e0">• ${esc(cut(t, 118))}</text>`).join("");
  }
  const who = (c.who ?? []).slice(0, 3);
  let out = box + `<text x="68" y="${Y + 32}" font-size="13" font-weight="bold" fill="#a78bfa" letter-spacing="2">QUEM ENTROU EM ${esc(cut((c.side === "A" ? c.teamA : c.teamB).toUpperCase(), 24))}</text>`;
  if (!who.length) return out + `<text x="68" y="${Y + 72}" font-size="17" fill="#8b8ba3">Dinheiro espalhado: nenhuma carteira com US$ 100+ sozinha.</text>`;
  const colW = (W - 136) / 3;
  who.forEach((w, i) => {
    const x0 = 68 + i * colW, s = WHO[w.kind];
    const bw = Math.round(s.label.length * 9 + 20);
    out += `<rect x="${f(x0)}" y="${Y + 50}" width="${bw}" height="24" rx="12" fill="${s.fill}"/>`
      + `<text x="${f(x0 + bw / 2)}" y="${Y + 67}" font-size="12" font-weight="bold" fill="${s.color}" text-anchor="middle" letter-spacing="1">${s.label}</text>`
      + `<text x="${f(x0 + bw + 10)}" y="${Y + 68}" font-size="17" font-weight="bold" fill="#fff">${esc(cut(w.name, 16))}</text>`
      + `<text x="${f(x0)}" y="${Y + 96}" font-size="20" font-weight="bold" fill="#c4b5fd">${esc(usd(w.usd))}</text>`;
  });
  return out;
}

export function chartCardSvg(c: ChartCardInput): string {
  const team = c.side === "A" ? c.teamA : c.teamB;
  const other = c.side === "A" ? c.teamB : c.teamA;
  // Chart area inside the left panel.
  const X0 = 72, X1 = 740, Y0 = 232, Y1 = 520;
  const t0 = Math.min(c.line[0]?.t ?? c.alertMs, c.bars[0]?.t ?? c.alertMs, c.alertMs - 3_600_000);
  const t1 = Math.max(c.endMs, c.line[c.line.length - 1]?.t ?? c.endMs);
  const span = t1 - t0 || 1;
  // Result: the line ends at 100% (won) or 0% (lost), like the market at settlement.
  const line = c.result ? [...c.line, { t: t1, p: c.result.won ? 1 : 0 }] : c.line;
  const x = (t: number) => X0 + ((t - t0) / span) * (X1 - X0);
  const ps = line.map((q) => q.p).concat(c.entryPrice);
  let lo = Math.max(0, Math.min(...ps) - 0.04), hi = Math.min(1, Math.max(...ps) + 0.04);
  if (hi - lo < 0.12) { const m = (hi + lo) / 2; lo = Math.max(0, m - 0.06); hi = Math.min(1, m + 0.06); }
  const y = (p: number) => Y0 + (1 - (p - lo) / (hi - lo)) * (Y1 - Y0);
  const maxBar = Math.max(1, ...c.bars.map((b) => b.usd));
  const bw = c.bars.length > 1 ? Math.max(3, (x(c.bars[1]!.t) - x(c.bars[0]!.t)) * 0.62) : 14;
  const bars = c.bars.map((b) => {
    const h = (b.usd / maxBar) * 90;
    return h > 0.5 ? `<rect x="${f(x(b.t) + 2)}" y="${f(Y1 - h)}" width="${f(bw)}" height="${f(h)}" rx="3" fill="#6d5bd0" opacity="0.28"/>` : "";
  }).join("");
  const pts = line.map((q) => `${f(x(q.t))},${f(y(q.p))}`);
  const path = pts.length ? `M${pts.join(" L")}` : "";
  const area = pts.length ? `${path} L${f(x(line[line.length - 1]!.t))},${Y1} L${f(x(line[0]!.t))},${Y1} Z` : "";
  const endTag = c.result && line.length ? `<rect x="${f(X1 - 64)}" y="${f(y(line[line.length - 1]!.p) + (c.result.won ? 10 : -40))}" width="64" height="28" rx="14" fill="${c.result.won ? "#059669" : "#e11d48"}"/>`
    + `<text x="${f(X1 - 32)}" y="${f(y(line[line.length - 1]!.p) + (c.result.won ? 29 : -21))}" font-size="14" font-weight="bold" fill="#fff" text-anchor="middle">${c.result.won ? "100%" : "0%"}</text>` : "";
  const grid = [0, 0.5, 1].map((k) => {
    const p = lo + (hi - lo) * k;
    return `<line x1="${X0}" x2="${X1}" y1="${f(y(p))}" y2="${f(y(p))}" stroke="#1d1d2c"/>`
      + `<text x="${X1 + 10}" y="${f(y(p) + 5)}" font-size="13" fill="#6b6b85">${p >= 0.995 ? "100%" : p <= 0.005 ? "0%" : odd(p)}</text>`;
  }).join("");
  const ax = Math.min(X1, Math.max(X0, x(c.alertMs))), ay = y(c.entryPrice);
  const lx = Math.min(X1 - 70, Math.max(X0 + 70, ax));
  const alertMark = `<line x1="${f(ax)}" x2="${f(ax)}" y1="${Y0 - 6}" y2="${Y1}" stroke="#f43f5e" stroke-width="1.5" stroke-dasharray="6 5"/>`
    + `<circle cx="${f(ax)}" cy="${f(ay)}" r="15" fill="#f43f5e" opacity="0.22"/><circle cx="${f(ax)}" cy="${f(ay)}" r="7" fill="#f43f5e" stroke="#fff" stroke-width="2"/>`
    + `<rect x="${f(lx - 70)}" y="${f(ay - 50)}" width="140" height="30" rx="15" fill="#f43f5e"/>`
    + `<text x="${f(lx)}" y="${f(ay - 30)}" font-size="14" font-weight="bold" fill="#fff" text-anchor="middle">ALERTA ${odd(c.entryPrice)}</text>`;
  const startMark = c.kickoffMs !== null && c.kickoffMs > t0 && c.kickoffMs < t1
    ? `<line x1="${f(x(c.kickoffMs))}" x2="${f(x(c.kickoffMs))}" y1="${Y0 - 6}" y2="${Y1}" stroke="#38bdf8" stroke-width="1.5" stroke-dasharray="6 5"/>`
      + `<text x="${f(x(c.kickoffMs) + 7)}" y="${Y0 + 8}" font-size="12" font-weight="bold" fill="#38bdf8" letter-spacing="1">INÍCIO</text>` : "";

  // Right panel: BETAR team @ odd, or the settled result.
  const PX = 822, PW = 338, cx = PX + PW / 2;
  const r = c.result;
  const panelFill = r ? (r.won ? "url(#gWon)" : "url(#gLost)") : "url(#gBet)";
  const share = c.money6h.sideShare === null ? "" : ` · ${Math.round(c.money6h.sideShare * 100)}%`;
  const stats: [string, string][] = [
    ["DINHEIRO 6 H", `${usd(c.money6h.total)}${share}`],
    ["ODD", `${c.priceBefore ? odd(c.priceBefore) : "—"} → ${odd(c.entryPrice)}${c.priceStart && r ? ` → ${odd(c.priceStart)}` : ""}`],
    ["ENTRADA", `${usd(c.stakeUsd)} de US$ 100`],
  ];
  const head = r
    ? `<text x="${cx}" y="226" font-size="16" font-weight="bold" fill="#fff" opacity="0.85" text-anchor="middle" letter-spacing="4">${r.won ? "GANHOU" : "PERDEU"}</text>`
      + `<text x="${cx}" y="268" font-size="24" font-weight="bold" fill="#fff" text-anchor="middle">${esc(cut(team, 16))} @ ${odd(c.entryPrice)}</text>`
      + `<text x="${cx}" y="340" font-size="46" font-weight="bold" fill="#fff" text-anchor="middle">${r.profit >= 0 ? "+" : "−"}${esc(usd(Math.abs(r.profit)))}</text>`
      + `<text x="${cx}" y="372" font-size="17" fill="#fff" opacity="0.85" text-anchor="middle">${esc(`${r.profit >= 0 ? "+" : "−"}${Math.abs(Math.round((r.profit / c.stakeUsd) * 100))}%${r.score ? ` · ${r.score}` : ""}`)}</text>`
    : `<text x="${cx}" y="226" font-size="16" font-weight="bold" fill="#ddd6fe" text-anchor="middle" letter-spacing="5">BETAR</text>`
      + `<text x="${cx}" y="276" font-size="${team.length > 12 ? 28 : 36}" font-weight="bold" fill="#fff" text-anchor="middle">${esc(cut(team, 18))}</text>`
      + `<text x="${cx}" y="356" font-size="74" font-weight="bold" fill="#fff" text-anchor="middle">${odd(c.entryPrice)}</text>`;
  const statRows = stats.map(([k, v], i) => `<text x="${PX + 28}" y="${430 + i * 42}" font-size="12" font-weight="bold" fill="#fff" opacity="0.6" letter-spacing="1.5">${k}</text>`
    + `<text x="${PX + PW - 28}" y="${430 + i * 42}" font-size="17" font-weight="bold" fill="#fff" text-anchor="end">${esc(v)}</text>`).join("");

  const tName = (s: string, chosen: boolean) => `<tspan fill="${chosen ? "#ffffff" : "#8b8ba3"}">${esc(cut(s, 22))}</tspan>`;
  const teamsLine = `${tName(c.teamA, c.side === "A")}<tspan fill="#5b5b75" font-size="26">  vs  </tspan>${tName(c.teamB, c.side === "B")}`;
  const live = !!c.status && /AO VIVO/.test(c.status);
  const kindText = r ? "RESULTADO DO PALPITE" : "PALPITE DO BOT";
  void other;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="DejaVu Sans, Arial, sans-serif">`
    + `<defs>`
    + `<radialGradient id="glow" cx="0.9" cy="0" r="0.8"><stop offset="0" stop-color="#7c3aed" stop-opacity="0.35"/><stop offset="1" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="top" x1="0" x2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#ec4899"/></linearGradient>`
    + `<linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a78bfa" stop-opacity="0.35"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></linearGradient>`
    + `<linearGradient id="gBet" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#312e81"/></linearGradient>`
    + `<linearGradient id="gWon" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#059669"/><stop offset="1" stop-color="#064e3b"/></linearGradient>`
    + `<linearGradient id="gLost" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#e11d48"/><stop offset="1" stop-color="#4c0519"/></linearGradient>`
    + `</defs>`
    + `<rect width="${W}" height="${H}" fill="#08080d"/><rect width="${W}" height="${H}" fill="url(#glow)"/><rect width="${W}" height="5" fill="url(#top)"/>`
    + `<text x="40" y="54" font-size="16" font-weight="bold" fill="#a78bfa" letter-spacing="4">7X INTELLIGENCE</text>`
    + pill(W - 40, 56, kindText, r ? "#1f2937" : "#2e1065", r ? "#e5e7eb" : "#ddd6fe")
    + (c.status ? pill(W - 40 - pillW(kindText) - 12, 56, c.status, live ? "#7f1d1d" : "#1f2937", live ? "#fecaca" : "#d1d5db") : "")
    + `<text x="40" y="118" font-size="42" font-weight="bold">${teamsLine}</text>`
    + (c.subtitle ? `<text x="40" y="152" font-size="17" fill="#7b7b95">${esc(cut(c.subtitle, 90))}</text>` : "")
    // Chart panel.
    + `<rect x="40" y="180" width="770" height="380" rx="20" fill="#0e0e17" stroke="#1d1d2c"/>`
    + `<text x="${X0}" y="212" font-size="14" font-weight="bold" fill="#9a9ab5" letter-spacing="1">ODD DE ${esc(cut(team, 24).toUpperCase())}</text>`
    + `<text x="${X1 + 40}" y="212" font-size="12" fill="#5b5b75" text-anchor="end">barras = US$ por hora</text>`
    + grid + bars
    + (area ? `<path d="${area}" fill="url(#area)"/>` : "")
    + (path ? `<path d="${path}" fill="none" stroke="#c4b5fd" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>` : "")
    + startMark + alertMark + endTag
    + `<text x="${X0}" y="${Y1 + 28}" font-size="13" fill="#6b6b85">${hhmm(t0)}</text><text x="${X1}" y="${Y1 + 28}" font-size="13" fill="#6b6b85" text-anchor="end">${hhmm(t1)} · Brasília</text>`
    // Bet / result panel.
    + `<rect x="${PX}" y="180" width="${PW}" height="380" rx="20" fill="${panelFill}"/>`
    + head
    + `<line x1="${PX + 28}" x2="${PX + PW - 28}" y1="396" y2="396" stroke="#fff" stroke-opacity="0.18"/>`
    + statRows
    + strip(c)
    // Footer.
    + `<rect x="0" y="${H - 72}" width="${W}" height="72" fill="#0b0b12"/><line x1="0" x2="${W}" y1="${H - 72}" y2="${H - 72}" stroke="#1d1d2c"/>`
    + `<text x="40" y="${H - 30}" font-size="16" fill="#9a9ab5">${esc(cut(c.footer, 105))}</text>`
    + `</svg>`;
}
