/**
 * 7x Wallet Storage (Etapa 2B.2) — validação e persistência local de carteiras.
 *
 * Read-only helper. Nothing here writes to the database, to a prediction
 * model, or to any ledger (R08/R11: only the service role writes).
 *
 * A stored wallet address is any Ethereum address persisted by this project
 * (wallet tracker, Polymarket aliases, provenance). It must always validate
 * against the same shape the live API uses: 0x + 40 hex chars.
 */
import { promises as fs } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";

const STORED_WALLET_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/i;

/**
 * Origem de uma carteira armazenada.
 */
export type WalletSource = "manual" | "automatic";

/**
 * Representa uma carteira Ethereum armazenada localmente.
 */
export interface StoredWallet {
  address: string;
  label?: string;
  source: WalletSource;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

/**
 * Estrutura do arquivo de armazenamento.
 */
export interface WalletStorageFile {
  version: number;
  wallets: StoredWallet[];
}

const STORAGE_VERSION = 1;
const STORAGE_FILENAME = "wallet-storage.json";

/**
 * Caminho padrão para o diretório de armazenamento local (não versionado).
 * Usa .dev/wallets/ para manter dados de desenvolvimento fora do git.
 */
function getStorageDir(): string {
  return join(process.cwd(), ".dev", "wallets");
}

/**
 * Caminho completo para o arquivo de armazenamento.
 */
function getStoragePath(): string {
  return join(getStorageDir(), STORAGE_FILENAME);
}

/**
 * Garante que o diretório de armazenamento existe.
 */
async function ensureStorageDir(): Promise<void> {
  const dir = getStorageDir();
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch (error) {
    // Se o diretório já existir, ignore o erro
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
}

/**
 * Valida um endereço Ethereum armazenado no formato 0x seguido de exatamente
 * 40 caracteres hexadecimais.
 * @param address - O endereço a ser validado
 * @returns true se o endereço for válido, false caso contrário
 */
export function validateStoredWalletAddress(address: string): boolean {
  return STORED_WALLET_ADDRESS_REGEX.test(address);
}

/**
 * Carrega as carteiras do arquivo de armazenamento local.
 * Se o arquivo não existir, retorna um array vazio.
 * Se o arquivo existir mas estiver corrompido, lança um erro com o caminho
 * do arquivo corrompido para que o chamador possa decidir como proceder.
 *
 * @returns Promise com o array de carteiras armazenadas
 * @throws Error se o arquivo existir mas não puder ser lido ou parseado
 */
export async function loadStoredWallets(): Promise<StoredWallet[]> {
  const storagePath = getStoragePath();

  try {
    const content = await fs.readFile(storagePath, "utf-8");

    // Arquivo vazio é tratado como inexistente
    if (content.trim() === "") {
      return [];
    }

    const data: unknown = JSON.parse(content);

    // Valida a estrutura do arquivo
    if (!data || typeof data !== "object") {
      throw new Error(`Arquivo de armazenamento corrompido: ${storagePath}`);
    }

    const file = data as WalletStorageFile;

    // Verifica versão
    if (typeof file.version !== "number" || file.version > STORAGE_VERSION) {
      throw new Error(
        `Versão do arquivo de armazenamento não suportada: ${file.version} (máx: ${STORAGE_VERSION})`,
      );
    }

    // Valida carteiras
    if (!Array.isArray(file.wallets)) {
      throw new Error(`Arquivo de armazenamento corrompido: 'wallets' não é um array`);
    }

    const validWallets: StoredWallet[] = [];
    for (const wallet of file.wallets) {
      const result = validateStoredWallet(wallet);
      if (result.valid && result.wallet) {
        validWallets.push(result.wallet);
      }
      // Carteiras inválidas são ignoradas, mas o arquivo não é apagado
    }

    return validWallets;
  } catch (error) {
    // Se o arquivo não existir, retorna array vazio
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    // Para outros erros (JSON inválido, etc.), lança com contexto
    throw new Error(`Falha ao carregar carteiras: ${(error as Error).message}`);
  }
}

/**
 * Valida uma carteira individual e normaliza timestamps.
 */
function validateStoredWallet(data: unknown): { valid: boolean; wallet?: StoredWallet } {
  if (!data || typeof data !== "object") {
    return { valid: false };
  }

  const wallet = data as Record<string, unknown>;

  // Campos obrigatórios
  if (
    typeof wallet.address !== "string" ||
    !validateStoredWalletAddress(wallet.address) ||
    (wallet.source !== "manual" && wallet.source !== "automatic") ||
    typeof wallet.createdAt !== "string" ||
    typeof wallet.updatedAt !== "string"
  ) {
    return { valid: false };
  }

  // label é opcional
  if (wallet.label !== undefined && typeof wallet.label !== "string") {
    return { valid: false };
  }

  const validatedWallet: StoredWallet = {
    address: wallet.address,
    source: wallet.source as WalletSource,
    createdAt: wallet.createdAt as string,
    updatedAt: wallet.updatedAt as string,
  };
  if (wallet.label !== undefined) {
    validatedWallet.label = wallet.label as string;
  }
  return { valid: true, wallet: validatedWallet };
}

/**
 * Salva carteiras no arquivo de armazenamento de forma atômica.
 * Usa escrita em arquivo temporário + rename para evitar corrupção.
 *
 * @param wallets - Array de carteiras a ser salvo
 * @throws Error se a escrita falhar
 */
async function saveWalletsAtomically(wallets: StoredWallet[]): Promise<void> {
  await ensureStorageDir();

  const storagePath = getStoragePath();
  const tempPath = join(dirname(storagePath), `.${STORAGE_FILENAME}.tmp.${Date.now()}`);

  const file: WalletStorageFile = {
    version: STORAGE_VERSION,
    wallets,
  };

  // Escreve em arquivo temporário
  await fs.writeFile(tempPath, JSON.stringify(file, null, 2), "utf-8");

  // Sincroniza com o sistema de arquivos (melhor esforço - pode falhar em ambientes sandbox)
  try {
    const fd = await fs.open(tempPath, "r");
    try {
      await fd.sync();
    } finally {
      await fd.close();
    }
  } catch {
    // Ignora erros de fsync em ambientes onde não é permitido
  }

  // Rename atômico
  await fs.rename(tempPath, storagePath);
}

/**
 * Adiciona uma carteira ao armazenamento local.
 * Valida o endereço e evita duplicatas (mesmo address, independentemente de case).
 *
 * @param address - Endereço Ethereum a ser adicionado
 * @param options - Opções: label, source
 * @returns Promise com a carteira adicionada ou null se já existir
 * @throws Error se o endereço for inválido
 */
export async function addStoredWallet(
  address: string,
  options: { label?: string; source?: WalletSource } = {},
): Promise<StoredWallet | null> {
  // Valida endereço
  if (!validateStoredWalletAddress(address)) {
    throw new Error(`Endereço Ethereum inválido: ${address}`);
  }

  // Normaliza para lowercase para deduplicação
  const normalizedAddress = address.toLowerCase();

  // Carrega carteiras existentes
  const existingWallets = await loadStoredWallets();

  // Verifica duplicata
  const existingIndex = existingWallets.findIndex(
    (w) => w.address.toLowerCase() === normalizedAddress,
  );

  if (existingIndex !== -1) {
    return null; // Já existe
  }

  const now = new Date().toISOString();
  const newWallet: StoredWallet = {
    address: normalizedAddress,
    source: options.source ?? "manual",
    createdAt: now,
    updatedAt: now,
  };
  if (options.label !== undefined) {
    newWallet.label = options.label;
  }

  // Adiciona e salva
  existingWallets.push(newWallet);
  await saveWalletsAtomically(existingWallets);

  return newWallet;
}

/**
 * Remove uma carteira do armazenamento local.
 *
 * @param address - Endereço Ethereum a ser removido
 * @returns Promise com true se a carteira foi removida, false se não foi encontrada
 */
export async function removeStoredWallet(address: string): Promise<boolean> {
  const normalizedAddress = address.toLowerCase();
  const existingWallets = await loadStoredWallets();

  const initialLength = existingWallets.length;
  const filteredWallets = existingWallets.filter(
    (w) => w.address.toLowerCase() !== normalizedAddress,
  );

  if (filteredWallets.length === initialLength) {
    return false; // Não encontrou
  }

  await saveWalletsAtomically(filteredWallets);
  return true;
}

/**
 * Lista todas as carteiras armazenadas localmente.
 *
 * @returns Promise com o array de carteiras
 */
export async function listStoredWallets(): Promise<StoredWallet[]> {
  return loadStoredWallets();
}

/**
 * Verifica se uma carteira está armazenada.
 *
 * @param address - Endereço Ethereum a ser verificado
 * @returns Promise com true se a carteira existir
 */
export async function hasStoredWallet(address: string): Promise<boolean> {
  const normalizedAddress = address.toLowerCase();
  const wallets = await loadStoredWallets();
  return wallets.some((w) => w.address.toLowerCase() === normalizedAddress);
}

/**
 * Atualiza o label de uma carteira existente.
 *
 * @param address - Endereço Ethereum da carteira
 * @param label - Novo label (ou undefined para remover)
 * @returns Promise com a carteira atualizada ou null se não encontrada
 */
export async function updateWalletLabel(
  address: string,
  label?: string,
): Promise<StoredWallet | null> {
  const normalizedAddress = address.toLowerCase();
  const existingWallets = await loadStoredWallets();

  const index = existingWallets.findIndex(
    (w) => w.address.toLowerCase() === normalizedAddress,
  );

  if (index === -1) {
    return null;
  }

  const updatedWallet: StoredWallet = {
    ...existingWallets[index]!,
    updatedAt: new Date().toISOString(),
  };
  if (label !== undefined) {
    updatedWallet.label = label;
  } else {
    // Explicitamente remove o label se undefined for passado
    delete updatedWallet.label;
  }

  existingWallets[index] = updatedWallet;
  await saveWalletsAtomically(existingWallets);

  return updatedWallet;
}
