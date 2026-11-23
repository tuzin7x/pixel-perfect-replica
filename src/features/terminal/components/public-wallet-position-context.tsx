import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, RefreshCw, ShieldAlert, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readTerminalPublicWalletPositions } from "@/lib/pro-terminal.functions";
import { interpretPublicPositionSnapshot } from "@/features/terminal/lib/terminal-public-positions";
import { terminalDate } from "./terminal-shared";

const shares = (n: number | null) =>
  n == null ? "Não verificado" : n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/** Current holdings are queried only after user interaction. A current
 * both-sided book may be a hedge, but cannot prove when or why it was built.
 */
export function PublicWalletPositionContext({
  wallet, conditionId, soldIndex, boughtIndex, timezone,
}: {
  wallet: string;
  conditionId: string;
  soldIndex: number;
  boughtIndex: number;
  timezone: string;
}) {
  const [open, setOpen] = useState(false);
  const lookup = useServerFn(readTerminalPublicWalletPositions);
  const request = useQuery({
    queryKey: ["pro-terminal", "wallet-open-positions-v2", wallet, conditionId],
    queryFn: () => lookup({ data: { wallet, conditionId } }),
    enabled: open,
    retry: false,
    staleTime: 45_000,
    refetchOnWindowFocus: false,
  });
  const snapshot = request.data;
  const context = snapshot
    ? interpretPublicPositionSnapshot(snapshot, soldIndex, boughtIndex)
    : null;
  const label = context?.kind === "dual_holdings" ? "DOIS RESULTADOS MANTIDOS"
    : context?.kind === "bought_only" ? "MANTÉM RESULTADO COMPRADO"
      : context?.kind === "sold_only" ? "MANTÉM RESULTADO VENDIDO"
        : context?.kind === "neither" ? "SEM POSIÇÃO ABERTA OBSERVADA"
          : context?.kind === "redeemable" ? "MERCADO RESGATÁVEL / RESOLVIDO"
            : "NÃO CONCLUSIVO";

  return (
    <section className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.05] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h5 className="flex items-center gap-2 font-semibold">
            <Wallet className="size-4 text-sky-300" aria-hidden="true" />
            Posições públicas atuais da carteira
          </h5>
          <p className="mt-1 text-xs text-muted-foreground">
            Consulta pública por carteira + mercado, feita sob demanda na Polymarket Data API v2.
          </p>
        </div>
        <Button
          size="sm" variant="outline" disabled={request.isFetching}
          onClick={() => {
            if (!open) setOpen(true);
            else void request.refetch();
          }}
        >
          <RefreshCw className={`mr-2 size-3.5 ${request.isFetching ? "animate-spin" : ""}`} />
          {!open ? "Ver posições atuais" : "Consultar novamente"}
        </Button>
      </div>
      {open && request.isPending && (
        <p role="status" className="text-xs text-muted-foreground">Consultando posições públicas…</p>
      )}
      {open && request.isError && (
        <p role="alert" className="flex items-start gap-2 text-xs text-amber-300">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
          Fonte indisponível. Não é possível concluir se a carteira mantém algum dos lados.
        </p>
      )}
      {snapshot && context && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-xs font-bold text-sky-200">
              {label}
            </span>
            <span className="text-xs text-muted-foreground">
              Consultado: {terminalDate(snapshot.checkedAt, timezone)}
            </span>
          </div>
          <p className="text-sm">{context.detail}</p>
          {context.kind !== "inconclusive" && context.kind !== "redeemable" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Resultado anteriormente vendido</p>
                <p className="mt-1 text-sm font-semibold">{context.soldOutcome || `Resultado ${soldIndex}`}</p>
                <p className="mt-1 text-lg font-bold tabular-nums">{shares(context.soldShares)} cotas</p>
              </div>
              <div className="rounded-lg border border-border/60 bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">Resultado posteriormente comprado</p>
                <p className="mt-1 text-sm font-semibold">{context.boughtOutcome || `Resultado ${boughtIndex}`}</p>
                <p className="mt-1 text-lg font-bold tabular-nums">{shares(context.boughtShares)} cotas</p>
              </div>
            </div>
          )}
          {snapshot.status === "partial" && (
            <p className="text-xs text-amber-300">Consulta parcial ({snapshot.reason || "páginas ou dados incompletos"}). Não interprete resultado ausente como zero.</p>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            Posições atuais não provam se houve hedge, inversão completa ou liquidação no
            instante do alerta. Transfers, histórico anterior, recompensas e mudanças posteriores
            não são reconstruídos por esta consulta. A leitura representa somente as posições verificadas.
          </p>
          <a
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:underline"
            href={`https://polygonscan.com/address/${wallet}`}
            target="_blank" rel="noopener noreferrer"
          >
            Ver carteira na Polygon <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      )}
    </section>
  );
}
