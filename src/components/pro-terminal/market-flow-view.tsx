import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { readMatches, readRecentWalletTrades } from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalMoney,
  terminalTradeTotal,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  TerminalToolbar,
  TerminalSelect,
  TerminalState,
  MatchLink,
  terminalMatchName,
  terminalDate,
} from "./terminal-shared";

export function MarketFlowView() {
  const [search, setSearch] = useState(""),
    [format, setFormat] = useState("all");
  const { polling, timezone } = useTerminalPreferences();
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const query = useQuery({
    queryKey: terminalKeys.matches("upcoming"),
    queryFn: ({ signal }) => readMatches(supabase, "upcoming", signal),
    ...options,
  });
  const trades = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    ...options,
  });
  const matches = (query.data ?? []).filter(
    (m) =>
      m.marketLinks?.length &&
      terminalMatchesSearch(search, terminalMatchName(m), m.tournaments?.name) &&
      (format === "all" || m.format?.toUpperCase() === format),
  );
  // One shared 24h read, indexed once; no request or complete scan per market card.
  const byCondition = new Map<string, any[]>();
  for (const trade of trades.data ?? []) {
    const rows = byCondition.get(trade.condition_id) ?? [];
    rows.push(trade);
    byCondition.set(trade.condition_id, rows);
  }
  const conditions = new Set<string>(
    matches.flatMap((m) => m.marketLinks.map((l: any) => l.condition_id)),
  );
  const selectedTrades = [...conditions].flatMap((cid) => byCondition.get(cid) ?? []);
  return (
    <div className="space-y-6">
      <TerminalToolbar
        placeholder="Buscar mercado..."
        search={search}
        onSearch={setSearch}
        refreshing={query.isFetching || trades.isFetching}
        onRefresh={() => {
          void query.refetch();
          void trades.refetch();
        }}
      >
        <TerminalSelect label="Formato" value={format} onChange={setFormat}>
          <option value="all">Todos</option>
          {["BO1", "BO3", "BO5"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </TerminalSelect>
      </TerminalToolbar>
      <TerminalState
        loading={query.isPending || trades.isPending}
        error={query.isError || trades.isError}
        empty={!matches.length}
        noun="mercados e negociações"
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p>Volume registrado (24h)</p>
          <p className="text-2xl font-bold">
            {terminalMoney(query.data && trades.data ? terminalTradeTotal(selectedTrades) : null)}
          </p>
        </Card>
        <Card className="p-4">
          <p>Partidas com mercado vinculado</p>
          <p className="text-2xl font-bold">{query.data ? matches.length : "—"}</p>
        </Card>
        <Card className="p-4">
          <p>Negociações nos mercados filtrados</p>
          <p className="text-2xl font-bold">
            {query.data && trades.data ? selectedTrades.length : "—"}
          </p>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        Próximas partidas · até 100 consultadas. Valores apenas das carteiras registradas, sem
        estimativa do volume total da Polymarket.
      </p>
      <div className="grid gap-4">
        {matches.map((m) => {
          const ids = new Set<string>(m.marketLinks.map((l: any) => l.condition_id));
          const rows = [...ids].flatMap((cid) => byCondition.get(cid) ?? []);
          const buy = trades.data ? terminalTradeTotal(rows.filter((t) => t.side === "BUY")) : null;
          const sell = trades.data
            ? terminalTradeTotal(rows.filter((t) => t.side === "SELL"))
            : null;
          return (
            <Card key={m.id} className="space-y-2 p-4">
              <MatchLink id={m.id}>{terminalMatchName(m)}</MatchLink>
              <p className="text-xs text-muted-foreground">
                {m.tournaments?.name} · {m.format || "Formato não informado"} ·{" "}
                {terminalDate(m.scheduled_at, timezone)}
              </p>
              <div className="flex flex-wrap gap-4 text-sm">
                <span>Compras: {terminalMoney(buy)}</span>
                <span>Vendas: {terminalMoney(sell)}</span>
                <span>
                  Fluxo líquido: {terminalMoney(buy != null && sell != null ? buy - sell : null)}
                </span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
