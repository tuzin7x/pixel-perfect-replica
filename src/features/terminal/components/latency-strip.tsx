import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Timer } from "lucide-react";
import { getLatency } from "@/lib/alerts.functions";
import { humanMs } from "@/lib/engine/latency";

/** Seção 8: the delays measured on real timestamps, shown where the data is used. Never a fake "ao vivo". */
export function LatencyStrip({ screenUpdatedAt }: { screenUpdatedAt?: number | undefined }) {
  const read = useServerFn(getLatency);
  const q = useQuery({ queryKey: ["latency"], queryFn: () => read(), staleTime: 60_000, refetchInterval: 120_000, meta: { persist: false } });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(id); }, []);
  const d = q.data;
  if (!d) return null;
  const item = (label: string, v: { p50: number | null; p95: number | null; n: number }, hint: string) => (
    <span title={`${hint} · ${v.n} medições`} className="whitespace-nowrap">{label}: <b className="text-foreground">{humanMs(v.p50)}</b>{v.p95 != null ? ` (p95 ${humanMs(v.p95)})` : ""}</span>
  );
  const stale = d.lastRunAgoMs != null && d.lastRunAgoMs > 20 * 60_000;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border/60 bg-card/50 px-3 py-2 text-xs text-muted-foreground" aria-label="Atrasos medidos">
      <Timer className="size-3.5" aria-hidden="true" />
      {item("Fonte", d.source, "Do evento na Polymarket até o 7x receber (última hora)")}
      {item("Coletor", d.collector, "Do recebimento até gravar (última hora)")}
      {item("Alerta", d.alert, "Da última operação do movimento até o alerta (últimas 6 h)")}
      <span className={stale ? "font-semibold text-amber-300" : ""}>Última rodada da coleta: {d.lastRunAgoMs == null ? "—" : `há ${humanMs(d.lastRunAgoMs)}`}{d.lastRunErrors ? ` · ${d.lastRunErrors} erro(s)` : ""}</span>
      {screenUpdatedAt ? <span>Tela atualizada há {humanMs(Math.max(0, now - screenUpdatedAt))}</span> : null}
    </div>
  );
}
