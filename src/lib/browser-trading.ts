/* eslint-disable @typescript-eslint/no-explicit-any -- SDK responses */
/**
 * Browser-side trading (opção B). The decrypted key lives only in this module's memory for the open tab; it is
 * never sent anywhere. Orders are signed here by the official SDK and sent from the user's own connection, so
 * Polymarket's country rule applies to each user. Loaded lazily (only after the user unlocks the vault).
 */
export interface Unlocked { client: any; signer: string; funder: string; unlockedAt: number }
let session: Unlocked | null = null;

export const currentSession = () => session;
/** Fired on unlock/lock/order so the header balance updates (no key in the event). */
export const SESSION_EVENT = "7x-wallet-session";
export const notifySession = () => { try { window.dispatchEvent(new Event(SESSION_EVENT)); } catch { /* no window */ } };
export function lockSession() { session = null; notifySession(); }

export async function unlockSession(privateKey: `0x${string}`, funder: string, signatureType: number): Promise<Unlocked> {
  const { ClobClient } = await import("@polymarket/clob-client-v2");
  const { createWalletClient, http } = await import("viem");
  const { privateKeyToAccount } = await import("viem/accounts");
  const { polygon } = await import("viem/chains");
  const account = privateKeyToAccount(privateKey);
  const signer = createWalletClient({ account, chain: polygon, transport: http() });
  const host = "https://clob.polymarket.com";
  const l1 = new ClobClient({ host, chain: 137, signer, signatureType, funderAddress: funder });
  const creds = await l1.createOrDeriveApiKey();
  const client = new ClobClient({ host, chain: 137, signer, creds, signatureType, funderAddress: funder });
  session = { client, signer: account.address, funder, unlockedAt: Date.now() };
  notifySession();
  return session;
}

/** Address of a key, to save next to the vault (public information). */
export async function addressOf(privateKey: `0x${string}`): Promise<string> {
  const { privateKeyToAccount } = await import("viem/accounts");
  return privateKeyToAccount(privateKey).address.toLowerCase();
}

export async function myGeoblock(): Promise<{ blocked: boolean | null; country: string | null }> {
  try {
    const r = await fetch("https://polymarket.com/api/geoblock", { headers: { accept: "application/json" } });
    const j = await r.json();
    return { blocked: typeof j.blocked === "boolean" ? j.blocked : null, country: j.country ?? null };
  } catch { return { blocked: null, country: null }; }
}

export async function bestAsk(tokenId: string): Promise<number | null> {
  try {
    const r = await fetch(`https://clob.polymarket.com/book?token_id=${tokenId}`);
    if (!r.ok) return null;
    const b = await r.json();
    const asks = (b.asks ?? []).map((l: any) => Number(l.price)).filter((p: number) => p > 0 && p < 1);
    return asks.length ? Math.min(...asks) : null;
  } catch { return null; }
}

export async function myBalanceUsd(): Promise<number | null> {
  if (!session) return null;
  try {
    const b = await session.client.getBalanceAllowance({ asset_type: "COLLATERAL" });
    return b?.balance != null ? Number(b.balance) / 1e6 : null;
  } catch { return null; }
}

/** FAK buy capped at limitPrice (fills what it can, cancels the rest). */
export async function buyFak(tokenId: string, amountUsd: number, limitPrice: number): Promise<any> {
  if (!session) throw new Error("Cofre bloqueado.");
  const { OrderType, Side } = await import("@polymarket/clob-client-v2");
  const c = session.client;
  const [tickSize, negRisk] = await Promise.all([c.getTickSize(tokenId), c.getNegRisk(tokenId)]);
  return c.createAndPostMarketOrder({ tokenID: tokenId, price: limitPrice, amount: amountUsd, side: Side.BUY, orderType: OrderType.FAK }, { tickSize, negRisk }, OrderType.FAK);
}

export async function bestBid(tokenId: string): Promise<number | null> {
  try {
    const r = await fetch(`https://clob.polymarket.com/book?token_id=${tokenId}`);
    if (!r.ok) return null;
    const b = await r.json();
    const bids = (b.bids ?? []).map((l: any) => Number(l.price)).filter((p: number) => p > 0 && p < 1);
    return bids.length ? Math.max(...bids) : null;
  } catch { return null; }
}

/** FAK sale of `shares` at no less than limitPrice (sells what it can, cancels the rest). */
export async function sellFak(tokenId: string, shares: number, limitPrice: number): Promise<any> {
  if (!session) throw new Error("Cofre bloqueado.");
  const { OrderType, Side } = await import("@polymarket/clob-client-v2");
  const c = session.client;
  const [tickSize, negRisk] = await Promise.all([c.getTickSize(tokenId), c.getNegRisk(tokenId)]);
  return c.createAndPostMarketOrder({ tokenID: tokenId, price: limitPrice, amount: Math.floor(shares * 100) / 100, side: Side.SELL, orderType: OrderType.FAK }, { tickSize, negRisk }, OrderType.FAK);
}
