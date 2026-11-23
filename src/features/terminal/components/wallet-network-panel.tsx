import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { terminalShortId, terminalWalletName } from "@/lib/pro-terminal-view";
import { terminalWalletNetwork, type NetworkTrade } from "@/features/terminal/lib/terminal-wallet-network";
import { terminalDate, WalletLink } from "./terminal-shared";

export function WalletNetworkPanel({
  trades,
  asOf,
  timezone,
}: {
  trades: readonly NetworkTrade[];
  asOf: number;
  timezone: string;
}) {
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const network = useMemo(
    () => (open ? terminalWalletNetwork(trades, asOf) : null),
    [open, trades, asOf],
  );
  const nodes = network?.nodes ?? [];
  const positions = new Map(
    nodes.map((wallet, i) => {
      const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
      return [
        wallet.address,
        { x: 105 + 79 * Math.cos(angle), y: 105 + 79 * Math.sin(angle), index: i + 1 },
      ];
    }),
  );
  const selected = nodes.find((wallet) => wallet.address === focused) ?? nodes[0];
  const connected =
    network?.edges.filter(
      (edge) => edge.from === selected?.address || edge.to === selected?.address,
    ) ?? [];
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Rede de carteiras</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Recolher rede" : "Ver rede de carteiras"}
        </Button>
      </div>
      {network && (
        <>
          <p className="text-xs text-muted-foreground">
            Até 12 carteiras com mais operações Polymarket armazenadas no recorte da partida, entre{" "}
            {network.walletsObserved} identificadas. Cada linha representa negociação em uma mesma
            condição. Proximidade indica o mesmo lado e resultado em até 60 s.
          </p>
          {!network.edges.length ? (
            <p className="text-sm text-muted-foreground">
              Nenhum mercado compartilhado entre as carteiras exibidas no recorte.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
              <div className="space-y-2">
                <svg viewBox="0 0 210 210" className="mx-auto max-h-52 w-full" aria-hidden="true">
                  {network.edges.map((edge) => {
                    const from = positions.get(edge.from)!;
                    const to = positions.get(edge.to)!;
                    const active = edge.from === selected?.address || edge.to === selected?.address;
                    return (
                      <line
                        key={`${edge.from}:${edge.to}`}
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        className={active ? "stroke-primary" : "stroke-border"}
                        strokeWidth={active ? 1.5 : 1}
                      />
                    );
                  })}
                  {nodes.map((node) => {
                    const { x, y, index } = positions.get(node.address)!;
                    return (
                      <g key={node.address}>
                        <circle
                          cx={x}
                          cy={y}
                          r={12}
                          className={
                            node.address === selected?.address
                              ? "fill-primary"
                              : "fill-muted stroke-border"
                          }
                        />
                        <text
                          x={x}
                          y={y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className={
                            node.address === selected?.address
                              ? "fill-primary-foreground"
                              : "fill-foreground"
                          }
                          fontSize={10}
                        >
                          {index}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                <div
                  className="flex flex-wrap gap-1"
                  role="group"
                  aria-label="Selecionar carteira na rede"
                >
                  {nodes.map((node, index) => (
                    <Button
                      key={node.address}
                      size="sm"
                      type="button"
                      variant="outline"
                      aria-pressed={node.address === selected?.address}
                      onClick={() => setFocused(node.address)}
                    >
                      {index + 1} · {terminalWalletName(node)}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-3 text-sm">
                {selected && (
                  <h4 className="font-medium">
                    Conexões de{" "}
                    <WalletLink address={selected.address}>
                      {terminalWalletName(selected)}
                    </WalletLink>
                  </h4>
                )}
                {!connected.length && (
                  <p className="text-muted-foreground">
                    Nenhum mercado em comum para esta carteira no recorte.
                  </p>
                )}
                {connected.map((edge) => {
                  const other = nodes.find(
                    (node) =>
                      node.address === (edge.from === selected?.address ? edge.to : edge.from),
                  )!;
                  return (
                    <article key={other.address} className="space-y-1 rounded-md border p-2">
                      <WalletLink address={other.address}>{terminalWalletName(other)}</WalletLink>
                      {edge.markets.map((market) => (
                        <p
                          key={market.condition}
                          className="text-xs text-muted-foreground"
                          title={market.condition}
                        >
                          Condição {terminalShortId(market.condition)} · operações{" "}
                          <span title={market.first.id}>{terminalShortId(market.first.id)}</span> e{" "}
                          <span title={market.second.id}>{terminalShortId(market.second.id)}</span>{" "}
                          · {terminalDate(new Date(market.first.at).toISOString(), timezone)} e{" "}
                          {terminalDate(new Date(market.second.at).toISOString(), timezone)}
                          {market.proximityMs != null
                            ? ` · mesmo lado e resultado em ${(market.proximityMs / 1000).toLocaleString("pt-BR")} s`
                            : ""}
                        </p>
                      ))}
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
