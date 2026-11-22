import { Card } from "@/components/ui/card";
import { movementHumanTitle, movementHumanExplanation, recordedMarketKind } from "@/lib/terminal-friendly-copy";
import { friendlyAction } from "./terminal-friendly";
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
  markets,
}: {
  movements: readonly LargeMovement[];
  timezone: string;
  wallets?: readonly MovementWallet[];
  matches?: ReadonlyMap<string, { id: string; name: string }>;
  markets?: ReadonlyMap<string, { name: string }>;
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
        const market = markets?.get(movement.conditionId);
        return (
          <li key={movement.id}>
            <Card id={terminalMovementHash(movement.id)} className="space-y-3 scroll-mt-24 rounded-2xl border-border/70 bg-card p-4 text-sm shadow-sm transition-colors hover:border-foreground/20 target:border-sky-400 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-sky-300">Movimento observado</p>
                  <h4 className="mt-1 text-lg font-bold leading-snug">{movementHumanTitle(movement.kind)}</h4>
                  <Link to="/pro-terminal/anomaly" hash={terminalMovementHash(movement.id)}
                    className="text-xs font-medium text-sky-300 hover:underline">
                    {largeMovementLabels[movement.kind]}
                  </Link>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{movementHumanExplanation(movement.kind)}</p>
                </div>
                <div className="rounded-lg bg-muted/30 px-3 py-2 text-right">
                  <p className="text-xs text-muted-foreground">Valor registrado</p>
                  <p className="text-xl font-black tabular-nums">{terminalMoney(movement.valueUsd)}</p>
                </div>
              </div>
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {terminalDate(movement.at, timezone)} · {movement.tradeIds.length}{" "}
                {movement.tradeIds.length === 1 ? "operação" : "operações"} ·{" "}
                {coverageLabels[movement.coverage]}
              </p>
              {market && (
                <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                  <p className="text-xs text-muted-foreground">
                    {recordedMarketKind(market.name)}
                  </p>
                  <p className="mt-1 font-semibold">{market.name}</p>
                </div>
              )}
              <p className="text-sm" title={movement.conditionId}>
                {match ? (
                  <MatchLink id={match.id}>{match.name}</MatchLink>
                ) : (
                  <Link to="/pro-terminal/market-flow" hash={`market-${movement.conditionId}`} className="font-semibold text-sky-300 hover:underline">Abrir mercado {terminalShortId(movement.conditionId)} <ArrowUpRight className="inline size-3" aria-hidden="true" /></Link>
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
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer font-semibold">Ver detalhe técnico da detecção</summary>
                  <p className="mt-1">{movement.detail}</p>
                </details>
              )}
              <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
                <Link to="/pro-terminal/market-flow" hash={`market-${movement.conditionId}`} className={friendlyAction}>Ver mercado <ArrowUpRight className="size-3.5"/></Link>
                {movement.walletIds.length === 1 && walletById.get(movement.walletIds[0]!) && (
                  <Link to="/pro-terminal/wallets/$address"
                    params={{address: walletById.get(movement.walletIds[0]!)!.address}}
                    className={friendlyAction}>Ver carteira</Link>
                )}
              </div>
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
