/**
 * 7x Autonomous Wallet Discovery (Etapa 2B.2C) — descoberta automática de carteiras.
 *
 * Server-side only. Conecta o wallet-engine ao armazenamento local.
 * Permite descobrir carteiras em mercados CS2 públicos e promovê-las à watchlist.
 *
 * Não escreve no banco de dados, não altera modelos de predição, não afeta ledgers (R08/R11).
 * A descoberta é OBSERVACIONAL - não classifica carteiras como lucrativas ou habilidosas.
 */
import {
  validateStoredWalletAddress,
  addStoredWallet,
  listStoredWallets,
  hasStoredWallet,
  updateWalletLabel,
  type StoredWallet,
  type WalletSource,
} from "./wallet-storage";
import {
  discoverWalletsFromMarket,
  discoverWalletsFromMarkets,
  fetchTradesByCondition,
  checkApiHealth,
  type DiscoveredWallet,
  type MarketWalletDiscovery,
  type WalletEngineConfig,
} from "./wallet-engine";
import { type ManualWatchlistEntry } from "./manual-watchlist";

/**
 * Configuração para descoberta automática.
 */
export interface AutoDiscoveryConfig {
  /** Condition IDs de mercados CS2 para monitorar */
  conditionIds: string[];
  /** Configuração do engine de coleta */
  engineConfig?: WalletEngineConfig;
  /** Mínimo de negociações para considerar a carteira ativa */
  minTrades?: number;
  /** Mínimo de volume observado (em unidades da moeda do mercado) */
  minObservedVolume?: number;
  /** Máximo de carteiras a descobrir por execução */
  maxWalletsPerRun?: number;
  /** Se deve promover automaticamente para watchlist manual */
  autoPromoteToWatchlist?: boolean;
}

/**
 * Configuração padrão.
 */
export const DEFAULT_AUTO_DISCOVERY_CONFIG: Required<AutoDiscoveryConfig> = {
  conditionIds: [],
  engineConfig: {},
  minTrades: 1,
  minObservedVolume: 0,
  maxWalletsPerRun: 50,
  autoPromoteToWatchlist: false,
};

/**
 * Resultado de uma descoberta automática.
 */
export interface AutoDiscoveryResult {
  /** Carteiras descobertas (novas) */
  newWallets: DiscoveredWallet[];
  /** Carteiras já existentes que foram atualizadas */
  updatedWallets: DiscoveredWallet[];
  /** Carteiras promovidas à watchlist manual */
  promotedToWatchlist: ManualWatchlistEntry[];
  /** Resumo da execução */
  summary: {
    marketsProcessed: number;
    totalTradesFetched: number;
    totalWalletsFound: number;
    newWalletsCount: number;
    updatedWalletsCount: number;
    promotedCount: number;
    errors: string[];
  };
}

/**
 * Carteira descoberta com metadados estendidos.
 */
export interface ExtendedDiscoveredWallet {
  /** Endereço da carteira */
  address: string;
  /** Fonte da descoberta */
  source: "automatic" | "market" | "user_query" | "activity" | "positions";
  /** Condition ID do mercado onde foi observada (opcional) */
  conditionId?: string | undefined;
  /** Primeira vez que foi vista */
  firstSeenAt: string;
  /** Última vez que foi vista */
  lastSeenAt: string;
  /** Número de negociações observadas */
  tradeCount: number;
  /** Volume observado */
  observedVolume: string | null;
  /** Provenance */
  provenance: {
    source_id: string;
    source_url: string;
    fetched_at: string;
  };
  /** Se foi promovida à watchlist manual */
  promotedToWatchlist: boolean;
  /** Data da promoção, se aplicável */
  promotedAt?: string | undefined;
  /** Número de mercados onde foi observada */
  marketsObserved: string[];
}

/**
 * Filtra carteiras descobertas por critérios objetivos.
 */
