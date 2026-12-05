import { STAKE_CENTS, type BankRow, type openTelegramBank } from "./sevenx-telegram-bank.ts";

type Tick = { t: number; price: number };
type Position = { time: number; value: number };
type ScoreStats = { wins: number; losses: number };

const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" })[c]!);
const hm = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(ms);
const usd = (cents: number, signed = false) => {
  const abs = Math.abs(cents / 100).toFixed(2);
  if (signed) return cents < 0 ? `-$${abs}` : `+$${abs}`;
  return cents < 0 ? `-$${abs}` : `$${abs}`;
};

const MODE_BADGE: Record<string, string> = { pre_match: "PRÉ-MATCH", live: "AO VIVO", fix: "FIX v10" };

function pill(x: number, y: number, text: string, bg: string, fg: string, alignRight = false) {
  const w = Math.max(118, Math.round(text.length * 10.6 + 34));
  const rx = alignRight ? x - w : x;
  const svg = `<rect x="${rx}" y="${y}" width="${w}" height="34" rx="10" fill="${bg}"/>` +
    `<text x="${rx + w / 2}" y="${y + 22}" text-anchor="middle" font-size="16" font-weight="700" fill="${fg}">${xml(text)}</text>`;
  return { svg, width: w };
}

function calloutPill(cx: number, cy: number, text: string, stroke: string, above = true) {
  const w = Math.max(112, Math.round(text.length * 8.4 + 28));
  const x = Math.max(82, Math.min(984 - w, cx - w / 2));
  const y = above ? Math.max(150, cy - 46) : Math.min(392, cy + 16);
  return `<rect x="${x}" y="${y}" width="${w}" height="30" rx="8" fill="#090f1c" fill-opacity="0.92" stroke="${stroke}" stroke-width="1.6"/>` +
    `<text x="${x + w / 2}" y="${y + 20}" text-anchor="middle" font-size="14" font-weight="700" fill="#e6edf9">${xml(text)}</text>`;
}

function targetNode(cx: number, cy: number, color: string) {
  return `<circle cx="${cx}" cy="${cy}" r="18" fill="${color}" fill-opacity="0.14"/>` +
    `<circle cx="${cx}" cy="${cy}" r="11" fill="none" stroke="${color}" stroke-opacity="0.55" stroke-width="1.4" stroke-dasharray="4 3"/>` +
    `<circle cx="${cx}" cy="${cy}" r="6.5" fill="${color}" stroke="#ffffff" stroke-width="2.2"/>`;
}

function kpiCard(x: number, label: string, main: string, sub: string, mainColor = "#f1f5f9") {
  return `<rect x="${x}" y="486" width="240" height="110" rx="13" fill="#0e1422" stroke="#1e293d" stroke-width="1.4"/>` +
    `<text x="${x + 18}" y="514" font-size="13" font-weight="600" letter-spacing="0.8" fill="#7c8ba3">${xml(label)}</text>` +
    `<text x="${x + 18}" y="553" font-size="26" font-weight="700" fill="${mainColor}">${xml(main)}</text>` +
    `<text x="${x + 18}" y="580" font-size="13.5" fill="#7c8ba3">${xml(sub)}</text>`;
}

function cyberGrid(x0: number, x1: number, y0: number, y1: number, yLevels: number[], xCols = 5) {
  const parts: string[] = [`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="url(#plotBg)" rx="6"/>`];
  for (let i = 1; i < xCols; i++) {
    const gx = x0 + ((x1 - x0) * i) / xCols;
    parts.push(`<line x1="${gx.toFixed(1)}" x2="${gx.toFixed(1)}" y1="${y0}" y2="${y1}" stroke="#1c273d" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 5"/>`);
  }
  for (const gy of yLevels) {
    parts.push(`<line x1="${x0}" x2="${x1}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}" stroke="#1e2a40" stroke-width="1"/>`);
    for (let i = 1; i < xCols; i++) {
      const gx = x0 + ((x1 - x0) * i) / xCols;
      parts.push(`<path d="M ${(gx - 3).toFixed(1)} ${gy.toFixed(1)} H ${(gx + 3).toFixed(1)} M ${gx.toFixed(1)} ${(gy - 3).toFixed(1)} V ${(gy + 3).toFixed(1)}" stroke="#33476b" stroke-width="1"/>`);
    }
  }
  parts.push(`<line x1="${x0}" x2="${x1}" y1="${y1 + 6}" y2="${y1 + 6}" stroke="#23314c" stroke-width="1.2"/>`);
  return parts.join("");
}

