import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getWalletEdge } from "@/lib/operations.functions";
import type { WalletReconciliation } from "@/features/terminal/lib/wallet-reconciliation";
import { friendlyCard, friendlySubcard } from "./terminal-friendly";
import { terminalDate, terminalMatchName } from "./terminal-shared";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");

/** Seção 7 "Perfis entendíveis": the five plain questions first, technical tabs below. */
export function WalletSummary({ address, trades, reconciled, timezone }: {
  address: string; trades: any[]; reconciled: WalletReconciliation | undefined; timezone: string;
}) {
  const read = useServerFn(getWalletEdge);
  const edge = useQuery({ queryKey: ["wallet-edge", address.toLowerCase()], queryFn: () => read({ data: { address } }), staleTime: 5 * 60_000, meta: { persist: false } });
  let buyN = 0, sellN = 0, buyUsd = 0, sellUsd = 0;
  const byMarket = new Map<string, number>();
  const days = new Set<string>();
  let first = "", last = "";
  for (const t of trades) {
    const v = Number(t.size) * Number(t.price);
    if (!Number.isFinite(v)) continue;
    if (t.side === "SELL") { sellN++; sellUsd += v; } else { buyN++; buyUsd += v; }
    const name = t.match ? terminalMatchName(t.match) : "Mercado sem partida vinculada";
    byMarket.set(name, (byMarket.get(name) ?? 0) + v);
    if (t.timestamp) {
      days.add(String(t.timestamp).slice(0, 10));
      if (!first || t.timestamp < first) first = t.timestamp;
      if (!last || t.timestamp > last) last = t.timestamp;
    }
  }
  const top = [...byMarket].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const e = edge.data?.edge;
  const verifiable = reconciled?.inventoryReconciled && reconciled.realizedPnlNetUsd != null;
  const Q = ({ q, children }: { q: string; children: React.ReactNode }) => (
    <div className={friendlySubcard}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{q}</p>
      <div className="mt-1 text-sm">{children}</div>
    </div>
  );
  return (
    <section className={friendlyCard} aria-label="Resumo da carteira">
      <h2 className="text-lg font-bold">Resumo</h2>
      <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        <Q q="O que esta carteira fez?">
          <b>{buyN}</b> compra(s) ({usd(buyUsd)}) e <b>{sellN}</b> venda(s) ({usd(sellUsd)}) registradas pelo 7x.
        </Q>
        <Q q="Em quais mercados?">
          {top.length ? <ul className="space-y-0.5">{top.map(([n, v]) => <li key={n} className="truncate">{n}: {usd(v)}</li>)}</ul> : "Nenhum mercado registrado."}
        </Q>
        <Q q="Qual foi o resultado verificável?">
          {verifiable ? <>Resultado realizado líquido de <b>{usd(reconciled!.realizedPnlNetUsd!)}</b>.</> : "Não verificável: o histórico capturado não fecha o inventário da carteira."}
        </Q>
        <Q q="Com que frequência?">
          Ativa em <b>{days.size}</b> dia(s){days.size ? `, ${(trades.length / days.size).toFixed(1)} operação(ões) por dia ativo` : ""}.
          {first && <span className="block text-xs text-muted-foreground">Primeira: {terminalDate(first, timezone)} · última: {terminalDate(last, timezone)}</span>}
        </Q>
        <Q q="Quão completo é o histórico?">
          {reconciled?.status === "reconciled" ? "Completo para o recorte (inventário conciliado)." : reconciled?.status === "partial" ? "Parcial: algumas posições não fecham com as operações capturadas." : "Só observações: dá para ver o que foi capturado, não o saldo real."}
          <span className="block text-xs text-muted-foreground">{trades.length} operação(ões) carregadas nesta tela.</span>
        </Q>
        <Q q="Acerta mais do que o preço dizia?">
          {edge.isLoading ? "Calculando…" : edge.isError ? "Indisponível agora." : e ? (
            <>
              <span className={e.verdict === "acima_do_preco" ? "font-semibold text-amber-300" : ""}>{e.text}</span>
              {e.ci95 && e.n >= 2 && <span className="block text-xs text-muted-foreground">Diferença {Math.round(e.excess! * 100)} pp, intervalo de 95% de {Math.round(e.ci95[0] * 100)} a {Math.round(e.ci95[1] * 100)} pp · {e.pending} posição(ões) aguardando resultado{e.roiToResolution != null ? ` · retorno se segurasse até o fim ${Math.round(e.roiToResolution * 100)}%` : ""}.</span>}
              {edge.data?.gaps.map((g) => <span key={g} className="block text-xs text-muted-foreground">{g}</span>)}
            </>
          ) : "Carteira fora da base do 7x."}
        </Q>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Vitória esportiva não é lucro financeiro, e acerto acima do preço não identifica pessoas nem prova informação privilegiada.</p>
    </section>
  );
}
