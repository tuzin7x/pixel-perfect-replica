import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Gauge } from "lucide-react";
import { getPregameOpinionHistory } from "@/lib/pregame-opinions.functions";
import { cn } from "@/lib/utils";

type Tile = { key: string; title: string; hint: string; won: number; lost: number; pending?: number; icon: typeof Gauge; tone: string; bar: string };

/** At-a-glance real results per pick type (one row of clear cards). */
export function BotWinrateSummary({ period, format = "all" }: { period: string; format?: "all" | "BO1" | "BO3" | "BO5" }) {
  const fetch = useServerFn(getPregameOpinionHistory);
  const q = useQuery({ queryKey: ["pregame_opinions_v2", period, "all", 0, format, "all", "", null, null],
    queryFn: () => fetch({ data: { period: period as any, status: "all", page: 0, format } }), staleTime: 30_000, refetchInterval: 120_000, retry: 0 });
  const st = q.data?.ready ? q.data.stats : null;
  const label = format === "all" ? "todos os formatos" : format;
  // One bot, one WinRate: every recorded pick counts, whatever model produced it.
  const tiles: Tile[] = [
    { key: "all", title: format === "all" ? "WinRate geral" : `WinRate ${format}`, hint: `palpites do 7x · ${label}`, won: st?.won ?? 0, lost: st?.lost ?? 0, pending: st?.pending ?? 0, icon: Gauge, tone: "text-primary-glow", bar: "bg-primary" },
  ];
  const n = (st?.won ?? 0) + (st?.lost ?? 0);
  const clvTile = q.data?.clv ? [{ k: "CLV médio · só admin", v: q.data.clv.avg == null ? "—" : `${q.data.clv.avg >= 0 ? "+" : ""}${(q.data.clv.avg * 100).toFixed(1).replace(".", ",")}%`,
    c: q.data.clv.avg == null ? "" : q.data.clv.avg >= 0 ? "text-success" : "text-destructive",
    hint: q.data.clv.n ? `${q.data.clv.n} palpites · ${Math.round((q.data.clv.beatShare ?? 0) * 100)}% bateram o fechamento` : "aguardando odds de fechamento" }] : [];
  const extra: { k: string; v: string; c: string; hint?: string }[] = [
    { k: "Vitórias", v: String(st?.won ?? 0), c: "text-success" },
    { k: "Derrotas", v: String(st?.lost ?? 0), c: "text-destructive" },
    { k: "Aguardando", v: String(st?.pending ?? 0), c: "text-warning" },
    { k: "Resolvidos", v: String(n), c: "" },
  ];
  return (
    <section aria-label="Resumo por tipo de palpite" className="mb-5">
      <p className="mb-2 text-[11px] text-muted-foreground">WinRate de todos os palpites oficiais do 7x registrados antes da partida, incluindo jogos sem mercado na Polymarket.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {/* main */}
        {tiles.map((t) => {
          const n = t.won + t.lost, wr = n ? t.won / n : null;
          return (
            <div key={t.key} className="relative overflow-hidden rounded-xl border border-border/70 bg-card/85 p-3.5 backdrop-blur">
              <div className="flex items-center gap-2"><t.icon className={cn("size-4", t.tone)} aria-hidden="true" /><p className="text-xs font-semibold">{t.title}</p></div>
              <p className={cn("mt-1 font-display text-3xl font-extrabold tabular-nums", t.tone)}>{wr === null ? "—" : (wr * 100).toFixed(1).replace(".", ",") + "%"}</p>
              <p className="text-[11px] text-muted-foreground">{t.won}V · {t.lost}D{t.pending ? ` · ${t.pending} pendentes` : ""}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", t.bar)} style={{ width: `${(wr ?? 0) * 100}%` }} /></div>
              <p className="mt-1.5 truncate text-[10px] text-muted-foreground" title={t.hint}>{n ? `${n} resolvidos · ` : "aguardando resultados · "}{t.hint}</p>
            </div>
          );
        })}
        {[...extra, ...clvTile].map((x) => (
          <div key={x.k} className="rounded-xl border border-border/70 bg-card/85 p-3.5 backdrop-blur">
            <p className="text-xs font-semibold">{x.k}</p>
            <p className={cn("mt-1 font-display text-3xl font-extrabold tabular-nums", x.c)}>{x.v}</p>
            {x.hint && <p className="mt-1 text-[10px] text-muted-foreground">{x.hint}</p>}
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">WinRate = vitórias ÷ (vitórias + derrotas). Anulados e abstenções não contam. Backtest é referência histórica; os números acima são resultados reais.</p>
    </section>
  );
}