function neonPath(d: string, color: string, fillD?: string) {
  if (!d) return "";
  const area = fillD ? `<path d="${fillD}" fill="url(#areaGrad)"/><path d="${fillD}" fill="url(#scanPat)" opacity="0.22"/>` : "";
  return area +
    `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="0.16" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="0.38" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`;
}

function frameSvg(borderColor: string, gradColor: string, content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="630" viewBox="0 0 1080 630" font-family="DejaVu Sans, sans-serif">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0b101b"/><stop offset="100%" stop-color="#070a12"/></linearGradient>
    <linearGradient id="plotBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#111a2c" stop-opacity="0.36"/><stop offset="100%" stop-color="#080c15" stop-opacity="0.05"/></linearGradient>
    <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${gradColor}" stop-opacity="0.34"/><stop offset="65%" stop-color="${gradColor}" stop-opacity="0.11"/><stop offset="100%" stop-color="${gradColor}" stop-opacity="0.01"/></linearGradient>
    <pattern id="scanPat" width="8" height="6" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="8" y2="0" stroke="${gradColor}" stroke-opacity="0.35" stroke-width="1"/></pattern>
  </defs>
  <rect width="1080" height="630" rx="22" fill="url(#bgGrad)"/>
  <rect x="4" y="4" width="1072" height="622" rx="20" fill="none" stroke="${borderColor}" stroke-width="3.2"/>
  ${content}
</svg>`;
}

export function settlementChart(row: BankRow, phase: string, cashCents: number, history: readonly Tick[], stats?: ScoreStats) {
  const entryTime = row.quote_at ?? row.opened_at;
  const closeTime = row.closed_at ?? row.opened_at;
  const entryPrice = Math.max(0.01, Math.min(0.99, 1 / row.odds));
  const profit = row.returned_cents - STAKE_CENTS;
  const isWin = profit >= 0;
  const accent = isWin ? "#22c55e" : "#ef4444";
  const brightLine = isWin ? "#2ee59d" : "#ff4560";
  const cyan = "#22d3ee";
  const endingPrice = row.state === "win" ? 1 : row.state === "loss" ? 0 : row.exit_odds ? Math.max(0.01, Math.min(0.99, 1 / row.exit_odds)) : entryPrice;

  const ticks = history.filter(p => Number.isFinite(p.t) && p.t <= closeTime && p.price >= 0 && p.price <= 1).sort((a, b) => a.t - b.t);
  const from = ticks.length ? Math.min(entryTime - 12 * 60_000, ticks[0]!.t) : entryTime - 15 * 60_000;
  const until = Math.max(closeTime, entryTime + 5 * 60_000);
  const span = Math.max(1, until + (until - from) * 0.04 - from);

  const x0 = 80, x1 = 986, y0 = 154, y1 = 420;
  const mapX = (t: number) => x0 + ((t - from) / span) * (x1 - x0);
  const mapY = (p: number) => y1 - Math.max(0, Math.min(1, p)) * (y1 - y0);

  const yPctTicks = [1, 0.75, 0.5, 0.25, 0];
  const gridSvg = cyberGrid(x0, x1, y0, y1, yPctTicks.map(mapY), 5);
  const leftLabels = yPctTicks.map(p => `<text x="68" y="${(mapY(p) + 5).toFixed(1)}" text-anchor="end" font-size="13.5" fill="#7c8ba3">${Math.round(p * 100)}%</text>`).join("");
  const oddTicks: Array<[number, string]> = [[1, "odd 1.00"], [0.75, "odd 1.33"], [0.5, "odd 2.00"], [0.35, "odd 2.86"], [0.2, "odd 5.00"]];
  const rightLabels = oddTicks.map(([p, lbl]) => `<text x="998" y="${(mapY(p) + 5).toFixed(1)}" text-anchor="start" font-size="13.5" fill="#7c8ba3">${lbl}</text>`).join("");
  const xLabels = [0.12, 0.34, 0.56, 0.78, 0.96].map(f => `<text x="${(x0 + f * (x1 - x0)).toFixed(1)}" y="${y1 + 28}" text-anchor="middle" font-size="13.5" fill="#7c8ba3">${hm(from + f * span)}</text>`).join("");

  const prePts: Position[] = ticks.filter(p => p.t < entryTime).map(p => ({ time: p.t, value: p.price }));
  if (!prePts.length) prePts.push({ time: from + span * 0.04, value: entryPrice });
  prePts.push({ time: entryTime, value: entryPrice });

  const postPts: Position[] = [{ time: entryTime, value: entryPrice }, ...ticks.filter(p => p.t > entryTime && p.t < closeTime).map(p => ({ time: p.t, value: p.price })), { time: closeTime, value: endingPrice }];
  const preD = prePts.map((p, i) => `${i === 0 ? "M" : "L"} ${mapX(p.time).toFixed(1)} ${mapY(p.value).toFixed(1)}`).join(" ");
  const postD = postPts.map((p, i) => `${i === 0 ? "M" : "L"} ${mapX(p.time).toFixed(1)} ${mapY(p.value).toFixed(1)}`).join(" ");
  const ex = mapX(entryTime), ey = mapY(entryPrice), cx = mapX(closeTime), cy = mapY(endingPrice);
  const fillD = `${postD} L ${cx.toFixed(1)} ${y1} L ${ex.toFixed(1)} ${y1} Z`;

  const entryLaser = `<line x1="${x0}" x2="${x1}" y1="${ey.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="${cyan}" stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="2 6"/>`;
  const prePath = `<path d="${preD}" fill="none" stroke="#64748b" stroke-width="2" stroke-dasharray="7 6"/>`;
  const endTag = row.state === "win" ? "FIM · GREEN" : row.state === "loss" ? "FIM · RED" : `VENDEU · odd ${(row.exit_odds ?? row.odds).toFixed(2)}`;
  const callouts = calloutPill(ex + 56, ey, `ENTRADA · odd ${row.odds.toFixed(2)} · ${usd(STAKE_CENTS)}`, cyan, ey > y0 + 55) +
    calloutPill(cx - 48, cy, endTag, brightLine, cy > y0 + 55);

  const outcomeWord = row.state === "win" ? "WIN" : row.state === "loss" ? "LOSS" : "VENDEU";
  const resBadge = pill(1044, 34, `${outcomeWord} ${usd(profit, true)}`, accent, isWin ? "#041b10" : "#ffffff", true);
  const modeBadge = pill(1044 - resBadge.width - 10, 34, MODE_BADGE[row.mode] ?? "7X BOT V3", "#5fa0ff", "#071326", true);

  const shares = ((STAKE_CENTS / 100) * row.odds).toFixed(1);
  const roiPct = ((profit / STAKE_CENTS) * 100).toFixed(1);
  const wins = stats?.wins ?? (isWin ? 1 : 0);
  const losses = stats?.losses ?? (isWin ? 0 : 1);
  const wr = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : 0;

  const cards =
    kpiCard(36, "ENTRADA", `odd ${row.odds.toFixed(2)}`, `${usd(STAKE_CENTS)} · ${shares} sh`, cyan) +
    kpiCard(292, "RETORNO", usd(profit, true), `${profit >= 0 ? "+" : ""}${roiPct}% nesta bet`, brightLine) +
    kpiCard(548, "BANCA 7X", usd(cashCents), `Stake fixa ${usd(STAKE_CENTS)}`, "#f1f5f9") +
    kpiCard(804, "PLACAR 7X", `${wins}W · ${losses}L`, `${wr}% acerto · Stake ${usd(STAKE_CENTS)}`, "#f1f5f9");

  const header =
    `<text x="36" y="64" font-size="30" font-weight="800" fill="#f1f5f9">${xml(row.fixture.toUpperCase().slice(0, 44))}</text>` +
    `<text x="36" y="96" font-size="16" fill="#8896ab">${xml(`${row.market} → ${row.pick} · ${phase.toUpperCase()} · 7x Bot v3`.slice(0, 82))}</text>` +
    modeBadge.svg + resBadge.svg;

  return frameSvg(accent, brightLine, header + gridSvg + leftLabels + rightLabels + xLabels + entryLaser + prePath + neonPath(postD, brightLine, fillD) + targetNode(ex, ey, cyan) + targetNode(cx, cy, brightLine) + callouts + cards);
}

