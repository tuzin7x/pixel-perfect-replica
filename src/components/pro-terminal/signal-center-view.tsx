import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  inspectTerminalMoneyMove,
  listTerminalSignals,
  recordTerminalSignal,
} from "@/lib/terminal-signals.functions";
import {
  terminalKeys,
  terminalMoney,
  terminalPercent,
  terminalShortId,
} from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  MatchLink,
  TerminalSelect,
  TerminalState,
  terminalDate,
  terminalStatus,
} from "./terminal-shared";

const ledgerKey = [...terminalKeys.all, "signals"] as const;
const outcomes = {
  recorded: "Primeiro sinal registrado.",
  already_recorded: "Este mercado já tem um primeiro sinal.",
  disabled: "Captura desativada neste ambiente.",
  unavailable: "Armazenamento dos sinais indisponível.",
  ineligible: "Partida fora da janela pré-jogo.",
  unlinked: "Vínculo de mercado indisponível para a partida.",
  conflict: "Condição associada a uma partida diferente.",
  unobserved: "Falta uma variação elegível com cotação recente.",
  refused: "Banco recusou a gravação. Atualize a observação.",
} as const;

function MoneyMove({ condition, timezone }: { condition: string; timezone: string }) {
  const [limit, setLimit] = useState(12);
  const inspect = useServerFn(inspectTerminalMoneyMove);
  const query = useQuery({
    queryKey: [...ledgerKey, "moves", condition],
    queryFn: () => inspect({ data: { condition } }),
    staleTime: 30_000,
    meta: { persist: false },
  });
  const data = !query.isError && query.data?.status === "ready" ? query.data : null;
  const events = [
    ...(data?.trades ?? []).map((trade) => ({
      key: `trade-${trade.id}`,
      at: trade.timestamp,
      text: `${trade.side === "BUY" ? "Compra" : "Venda"} · ${trade.outcome} · ${terminalMoney(trade.value_usd)}`,
    })),
    ...(data?.quotes ?? []).map((quote) => ({
      key: `tick-${quote.id}`,
      at: quote.observed_at,
      text: quote.tradeable
        ? `Cotação pré-jogo · lado 1 ${terminalPercent(quote.team1_ask)} · lado 2 ${terminalPercent(quote.team2_ask)}`
        : "Livro sem cotação elegível",
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Money Move</h3>
        <Button
          size="sm"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Atualizar movimentos
        </Button>
      </div>
      <TerminalState
        loading={query.isPending}
        error={query.isError || (!!query.data && query.data.status !== "ready")}
        empty={!!data && events.length === 0}
        noun="movimentações após o sinal"
      />
      {data?.limited && (
        <p className="text-xs text-muted-foreground">
          Exibindo o recorte mais recente de até 100 operações e 60 cotações.
        </p>
      )}
      {!!events.length && (
        <ul className="divide-y text-sm">
          {events.slice(0, limit).map((event) => (
            <li key={event.key} className="py-2">
              <time dateTime={event.at} className="mr-3 text-xs text-muted-foreground">
                {terminalDate(event.at, timezone)}
              </time>
              {event.text}
            </li>
          ))}
        </ul>
      )}
      {events.length > limit && (
        <Button size="sm" variant="outline" onClick={() => setLimit((n) => n + 12)}>
          Ver mais movimentos
        </Button>
      )}
    </div>
  );
}

export function SignalCenterView({ matchId }: { matchId?: string | undefined }) {
  const [period, setPeriod] = useState("all");
  const [score, setScore] = useState("70");
  const [opened, setOpened] = useState<string | null>(null);
  const { timezone } = useTerminalPreferences();
  const client = useQueryClient();
  const list = useServerFn(listTerminalSignals);
  const record = useServerFn(recordTerminalSignal);
  const query = useQuery({
    queryKey: ledgerKey,
    queryFn: () => list(),
    staleTime: 30_000,
    meta: { persist: false },
  });
  const save = useMutation({
    mutationFn: (id: string) => record({ data: { matchId: id } }),
    onSuccess: (result) => {
      if (result.status === "recorded" || result.status === "already_recorded")
        void client.invalidateQueries({ queryKey: ledgerKey });
    },
  });
  const data = !query.isError && query.data?.status === "ready" ? query.data : null;
  const cutoff = period === "all" ? -Infinity : Date.now() - Number(period) * 86_400_000;
  const rows = (data?.signals ?? []).filter(
    (signal) =>
      (!matchId || signal.match_id === matchId) &&
      signal.score >= Number(score) &&
      Date.parse(signal.recorded_at) >= cutoff,
  );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Signal Center</h1>
        <Link
          className="text-sm text-primary hover:underline"
          to="/pro-terminal/signals/validation"
        >
          Avaliação dos sinais
        </Link>
      </div>
      <p className="text-sm text-muted-foreground">
        Primeiras observações experimentais de preço pré-jogo por mercado.
      </p>
      {query.data?.status === "unavailable" && (
        <p role="status" className="text-sm text-muted-foreground">
          Armazenamento dos sinais ainda indisponível neste ambiente.
        </p>
      )}
      {data && (
        <div className="flex flex-wrap items-center gap-3">
          <TerminalSelect label="Período" value={period} onChange={setPeriod}>
            <option value="all">Recorte disponível</option>
            <option value="7">7 dias</option>
            <option value="30">30 dias</option>
          </TerminalSelect>
          <TerminalSelect label="Intensidade mínima" value={score} onChange={setScore}>
            <option value="70">70</option>
            <option value="85">85</option>
          </TerminalSelect>
          {matchId && (
            <Link className="text-sm text-primary hover:underline" to="/pro-terminal/signals">
              Todas as partidas
            </Link>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Atualizar
          </Button>
        </div>
      )}
      {data?.captureEnabled && matchId && (
        <Button disabled={save.isPending} onClick={() => save.mutate(matchId)}>
          Registrar primeiro sinal
        </Button>
      )}
      {data && !data.captureEnabled && (
        <p className="text-sm text-muted-foreground">Captura desativada neste ambiente.</p>
      )}
      {data?.captureEnabled && !matchId && (
        <Link className="text-sm text-primary hover:underline" to="/pro-terminal/matches">
          Escolher uma partida em Partidas
        </Link>
      )}
      {save.data && save.variables === matchId && (
        <p role="status" className="text-sm">
          {outcomes[save.data.status]}
        </p>
      )}
      {save.isError && save.variables === matchId && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível registrar a observação.
        </p>
      )}
      <TerminalState
        loading={query.isPending}
        error={query.isError}
        empty={!!data && rows.length === 0}
        noun="sinais registrados"
      />
      {data?.limited && (
        <p className="text-xs text-muted-foreground">
          Filtros aplicados aos 50 sinais mais recentes.
        </p>
      )}
      {rows.map((signal) => (
        <Card className="space-y-3 p-4" key={signal.condition_id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <MatchLink id={signal.match_id}>
              {signal.fixture?.team1 && signal.fixture.team2
                ? `${signal.fixture.team1} vs ${signal.fixture.team2}`
                : "Ver partida"}
            </MatchLink>
            {signal.fixture && (
              <Badge variant="outline">{terminalStatus(signal.fixture.status)}</Badge>
            )}
          </div>
          <p className="text-sm">
            <strong>{signal.outcome}</strong> · {terminalMoney(signal.book_price)} na melhor venda ·{" "}
            {signal.score}/100
          </p>
          <p className="text-xs text-muted-foreground">
            Registrado em {terminalDate(signal.recorded_at, timezone)} · {signal.rule_version}
          </p>
          <details className="text-sm">
            <summary className="cursor-pointer">Evidências da linha</summary>
            <p className="text-xs text-muted-foreground">
              Abertura {terminalPercent(signal.opening_team1_mid)} /{" "}
              {terminalPercent(signal.opening_team2_mid)} · leitura{" "}
              {terminalPercent(signal.quote_team1_mid)} / {terminalPercent(signal.quote_team2_mid)}
            </p>
            <p className="text-xs text-muted-foreground">
              Ticks {signal.opening_tick_id} e {signal.quote_tick_id} · condição{" "}
              {terminalShortId(signal.condition_id)}
            </p>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <a
              className="text-sm text-primary hover:underline"
              href={signal.source_url}
              target="_blank"
              rel="noreferrer"
            >
              Mercado na Polymarket
            </a>
            <Button
              size="sm"
              variant="outline"
              aria-expanded={opened === signal.condition_id}
              onClick={() =>
                setOpened((id) => (id === signal.condition_id ? null : signal.condition_id))
              }
            >
              {opened === signal.condition_id ? "Fechar movimentos" : "Ver movimentos"}
            </Button>
          </div>
          {opened === signal.condition_id && (
            <MoneyMove
              key={signal.condition_id}
              condition={signal.condition_id}
              timezone={timezone}
            />
          )}
        </Card>
      ))}
    </section>
  );
}
