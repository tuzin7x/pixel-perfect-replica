/** Display-only classification. LIVE means a recent successful collector run,
 * not websocket delivery or sub-second freshness. */
export type CollectorRun = {
  status: string;
  created_at?: string | null;
  completed_at?: string | null;
} | null | undefined;

export type CollectorHealth = {
  level: "live" | "running" | "degraded" | "stale" | "unknown";
  label: string;
  detail: string;
};

export const COLLECTOR_FRESHNESS_MS = 12 * 60_000;
export const COLLECTOR_RUNNING_MS = 90_000;

export function collectorHealth(run: CollectorRun, now: number): CollectorHealth {
  if (!run) return {
    level: "unknown",
    label: "SEM DADOS",
    detail: "Nenhuma execução registrada no banco.",
  };
  const finished = run.completed_at == null ? NaN : Date.parse(run.completed_at);
  const started = run.created_at == null ? NaN : Date.parse(run.created_at);
  const lastActivity = Number.isFinite(finished) ? finished : started;
  if (!Number.isFinite(lastActivity) || lastActivity > now + 60_000) return {
    level: "unknown",
    label: "NÃO VERIFICADO",
    detail: "Horário da última execução indisponível.",
  };
  const age = Math.max(0, now - lastActivity);
  if (age > COLLECTOR_FRESHNESS_MS) return {
    level: "stale",
    label: "SEM ATUALIZAÇÃO",
    detail: "Nenhuma execução recente comprovada.",
  };
  if (run.status === "running" && age <= COLLECTOR_RUNNING_MS) return {
    level: "running",
    label: "PROCESSANDO",
    detail: "Execução recente em andamento.",
  };
  if (run.status === "success" && Number.isFinite(finished)) return {
    level: "live",
    label: "COLETA RECENTE",
    detail: "Rodada recente concluída; não há confirmação de streaming de carteiras.",
  };
  return {
    level: "degraded",
    label: "ATENÇÃO",
    detail: "Última execução incompleta, interrompida ou com erro.",
  };
}

export function elapsedLabel(iso: string | null | undefined, now: number) {
  const at = iso == null ? NaN : Date.parse(iso);
  if (!Number.isFinite(at) || at > now + 60_000) return "indisponível";
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return `há ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes}min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `há ${hours}h` : `há ${Math.floor(hours / 24)}d`;
}
