/**
 * Every market of a Polymarket match event (series, each map, total of maps, map handicap…), from the public Gamma
 * event read (owner 2026-11-24: "todos os mercados da bet, mapa 1, 2, todos os outros"). Pure: parse + pt-BR labels.
 */
export interface EventMarket {
  conditionId: string;
  market: string;
  /** Short pt-BR label shown on the row ("Mapa 1 · vencedor", "Total de mapas 2,5"…). */
  label: string;
  open: boolean;
  outcomes: { name: string; tokenId: string }[];
}

const list = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") { try { const p = JSON.parse(v); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } }
  return [];
};
const num = (s: string) => s.replace(".", ",");

/** pt-BR label of a market from its Gamma group title / question. */
export function marketLabel(group: string, question: string): string {
  const g = (group || question || "").trim();
  let m = /^map\s*(\d+)\s*winner/i.exec(g);
  if (m) return `Mapa ${m[1]} · vencedor`;
  if (/^match winner$/i.test(g)) return "Série · vencedor";
  m = /O\/U\s*([\d.]+)\s*games/i.exec(g) ?? /games total:\s*O\/U\s*([\d.]+)/i.exec(question);
  if (m) return `Total de mapas ${num(m[1] ?? "")}`;
  m = /map handicap:\s*(.+?)\s*\(([-+][\d.]+)\)/i.exec(g);
  if (m) return `Handicap de mapas · ${(m[1] ?? "").trim()} ${num(m[2] ?? "")}`;
  m = /map\s*(\d+).*?O\/U\s*([\d.]+)\s*rounds/i.exec(g) ?? /map\s*(\d+).*?rounds.*?O\/U\s*([\d.]+)/i.exec(question);
  if (m) return `Mapa ${m[1]} · total de rounds ${num(m[2] ?? "")}`;
  if (/\(BO\d\)/i.test(question)) return "Série · vencedor";
  return g.replace(/^Counter-Strike:\s*/i, "");
}

/** pt-BR outcome name (Over/Under become "Mais"/"Menos"). */
export function outcomeLabel(name: string): string {
  const n = name.trim();
  if (/^over$/i.test(n)) return "Mais";
  if (/^under$/i.test(n)) return "Menos";
  return n;
}

/** Series first, then maps in order, then totals and handicaps. */
export function marketRank(label: string): number {
  if (label.startsWith("Série")) return 0;
  const m = /^Mapa (\d+) · vencedor/.exec(label);
  if (m) return Number(m[1]);
  if (label.startsWith("Total de mapas")) return 20;
  if (label.startsWith("Handicap")) return 30;
  if (/^Mapa \d+ ·/.test(label)) return 40;
  return 50;
}

/** Markets of one Gamma event payload; closed markets and markets without tokens are dropped. */
export function parseEventMarkets(event: unknown): EventMarket[] {
  const ms: any[] = Array.isArray((event as any)?.markets) ? (event as any).markets : [];
  const out: EventMarket[] = [];
  for (const m of ms) {
    const conditionId = String(m?.conditionId ?? "").toLowerCase();
    const tokens = list(m?.clobTokenIds);
    const names = list(m?.outcomes);
    if (!/^0x[0-9a-f]{64}$/.test(conditionId) || tokens.length < 2) continue;
    if (m?.closed === true || m?.active === false) continue;
    const question = String(m?.question ?? "");
    const label = marketLabel(String(m?.groupItemTitle ?? ""), question);
    out.push({
      conditionId, market: question.replace(/^Counter-Strike:\s*/i, ""), label, open: m?.acceptingOrders !== false,
      outcomes: tokens.map((t, k) => ({ name: outcomeLabel(names[k] ?? `Opção ${k + 1}`), tokenId: t })),
    });
  }
  return out.sort((a, b) => marketRank(a.label) - marketRank(b.label) || a.label.localeCompare(b.label));
}

/** Ended / winner of one Gamma market (owner 2026-11-24: "mapa encerrado, vencedor tal"). Winner only from a settled
 * price (>= 99¢ on one side) of a market that no longer takes orders. */
export interface MarketStatus { ended: boolean; winnerIndex: 0 | 1 | null; winnerName: string | null }
export function marketStatusOf(m: unknown): MarketStatus {
  const x = m as any;
  const ended = x?.closed === true || x?.acceptingOrders === false || x?.active === false;
  const prices = list(x?.outcomePrices).map(Number);
  let winnerIndex: 0 | 1 | null = null;
  if (ended && prices.length === 2) winnerIndex = prices[0]! >= 0.99 ? 0 : prices[1]! >= 0.99 ? 1 : null;
  const names = list(x?.outcomes);
  return { ended, winnerIndex, winnerName: winnerIndex === null ? null : names[winnerIndex] ?? null };
}
