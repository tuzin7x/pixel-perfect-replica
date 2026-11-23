import { conditionKey } from "@/lib/terminal-market-links";
import { anomalyLabels } from "@/features/terminal/lib/terminal-anomalies";
import { terminalMoney, terminalPercent } from "@/lib/pro-terminal-view";

export type TimelineMap = {
  id: string;
  match_id: string;
  confirmed: boolean;
  fetched_at: string | null;
  team1_score: number | null;
  team2_score: number | null;
  map: { display_name: string } | null;
};
export type TimelineTrade = {
  id: string;
  condition_id: string;
  timestamp: string;
  side: string;
  outcome: string;
  value_usd: number | null;
  received_at: string;
  created_at: string;
};
export type TimelineAlert = {
  id: string;
  condition_id: string | null;
  match_id: string | null;
  detected_at: string;
  created_at: string;
  anomaly_type: string;
  score: number | null;
};
export type TimelineMarket = {
  conditionId: string;
  history: readonly {
    at: string;
    midpoint1: number | null;
    midpoint2: number | null;
    tradeable: boolean;
  }[];
};
type TimelineEvent = {
  id: string;
  at: string;
  time: number;
  kind: "planned" | "map" | "trade" | "alert" | "tick";
  title: string;
  detail: string;
};
export type MatchTimelineInput = {
  matchId: string;
  scheduledAt?: string | null | undefined;
  conditions: readonly string[];
  asOf: number;
  maps?: readonly TimelineMap[] | undefined;
  trades?: readonly TimelineTrade[] | undefined;
  alerts?: readonly TimelineAlert[] | undefined;
  market: TimelineMarket | null;
};
const observedBy = (value: string | null | undefined, asOf: number) =>
  Number.isFinite(Date.parse(value ?? "")) && Date.parse(value!) <= asOf;
const midpoint = (value: number | null) =>
  value != null && Number.isFinite(value) && 0 < value && value < 1 ? value : null;

/** Projects stored observations only. A map's fetch time is not its start/end time. */
export function projectMatchTimeline(input: MatchTimelineInput) {
  const events = new Map<string, TimelineEvent>();
  const conditions = new Set(
    input.conditions.map(conditionKey).filter((id) => /^0x[0-9a-f]{64}$/.test(id)),
  );
  const linked = (condition: string | null) =>
    !!condition && conditions.has(conditionKey(condition));
  const add = (event: Omit<TimelineEvent, "time">) =>
    events.set(event.id, { ...event, time: Date.parse(event.at) });
  let undatedMaps = 0;
  if (Number.isFinite(Date.parse(input.scheduledAt ?? "")))
    add({
      id: `planned:${input.matchId}`,
      at: input.scheduledAt!,
      kind: "planned",
      title: "Horário agendado da série",
      detail: "Planejado na fixture. Esse horário não confirma o início da partida.",
    });
  for (const row of input.maps ?? []) {
    if (row.match_id !== input.matchId || !row.confirmed || !row.map) continue;
    if (!Number.isFinite(Date.parse(row.fetched_at ?? ""))) {
      undatedMaps++;
      continue;
    }
    if (!observedBy(row.fetched_at, input.asOf)) continue;
    const score = [row.team1_score, row.team2_score].every(
      (value) => value != null && Number.isSafeInteger(value) && value >= 0,
    )
      ? `Placar observado ${row.team1_score} × ${row.team2_score}.`
      : "Sem placar confirmado nesta observação.";
    add({
      id: `map:${row.id}`,
      at: row.fetched_at!,
      kind: "map",
      title: `Mapa observado: ${row.map.display_name}`,
      detail: score,
    });
  }
  for (const row of input.trades ?? []) {
    if (
      !linked(row.condition_id) ||
      !observedBy(row.timestamp, input.asOf) ||
      !observedBy(row.received_at, input.asOf) ||
      !observedBy(row.created_at, input.asOf) ||
      Date.parse(row.timestamp) > Date.parse(row.received_at) ||
      Date.parse(row.timestamp) > Date.parse(row.created_at) ||
      !["BUY", "SELL"].includes(row.side)
    )
      continue;
    add({
      id: `trade:${row.id}`,
      at: row.timestamp,
      kind: "trade",
      title: row.side === "BUY" ? "Compra registrada" : "Venda registrada",
      detail: `${row.outcome || "Resultado não informado"} · ${terminalMoney(row.value_usd)}`,
    });
  }
  for (const row of input.alerts ?? []) {
    if (
      !linked(row.condition_id) ||
      (row.match_id && row.match_id !== input.matchId) ||
      !observedBy(row.detected_at, input.asOf) ||
      !observedBy(row.created_at, input.asOf)
    )
      continue;
    add({
      id: `alert:${row.id}`,
      at: row.detected_at,
      kind: "alert",
      title: `Alerta registrado: ${anomalyLabels[row.anomaly_type] ?? "Tipo não informado"}`,
      detail:
        row.score != null && Number.isFinite(row.score)
          ? `Pontuação registrada ${row.score}/100.`
          : "Pontuação não informada.",
    });
  }
  if (input.market && linked(input.market.conditionId)) {
    for (const row of input.market.history) {
      if (!observedBy(row.at, input.asOf)) continue;
      const first = midpoint(row.midpoint1),
        second = midpoint(row.midpoint2);
      add({
        id: `tick:${Date.parse(row.at)}:${first}:${second}:${row.tradeable}`,
        at: row.at,
        kind: "tick",
        title: "Linha Polymarket observada",
        detail: `${terminalPercent(first)} / ${terminalPercent(second)} (equipes 1 e 2) · ${row.tradeable ? "Livro marcado como negociável" : "Livro sem negociação confirmada"}`,
      });
    }
  }
  return {
    events: [...events.values()].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id)),
    undatedMaps,
  };
}
