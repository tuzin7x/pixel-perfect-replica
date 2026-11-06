import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity } from "lucide-react";
import { Card } from "@/components/ui/card";
import { getSystemHealth } from "@/lib/system-health.functions";
import { DEFAULT_TZ, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const ago = (iso: string | null) => {
  if (!iso) return "nunca";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`;
};

/** Admin-only technical health (read-only). */
export function SystemHealthPanel() {
  const fetch = useServerFn(getSystemHealth);
  const q = useQuery({ queryKey: ["system_health_v1"], queryFn: () => fetch(), staleTime: 30_000, refetchInterval: 60_000 });
  const d = q.data;
  return (
    <Card className="mb-8 overflow-hidden p-0">
      <div className="flex items-center gap-2 border-b border-border/60 px-5 py-4">
        <Activity className="size-5 text-primary" aria-hidden="true" />
        <h2 className="font-display text-lg font-extrabold">Saúde técnica</h2>
        <span className="ml-auto text-[11px] text-muted-foreground">{d ? `checado ${formatDateTime(d.checkedAt, DEFAULT_TZ)}` : "carregando…"}</span>
      </div>
      {q.isError && <p className="p-5 text-sm text-destructive">{(q.error as Error).message}</p>}
      {d && <div className="grid gap-5 p-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-muted-foreground"><tr className="border-b border-border/60 text-left">
              <th className="py-2">Job</th><th>Último</th><th>Status</th><th>Último OK</th><th className="text-right">24h</th><th className="text-right">Falhas</th><th className="text-right">Média</th></tr></thead>
            <tbody>
              {d.jobs.map((j) => (
                <tr key={j.jobType} className="border-b border-border/30">
                  <td className="py-1.5 font-mono">{j.jobType}</td>
                  <td>{ago(j.lastAt)}</td>
                  <td className={cn("font-semibold", j.lastStatus === "success" ? "text-success" : j.lastStatus === "running" ? "text-warning" : j.lastStatus === "skipped" ? "text-muted-foreground" : "text-destructive")}>{j.lastStatus ?? "—"}</td>
                  <td>{ago(j.lastOkAt)}</td>
                  <td className="text-right tabular-nums">{j.runs24h}</td>
                  <td className={cn("text-right tabular-nums", j.errors24h ? "text-destructive" : "")}>{j.errors24h}</td>
                  <td className="text-right tabular-nums">{j.avgSeconds === null ? "—" : `${j.avgSeconds}s`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-3 text-sm">
          <div className="rounded-lg bg-surface-raised p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Odds Polymarket (série)</p>
            <p>Último tick: <b>{ago(d.oddsTicks.last)}</b> · {d.oddsTicks.last2h} nas últimas 2 h</p>
          </div>
          <div className="rounded-lg bg-surface-raised p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Liquipedia / identidade</p>
            <p>Mapas gravados: <b>{ago(d.liquipedia.lastMapAt)}</b> · {d.liquipedia.maps7d} em 7 dias</p>
            <p>Apelidos de times: <b>{d.liquipedia.aliases}</b> · torneios ligados: <b>{d.liquipedia.linked}/{d.liquipedia.links}</b></p>
          </div>
          <div className="rounded-lg bg-surface-raised p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Modelos em sombra</p>
            {d.shadow.length === 0 && <p className="text-muted-foreground">sem registros recentes</p>}
            {d.shadow.map((s) => <p key={s.version} className="flex justify-between gap-2 font-mono text-xs"><span className="truncate">{s.version}</span><span>{s.last24h} em 24h · {s.pending} pend.</span></p>)}
          </div>
        </div>
      </div>}
    </Card>
  );
}
