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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-black"><Lightbulb className="size-6 text-amber-300" aria-hidden="true" /> Sinais</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Um <b className="text-foreground">sinal</b> aparece quando o preço de um time muda muito de repente, porque muita gente comprou o mesmo lado ao mesmo tempo. Cada cartão diz em qual time foi, quanto a chance mudou e a odd. Não é previsão de quem vai ganhar.</p>
        </div>
        <Link to="/pro-terminal/signals/validation" className={friendlyAction}>
          Acertos e erros dos sinais <ArrowUpRight className="size-3.5"/>
        </Link>
      </div>
      {query.data?.status === "unavailable" && (
        <p role="status" className="text-sm text-muted-foreground">
          Armazenamento dos sinais ainda indisponível neste ambiente.
        </p>
      )}
      {data && (
        <div className="flex flex-wrap items-center gap-3">
          <TerminalSelect label="Período" value={period} onChange={setPeriod}>
            <option value="all">Tudo</option>
            <option value="7">7 dias</option>
            <option value="30">30 dias</option>
          </TerminalSelect>
          <TerminalSelect label="Mostrar" value={score} onChange={setScore}>
            <option value="70">Todos os sinais</option>
            <option value="85">Só os mais fortes</option>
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
      <ul className="space-y-2">
      {rows.map(signal => {
        const rawPrice = terminalNumber(signal.book_price);
        const priceOk = rawPrice != null && rawPrice > 0 && rawPrice < 1;
        const isTeam1 = signal.selected_team_id === signal.team1_id;
        const open = terminalNumber(isTeam1 ? signal.opening_team1_mid : signal.opening_team2_mid);
        const now = terminalNumber(isTeam1 ? signal.quote_team1_mid : signal.quote_team2_mid);
        const move = open != null && now != null ? Math.round((now - open) * 100) : null;
        const status = signal.fixture?.status;
        const up = move == null || move >= 0;
        const strength = signal.score >= 90 ? "muito forte" : signal.score >= 80 ? "forte" : "moderado";
        const team = signal.outcome || "time não identificado";
        return (
          <li key={signal.condition_id} className={"overflow-hidden rounded-xl border bg-card/70 " + (up ? "border-emerald-500/30" : "border-rose-500/30")}>
            <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    <MatchLink id={signal.match_id}>
                      {signal.fixture?.team1 && signal.fixture.team2 ? `${signal.fixture.team1} x ${signal.fixture.team2}` : "Abrir partida"}
                    </MatchLink>
                  </span>
                  {status && <Badge variant="outline" className={status === "live" ? "border-red-500/50 text-red-300" : ""}>{terminalStatus(status)}</Badge>}
                  <span>{terminalDate(signal.recorded_at, timezone)}</span>
                </p>
                {/* Plain language (owner 2026-11-23: "não consigo entender nada"). */}
                <p className="text-lg font-black leading-snug">
                  {up ? "📈" : "📉"} O mercado passou a apostar {up ? "em" : "contra"} <span className={up ? "text-emerald-300" : "text-rose-300"}>{team}</span>
                </p>
                {open != null && now != null ? (
                  <p className="text-sm">
                    A chance que o mercado dá para {team} foi de <b>{Math.round(open * 100)}%</b> para <b>{Math.round(now * 100)}%</b>
                    {move != null && <> ({up ? "subiu" : "caiu"} <b>{Math.abs(move)}</b> pontos)</>}.
                    {priceOk && <> Odd agora: <b>{(1 / rawPrice!).toFixed(2).replace(".", ",")}</b>.</>}
                  </p>
                ) : priceOk ? <p className="text-sm">Odd no sinal: <b>{(1 / rawPrice!).toFixed(2).replace(".", ",")}</b>.</p> : null}
                <p className="text-xs text-muted-foreground">
                  Sinal <b className="text-foreground">{strength}</b>: muita gente comprou {team} em pouco tempo e o preço {up ? "subiu" : "caiu"}. Mostra para onde o dinheiro foi, não quem vai ganhar.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 md:flex-col md:items-stretch">
                <button type="button" className="min-h-9 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted" aria-expanded={opened === signal.condition_id}
                  onClick={() => setOpened(id => id === signal.condition_id ? null : signal.condition_id)}>
                  {opened === signal.condition_id ? "Fechar" : "Quem apostou depois"}
                </button>
                <a className="min-h-9 rounded-lg border border-border px-3 py-2 text-center text-sm font-semibold hover:bg-muted" href={signal.source_url} target="_blank" rel="noopener noreferrer">Ver na Polymarket ↗</a>
              </div>
            </div>
            {opened === signal.condition_id && (
              <div className="border-t border-border/50 p-3"><MoneyMove key={signal.condition_id} condition={signal.condition_id} timezone={timezone}/></div>
            )}
          </li>
        );
      })}
      </ul>
    </section>
  );
}
