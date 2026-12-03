export type SevenXWalletFill = {
  id: string;
  wallet: string;
  conditionId: string;
  side: "A" | "B";
  action: "buy" | "sell";
  classification: "elite" | "similar" | "other";
  price: number;
  shares: number;
  occurredAt: number;
  observedAt: number;
};

export function observedSevenXFills(rows: readonly SevenXWalletFill[], through: number) {
  const valid = rows.filter(row => row.id && row.wallet && row.conditionId &&
    Number.isFinite(row.observedAt) && Number.isFinite(row.occurredAt) &&
    row.occurredAt <= row.observedAt && row.observedAt <= through &&
    row.price > 0 && row.price < 1 && row.shares > 0 && Number.isFinite(row.price * row.shares));
  const byId = new Map<string, SevenXWalletFill>();
  for (const row of valid.sort((a, b) => a.observedAt - b.observedAt || a.id.localeCompare(b.id))) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  return Array.from(byId.values());
}

/** Dollar volume per outcome. Sales are kept separate from new buying. */
export function summarizeSevenXWallets(rows: readonly SevenXWalletFill[]) {
  const volume = { A: { bought: 0, sold: 0 }, B: { bought: 0, sold: 0 } };
  const followed: SevenXWalletFill[] = [];
  const boughtByWallet = new Map<string, Set<string>>();
  const bothSides = new Set<string>();
  for (const row of rows) {
    const wallet = row.wallet.toLowerCase();
    volume[row.side][row.action === "buy" ? "bought" : "sold"] += row.price * row.shares;
    if (row.classification !== "other") followed.push(row);
    if (row.action === "buy") {
      const key = `${row.conditionId}:${wallet}`;
      const old = boughtByWallet.get(key) ?? new Set<string>();
      old.add(row.side);
      if (old.size === 2) bothSides.add(wallet);
      boughtByWallet.set(key, old);
    }
  }
  return { fills: rows.length, volume, followed, walletsBuyingBothSides: bothSides.size };
}
