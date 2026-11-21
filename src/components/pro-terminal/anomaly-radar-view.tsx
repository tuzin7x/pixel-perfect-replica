import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readAnomalyRanking } from "@/lib/pro-terminal-readers";
import { terminalKeys, terminalMatchesSearch, terminalNumber } from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  TerminalToolbar,
  TerminalSelect,
  TerminalState,
  MatchLink,
  terminalMatchName,
  terminalDate,
} from "./terminal-shared";

export function AnomalyRadarView() {
  const [search, setSearch] = useState(""),
    [sort, setSort] = useState("score"),
    [limit, setLimit] = useState(10);
  const { polling, preferences, timezone } = useTerminalPreferences();
  const query = useQuery({
    queryKey: terminalKeys.anomalies(50),
    queryFn: ({ signal }) => readAnomalyRanking(supabase, 50, signal),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const rows = (query.data ?? [])
    .filter(
      (a) =>
        (terminalNumber(a.score) ?? 0) >= preferences.minScore &&
        terminalMatchesSearch(
          search,
          terminalMatchName(a.match),
          a.match?.tournament_name,
          a.match_id,
        ),
    )
    .sort((a, b) =>
      sort === "time"
        ? (Date.parse(b.calculated_at) || 0) - (Date.parse(a.calculated_at) || 0)
        : (terminalNumber(b[sort]) ?? 0) - (terminalNumber(a[sort]) ?? 0),
    );
  return (
    <div className="space-y-6">
      <TerminalToolbar
        placeholder="Buscar partida, equipe ou mercado..."
        search={search}
        onSearch={(v) => {
          setSearch(v);
          setLimit(10);
        }}
        refreshing={query.isFetching}
        onRefresh={() => {
          void query.refetch();
        }}
      >
        <TerminalSelect
          label="Ordenar por"
          value={sort}
          onChange={(v) => {
            setSort(v);
            setLimit(10);
          }}
        >
          <option value="score">Maior pontuação</option>
          <option value="trade_count">Mais negociações</option>
          <option value="wallet_count">Mais carteiras</option>
          <option value="time">Mais recentes</option>
        </TerminalSelect>
      </TerminalToolbar>
      <p className="text-sm text-muted-foreground">
        {rows.length} partidas no ranking consultado (até 50) · mínimo visual:{" "}
        {preferences.minScore}/100. Atividade atípica não comprova manipulação nem prevê resultado.
      </p>
      <TerminalState
        loading={query.isPending}
        error={query.isError}
        empty={!rows.length}
        noun="anomalias"
      />
      <div className="grid gap-4">
        {rows.slice(0, limit).map((a, i) => (
          <Card key={a.match_id} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-4">
              <MatchLink id={a.match_id}>
                #{i + 1} · <span>{terminalMatchName(a.match)}</span>
              </MatchLink>
              <strong>{a.score}/100</strong>
            </div>
            <p className="text-xs text-muted-foreground">
              {a.match?.tournament_name} · {terminalDate(a.calculated_at, timezone)}
            </p>
            <p className="text-sm">
              {a.wallet_count ?? "—"} carteiras · {a.trade_count ?? "—"} negociações
            </p>
            <p className="text-xs text-muted-foreground">
              {(a.anomaly_types ?? [])
                .map(
                  (t: string) =>
                    ({
                      large_trade: "Operação grande",
                      repeated_activity: "Atividade repetida",
                      position_change: "Mudança de posição",
                      price_deviation: "Desvio de preço",
                      timing_suspicion: "Concentração temporal",
                    })[t] ?? "Atividade atípica",
                )
                .join(" · ")}
            </p>
          </Card>
        ))}
      </div>
      {rows.length > limit && (
        <Button variant="outline" onClick={() => setLimit((n) => n + 10)}>
          Ver mais 10 anomalias
        </Button>
      )}
    </div>
  );
}
