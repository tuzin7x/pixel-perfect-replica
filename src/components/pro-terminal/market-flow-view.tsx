import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import {
  readConditionClaims,
  readFullTerminalTrades,
  readMatches,
  readRecentWalletTrades,
} from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalMoney,
  terminalPercent,
  terminalTradeTotal,
} from "@/lib/pro-terminal-view";
import {
  flowWindowRows,
  marketOutcomeFlows,
  type FlowTrade,
  type FlowWindow,
} from "@/lib/terminal-market-flow";
import { verifyTerminalLinks } from "@/lib/pro-terminal.functions";
import { conditionKey, uniqueConditionLinks } from "@/lib/terminal-market-links";
import { useTerminalInspectedLinks, useVerifiedTerminalLinks } from "./use-verified-terminal-links";
import { terminalShortId } from "@/lib/pro-terminal-view";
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
    [format, setFormat] = useState("all"),
    [window, setWindow] = useState<FlowWindow>("24h"),
    [status, setStatus] = useState<"upcoming" | "live" | "finished">("upcoming");
  const { polling, timezone } = useTerminalPreferences();
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const query = useQuery({
    queryKey: terminalKeys.matches(status),
    queryFn: ({ signal }) => readMatches(supabase, status, signal),
    ...options,
  });
  const recent = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    enabled: window !== "total",
    ...options,
  });
  const historical = useQuery({
    queryKey: [...terminalKeys.all, "trades-all-stored"],
    queryFn: ({ signal }) => readFullTerminalTrades(supabase, new Date().toISOString(), signal),
    enabled: window === "total",
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const trades = window === "total" ? historical : recent;
  const windowLabel = window === "total" ? "histórico armazenado" : window;
  const linkReport = useVerifiedTerminalLinks();
  const inspections = useTerminalInspectedLinks();
  const verifiedLinks = useMemo(
    () => [...(linkReport?.links ?? []), ...(inspections ?? [])],
    [linkReport?.links, inspections],
  );
  const cache = useQueryClient();
  const verify = useServerFn(verifyTerminalLinks);
  const verification = useMutation({
    mutationFn: () => verify(),
    onSuccess: (report) => cache.setQueryData(terminalKeys.verifiedLinks, report),
  });
  const savedConditions = useMemo(() => {
    const ids = new Set((query.data ?? []).map((match) => match.id));
    return [
      ...new Set<string>([
        ...(query.data ?? []).flatMap((match) =>
          (match.marketLinks ?? []).map((link: { condition_id: string }) =>
            conditionKey(link.condition_id),
          ),
        ),
        ...verifiedLinks
          .filter((link) => ids.has(link.match_id))
          .map((link) => conditionKey(link.condition_id)),
      ]),
    ]
      .filter((condition) => /^0x[0-9a-f]{64}$/.test(condition))
      .sort();
  }, [query.data, verifiedLinks]);
  const claims = useQuery({
    queryKey: [...terminalKeys.all, "condition-claims", savedConditions],
    enabled: savedConditions.length > 0,
    queryFn: ({ signal }) => readConditionClaims(supabase, savedConditions, signal),
    ...options,
  });
  const claimsReady =
    query.isSuccess &&
    !query.isError &&
    (!savedConditions.length || (claims.isSuccess && !claims.isError));
  const conditionsByMatch = useMemo(() => {
    const byMatch = new Map<string, string[]>();
    if (!claimsReady) return byMatch;
    const eligible = new Set(savedConditions);
    const owners = uniqueConditionLinks([...(claims.data ?? []), ...verifiedLinks]);
    for (const [condition, owner] of owners) {
      if (!owner || !eligible.has(condition)) continue;
      const ids = byMatch.get(owner) ?? [];
      ids.push(condition);
      byMatch.set(owner, ids);
    }
    return byMatch;
  }, [claimsReady, claims.data, savedConditions, verifiedLinks]);
  const matches = (query.data ?? []).filter(
    (m) =>
      conditionsByMatch.has(m.id) &&
      terminalMatchesSearch(
        search,
        terminalMatchName(m),
        m.tournaments?.name,
        ...(conditionsByMatch.get(m.id) ?? []),
      ) &&
      (format === "all" || m.format?.toUpperCase() === format),
  );
  const tradeDataReady = trades.isSuccess && !trades.isError;
  const byCondition = useMemo(() => {
    const grouped = new Map<string, FlowTrade[]>();
    if (!tradeDataReady) return grouped;
    for (const trade of flowWindowRows(trades.data ?? [], window, trades.dataUpdatedAt)) {
      const condition = conditionKey(trade.condition_id);
      const rows = grouped.get(condition) ?? [];
      rows.push(trade);
      grouped.set(condition, rows);
    }
    return grouped;
  }, [tradeDataReady, trades.data, trades.dataUpdatedAt, window]);
  const conditions = new Set(matches.flatMap((m) => conditionsByMatch.get(m.id) ?? []));
  const allUpcoming = new Set((query.data ?? []).flatMap((m) => conditionsByMatch.get(m.id) ?? []));
  const selectedTrades = [...conditions].flatMap((cid) => byCondition.get(cid) ?? []);
  const unmatched = [...byCondition].filter(
    ([cid]) => !allUpcoming.has(cid) && terminalMatchesSearch(search, cid),
  );
  return (
    <div className="space-y-6">
      <TerminalToolbar
        placeholder="Buscar mercado..."
        search={search}
        onSearch={setSearch}
        refreshing={query.isFetching || trades.isFetching || claims.isFetching}
        onRefresh={() => {
          void query.refetch();
          void trades.refetch();
          if (savedConditions.length) void claims.refetch();
        }}
      >
        <TerminalSelect
          label="Período"
          value={window}
          onChange={(value) => {
            if (value === "15m" || value === "1h" || value === "24h" || value === "total")
              setWindow(value);
          }}
        >
          <option value="15m">15 minutos</option>
          <option value="1h">1 hora</option>
          <option value="24h">24 horas</option>
          <option value="total">Total armazenado</option>
        </TerminalSelect>
        <TerminalSelect
          label="Agenda"
          value={status}
          onChange={(value) => {
            if (value === "upcoming" || value === "live" || value === "finished") setStatus(value);
          }}
        >
          <option value="upcoming">Próximas</option>
          <option value="live">Ao vivo</option>
          <option value="finished">Encerradas</option>
        </TerminalSelect>
        <TerminalSelect label="Formato" value={format} onChange={setFormat}>
          <option value="all">Todos</option>
          {["BO1", "BO3", "BO5"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </TerminalSelect>
      </TerminalToolbar>
      <div className="space-y-2">
        <Button
          variant="outline"
          disabled={verification.isPending}
          onClick={() => verification.mutate()}
        >
          {verification.isPending ? "Verificando vínculos…" : "Verificar vínculos CS2"}
        </Button>
        {verification.isError && (
          <p role="alert">Não foi possível verificar os vínculos na Polymarket. Tente novamente.</p>
        )}
        {linkReport && (
          <p role="status" className="text-sm text-muted-foreground">
            {linkReport.links.length} vínculos verificados para esta sessão em{" "}
            {linkReport.checkedFixtures} partidas. {linkReport.refused + linkReport.ambiguous}{" "}
            recusados por conflito ou falta de confirmação.
          </p>
        )}
      </div>
      <TerminalState
        loading={query.isPending || trades.isPending || (claims.isFetching && !claims.data)}
        error={query.isError || trades.isError || claims.isError}
        empty={false}
        noun="mercados e negociações"
      />
      {claimsReady && !matches.length && (
        <p className="text-sm text-muted-foreground">
          Nenhuma partida com vínculo inequívoco nos filtros atuais. As operações disponíveis também
          aparecem por condição abaixo.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p>Volume vinculado ({windowLabel})</p>
          <p className="text-2xl font-bold">
            {terminalMoney(
              claimsReady && tradeDataReady && matches.length
                ? terminalTradeTotal(selectedTrades)
                : null,
            )}
          </p>
        </Card>
        <Card className="p-4">
          <p>Partidas com mercado vinculado</p>
          <p className="text-2xl font-bold">{claimsReady ? matches.length : "—"}</p>
        </Card>
        <Card className="p-4">
          <p>Negociações nos mercados filtrados</p>
          <p className="text-2xl font-bold">
            {claimsReady && tradeDataReady && matches.length ? selectedTrades.length : "—"}
          </p>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        Até 100 partidas consultadas por estado. Volume bruto das carteiras registradas = compras +
        vendas. Fluxo líquido = compras − vendas.{" "}
        {tradeDataReady
          ? `Última leitura: ${terminalDate(new Date(trades.dataUpdatedAt).toISOString(), timezone)}.`
          : ""}
      </p>
      <div className="grid gap-4">
        {matches.map((m) => {
          const ids = conditionsByMatch.get(m.id) ?? [];
          const rows = [...ids].flatMap((cid) => byCondition.get(cid) ?? []);
          const flow = tradeDataReady ? marketOutcomeFlows(rows) : null;
          return (
            <Card key={m.id} className="space-y-2 p-4">
              <MatchLink id={m.id}>{terminalMatchName(m)}</MatchLink>
              <p className="text-xs text-muted-foreground">
                {m.tournaments?.name} · {m.format || "Formato não informado"} ·{" "}
                {terminalDate(m.scheduled_at, timezone)}
              </p>
              <div className="flex flex-wrap gap-4 text-sm">
                <span>Compras: {terminalMoney(flow?.buys)}</span>
                <span>Vendas: {terminalMoney(flow?.sells)}</span>
                <span>Fluxo líquido: {terminalMoney(flow?.net)}</span>
              </div>
              {flow && flow.count > 0 && (
                <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span>
                    Volume nas 3 maiores carteiras: {terminalPercent(flow.top3WalletShare)}
                  </span>
                  {flow.largestTrade && (
                    <span>
                      Maior operação: {terminalMoney(flow.largestTrade.usd)} ·{" "}
                      {flow.largestTrade.side === "BUY" ? "compra" : "venda"} ·{" "}
                      {terminalDate(flow.largestTrade.at, timezone)}
                    </span>
                  )}
                </div>
              )}
              {!!flow?.outcomes.length && (
                <ul className="grid gap-1 border-t pt-2 text-xs">
                  {flow.outcomes.map((outcome) => (
                    <li key={outcome.key} className="flex flex-wrap gap-x-3 gap-y-1">
                      <strong>{outcome.label ?? "Resultado sem rótulo confirmado"}</strong>
                      <span>Mercado {terminalShortId(outcome.conditionId)}</span>
                      <span>Compras {terminalMoney(outcome.buys)}</span>
                      <span>Vendas {terminalMoney(outcome.sells)}</span>
                      <span>Saldo {terminalMoney(outcome.net)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
      {claimsReady && !!unmatched.length && (
        <section className="space-y-3">
          <h3 className="font-semibold">Condições fora das partidas vinculadas neste recorte</h3>
          <p className="text-xs text-muted-foreground">
            Operações do período selecionado. A lista usa busca por condição e não depende do
            formato da partida.
          </p>
          {unmatched.slice(0, 50).map(([id, rows]) => (
            <Card key={id} className="p-4 text-sm">
              <p className="font-mono" title={id}>
                {terminalShortId(id)}
              </p>
              <p>
                {rows.length} negociações · {terminalMoney(terminalTradeTotal(rows))}
              </p>
            </Card>
          ))}
          {unmatched.length > 50 && (
            <p className="text-xs text-muted-foreground">
              Exibindo 50 de {unmatched.length} condições. Use a busca para localizar as demais.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
