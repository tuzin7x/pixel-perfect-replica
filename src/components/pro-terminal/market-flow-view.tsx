import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import {
  readConditionClaims,
  readMatches,
  readRecentWalletTrades,
} from "@/lib/pro-terminal-readers";
import {
  terminalKeys,
  terminalMatchesSearch,
  terminalMoney,
  terminalTradeTotal,
} from "@/lib/pro-terminal-view";
import { verifyTerminalLinks } from "@/lib/pro-terminal.functions";
import { conditionKey, uniqueConditionLinks } from "@/lib/terminal-market-links";
import { useVerifiedTerminalLinks } from "./use-verified-terminal-links";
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
  const trades = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    ...options,
  });
  const linkReport = useVerifiedTerminalLinks();
  const cache = useQueryClient();
  const verify = useServerFn(verifyTerminalLinks);
  const verification = useMutation({
    mutationFn: () => verify(),
    onSuccess: (report) => cache.setQueryData(terminalKeys.verifiedLinks, report),
  });
  const savedConditions = [
    ...new Set<string>(
      (query.data ?? []).flatMap((m) =>
        (m.marketLinks ?? []).map((l: { condition_id: string }) => l.condition_id),
      ),
    ),
  ].sort();
  const claims = useQuery({
    queryKey: [...terminalKeys.all, "condition-claims", savedConditions],
    enabled: savedConditions.length > 0,
    queryFn: ({ signal }) => readConditionClaims(supabase, savedConditions, signal),
    ...options,
  });
  const owners = uniqueConditionLinks([...(claims.data ?? []), ...(linkReport?.links ?? [])]);
  const conditionsByMatch = new Map<string, string[]>();
  for (const [condition, owner] of owners) {
    if (!owner) continue;
    const ids = conditionsByMatch.get(owner) ?? [];
    ids.push(condition);
    conditionsByMatch.set(owner, ids);
  }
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
  // One shared 24h read, indexed once; no request or complete scan per market card.
  const byCondition = new Map<string, any[]>();
  for (const trade of trades.data ?? []) {
    const rows = byCondition.get(conditionKey(trade.condition_id)) ?? [];
    rows.push(trade);
    byCondition.set(conditionKey(trade.condition_id), rows);
  }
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
      {query.isSuccess && !claims.isFetching && !claims.isError && !matches.length && (
        <p className="text-sm text-muted-foreground">
          Nenhuma partida com vínculo inequívoco nos filtros atuais. As operações disponíveis também
          aparecem por condição abaixo.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p>Volume vinculado (24h)</p>
          <p className="text-2xl font-bold">
            {terminalMoney(
              query.data && trades.data && matches.length
                ? terminalTradeTotal(selectedTrades)
                : null,
            )}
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
        Até 100 partidas consultadas por estado. Valores apenas das carteiras registradas, sem
        estimativa do volume total da Polymarket.
      </p>
      <div className="grid gap-4">
        {matches.map((m) => {
          const ids = conditionsByMatch.get(m.id) ?? [];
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
      {!!unmatched.length && (
        <section className="space-y-3">
          <h3 className="font-semibold">Condições fora das partidas vinculadas neste recorte</h3>
          <p className="text-xs text-muted-foreground">
            Operações das últimas 24h. A lista usa busca por condição e não depende do formato da
            partida.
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
