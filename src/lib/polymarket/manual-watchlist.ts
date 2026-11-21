/**
 * 7x Manual Wallet Watchlist (Etapa 2B.2C) — gestão de carteiras monitoradas manualmente.
 *
 * Server-side only. Permite ao usuário adicionar, remover e consultar carteiras públicas
 * de interesse para monitoramento.
 *
 * Não escreve no banco de dados, não altera modelos de predição, não afeta ledgers (R08/R11).
 * Usa wallet-storage.ts como infraestrutura de persistência.
 */
import {
  validateStoredWalletAddress,
  addStoredWallet,
  removeStoredWallet,
  listStoredWallets,
  hasStoredWallet,
  updateWalletLabel,
  type StoredWallet,
  type WalletSource,
} from "./wallet-storage";

/**
 * Metadados estendidos para carteiras na watchlist manual.
 * Estes campos são armazenados separadamente (podem ser salvos no label ou em arquivo separado).
 */
export interface ManualWatchlistEntry {
  address: string;
  label: string;
  addedAt: string; // ISO 8601
  source: "manual";
  // Campos opcionais para contexto do usuário
  notes?: string | undefined;
  tags?: string[] | undefined;
}

/**
 * Resultado de importação CSV.
 */
export interface CsvImportResult {
  successful: ManualWatchlistEntry[];
  rejected: Array<{
    line: number;
    address: string;
    label: string;
    reason: string;
  }>;
}

/**
 * Formato esperado do CSV:
 * address,label
 * 0x123...,My Wallet
 */
const CSV_HEADERS = ["address", "label"];

/**
 * Adiciona uma carteira à watchlist manual.
 *
 * @param address - Endereço Ethereum público
 * @param label - Nome personalizado para a carteira
 * @param notes - Notas opcionais
 * @param tags - Tags opcionais para organização
 * @returns A carteira adicionada ou null se já existir
 * @throws Error se endereço for inválido
 */
export async function addToManualWatchlist(
  address: string,
  label: string,
  options: { notes?: string; tags?: string[] } = {},
): Promise<ManualWatchlistEntry | null> {
  if (!validateStoredWalletAddress(address)) {
    throw new Error(`Endereço Ethereum inválido: ${address}`);
  }

  // Verifica se já existe
  const exists = await hasStoredWallet(address);
  if (exists) {
    return null;
  }

  // Armazena no wallet-storage com source "manual"
  const stored = await addStoredWallet(address, {
    label,
    source: "manual",
  });

  if (!stored) {
    return null;
  }

  // Para notas e tags, podemos armazenar no label como JSON ou em arquivo separado
  // Por simplicidade, usamos o label para armazenar o nome e metadados
  const entry: ManualWatchlistEntry = {
    address: stored.address,
    label: stored.label!,
    addedAt: stored.createdAt,
    source: "manual",
    notes: options.notes,
    tags: options.tags,
  };

  return entry;
}

/**
 * Remove uma carteira da watchlist manual.
 *
 * @param address - Endereço Ethereum a ser removido
 * @returns true se removido, false se não encontrado
 */
export async function removeFromManualWatchlist(address: string): Promise<boolean> {
  return removeStoredWallet(address);
}

/**
 * Lista todas as carteiras da watchlist manual.
 *
 * @returns Array de carteiras com source "manual"
 */
export async function listManualWatchlist(): Promise<ManualWatchlistEntry[]> {
  const allWallets = await listStoredWallets();
  return allWallets
    .filter((w) => w.source === "manual")
    .map((w) => ({
      address: w.address,
      label: w.label ?? "",
      addedAt: w.createdAt,
      source: "manual" as const,
    }));
}

/**
 * Verifica se uma carteira está na watchlist manual.
 *
 * @param address - Endereço Ethereum
 * @returns true se estiver na watchlist manual
 */
export async function isInManualWatchlist(address: string): Promise<boolean> {
  if (!validateStoredWalletAddress(address)) {
    return false;
  }
  const wallets = await listManualWatchlist();
  return wallets.some((w) => w.address.toLowerCase() === address.toLowerCase());
}

/**
 * Atualiza o label de uma carteira na watchlist.
 *
 * @param address - Endereço Ethereum
 * @param label - Novo label
 * @returns A carteira atualizada ou null se não encontrada
 */
export async function updateManualWatchlistLabel(
  address: string,
  label: string,
): Promise<ManualWatchlistEntry | null> {
  const updated = await updateWalletLabel(address, label);
  if (!updated) {
    return null;
  }
  return {
    address: updated.address,
    label: updated.label!,
    addedAt: updated.createdAt,
    source: "manual",
  };
}

/**
 * Importa carteiras de um arquivo CSV.
 *
 * Formato esperado:
 * address,label
 * 0x123...,My Wallet
 *
 * @param csvContent - Conteúdo do arquivo CSV como string
 * @returns Resultado com sucessos e rejeitados
 */
export async function importWatchlistFromCsv(
  csvContent: string,
): Promise<CsvImportResult> {
  const lines = csvContent.trim().split("\n");
  if (lines.length === 0 || !lines[0]) {
    return { successful: [], rejected: [] };
  }

  // Verifica cabeçalho
  const header = lines[0].trim().toLowerCase();
  const expectedHeader = CSV_HEADERS.join(",");
  if (header !== expectedHeader) {
    throw new Error(
      `CSV deve ter cabeçalho "${expectedHeader}", encontrado: "${header}"`,
    );
  }

  const successful: ManualWatchlistEntry[] = [];
  const rejected: CsvImportResult["rejected"] = [];

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine) {
      continue; // ignora linhas undefined
    }
    const line = rawLine.trim();
    if (!line) {
      continue; // ignora linhas vazias
    }

    const parts = line.split(",").map((s) => s.trim());
    const address = parts[0];
    const label = parts[1];

    // Validações
    if (!address || !validateStoredWalletAddress(address)) {
      rejected.push({
        line: i + 1,
        address: address ?? "",
        label: label ?? "",
        reason: "Endereço Ethereum inválido ou ausente",
      });
      continue;
    }

    if (!label) {
      rejected.push({
        line: i + 1,
        address,
        label: "",
        reason: "Label ausente",
      });
      continue;
    }

    // Tenta adicionar
    const entry = await addToManualWatchlist(address, label);
    if (entry) {
      successful.push(entry);
    } else {
      rejected.push({
        line: i + 1,
        address,
        label,
        reason: "Endereço já existe na watchlist",
      });
    }
  }

  return { successful, rejected };
}

/**
 * Exporta a watchlist manual para CSV.
 *
 * @returns Conteúdo CSV
 */
export async function exportWatchlistToCsv(): Promise<string> {
  const wallets = await listManualWatchlist();
  const lines = [CSV_HEADERS.join(",")];

  for (const wallet of wallets) {
    // Escapa aspas no label
    const escapedLabel = wallet.label.replace(/"/g, '""');
    lines.push(`${wallet.address},"${escapedLabel}"`);
  }

  return lines.join("\n");
}

/**
 * Obtém estatísticas da watchlist manual.
 */
export async function getManualWatchlistStats(): Promise<{
  total: number;
  withNotes: number;
  withTags: number;
}> {
  const wallets = await listManualWatchlist();
  return {
    total: wallets.length,
    withNotes: wallets.filter((w) => w.notes && w.notes.length > 0).length,
    withTags: wallets.filter((w) => w.tags && w.tags.length > 0).length,
  };
}