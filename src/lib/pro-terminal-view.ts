/** Shared presentation rules; zero is measured data, never a missing value. */
export function terminalNumber(value: unknown): number | null {
  if (value == null || value === "" || typeof value === "boolean") return null;
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

const usd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD" });
export const terminalMoney = (value: unknown): string => {
  const n = terminalNumber(value);
  return n == null ? "—" : usd.format(n);
};
export const terminalPercent = (value: unknown): string => {
  const n = terminalNumber(value);
  return n == null ? "—" : `${(n * 100).toFixed(1).replace(".", ",")}%`;
};
const normalized = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
export function terminalMatchesSearch(query: string, ...fields: unknown[]): boolean {
  const words = normalized(query.trim()).split(/\s+/).filter(Boolean);
  const haystack = normalized(fields.filter((x) => typeof x === "string").join(" "));
  return words.every((word) => haystack.includes(word));
}

/** Prefer the database's generated USD value; never replace a missing price with 1. */
export function terminalTradeValue(trade: {
  value_usd?: unknown;
  size?: unknown;
  price?: unknown;
}): number | null {
  const stored = terminalNumber(trade.value_usd);
  if (stored != null) return stored >= 0 ? stored : null;
  const size = terminalNumber(trade.size),
    price = terminalNumber(trade.price);
  return size != null && price != null && size >= 0 && price >= 0 ? size * price : null;
}

/** An incomplete measurement is unavailable, rather than an understated total. */
export function terminalTradeTotal(
  trades: Parameters<typeof terminalTradeValue>[0][],
): number | null {
  let total = 0;
  for (const trade of trades) {
    const value = terminalTradeValue(trade);
    if (value == null) return null;
    total += value;
  }
  return total;
}

/** Limits belong in query keys: the dashboard's top ten must not truncate the radar's fifty. */
export const terminalKeys = {
  all: ["pro-terminal"] as const,
  wallets: ["pro-terminal", "wallets"] as const,
  watched: ["pro-terminal", "watched-wallets"] as const,
  anomalies: (limit: number) => ["pro-terminal", "anomalies", limit] as const,
  walletAnomalies: ["pro-terminal", "wallet-anomalies"] as const,
  trades: ["pro-terminal", "trades-24h"] as const,
  matches: (status?: string) => ["pro-terminal", "matches", status ?? "all"] as const,
  wallet: (address: string) => ["pro-terminal", "wallet", address.toLowerCase()] as const,
};