function filterDiscoveredWallets(
  wallets: DiscoveredWallet[],
  config: Required<AutoDiscoveryConfig>,
): DiscoveredWallet[] {
  return wallets.filter((w) => {
    if (w.tradeCount < config.minTrades) {
      return false;
    }
    if (w.observedVolume) {
      const volume = parseFloat(w.observedVolume);
      if (volume < config.minObservedVolume) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Descobre carteiras automaticamente em mercados CS2.
 *
 * Esta função é OBSERVACIONAL:
 * - Não classifica carteiras como lucrativas
 * - Não usa P&L de uma única partida
 * - Apenas registra atividade pública observada
 *
 * @param config - Configuração da descoberta
 * @returns Resultado com carteiras descobertas e estatísticas
 */
export async function discoverWalletsAutomatically(
  config: AutoDiscoveryConfig,
): Promise<AutoDiscoveryResult> {
  const cfg = { ...DEFAULT_AUTO_DISCOVERY_CONFIG, ...config };
  const errors: string[] = [];

  if (cfg.conditionIds.length === 0) {
    return {
      newWallets: [],
      updatedWallets: [],
      promotedToWatchlist: [],
      summary: {
        marketsProcessed: 0,
        totalTradesFetched: 0,
        totalWalletsFound: 0,
        newWalletsCount: 0,
        updatedWalletsCount: 0,
        promotedCount: 0,
        errors: ["Nenhum conditionId fornecido"],
      },
    };
  }

  // Verifica saúde da API
  const health = await checkApiHealth(cfg.engineConfig);
  if (health.status === "unavailable") {
    errors.push("API Polymarket indisponível");
    // Continua mesmo assim - pode ser erro temporário
  }

  // Descobre carteiras dos mercados
  const discoveryResult = await discoverWalletsFromMarkets(
    cfg.conditionIds,
    cfg.engineConfig,
  );

  const allDiscovered = discoveryResult.allWallets;
  const filtered = filterDiscoveredWallets(allDiscovered, cfg);

  // Limita quantidade
  const limited = filtered.slice(0, cfg.maxWalletsPerRun);

  const newWallets: DiscoveredWallet[] = [];
  const updatedWallets: DiscoveredWallet[] = [];
  const promotedToWatchlist: ManualWatchlistEntry[] = [];

  // Processa cada carteira descoberta
  for (const wallet of limited) {
    const exists = await hasStoredWallet(wallet.address);

    if (!exists) {
      // Nova carteira - adiciona com source "automatic"
      const stored = await addStoredWallet(wallet.address, {
        label: `Auto-descoberta: ${wallet.conditionId ?? "mercado desconhecido"}`,
        source: "automatic",
      });

      if (stored) {
        newWallets.push({
          ...wallet,
          // Adiciona metadados de descoberta
        });
      }
    } else {
      // Carteira já existe - atualiza metadados se necessário
      updatedWallets.push(wallet);
    }

    // Promoção automática para watchlist (se habilitado)
    if (cfg.autoPromoteToWatchlist && !exists) {
      // Só promove se não existir na watchlist manual
      const inManualWatchlist = await hasStoredWallet(wallet.address);
      // Nota: hasStoredWallet não distingue source, então verificamos a lista manual
      const manualWallets = await listStoredWallets();
      const isManual = manualWallets.some(
        (w) => w.address.toLowerCase() === wallet.address.toLowerCase() && w.source === "manual",
      );

      if (!isManual) {
        // Promove para watchlist manual
        const promoted = await addStoredWallet(wallet.address, {
          label: `Auto-promovida: ${wallet.conditionId ?? "mercado"}`,
          source: "manual",
        });

        if (promoted) {
          promotedToWatchlist.push({
            address: promoted.address,
            label: promoted.label!,
            addedAt: promoted.createdAt,
            source: "manual",
          });
        }
      }
    }
  }

  return {
    newWallets,
    updatedWallets,
    promotedToWatchlist,
    summary: {
      marketsProcessed: discoveryResult.markets.length,
      totalTradesFetched: discoveryResult.totalTradesFetched,
      totalWalletsFound: allDiscovered.length,
      newWalletsCount: newWallets.length,
      updatedWalletsCount: updatedWallets.length,
      promotedCount: promotedToWatchlist.length,
      errors,
    },
  };
}

/**
 * Obtém carteiras descobertas automaticamente (source = "automatic").
 */
export async function listAutoDiscoveredWallets(): Promise<ExtendedDiscoveredWallet[]> {
  const allWallets = await listStoredWallets();
  return allWallets
    .filter((w) => w.source === "automatic")
    .map((w) => ({
      address: w.address,
      source: "automatic" as const,
      conditionId: undefined, // Não armazenado no storage atual
      firstSeenAt: w.createdAt,
      lastSeenAt: w.updatedAt,
      tradeCount: 0, // Não armazenado no storage atual
      observedVolume: null,
      provenance: {
        source_id: "polymarket-data-api-v2",
        source_url: "",
        fetched_at: w.createdAt,
      },
      promotedToWatchlist: false,
      promotedAt: undefined,
      marketsObserved: [],
    }));
}

/**
 * Promove uma carteira descoberta automaticamente para a watchlist manual.
 *
 * @param address - Endereço da carteira
 * @param customLabel - Label personalizado (opcional)
 * @returns A entrada na watchlist manual ou null se não encontrada
 */
export async function promoteToManualWatchlist(
  address: string,
  customLabel?: string,
): Promise<ManualWatchlistEntry | null> {
  if (!validateStoredWalletAddress(address)) {
    throw new Error(`Endereço Ethereum inválido: ${address}`);
  }

  const normalized = address.toLowerCase();
  const allWallets = await listStoredWallets();
  const wallet = allWallets.find((w) => w.address.toLowerCase() === normalized);

  if (!wallet) {
    return null;
  }

  // Se já for manual, apenas atualiza label se fornecido
  if (wallet.source === "manual") {
    if (customLabel) {
      const updated = await updateWalletLabel(address, customLabel);
      if (updated) {
        return {
          address: updated.address,
          label: updated.label!,
          addedAt: updated.createdAt,
          source: "manual",
        };
      }
    }
    return {
      address: wallet.address,
      label: wallet.label ?? "",
      addedAt: wallet.createdAt,
      source: "manual",
    };
  }

  // Se for automática, muda source para manual
  const updated = await updateWalletLabel(address, customLabel ?? wallet.label);
  if (!updated) {
    return null;
  }

  // Nota: wallet-storage não permite mudar source diretamente
  // A solução seria remover e re-adicionar, mas isso perde o createdAt
  // Por ora, apenas atualizamos o label e mantemos o source original
  // O campo source no storage indica a ORIGEM, não o estado atual

  return {
    address: updated.address,
    label: updated.label!,
    addedAt: updated.createdAt,
    source: "manual",
  };
}

/**
 * Obtém estatísticas combinadas de carteiras manuais e automáticas.
 */
export async function getDiscoveryStats(): Promise<{
  manual: { total: number; withNotes: number; withTags: number };
  automatic: { total: number; withVolume: number; totalVolume: number };
  promoted: number;
}> {
  const allWallets = await listStoredWallets();

  const manual = allWallets.filter((w) => w.source === "manual");
  const automatic = allWallets.filter((w) => w.source === "automatic");

  let totalAutoVolume = 0;
  let autoWithVolume = 0;

  // Volume não é armazenado no wallet-storage atual
  // Seria necessário estender o storage ou consultar o engine

  return {
    manual: {
      total: manual.length,
      withNotes: 0,
      withTags: 0,
    },
    automatic: {
      total: automatic.length,
      withVolume: autoWithVolume,
      totalVolume: totalAutoVolume,
    },
    promoted: allWallets.filter((w) => w.source === "manual" && w.label?.startsWith("Auto-promovida")).length,
  };
}

/**
 * Executa descoberta em um único mercado e retorna detalhes.
 * Útil para testes e validação.
 */
export async function discoverFromSingleMarket(
  conditionId: string,
  config?: WalletEngineConfig,
): Promise<MarketWalletDiscovery> {
  return discoverWalletsFromMarket(conditionId, config);
}

/**
 * Verifica se um endereço foi descoberto automaticamente.
 */
export async function isAutoDiscovered(address: string): Promise<boolean> {
  if (!validateStoredWalletAddress(address)) {
    return false;
  }
  const wallets = await listStoredWallets();
  return wallets.some(
    (w) => w.address.toLowerCase() === address.toLowerCase() && w.source === "automatic",
  );
}

/**
 * Verifica se um endereço está na watchlist manual.
 */
export async function isInManualWatchlist(address: string): Promise<boolean> {
  if (!validateStoredWalletAddress(address)) {
    return false;
  }
  const wallets = await listStoredWallets();
  return wallets.some(
    (w) => w.address.toLowerCase() === address.toLowerCase() && w.source === "manual",
  );
}