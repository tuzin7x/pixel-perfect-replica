import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  readMatches,
  readAnomalyRanking,
  readConditionClaims,
  readRecentWalletTrades,
  readIndividualTerminalAnomalies,
  projectTerminalMatchEvidence,
} from "@/lib/pro-terminal-readers";
import { terminalKeys, terminalMatchesSearch, terminalShortId } from "@/lib/pro-terminal-view";
import { verifyTerminalLinks } from "@/lib/pro-terminal.functions";
import { conditionKey } from "@/lib/terminal-market-links";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { useVerifiedTerminalLinks } from "./use-verified-terminal-links";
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
type TeamReference = { id?: string | null; name?: string | null };
type ListedMatch = {
  id: string;
  status: string;
  tournament_id?: string | null;
  tournaments?: { name?: string | null } | null;
  team1?: TeamReference | null;
  team2?: TeamReference | null;
  format?: string | null;
  scheduled_at?: string | null;
  team1_score?: number | null;
  team2_score?: number | null;
  marketLinks?: Array<{ condition_id: string }>;
};
const teamKey = (team?: TeamReference | null) =>
  team?.id ?? (team?.name ? `name:${team.name}` : null);
const tournamentKey = (match: ListedMatch) =>
  match.tournament_id ?? (match.tournaments?.name ? `name:${match.tournaments.name}` : null);

