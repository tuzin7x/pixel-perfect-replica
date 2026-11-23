import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowRight, CalendarDays, Swords, Trophy } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { recordedMarketKind } from "@/features/terminal/lib/terminal-friendly-copy";
import { TerminalPageIntro, TerminalExplain, TerminalStat, TerminalEmpty, friendlyCard, friendlyAction, friendlySubcard } from "./terminal-friendly";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { projectTerminalMatchEvidence } from "@/lib/pro-terminal-readers";
import type { readMatches, readAnomalyRanking, readConditionClaims, readRecentWalletTrades, readIndividualTerminalAnomalies } from "@/lib/pro-terminal-readers";
import { terminalKeys, terminalMatchesSearch, terminalMoney, terminalShortId } from "@/lib/pro-terminal-view";
import { projectLiveMarket } from "@/features/terminal/lib/live-market-board";
import { verifyTerminalLinks, readTerminalMatchesForView, readTerminalMatchRankingForView, readTerminalClaimsForView, readTerminalDashboardTrades, readTerminalDashboardAlerts } from "@/lib/pro-terminal.functions";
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
  const [status, setStatus] = useState<ViewMode>("all"),
    [search, setSearch] = useState(""),
    [format, setFormat] = useState("all"),
    [tournament, setTournament] = useState("all"),
    [team, setTeam] = useState("all"),
    [marketOnly, setMarketOnly] = useState(false),
    [activityOnly, setActivityOnly] = useState(false),
    [alertsOnly, setAlertsOnly] = useState(false),
    [limit, setLimit] = useState(10);
  const { polling, timezone } = useTerminalPreferences();
  const loadMatches = useServerFn(readTerminalMatchesForView);
  const loadRanking = useServerFn(readTerminalMatchRankingForView);
  const loadClaims = useServerFn(readTerminalClaimsForView);
  const loadTrades = useServerFn(readTerminalDashboardTrades);
  const loadAlerts = useServerFn(readTerminalDashboardAlerts);
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const query = useQuery({
    queryKey: status === "all" ? [...terminalKeys.all, "monitored-all-statuses"] : terminalKeys.matches(status),
    queryFn: async () => JSON.parse(await loadMatches({ data: { status } })) as Awaited<ReturnType<typeof readMatches>>,
    ...options,
  });
  const anomalies = useQuery({
    queryKey: terminalKeys.anomalies(100),
    queryFn: async () => JSON.parse(await loadRanking()) as Awaited<ReturnType<typeof readAnomalyRanking>>,
    ...options,
  });
  const trades = useQuery({
    queryKey: terminalKeys.trades,
    queryFn: async () => JSON.parse(await loadTrades()) as Awaited<ReturnType<typeof readRecentWalletTrades>>,
    ...options,
  });
  const alerts = useQuery({
    queryKey: [...terminalKeys.all, "individual-alerts"],
    queryFn: async () => JSON.parse(await loadAlerts()) as Awaited<ReturnType<typeof readIndividualTerminalAnomalies>>,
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
    queryFn: async () => JSON.parse(await loadClaims({ data: { conditionIds: conditions } })) as Awaited<ReturnType<typeof readConditionClaims>>,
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
  const marketNames = new Map((claims.data ?? []).map(link => [conditionKey(link.condition_id), link.market_name]));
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
    <div className="space-y-5">
      <TerminalPageIntro icon={Swords} eyebrow="Agenda e contexto das partidas"
        title="Partidas Monitoradas"
        description="Quais jogos têm mercados verificados, movimentações relevantes e alertas? Veja o placar quando a fonte informar, compare os resultados e abra a análise com um clique."
      />
      <TerminalExplain title="O que significa “monitorada”?">
        A partida veio da agenda esportiva; “mercado vinculado” exige comprovação de identidade na Polymarket.
        Alertas e operações só aparecem quando há registros na janela consultada. A falta de dados não é evidência de inatividade.
      </TerminalExplain>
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
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <TerminalStat label="Partidas na seleção" value={query.isSuccess ? matches.length : "—"}
          footnote="Após os filtros de status, equipe e torneio." icon={CalendarDays}/>
        <TerminalStat label="Com mercado identificado" value={claimsReady
          ? matches.filter(m => proofs.get(m.id)?.market.state === "present").length : "—"}
          footnote="Vínculo exato do mercado com a partida." icon={Trophy}/>
        <TerminalStat label="Com atividade observada" value={trades.isSuccess && claimsReady
          ? matches.filter(m => proofs.get(m.id)?.activity.state === "present").length : "—"}
          footnote="Pelo menos uma operação na amostra das últimas 24h." icon={Activity}/>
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
      <details className="rounded-2xl border border-border/70 bg-card/40 p-4">
        <summary className="cursor-pointer text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          Filtros avançados e verificação
        </summary>
        <div className="mt-4 flex flex-wrap gap-3">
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
        </div>
        <div className="mt-4">
      <div className="flex flex-wrap gap-4">
        {checkbox("Com mercado vinculado", marketOnly, setMarketOnly)}
        {checkbox("Com movimentação (24h)", activityOnly, setActivityOnly)}
        {checkbox("Com alertas no recorte", alertsOnly, setAlertsOnly)}
      </div>
        </div>
        <div className="mt-4">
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
        </div>
      </details>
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
      {query.isSuccess && !matches.length && !loadingProofs && (
        <TerminalEmpty title="Nenhuma partida corresponde aos filtros">
          Experimente “Todas” ou desative os filtros de movimentação e alertas. Pode haver partidas fora do limite de consulta.
        </TerminalEmpty>
      )}
      <div id="matches-list" className="grid gap-4">
        {matches.slice(0, limit).map((match) => {
          const proof = proofs.get(match.id)!;
          const firstMarket = proof.market.state === "present" ? proof.market.conditions[0] : undefined;
          const sample = firstMarket && trades.isSuccess && !trades.isError
            ? projectLiveMarket(trades.data ?? [], firstMarket.conditionId, Date.parse(asOf), [])
            : null;
          const leading = sample?.windows[2]?.leaders[0];
          return (
            <article key={match.id} className={friendlyCard}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={match.status === "live" ? "destructive" : "outline"}>
                  {terminalStatus(match.status)}
                </Badge>
                <span>{match.tournaments?.name || "Torneio não informado"}</span>
                <span>· {match.format || "Formato não informado"}</span>
                <span>· {terminalDate(match.scheduled_at, timezone)}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold leading-snug">
                  <MatchLink id={match.id}>
                    <span>{match.team1?.name || "Equipe não vinculada"}</span> vs{" "}
                    <span>{match.team2?.name || "Equipe não vinculada"}</span>
                  </MatchLink>
                </h2>
                {match.team1_score != null && match.team2_score != null && (
                  <span className="rounded-xl bg-muted/40 px-4 py-2 text-2xl font-black tabular-nums">
                    {match.team1_score} : {match.team2_score}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {proof.market.state === "present"
                  ? `${proof.market.conditions.length} mercado(s) verificado(s) nesta partida`
                  : proof.market.state === "conflict"
                    ? "Conflito nos vínculos de mercado, sem atribuição confirmada."
                    : "Ainda sem mercado comprovado neste recorte."}
              </p>
              {firstMarket && (
                <div className="mt-4 space-y-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-400">
                        Compras observadas · últimos 15 min
                      </p>
                      <p className="mt-1 break-words text-lg font-bold">
                        {leading ? leading.name : "Sem liderança de compras verificável"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {leading
                          ? `${leading.percent.toFixed(0)}% das compras do recorte · ${terminalMoney(leading.usd)}`
                          : trades.isPending ? "Consultando operações…" : trades.isError
                            ? "Consulta indisponível" : "Sem volume verificável por resultado"}
                      </p>
                    </div>
                    <p className="max-w-60 truncate text-xs text-muted-foreground">
                      {marketNames.get(conditionKey(firstMarket.conditionId)) || "Mercado confirmado"}
                    </p>
                  </div>
                  {sample && (
                    <div className="grid gap-2 sm:grid-cols-3" aria-label="Movimentação de compras por intervalo">
                      {sample.windows.map((window) => {
                        const lead = window.leaders[0];
                        return (
                          <div key={window.minutes} className="rounded-lg border border-border/60 bg-background/40 p-2.5">
                            <p className="text-xs text-muted-foreground">Últimos {window.minutes} min</p>
                            <p className="mt-1 truncate text-xs font-semibold">
                              {lead ? `${lead.name}: ${lead.percent.toFixed(0)}%` : "Sem proporção"}
                            </p>
                            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                              role="img" aria-label={lead
                                ? `${lead.name} tem ${lead.percent.toFixed(0)}% das compras observadas`
                                : "Porcentagem indisponível"}>
                              {lead && <div className="h-full bg-emerald-400" style={{ width: `${lead.percent}%` }} />}
                            </div>
                            <p className="mt-2 text-xs text-muted-foreground">
                              {window.buyUsd === null ? "Volume incompleto" : terminalMoney(window.buyUsd)}
                              {" · "}{window.buyCount} compras
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Recorte parcial de operações registradas: os valores não são cotações atuais nem confirmação de manipulação.
                  </p>
                </div>
              )}
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                <div className={friendlySubcard}>
                  <p className="text-xs text-muted-foreground">Operações observadas · 24h</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {proof.activity.state === "unknown" ? "—" : proof.activity.count}
                  </p>
                </div>
                <div className={friendlySubcard}>
                  <p className="text-xs text-muted-foreground">Alertas registrados</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {proof.alerts.state === "unknown" ? "—" : proof.alerts.count}
                  </p>
                </div>
                <div className={friendlySubcard}>
                  <p className="text-xs text-muted-foreground">Pontuação da partida</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">
                    {scores.has(match.id) ? `${scores.get(match.id)}/100` : "—"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Não é chance de vitória</p>
                </div>
              </div>
              {proof.market.conditions.length > 0 && (
                <div className="mt-3 rounded-xl border border-border/60 p-3 text-sm">
                  <p className="mb-2 font-semibold">Mercados que podemos identificar</p>
                  <ul className="space-y-2">
                    {proof.market.conditions.slice(0, 3).map(link => {
                      const name = marketNames.get(conditionKey(link.conditionId));
                      return (
                        <li key={link.conditionId} className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">{name || "Mercado confirmado, nome não carregado"}</p>
                            <p className="text-xs text-muted-foreground">
                              {name ? recordedMarketKind(name) : `ID ${terminalShortId(link.conditionId)}`}
                            </p>
                          </div>
                          <Link to="/pro-terminal/market-flow" hash={`market-${link.conditionId}`}
                            className="text-sm font-semibold text-sky-300 hover:underline">Ver fluxo</Link>
                        </li>
                      );
                    })}
                  </ul>
                  {proof.market.conditions.length > 3 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      +{proof.market.conditions.length - 3} mercados vinculados. Abra a análise para mais informações.
                    </p>
                  )}
                </div>
              )}
              <details className="mt-3 rounded-xl border border-border/60 p-3 text-sm">
                <summary className="cursor-pointer font-semibold">Ver origem dos dados, limites e vínculos</summary>
                <div className="mt-3">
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
                </div>
              </details>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-4">
                <Link to="/pro-terminal/matches/$matchId" params={{matchId: match.id}}
                  className={friendlyAction}>
                  Entender esta partida <ArrowRight className="size-3.5"/>
                </Link>
                {proof.market.conditions[0] && (
                  <Link to="/pro-terminal/market-flow"
                    hash={`market-${proof.market.conditions[0].conditionId}`}
                    className={friendlyAction}>Ver fluxo do mercado</Link>
                )}
              </div>
            </article>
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
