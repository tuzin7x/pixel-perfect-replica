import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ArrowRight, ArrowUpRight, Lightbulb, ShieldAlert } from "lucide-react";
import { TerminalPageIntro, TerminalExplain, TerminalEmpty, friendlyCard, friendlySubcard, friendlyAction } from "./terminal-friendly";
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
  terminalNumber,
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
  const { timezone, polling } = useTerminalPreferences();
  const client = useQueryClient();
  const list = useServerFn(listTerminalSignals);
  const record = useServerFn(recordTerminalSignal);
  const query = useQuery({
    queryKey: ledgerKey,
    queryFn: () => list(),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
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
    <section className="space-y-5">
      <TerminalPageIntro icon={Lightbulb} eyebrow="Sinais em avaliação"
        title="Signal Center"
        description="Aqui você acompanha sinais que foram realmente registrados antes de uma partida, com o lado observado, o preço da fonte e evidências. A ausência de sinal não significa oportunidade perdida."
        actions={
          <Link to="/pro-terminal/signals/validation" className={friendlyAction}>
            Ver histórico e desempenho <ArrowUpRight className="size-3.5"/>
          </Link>
        }
      />
      <TerminalExplain title="Como interpretar os sinais experimentais" variant="attention">
        Um sinal experimental registra comportamento observado, não a chance de vitória.
        Preço de mercado e pontuação de anomalia não substituem previsão calibrada.
        Sem avaliação temporal validada, o sistema não declara acerto provável.
      </TerminalExplain>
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
          <div className="space-y-1">
            <p className="flex items-center gap-2 font-semibold"><ShieldAlert className="size-4 text-amber-300"/> Captura automática desligada</p>
            <p className="text-sm text-muted-foreground">
              O banco está pronto, mas não estamos gravando sinais novos automaticamente. Os registros existentes,
              quando houver, continuam disponíveis para verificação.
            </p>
          </div>
          <Link to="/pro-terminal/matches" className={friendlyAction}>
            Ver partidas sob observação <ArrowRight className="size-3.5"/>
          </Link>
        </div>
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
      <TerminalState loading={query.isPending} error={query.isError} empty={false}
        noun="sinais registrados" />
      {data && rows.length === 0 && (
        <TerminalEmpty title="Nenhum sinal registrado neste filtro">
          Ainda não há evidência suficiente para apresentar um lado como sinal experimental.
          Você pode acompanhar o fluxo real dos mercados e verificar o histórico, sem recomendações inventadas.
          {data.limited && " Os filtros cobrem apenas os registros retornados pela fonte."}
        </TerminalEmpty>
      )}
      {data?.limited && (
        <p className="text-xs text-muted-foreground">
          Filtros aplicados aos 50 sinais mais recentes.
        </p>
      )}
      {rows.map(signal => {
        const rawPrice = terminalNumber(signal.book_price);
        const priceCents = rawPrice != null && rawPrice >= 0 && rawPrice <= 1
          ? `${(rawPrice * 100).toFixed(1)}¢` : "Não verificado";
        return (
          <article className={friendlyCard} key={signal.condition_id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Primeira observação registrada</p>
                <h2 className="text-lg font-bold">
                  Sinal experimental: {signal.outcome || "resultado não identificado"}
                </h2>
                <p className="text-sm text-muted-foreground">
                  <MatchLink id={signal.match_id}>
                    {signal.fixture?.team1 && signal.fixture.team2
                      ? `${signal.fixture.team1} vs ${signal.fixture.team2}`
                      : "Abrir partida vinculada"}
                  </MatchLink>
                  {" · "}Observado em {terminalDate(signal.recorded_at, timezone)}
                </p>
              </div>
              {signal.fixture && <Badge variant="outline">{terminalStatus(signal.fixture.status)}</Badge>}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className={friendlySubcard}>
                <p className="text-xs text-muted-foreground">Resultado acompanhado</p>
                <p className="mt-1 text-lg font-bold">{signal.outcome || "Não identificado"}</p>
              </div>
              <div className={friendlySubcard}>
                <p className="text-xs text-muted-foreground">Preço de venda disponível na fonte</p>
                <p className="mt-1 text-lg font-bold tabular-nums">{priceCents}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Preço de oferta na captura, não cotação atual nem preço justo
                </p>
              </div>
              <div className={friendlySubcard}>
                <p className="text-xs text-muted-foreground">Pontuação da regra</p>
                <p className="mt-1 text-lg font-bold tabular-nums">{signal.score}/100</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Intensidade observada, não chance de ganhar
                </p>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-border/65 bg-background/50 p-3 text-sm">
              <p className="font-semibold">Por que esta observação apareceu?</p>
              <p className="mt-1 text-muted-foreground">
                A regra registrou um movimento entre a cotação inicial e uma nova leitura antes
                da partida. Confira os preços abaixo; isso não comprova vantagem contra o mercado.
              </p>
              <details className="mt-3 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold text-foreground">Ver preços usados e evidência técnica</summary>
                <p className="mt-2">
                  Abertura: {terminalPercent(signal.opening_team1_mid)} / {terminalPercent(signal.opening_team2_mid)}.
                  Leitura: {terminalPercent(signal.quote_team1_mid)} / {terminalPercent(signal.quote_team2_mid)}.
                </p>
                <p className="mt-1">
                  Ticks {signal.opening_tick_id} e {signal.quote_tick_id} · Condição {terminalShortId(signal.condition_id)}
                  {" · "}Regra {signal.rule_version}
                </p>
              </details>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <MatchLink id={signal.match_id}>Abrir análise da partida</MatchLink>
              <a className={friendlyAction} href={signal.source_url} target="_blank" rel="noopener noreferrer">
                Ver mercado na Polymarket <ArrowUpRight className="size-3.5"/>
              </a>
              <Button size="sm" variant="outline" aria-expanded={opened === signal.condition_id}
                onClick={() => setOpened(id => id === signal.condition_id ? null : signal.condition_id)}>
                {opened === signal.condition_id ? "Fechar operações" : "Ver operações após o sinal"}
              </Button>
            </div>
            {opened === signal.condition_id && (
              <MoneyMove key={signal.condition_id} condition={signal.condition_id} timezone={timezone}/>
            )}
          </article>
        );
      })}
    </section>
  );
}
