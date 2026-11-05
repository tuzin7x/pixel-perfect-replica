import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit, Gauge, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { getPregameOpinionHistory } from "@/lib/pregame-opinions.functions";
import { getMlLedger } from "@/lib/ml-ledger.functions";
import { cn } from "@/lib/utils";

type Tile = { key: string; title: string; hint: string; won: number; lost: number; pending?: number; icon: typeof Gauge; tone: string; bar: string };

/** At-a-glance real results per pick type (one row of clear cards). */
export function BotWinrateSummary({ period }: { period: string }) {
  const fetch = useServerFn(getPregameOpinionHistory);
  const fetchMl = useServerFn(getMlLedger);
  const q = useQuery({ queryKey: ["pregame_opinions_v2", period, "all", 0, "all", "all", "", null, null],
    queryFn: () => fetch({ data: { period: period as any, status: "all", page: 0 } }), staleTime: 30_000, refetchInterval: 120_000, retry: 0 });
  const ml = useQuery({ queryKey: ["ml_ledger_v1"], queryFn: () => fetchMl(), staleTime: 60_000, refetchInterval: 300_000 });
  const st = q.data?.ready ? q.data.stats : null;
  const kind = (k: string) => (q.data?.ready ? q.data.byKind.find((x: any) => x.kind === k)?.stats : null);
  const fam = ml.data?.available ? ml.data.families.find((f: any) => f.family === ml.data!.display?.family) ?? ml.data.families[0] : null;
  const tiles: Tile[] = [
    { key: "all", title: "Geral do bot", hint: "todos os palpites registrados", won: st?.won ?? 0, lost: st?.lost ?? 0, pending: st?.pending ?? 0, icon: Gauge, tone: "text-primary-glow", bar: "bg-primary" },
    { key: "consensus", title: "Alta confiança", hint: "2 modelos concordam · backtest ~71%", won: kind("consensus")?.won ?? 0, lost: kind("consensus")?.lost ?? 0, pending: kind("consensus")?.pending ?? 0, icon: Zap, tone: "text-cyan-300", bar: "bg-cyan-400" },
    { key: "elite", title: "Elite", hint: "os 2 modelos ≥ 70% · backtest ~80%", won: kind("consensus_elite")?.won ?? 0, lost: kind("consensus_elite")?.lost ?? 0, pending: kind("consensus_elite")?.pending ?? 0, icon: Sparkles, tone: "text-cyan-200", bar: "bg-cyan-300" },
    { key: "moderate", title: "Moderado", hint: "modelo ≥ 60% com amostra", won: kind("moderate")?.won ?? 0, lost: kind("moderate")?.lost ?? 0, pending: kind("moderate")?.pending ?? 0, icon: ShieldCheck, tone: "text-amber-300", bar: "bg-amber-400" },
    { key: "ml", title: "Palpites ML", hint: "quando o bot pula · registrado antes do jogo", won: kind("ml")?.won ?? 0, lost: kind("ml")?.lost ?? 0, pending: kind("ml")?.pending ?? 0, icon: BrainCircuit, tone: "text-fuchsia-300", bar: "bg-fuchsia-400" },
  ];
  return (
    <section aria-label="Resumo por tipo de palpite" className="mb-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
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
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">WinRate = vitórias ÷ (vitórias + derrotas). Anulados e abstenções não contam. Backtest é referência histórica; os números acima são resultados reais.</p>
    </section>
  );
}
