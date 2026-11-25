import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Crown } from "lucide-react";
import { getEliteWallets } from "@/lib/integrity-monitor.functions";
import { WalletChip } from "@/components/wallet-chip";
import { relativeTime } from "@/lib/relative-time";
import { TerminalPageIntro } from "./terminal-friendly";
import { EliteCandidatesCard, EliteListCard } from "./elite-manage";

const usd = (x: number | null) => (x === null ? "—" : "US$ " + Math.round(x).toLocaleString("pt-BR"));

/** "Para seguir": the shared elite list (add / remove), candidates that bet like it, and the elite entries in CS2. */
export function EliteWalletsView() {
  const read = useServerFn(getEliteWallets);
  // New key (2026-11-25): an older payload saved in the browser had another shape and broke the page.
  const q = useQuery({ queryKey: ["integrity", "elite-ranking-v2"], queryFn: () => read(), staleTime: 10_000, refetchInterval: 30_000 });
  const raw = q.data as { wallets?: unknown; recent?: unknown } | undefined;
  const d = raw ? { wallets: Array.isArray(raw.wallets) ? raw.wallets : [], recent: Array.isArray(raw.recent) ? raw.recent : [] } : undefined;
  return (
    <div className="space-y-5">
      <TerminalPageIntro icon={Crown} eyebrow="Dinheiro esperto" title="Carteira elite"
        description="As carteiras elite escolhidas por vocês, as candidatas parecidas com elas e o que elas apostaram em CS2 (US$ 300+). Quando uma elite entra, o aviso chega na tela e no Telegram." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <EliteListCard />
        <EliteCandidatesCard />
      </div>
      {q.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : q.isError || !d ? <p className="text-sm text-red-300">Não foi possível ler agora.</p> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <section className="overflow-hidden rounded-2xl border border-amber-400/30 bg-card" aria-label="Ranking de carteiras elite">
            <h2 className="px-4 pt-4 text-lg font-black">Ranking (últimos 30 dias)</h2>
            {!d.wallets.length ? <p className="px-4 py-4 text-sm text-muted-foreground">Nenhuma carteira da lista elite entrou com US$ 300+ em jogos de CS2 nos últimos 30 dias. Elas aparecem aqui assim que entrarem.</p> : (
              <ol className="mt-2 divide-y divide-border/50">
                {d.wallets.map((w: any, i: number) => {
                  const settled = w.won + w.lost;
                  return (
                    <li key={w.wallet} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                      <span className={"flex size-8 items-center justify-center rounded-full font-mono text-sm font-black " + (i < 3 ? "bg-amber-400/20 text-amber-300" : "bg-muted text-muted-foreground")}>{i + 1}</span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2"><b className="truncate">{w.username ?? "sem nome"}</b><WalletChip address={w.wallet} /></p>
                        <p className="text-xs text-muted-foreground">
                          {w.entries} entrada(s) em {w.matches} jogo(s) · {usd(w.usd)} em CS2
                          {settled ? <> · séries: <b className="text-emerald-300">{w.won}</b> acerto(s), <b className="text-red-300">{w.lost}</b> erro(s)</> : null}
                        </p>
                        {w.last && <p className="truncate text-[11px] text-muted-foreground">Última: {usd(w.last.usd)} em <b className="text-foreground">{w.last.team ?? "—"}</b> · {w.last.market ?? ""} · {w.last.match ?? ""} · {relativeTime(w.last.at)}</p>}
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-sm font-black text-emerald-300">{usd(w.pnl)}</p>
                        <p className="text-[10px] text-muted-foreground">lucro total{w.rankPnl ? ` · #${Number(w.rankPnl).toLocaleString("pt-BR")}` : ""}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label="Últimas entradas de carteiras elite">
            <h2 className="px-4 pt-4 text-lg font-black">Últimas entradas</h2>
            {!d.recent.length ? <p className="px-4 py-4 text-sm text-muted-foreground">Nenhuma entrada ainda.</p> : (
              <ol className="mt-2 divide-y divide-border/50">
                {d.recent.map((r: any) => (
                  <li key={r.id} className="px-4 py-2.5 text-sm">
                    <p className="flex flex-wrap items-center gap-x-1.5"><b>{r.username ?? "elite"}</b><span className="text-muted-foreground">entrou</span><b className="font-mono text-amber-300">{usd(r.usd)}</b><span className="text-muted-foreground">em</span><b>{r.team ?? "—"}</b><span className="rounded border border-border px-1 text-[10px]">{r.market ?? ""}</span><span className="text-muted-foreground">a {(r.price * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}¢</span></p>
                    <p className="text-[11px] text-muted-foreground"><Link to="/partidas/$matchId" params={{ matchId: r.matchId }} className="hover:underline">{r.match ?? "partida"}</Link> · {relativeTime(r.at)}{r.pnl !== null ? ` · lucro ${usd(r.pnl)}` : ""}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Elite = só as carteiras da lista acima, escolhidas à mão. Acertos contam só o mercado da série de jogos encerrados. Informação observada, não recomendação.</p>
    </div>
  );
}
