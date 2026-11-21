import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readMatches, readAnomalyRanking } from "@/lib/pro-terminal-readers";
import { terminalKeys, terminalMatchesSearch } from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  TerminalToolbar,
  TerminalSelect,
  TerminalState,
  MatchLink,
  terminalMatchName,
  terminalStatus,
  terminalDate,
} from "./terminal-shared";

type ViewMode = "all" | "live" | "upcoming" | "finished";
export function MatchesView() {
  const [status, setStatus] = useState<ViewMode>("live"),
    [search, setSearch] = useState(""),
    [format, setFormat] = useState("all"),
    [limit, setLimit] = useState(10);
  const { polling, timezone } = useTerminalPreferences();
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const query = useQuery({
    queryKey: terminalKeys.matches(status === "all" ? undefined : status),
    queryFn: ({ signal }) => readMatches(supabase, status === "all" ? undefined : status, signal),
    ...options,
  });
  const anomalies = useQuery({
    queryKey: terminalKeys.anomalies(100),
    queryFn: ({ signal }) => readAnomalyRanking(supabase, 100, signal),
    ...options,
  });
  const scores = new Map((anomalies.data ?? []).map((a) => [a.match_id, a.score]));
  const matches = (query.data ?? []).filter(
    (m) =>
      terminalMatchesSearch(search, terminalMatchName(m), m.tournaments?.name) &&
      (format === "all" || m.format?.toUpperCase() === format),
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
        refreshing={query.isFetching || anomalies.isFetching}
        onRefresh={() => {
          void query.refetch();
          void anomalies.refetch();
        }}
      >
        <TerminalSelect
          label="Formato"
          value={format}
          onChange={(v) => {
            setFormat(v);
            setLimit(10);
          }}
        >
          <option value="all">Todos</option>
          {["BO1", "BO3", "BO5"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </TerminalSelect>
      </TerminalToolbar>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "Todos"],
            ["live", "Ao Vivo"],
            ["upcoming", "Próximas"],
            ["finished", "Encerradas"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={status === value ? "default" : "outline"}
            aria-pressed={status === value}
            onClick={() => {
              setStatus(value);
              setLimit(10);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <TerminalState
        loading={query.isPending}
        error={query.isError}
        empty={!matches.length}
        noun="partidas"
      />
      {anomalies.isError && (
        <p role="alert" className="text-destructive">
          Pontuações de anomalia indisponíveis.
        </p>
      )}
      <div id="matches-list" className="grid gap-4">
        {matches.slice(0, limit).map((m) => (
          <Card key={m.id} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{m.format || "Formato não informado"}</Badge>
              <span className="text-xs text-muted-foreground">{m.tournaments?.name}</span>
              <Badge variant={m.status === "live" ? "destructive" : "secondary"}>
                {terminalStatus(m.status)}
              </Badge>
            </div>
            <MatchLink id={m.id}>
              <span>{m.team1?.name || "Equipe não vinculada"}</span> vs{" "}
              <span>{m.team2?.name || "Equipe não vinculada"}</span>
            </MatchLink>
            {m.team1_score != null && m.team2_score != null && (
              <p>
                {m.team1_score} × {m.team2_score}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Início: {terminalDate(m.scheduled_at, timezone)}
              {scores.has(m.id) ? ` · Anomalia: ${scores.get(m.id)}/100` : ""}
            </p>
          </Card>
        ))}
      </div>
      {matches.length > limit && (
        <Button variant="outline" onClick={() => setLimit((n) => n + 10)}>
          Ver mais partidas
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        Exibindo {Math.min(limit, matches.length)} de {matches.length} · consulta limitada a 100
        partidas.
      </p>
    </div>
  );
}
