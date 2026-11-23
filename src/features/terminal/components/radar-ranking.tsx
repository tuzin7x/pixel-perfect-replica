import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Flame, Users } from "lucide-react";
import { getIntegrityBoard } from "@/lib/integrity-monitor.functions";
import { WalletChip } from "@/components/wallet-chip";
import { BIG_BET_USD, radarOrder, type RadarStats } from "@/lib/engine/radar-stats";

const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
type Sort = "destaque" | "aposta" | "gente";
const STATUS: Record<string, string> = { live: "ao vivo", upcoming: "em breve", finished: "encerrada", postponed: "adiada" };

/**
 * Radar ranking (owner 2026-11-23): every match, highest first, by (1) bets of US$ 2,000+ in one go, (2) the largest
 * single bet and (3) how many wallets bought the same side. Facts observed by the 7x; never a pick or proof.
 */
export function RadarRanking() {
  const read = useServerFn(getIntegrityBoard);
  const q = useQuery({ queryKey: ["integrity", "board"], queryFn: () => read(), staleTime: 15_000, refetchInterval: 30_000 });
  const [sort, setSort] = useState<Sort>("destaque");
  const rows = useMemo(() => {
    const all = (q.data?.rows ?? []).filter((r: any) => r.radar) as any[];
    const cmp: Record<Sort, (a: RadarStats, b: RadarStats) => number> = {
      destaque: radarOrder,
      aposta: (a, b) => (b.maxBet?.usd ?? 0) - (a.maxBet?.usd ?? 0),
      gente: (a, b) => (b.herd?.wallets ?? 0) - (a.herd?.wallets ?? 0),
    };
    return all.sort((a, b) => cmp[sort](a.radar, b.radar));
  }, [q.data, sort]);
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label="Ranking do radar">
      <header className="flex flex-wrap items-center gap-2 px-4 pt-4">
        <h2 className="text-lg font-black">Ranking das partidas</h2>
        <div className="ml-auto flex flex-wrap gap-1" role="group" aria-label="Ordenar">
          {([["destaque", "Destaque"], ["aposta", "Maior aposta única"], ["gente", "Mais gente no mesmo lado"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}
              className={"min-h-8 rounded-full border px-3 text-xs font-semibold " + (sort === k ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>{l}</button>
          ))}
        </div>
      </header>
      <p className="px-4 pt-1 text-xs text-muted-foreground">
        Do maior para o menor: partidas com apostas de <b className="text-foreground">{usd(BIG_BET_USD)} ou mais de uma vez só</b>, a maior aposta única e quantas carteiras compraram o mesmo lado.
      </p>
      {q.isLoading ? <p className="px-4 py-4 text-sm text-muted-foreground">Carregando partidas…</p>
        : !rows.length ? <p className="px-4 py-4 text-sm text-muted-foreground">Nenhuma partida com operações observadas agora.</p>
        : (
          <ol className="mt-3 divide-y divide-border/50">
            {rows.map((r, i) => {
              const s: RadarStats = r.radar;
              const big = (s.maxBet?.usd ?? 0) >= BIG_BET_USD;
              const herdTeam = s.herd ? (s.herd.side === "A" ? r.teamA : r.teamB) : null;
              return (
                <li key={r.matchId} className={"grid grid-cols-[2rem_minmax(0,1fr)] gap-3 px-4 py-3 sm:grid-cols-[2rem_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1fr)] sm:items-center " + (s.bigBets ? "bg-red-500/[0.05]" : "")}>
                  <span className={"flex size-8 items-center justify-center rounded-full font-mono text-sm font-black " + (i < 3 ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground")}>{i + 1}</span>
                  <div className="min-w-0">
                    <Link to="/partidas/$matchId" params={{ matchId: r.matchId }} className="block truncate font-bold hover:underline">{r.teamA} x {r.teamB}</Link>
                    <p className="truncate text-xs text-muted-foreground">
                      <span className={r.status === "live" ? "font-bold text-red-300" : ""}>{STATUS[r.status] ?? r.status}</span>{r.tournament ? ` · ${r.tournament}` : ""}
                    </p>
                  </div>
                  <div className="col-start-2 min-w-0 sm:col-start-auto">
                    {s.maxBet ? (
                      <>
                        <p className="flex flex-wrap items-center gap-1.5 text-sm">
                          {big && <Flame className="size-4 text-red-400" aria-hidden="true" />}
                          <span className="text-muted-foreground">Maior aposta:</span>
                          <b className={"font-mono " + (big ? "text-red-300" : "")}>{usd(s.maxBet.usd)}</b>
                          <span className="text-muted-foreground">em</span><b>{s.maxBet.outcome}</b>
                          {s.maxBet.market && <span className="rounded border border-border px-1 text-[10px]">{s.maxBet.market}</span>}
                        </p>
                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <WalletChip address={s.maxBet.wallet} internal={false} />
                          {s.bigBets > 0 && <span className="rounded bg-red-500/20 px-1.5 font-black text-red-300">{s.bigBets} aposta{s.bigBets > 1 ? "s" : ""} de {usd(BIG_BET_USD)}+</span>}
                        </p>
                      </>
                    ) : <p className="text-sm text-muted-foreground">Sem apostas observadas</p>}
                  </div>
                  <div className="col-start-2 min-w-0 sm:col-start-auto">
                    {s.herd ? (
                      <>
                        <p className="flex items-center gap-1.5 text-sm"><Users className="size-4 text-muted-foreground" aria-hidden="true" /><b>{s.herd.wallets}</b> carteiras em <b className={s.herd.side === "A" ? "text-team-a" : "text-team-b"}>{herdTeam}</b></p>
                        <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <div className={s.herd.side === "A" ? "bg-team-a" : "bg-team-b"} style={{ width: `${s.herd.pct * 100}%` }} />
                        </div>
                        <p className="text-[11px] text-muted-foreground">{Math.round(s.herd.pct * 100)}% das {s.holders} carteiras da série</p>
                      </>
                    ) : <p className="text-sm text-muted-foreground">—</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      <p className="px-4 py-2.5 text-[10px] text-muted-foreground">Aposta única = uma carteira numa transação (compras a 97¢+ depois do resultado não contam). Carteiras = quem ainda segura um lado da série. Fato observado, não prova.</p>
    </section>
  );
}