type Daily = ReturnType<ReturnType<typeof openTelegramBank>["daily"]>;
export function dailyChart(day: string, data: Daily) {
  const values = data.points.map(p => p.cents);
  const minV = Math.min(...values, data.start), maxV = Math.max(...values, data.start);
  const pad = Math.max(500, Math.round((maxV - minV) * 0.16));
  const low = Math.max(0, minV - pad), high = maxV + pad;
  const x0 = 80, x1 = 986, y0 = 154, y1 = 420;
  const t0 = data.points[0]!.time, t1 = Math.max(t0 + 60_000, data.points.at(-1)!.time);
  const mapX = (t: number) => x0 + ((t - t0) / Math.max(1, t1 - t0)) * (x1 - x0);
  const mapY = (v: number) => y1 - ((v - low) / Math.max(1, high - low)) * (y1 - y0);

  const yLevels = [0, 0.33, 0.66, 1].map(f => low + (high - low) * f);
  const gridSvg = cyberGrid(x0, x1, y0, y1, yLevels.map(mapY), 5);
  const leftLabels = yLevels.map(v => `<text x="68" y="${(mapY(v) + 5).toFixed(1)}" text-anchor="end" font-size="13.5" fill="#7c8ba3">$${Math.round(v / 100)}</text>`).join("");
  const xLabels = ["04:00", "08:00", "12:00", "16:00", "20:00", "00:00"].map((lbl, idx) => `<text x="${(x0 + ((idx + 1) / 6) * (x1 - x0)).toFixed(1)}" y="${y1 + 28}" text-anchor="middle" font-size="13.5" fill="#7c8ba3">${lbl}</text>`).join("");

  const stepD = data.points.map((p, i) => (i === 0 ? `M ${mapX(p.time).toFixed(1)} ${mapY(p.cents).toFixed(1)}` : `H ${mapX(p.time).toFixed(1)} V ${mapY(p.cents).toFixed(1)}`)).join(" ");
  const last = data.points.at(-1)!, lx = mapX(last.time), ly = mapY(last.cents);
  const fillD = `${stepD} L ${lx.toFixed(1)} ${y1} L ${mapX(t0).toFixed(1)} ${y1} Z`;
  const startY = mapY(data.start);
  const startLine = `<line x1="${x0}" x2="${x1}" y1="${startY.toFixed(1)}" y2="${startY.toFixed(1)}" stroke="#94a3b8" stroke-opacity="0.55" stroke-width="1.3" stroke-dasharray="2 6"/><text x="${x1 - 6}" y="${(startY + 18).toFixed(1)}" text-anchor="end" font-size="13" fill="#8896ab">início ${usd(data.start)}</text>`;

  const pct = data.start > 0 ? Math.round((data.result / data.start) * 100) : 0;
  const topBadge = pill(1044, 34, `DIA ${usd(data.result, true)} (${pct >= 0 ? "+" : ""}${pct}%)`, data.result >= 0 ? "#22c55e" : "#ef4444", data.result >= 0 ? "#041b10" : "#ffffff", true);
  const roiDay = data.start > 0 ? ((data.result / data.start) * 100).toFixed(1) : "0.0";
  const cards =
    kpiCard(36, "BANCA 7X", usd(data.end), `início ${usd(data.start)}`, "#f1f5f9") +
    kpiCard(292, "LUCRO DO DIA", usd(data.result, true), `ROI ${data.result >= 0 ? "+" : ""}${roiDay}%`, data.result >= 0 ? "#2ee59d" : "#ff4560") +
    kpiCard(548, "PLACAR DO DIA", `${data.won}W · ${data.lost}L`, `${data.won + data.lost} encerradas · ${data.sold} venda(s)`, "#f1f5f9") +
    kpiCard(804, "ESCALA ATUAL", `Stake ${usd(STAKE_CENTS)}`, `Stake fixa ${usd(STAKE_CENTS)}`, "#facc15");

  const header = `<text x="36" y="64" font-size="30" font-weight="800" fill="#f1f5f9">FECHAMENTO DO DIA</text><text x="36" y="96" font-size="16" fill="#8896ab">${xml(`${day} · 00:00 BRT · CS2 · 7x Bot v3`)}</text>` + topBadge.svg;
  return frameSvg("#3b82f6", "#38bdf8", header + gridSvg + leftLabels + xLabels + startLine + neonPath(stepD, "#38bdf8", fillD) + targetNode(lx, ly, "#38bdf8") + cards);
}

export async function renderSevenXPng(svg: string) {
  const location = process.env.SEVENX_RESVG_PATH;
  if (!location) throw new Error("Renderizador não configurado");
  const { Resvg } = await import(location);
  return new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" } }).render().asPng() as Uint8Array;
}
