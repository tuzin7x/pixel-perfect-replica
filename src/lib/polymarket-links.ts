/** Public Polymarket profile of a wallet (positions and activity, where its bets are). */
export function polymarketProfileUrl(address: string): string | null {
  return /^0x[0-9a-fA-F]{40}$/.test(address) ? `https://polymarket.com/profile/${address.toLowerCase()}` : null;
}
