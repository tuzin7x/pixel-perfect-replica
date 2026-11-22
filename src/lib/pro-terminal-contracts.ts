import { MAX_CLOSED_MARKET_CONDITIONS } from "./polymarket/market-data";

export const WALLET_INCREMENTAL_LEASE_MS = 45_000;

export function validateTerminalWallet(input: { address: string; alias?: string }) {
  if (
    !input ||
    typeof input.address !== "string" ||
    !/^0x[0-9a-f]{40}$/i.test(input.address.trim())
  )
    throw new Error("Informe um endereço de carteira válido (0x e 40 caracteres hexadecimais).");
  if (input.alias != null && (typeof input.alias !== "string" || input.alias.trim().length > 80))
    throw new Error("O apelido deve ter até 80 caracteres.");
  return { address: input.address.trim().toLowerCase(), alias: input.alias?.trim() || null };
}

export function isTerminalMatchId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function validateTerminalMatch(input: { matchId: string }) {
  if (!isTerminalMatchId(input?.matchId)) throw new Error("Partida inválida.");
  return input.matchId.toLowerCase();
}
export function validateTerminalArchiveConditions(input: { conditionIds: string[] }) {
  const ids = input?.conditionIds;
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > MAX_CLOSED_MARKET_CONDITIONS ||
    ids.some((id) => typeof id !== "string" || !/^0x[0-9a-f]{64}$/i.test(id))
  ) {
    throw new Error(`Informe entre 1 e ${MAX_CLOSED_MARKET_CONDITIONS} condições válidas.`);
  }
  return [...new Set(ids.map((id) => id.toLowerCase()))];
}
