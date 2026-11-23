import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { terminalDate } from "./terminal-shared";
import { projectMatchTimeline, type MatchTimelineInput } from "./match-timeline-data";

type SourceState = "ready" | "loading" | "error" | "unlinked";
export function MatchTimeline({
  timezone,
  inspected,
  sources,
  ...input
}: MatchTimelineInput & {
  timezone: string;
  inspected: boolean;
  sources: { maps: SourceState; trades: SourceState; alerts: SourceState; links: SourceState };
}) {
  const [limit, setLimit] = useState(12);
  const { matchId, scheduledAt, conditions, asOf, maps, trades, alerts, market } = input;
  const projection = useMemo(
    () =>
      projectMatchTimeline({
        matchId,
        scheduledAt,
        conditions: sources.links === "ready" ? conditions : [],
        asOf,
        maps: sources.maps === "ready" ? maps : undefined,
        trades: sources.trades === "ready" ? trades : undefined,
        alerts: sources.alerts === "ready" ? alerts : undefined,
        market: sources.links === "ready" ? market : null,
      }),
    [
      matchId,
      scheduledAt,
      conditions,
      asOf,
      maps,
      trades,
      alerts,
      market,
      sources.maps,
      sources.trades,
      sources.alerts,
      sources.links,
    ],
  );
  const observed = projection.events.some((event) => event.kind !== "planned");
  const sourceNames = {
    maps: "mapas",
    trades: "negociações",
    alerts: "alertas",
    links: "vínculos",
  };
  const labels = {
    planned: "Agendado",
    map: "Coleta",
    trade: "Negociação",
    alert: "Detecção",
    tick: "Preço",
  };
  return (
    <Card className="space-y-3 p-4" role="region" aria-label="Linha do tempo da partida">
      <h3 className="font-semibold">Linha do tempo da partida</h3>
      <p className="text-xs text-muted-foreground">
        {asOf > 0 && Number.isFinite(asOf)
          ? `Observações até ${terminalDate(new Date(asOf).toISOString(), timezone)}.`
          : "Horário do recorte indisponível."}{" "}
        Até 200 negociações por mercado (máximo 10 mercados), 100 alertas não resolvidos e 60
        observações recentes de preço. Histórico parcial dos registros carregados.
      </p>
      <p className="text-xs text-muted-foreground">
        Mapas usam o instante da coleta disponível, sem horário de início ou fim confirmado.
        Detecções são alertas registrados, sem comprovação de manipulação.
      </p>
      {Object.entries(sources).map(([source, state]) =>
        state === "error" ? (
          <p key={source} role="alert" className="text-sm text-destructive">
            Não foi possível atualizar {sourceNames[source as keyof typeof sourceNames]}. Essa fonte
            está indisponível na linha do tempo.
          </p>
        ) : state === "loading" ? (
          <p key={source} role="status" className="text-sm text-muted-foreground">
            Carregando {sourceNames[source as keyof typeof sourceNames]} para a linha do tempo…
          </p>
        ) : null,
      )}
      {sources.trades === "unlinked" && (
        <p className="text-sm text-muted-foreground">
          Sem condição com vínculo vigente para exibir atividade de mercado.
        </p>
      )}
      {!inspected ? (
        <p className="text-sm text-muted-foreground">
          Consulte evidências para incorporar os ticks armazenados ao recorte.
        </p>
      ) : (
        !projection.events.some((event) => event.kind === "tick") && (
          <p className="text-sm text-muted-foreground">
            Nenhum tick elegível com vínculo vigente confirmado nesta consulta.
          </p>
        )
      )}
      {inspected && (
        <p className="text-xs text-muted-foreground">
          Uma nova consulta de evidências atualiza o corte desta linha do tempo.
        </p>
      )}
      {projection.undatedMaps > 0 && (
        <p className="text-sm text-muted-foreground">
          {projection.undatedMaps} mapa(s) sem horário de coleta válido permanecem fora da
          cronologia.
        </p>
      )}
      {!observed && (
        <p className="text-sm text-muted-foreground">
          Nenhuma ocorrência datada e vinculada disponível neste recorte.
        </p>
      )}
      <ol aria-label="Eventos da partida" className="space-y-3 border-l pl-4">
        {projection.events.slice(0, limit).map((event) => (
          <li key={event.id} data-event-kind={event.kind} className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="rounded border px-2 py-0.5 text-xs">{labels[event.kind]}</span>
              <time dateTime={event.at} className="text-xs text-muted-foreground">
                {terminalDate(event.at, timezone)}
              </time>
            </div>
            <p className="font-medium">{event.title}</p>
            <p className="text-xs text-muted-foreground">{event.detail}</p>
          </li>
        ))}
      </ol>
      {projection.events.length > limit && (
        <Button size="sm" variant="outline" onClick={() => setLimit((current) => current + 12)}>
          Exibir mais eventos ({projection.events.length - limit})
        </Button>
      )}
    </Card>
  );
}
