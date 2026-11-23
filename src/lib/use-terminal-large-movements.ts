import { useMemo } from "react";
import { individualTransactionAnalysis } from "@/features/terminal/lib/terminal-transaction-evidence";
import {
  analyzeLargeMovements,
  type LargeMovementAnalysis,
  type LargeMovementContext,
  type LargeMovement,
  type LargeWalletTrade,
} from "@/features/terminal/lib/terminal-large-movements";

export const largeMovementLabels: Record<LargeMovement["kind"], string> = {
  "large-buy": "Grande compra",
  "large-sell": "Grande venda",
  "accumulated-entry": "Entrada acumulada",
  "side-switch": "Venda seguida de compra do outro lado",
  burst: "Operações concentradas",
  correlated: "Movimentos semelhantes no mercado",
  "price-move": "Compra antes de variação de preço",
  "context-sell": "Venda após mudança esportiva observada",
  "trailing-buy": "Compra com equipe em desvantagem",
  "exposure-change": "Mudança de exposição observada",
};

const empty: LargeMovementAnalysis = {
  wallets: new Map(),
  qualifyingPairs: new Set(),
  movements: [],
};

export function useTerminalLargeMovements(
  trades: readonly LargeWalletTrade[] | undefined,
  asOf: number,
  minimumUsd: number,
  context?: readonly LargeMovementContext[],
) {
  return useMemo(() => {
    try {
      return { ...individualTransactionAnalysis(analyzeLargeMovements(trades ?? [], minimumUsd, asOf, context), minimumUsd), error: null };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return { ...empty, error: error.message };
    }
  }, [trades, asOf, minimumUsd, context]);
}
