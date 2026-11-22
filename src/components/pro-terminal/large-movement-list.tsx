import { Card } from "@/components/ui/card";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { terminalMovementHash } from "@/lib/terminal-deep-links";
import { terminalMoney, terminalShortId, terminalWalletName } from "@/lib/pro-terminal-view";
import type { LargeMovement } from "@/lib/terminal-large-movements";
import { largeMovementLabels } from "@/lib/use-terminal-large-movements";
import { MatchLink, WalletLink, terminalDate } from "./terminal-shared";

const coverageLabels = {
  trades: "Operações observadas",
  price: "Operações e cotações verificadas",
  sport: "Operações e placar observado",
};

type MovementWallet = { id: string; address: string; alias?: string | null };

export function LargeMovementList({
  movements,
  timezone,
  wallets = [],
  matches,
}: {
  movements: readonly LargeMovement[];
  timezone: string;
  wallets?: readonly MovementWallet[];
  matches?: ReadonlyMap<string, { id: string; name: string }>;
}) {
  const walletById = new Map(wallets.map((wallet) => [wallet.id, wallet]));
  if (!movements.length)
    return (
      <p className="text-sm text-muted-foreground">Nenhuma movimentação relevante no recorte.</p>
    );
  return (
    <ul className="space-y-2">
      {movements.map((movement) => {
        const match = matches?.get(movement.conditionId);
        return (
          <li key={movement.id}>
            <Card id={terminalMovementHash(movement.id)} className="space-y-1 scroll-mt-24 border-border/80 p-3 text-sm transition-colors target:border-violet-400 target:bg-violet-500/10">
              <p className="flex flex-wrap justify-between gap-2 font-semibold">
                <Link to="/pro-terminal/anomaly" hash={terminalMovementHash(movement.id)} className="hover:text-violet-300 hover:underline">{largeMovementLabels[movement.kind]} <ArrowUpRight className="inline size-3" aria-hidden="true" /></Link>
                <span className="tabular-nums">{terminalMoney(movement.valueUsd)}</span>
              </p>
              <p className="text-muted-foreground">
                {terminalDate(movement.at, timezone)} · {movement.tradeIds.length}{" "}
                {movement.tradeIds.length === 1 ? "operação" : "operações"} ·{" "}
                {coverageLabels[movement.coverage]}
              </p>
              <p className="text-xs" title={movement.conditionId}>
                {match ? (
                  <MatchLink id={match.id}>{match.name}</MatchLink>
                ) : (
                  <Link to="/pro-terminal/market-flow" className="hover:text-violet-300 hover:underline">Mercado {terminalShortId(movement.conditionId)} <ArrowUpRight className="inline size-3" aria-hidden="true" /></Link>
                )}
              </p>
              <div className="flex flex-wrap gap-x-3 text-xs">
                {movement.walletIds.slice(0, 8).map((id) => {
                  const wallet = walletById.get(id);
                  return wallet ? (
                    <WalletLink key={id} address={wallet.address}>
                      {terminalWalletName(wallet)}
                    </WalletLink>
                  ) : (
                    <span key={id}>Carteira {terminalShortId(id)}</span>
                  );
                })}
                {movement.walletIds.length > 8 && (
                  <span>+{movement.walletIds.length - 8} carteiras</span>
                )}
              </div>
              {movement.detail && (
                <p className="text-xs text-muted-foreground">{movement.detail}</p>
              )}
              {movement.intensity && (
                <p className="text-xs text-muted-foreground">
                  Percentil de tamanho {Math.round(movement.intensity.percentile)} ·{" "}
                  {movement.intensity.sampleSize} operações anteriores do mesmo resultado e direção
                </p>
              )}
              {movement.walletIntensity && (
                <p className="text-xs text-muted-foreground">
                  Percentil na carteira {Math.round(movement.walletIntensity.percentile)} ·{" "}
                  {movement.walletIntensity.sampleSize} operações anteriores da mesma direção
                </p>
              )}
              {movement.historicalDeviation && (
                <p className="text-xs font-medium">
                  Desvio histórico com{" "}
                  {movement.historicalDeviation.context === "price"
                    ? "cotação verificada"
                    : "placar observado"}{" "}
                  · Evidência disponível em{" "}
                  {terminalDate(movement.historicalDeviation.availableAt, timezone)} · Percentil{" "}
                  {Math.round(movement.historicalDeviation.peers.percentile)} entre{" "}
                  {movement.historicalDeviation.peers.sampleSize} operações de outras carteiras
                </p>
              )}
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Ver IDs das operações</summary>
                <ul className="max-h-28 overflow-y-auto pl-3 font-mono">
                  {movement.tradeIds.slice(0, 25).map((id) => (
                    <li key={id} className="break-all">
                      {movement.walletIds.length === 1 &&
                      walletById.has(movement.walletIds[0]!) ? (
                        <Link
                          to="/pro-terminal/wallets/$address"
                          params={{ address: walletById.get(movement.walletIds[0]!)!.address }}
                          hash={`trade-${id}`}
                          className="text-violet-300 hover:underline"
                        >
                          {id} <ArrowUpRight className="inline size-3" aria-hidden="true" />
                        </Link>
                      ) : id}
                    </li>
                  ))}
                  {movement.tradeIds.length > 25 && (
                    <li>+{movement.tradeIds.length - 25} operações na evidência</li>
                  )}
                </ul>
              </details>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
