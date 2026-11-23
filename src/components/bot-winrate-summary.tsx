import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Gauge } from "lucide-react";
import { getPregameOpinionHistory } from "@/lib/opinions/pregame-opinions.functions";
import { cn } from "@/lib/utils";
import { QueryErrorNotice } from "@/components/query-error";
import { wilson } from "@/lib/engine/calibration";

const pctBr = (v: number | null) => (v === null ? "—" : (v * 100).toFixed(1).replace(".", ",") + "%");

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
  const clvTile = q.data?.clv ? [{ k: "CLV líquido médio (fechamento oficial) · só admin", v: q.data.clv.avg == null ? "—" : `${q.data.clv.avg >= 0 ? "+" : ""}${(q.data.clv.avg * 100).toFixed(1).replace(".", ",")}%`,
    c: q.data.clv.avg == null ? "" : q.data.clv.avg >= 0 ? "text-success" : "text-destructive",
    hint: q.data.clv.n ? `${q.data.clv.n} palpites · ${Math.round((q.data.clv.beatShare ?? 0) * 100)}% bateram o fechamento` : "aguardando odds de fechamento" }] : [];
  // One block (designer review 2026-11-09): W/L/pending/resolved and IC95 live inside it; the
  // comparison with the market lives only in MarketRealityBanner, never repeated here.
  const ci = wilson(st?.won ?? 0, n);
  // Designer v1: a failed or not-ready read never shows "0V · 0D" (it read as a real zero).
  const body = q.isError ? (
    <QueryErrorNotice what="o WinRate" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
  ) : q.isPending ? (
    <div role="status" aria-label="Carregando o WinRate" className="h-[150px] animate-pulse rounded-xl border border-border/60 bg-card/50" />
  ) : q.data && !q.data.ready ? (
    <p role="status" className="rounded-xl border border-warning/40 bg-warning/5 p-3.5 text-sm text-muted-foreground">
      WinRate indisponível agora: o registro de palpites ainda não está pronto neste servidor. Nada foi estimado.
    </p>
  ) : null;
  return (
    <section aria-label="Resumo por tipo de palpite" className="mb-5">
      {body ?? <div className={cn("grid grid-cols-1 gap-3", clvTile.length > 0 && "sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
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
              {ci && <p className="mt-1 text-[11px] text-muted-foreground">IC95 {pctBr(ci.lo)}–{pctBr(ci.hi)}</p>}
            </div>
          );
        })}
        {clvTile.map((x) => (
          <div key={x.k} className="rounded-xl border border-border/70 bg-card/85 p-3.5 backdrop-blur">
            <p className="text-xs font-semibold">{x.k}</p>
            <p className={cn("mt-1 font-display text-3xl font-extrabold tabular-nums", x.c)}>{x.v}</p>
            {x.hint && <p className="mt-1 text-[10px] text-muted-foreground">{x.hint}</p>}
          </div>
        ))}
      </div>}
      <p className="mt-2 text-[11px] text-muted-foreground">Todos os palpites oficiais do 7x registrados antes da partida, com ou sem mercado na Polymarket. WinRate = vitórias ÷ (vitórias + derrotas); anulados e abstenções não contam. Resultados reais, não backtest.</p>
    </section>
  );
}