export function MatchesView() {
  const [status, setStatus] = useState<ViewMode>("live"),
    [search, setSearch] = useState(""),
    [format, setFormat] = useState("all"),
    [tournament, setTournament] = useState("all"),
    [team, setTeam] = useState("all"),
    [marketOnly, setMarketOnly] = useState(false),
    [activityOnly, setActivityOnly] = useState(false),
    [alertsOnly, setAlertsOnly] = useState(false),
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
  const trades = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: ({ signal }) => readRecentWalletTrades(supabase, signal),
    ...options,
  });
  const alerts = useQuery({
    queryKey: [...terminalKeys.all, "individual-alerts"],
    queryFn: ({ signal }) => readIndividualTerminalAnomalies(supabase, signal),
    ...options,
  });
  const verified = useVerifiedTerminalLinks();
  const client = useQueryClient(),
    verify = useServerFn(verifyTerminalLinks);
  const verification = useMutation({
    mutationFn: () => verify(),
    onSuccess: (report) => client.setQueryData(terminalKeys.verifiedLinks, report),
  });
  const sourceMatches = useMemo<ListedMatch[]>(() => query.data ?? [], [query.data]);
  const conditions = useMemo(() => {
    const ids = new Set(sourceMatches.map((match) => match.id));
    return [
      ...new Set<string>([
        ...sourceMatches.flatMap((match) =>
          (match.marketLinks ?? []).map((link) => conditionKey(link.condition_id)),
        ),
        ...(verified?.links ?? [])
          .filter((link) => ids.has(link.match_id))
          .map((link) => conditionKey(link.condition_id)),
      ]),
    ]
      .filter((condition) => /^0x[0-9a-f]{64}$/i.test(condition))
      .sort();
  }, [sourceMatches, verified?.links]);
  const claims = useQuery({
    queryKey: [...terminalKeys.all, "condition-claims", conditions],
    enabled: conditions.length > 0,
    queryFn: ({ signal }) => readConditionClaims(supabase, conditions, signal),
    ...options,
  });
  const claimsReady =
    !query.isError && (!conditions.length || (claims.isSuccess && !claims.isError));
  const asOf = useMemo(
    () =>
      new Date(Math.max(trades.dataUpdatedAt, alerts.dataUpdatedAt) || Date.now()).toISOString(),
    [trades.dataUpdatedAt, alerts.dataUpdatedAt],
  );
  const proofs = useMemo(
    () =>
      projectTerminalMatchEvidence({
        matches: sourceMatches,
        ...(claimsReady ? { registeredClaims: conditions.length ? claims.data! : [] } : {}),
        verifiedLinks: verified?.links ?? [],
        ...(trades.isSuccess && !trades.isError ? { trades: trades.data } : {}),
        ...(alerts.isSuccess && !alerts.isError ? { alertReport: alerts.data } : {}),
        asOf,
      }),
    [
      sourceMatches,
      claimsReady,
      conditions.length,
      claims.data,
      verified?.links,
      trades.isSuccess,
      trades.isError,
      trades.data,
      alerts.isSuccess,
      alerts.isError,
      alerts.data,
      asOf,
    ],
  );
  const scores = new Map(
    (anomalies.isError ? [] : (anomalies.data ?? [])).map((a) => [a.match_id, a.score]),
  );
  const tournaments = new Map<string, string>(),
    teams = new Map<string, string>();
  for (const match of sourceMatches) {
    const tournamentId = tournamentKey(match);
    if (tournamentId && match.tournaments?.name)
      tournaments.set(tournamentId, match.tournaments.name);
    for (const entry of [match.team1, match.team2]) {
      const id = teamKey(entry);
      if (id && entry?.name) teams.set(id, entry.name);
    }
  }
  const matches = sourceMatches.filter((match) => {
    const proof = proofs.get(match.id)!;
    return (
      terminalMatchesSearch(
        search,
        terminalMatchName(match),
        match.tournaments?.name,
        ...(match.marketLinks ?? []).map((link: { condition_id: string }) => link.condition_id),
        ...proof.market.conditions.map((link) => link.conditionId),
      ) &&
      (format === "all" || match.format?.toUpperCase() === format) &&
      (tournament === "all" || tournamentKey(match) === tournament) &&
      (team === "all" || teamKey(match.team1) === team || teamKey(match.team2) === team) &&
      (!marketOnly || proof.market.state === "present") &&
      (!activityOnly || proof.activity.state === "present") &&
      (!alertsOnly || proof.alerts.state === "present")
    );
  });
  const loadingProofs =
    trades.isPending || alerts.isPending || (conditions.length > 0 && claims.isPending);
  const evidenceError =
    trades.isError || alerts.isError || claims.isError || alerts.data?.linkReadFailed === true;
  const filterEvidenceUnavailable =
    (marketOnly && claims.isError) ||
    (activityOnly && (trades.isError || claims.isError)) ||
    (alertsOnly && (alerts.isError || claims.isError || alerts.data?.linkReadFailed === true));
  const refresh = () => {
    void query.refetch();
    void anomalies.refetch();
    void trades.refetch();
    void alerts.refetch();
    if (conditions.length) void claims.refetch();
  };
  const checkbox = (label: string, checked: boolean, change: (value: boolean) => void) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          change(event.target.checked);
          setLimit(10);
        }}
      />
      {label}
    </label>
  );
  return (
    <div className="space-y-6">
      <TerminalToolbar
        placeholder="Buscar partida, equipe ou mercado..."
        search={search}
        onSearch={(value) => {
          setSearch(value);
          setLimit(10);
        }}
        refreshing={
          query.isFetching ||
          anomalies.isFetching ||
          trades.isFetching ||
          alerts.isFetching ||
          claims.isFetching
        }
        onRefresh={refresh}
      >
        <TerminalSelect
          label="Formato"
          value={format}
          onChange={(value) => {
            setFormat(value);
            setLimit(10);
          }}
        >
          <option value="all">Todos</option>
          {["BO1", "BO3", "BO5"].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </TerminalSelect>
        <TerminalSelect
          label="Torneio"
          value={tournament}
          onChange={(value) => {
            setTournament(value);
            setLimit(10);
          }}
        >
          <option value="all">Todos</option>
          {[...tournaments]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
        </TerminalSelect>
        <TerminalSelect
          label="Equipe"
          value={team}
          onChange={(value) => {
            setTeam(value);
            setLimit(10);
          }}
        >
          <option value="all">Todas</option>
          {[...teams]
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
        </TerminalSelect>
      </TerminalToolbar>
      <div className="flex flex-wrap gap-4">
        {checkbox("Com mercado vinculado", marketOnly, setMarketOnly)}
        {checkbox("Com movimentação (24h)", activityOnly, setActivityOnly)}
        {checkbox("Com alertas no recorte", alertsOnly, setAlertsOnly)}
      </div>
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
              setTournament("all");
              setTeam("all");
              setLimit(10);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="space-y-2">
        <Button
          variant="outline"
          disabled={verification.isPending}
          onClick={() => verification.mutate()}
        >
          {verification.isPending ? "Verificando vínculos…" : "Verificar vínculos CS2"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Vínculos registrados exigem identidade inequívoca. A verificação manual compartilha o
          cache da sessão com o Terminal; não grava vínculos.
        </p>
        {verified && (
          <p role="status" className="text-sm text-muted-foreground">
            {verified.links.length} vínculos verificados nesta sessão em {verified.checkedFixtures}{" "}
            partidas consultadas.
          </p>
        )}
        {verification.isError && (
          <p role="alert" className="text-destructive">
            Não foi possível verificar os vínculos. Tente novamente.
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Movimentação: operações armazenadas nas últimas 24h, apenas nos vínculos inequívocos.
        Alertas: até 200 registros individuais recentes não resolvidos
        {alerts.data?.limited ? " (limite atingido)" : ""}. Recorte consultado em{" "}
        {terminalDate(asOf, timezone)}. Ausência neste recorte não comprova ausência na Polymarket.
      </p>
      <TerminalState
        loading={query.isPending || (loadingProofs && (marketOnly || activityOnly || alertsOnly))}
        error={query.isError}
        empty={!matches.length && !loadingProofs && !evidenceError}
        noun="partidas"
      />
      {evidenceError && (
        <p role="alert" className="text-destructive">
          Evidências de vínculo, movimentação ou alertas indisponíveis. Os filtros positivos incluem
          somente dados confirmados nas consultas que concluíram.
        </p>
      )}
      {anomalies.isError && (
        <p role="alert" className="text-destructive">
          Pontuações salvas indisponíveis.
        </p>
      )}
      <div id="matches-list" className="grid gap-4">
        {matches.slice(0, limit).map((match) => {
          const proof = proofs.get(match.id)!;
          return (
            <Card key={match.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">{match.format || "Formato não informado"}</Badge>
                <span className="text-xs text-muted-foreground">
                  {match.tournaments?.name || "Torneio não informado"}
                </span>
                <Badge variant={match.status === "live" ? "destructive" : "secondary"}>
                  {terminalStatus(match.status)}
                </Badge>
              </div>
              <MatchLink id={match.id}>
                <span>{match.team1?.name || "Equipe não vinculada"}</span> vs{" "}
                <span>{match.team2?.name || "Equipe não vinculada"}</span>
              </MatchLink>
              {match.team1_score != null && match.team2_score != null && (
                <p>
                  {match.team1_score} × {match.team2_score}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Início: {terminalDate(match.scheduled_at, timezone)}
                {scores.has(match.id) ? ` · Score salvo: ${scores.get(match.id)}/100` : ""}
              </p>
              <div className="space-y-1 text-sm" aria-label="Evidências desta partida">
                <p>
                  Mercado:{" "}
                  {proof.market.state === "present"
                    ? `${proof.market.conditions.length} vínculo(s) inequívoco(s)`
                    : proof.market.state === "conflict"
                      ? "Conflito de vínculo; associação não confirmada"
                      : proof.market.invalidConditions.length
                        ? "Condição inválida; vínculo não confirmado"
                        : proof.market.state === "unknown"
                          ? "Verificação indisponível ou em andamento"
                          : "Sem vínculo confirmado neste recorte"}
                  .
                </p>
                {proof.market.conditions.slice(0, 3).map((link) => (
                  <div key={link.conditionId} className="space-y-1">
                    <p className="break-all font-mono text-xs" title={link.conditionId}>
                      {terminalShortId(link.conditionId)} ·{" "}
                      {link.source === "registered" ? "registrado" : "verificado na sessão"}
                    </p>
                    {link.marketUrl && (
                      <a
                        href={link.marketUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-primary hover:underline"
                      >
                        Mercado de referência na Polymarket
                      </a>
                    )}
                  </div>
                ))}
                {proof.market.conditions.length > 3 && (
                  <p className="text-xs">
                    Mais {proof.market.conditions.length - 3} vínculo(s) inequívoco(s).
                  </p>
                )}
                {!!proof.market.conflicts.length && proof.market.state === "present" && (
                  <p className="text-xs">
                    {proof.market.conflicts.length} condição(ões) com conflito desconsiderada(s).
                  </p>
                )}
                <p>
                  Movimentação (24h):{" "}
                  {proof.activity.state === "unknown"
                    ? "Não confirmada; fonte ou vínculo indisponível"
                    : proof.activity.state === "present"
                      ? `${proof.activity.count} negociação(ões) armazenada(s)`
                      : "Nenhuma negociação armazenada no recorte"}
                  .
                </p>
                <p>
                  Alertas individuais:{" "}
                  {proof.alerts.state === "unknown"
                    ? "Consulta ou associação não confirmada"
                    : proof.alerts.state === "present"
                      ? `${proof.alerts.count} no recorte consultado`
                      : "Nenhum no recorte consultado"}
                  .
                </p>
              </div>
            </Card>
          );
        })}
      </div>
      {matches.length > limit && (
        <Button variant="outline" onClick={() => setLimit((value) => value + 10)}>
          Ver mais partidas
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        {query.isPending || query.isError || filterEvidenceUnavailable
          ? "Quantidade filtrada indisponível enquanto faltam consultas."
          : `Exibindo ${Math.min(limit, matches.length)} de ${matches.length} nos filtros`}{" "}
        · consulta limitada a 100 partidas por estado.
      </p>
    </div>
  );
}
