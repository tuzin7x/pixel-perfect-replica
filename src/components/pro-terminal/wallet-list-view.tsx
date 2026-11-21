import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { readTrackedWallets, readUnresolvedWalletAnomalies } from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalMoney,
  terminalNumber,
  terminalPercent,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  TerminalToolbar,
  TerminalSelect,
  TerminalState,
  WalletLink,
  terminalDate,
} from "./terminal-shared";

export function WalletListView() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const { polling, timezone } = useTerminalPreferences();
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const query = useQuery({
    queryKey: terminalKeys.wallets,
    queryFn: ({ signal }) => readTrackedWallets(supabase, signal),
    ...options,
  });
  const anomalies = useQuery({
    queryKey: terminalKeys.walletAnomalies,
    queryFn: ({ signal }) => readUnresolvedWalletAnomalies(supabase, signal),
    ...options,
  });
  const flagged = new Set(anomalies.data?.map((a) => a.wallet_id));
  const wallets = (query.data ?? []).filter(
    (w) =>
      terminalMatchesSearch(search, w.address, w.alias) &&
      (filter === "all" ||
        (filter === "watched"
          ? w.is_watched
          : filter === "anomaly"
            ? flagged.has(w.id)
            : w.source === filter)),
  );
  return (
    <div className="space-y-6">
      <TerminalToolbar
        placeholder="Buscar carteira..."
        search={search}
        onSearch={setSearch}
        refreshing={query.isFetching || anomalies.isFetching}
        onRefresh={() => {
          void query.refetch();
          void anomalies.refetch();
        }}
      >
        <TerminalSelect label="Carteiras" value={filter} onChange={setFilter}>
          <option value="all">Todas</option>
          <option value="watched">Lista de acompanhamento</option>
          <option value="anomaly">Com anomalias</option>
          <option value="manual">Manuais</option>
          <option value="discovered">Descobertas</option>
        </TerminalSelect>
      </TerminalToolbar>
      <p className="text-sm text-muted-foreground">
        {wallets.length} de {query.data?.length ?? "—"} carteiras · até 100 mais recentes. Métricas
        acumuladas por carteira.
      </p>
      <TerminalState
        loading={query.isPending || anomalies.isPending}
        error={query.isError || anomalies.isError}
        empty={!wallets.length}
        noun="carteiras e anomalias"
      />
      <div className="grid gap-4 md:grid-cols-2">
        {wallets.map((w) => (
          <Card key={w.id} className="min-w-0 space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{w.alias || "Sem apelido"}</h3>
              {w.is_watched && <Badge variant="outline">Acompanhada</Badge>}
              {flagged.has(w.id) && <Badge variant="destructive">Atividade atípica</Badge>}
            </div>
            <p className="font-mono text-xs">
              <WalletLink address={w.address}>{w.address}</WalletLink>
            </p>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Negociações</dt>
                <dd>{terminalNumber(w.analytics?.total_trades) ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Volume de compras</dt>
                <dd>{terminalMoney(w.analytics?.total_buy_volume)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">P&L realizado</dt>
                <dd>{terminalMoney(w.analytics?.realized_pnl)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Taxa de acerto</dt>
                <dd>{terminalPercent(w.analytics?.win_rate)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Última atividade: {terminalDate(w.last_activity_at, timezone)}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
