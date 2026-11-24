import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Zap } from "lucide-react";
import { getMatchBetMarkets } from "@/lib/bet-markets.functions";
import { QuickBet } from "./quick-bet";

const odd = (p: number | null | undefined) => (p && p > 0 && p < 1 ? (1 / p).toFixed(2).replace(".", ",") : "—");

/** Best offer of each outcome token, read from the public CLOB book every 4 s while the panel is on screen. */
function useAsks(tokens: string[]) {
  const [asks, setAsks] = useState<Record<string, number | null>>({});
  const key = tokens.join(",");
  useEffect(() => {
    if (!tokens.length) return;
    let alive = true;
    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      const rows = await Promise.all(tokens.map(async (t) => {
        try {
          const r = await fetch(`https://clob.polymarket.com/book?token_id=${t}`, { cache: "no-store" });
          if (!r.ok) return [t, null] as const;
          const b = await r.json();
          const a = (b.asks ?? []).map((l: { price: string }) => Number(l.price)).filter((p: number) => p > 0 && p < 1);
          return [t, a.length ? Math.min(...a) : null] as const;
        } catch { return [t, null] as const; }
      }));
      if (alive) setAsks(Object.fromEntries(rows));
    };
    void tick();
    const id = window.setInterval(() => void tick(), 4000);
    return () => { alive = false; window.clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return asks;
}

/**
 * "Apostar neste jogo" (owner 2026-11-24): every market of the match (series, maps, handicaps…) with its live odds;
 * a click opens the ticket and the order leaves your own browser vault, at once.
 */
export function MatchBetPanel({ matchId }: { matchId: string }) {
  const read = useServerFn(getMatchBetMarkets);
  const q = useQuery({ queryKey: ["bet-markets", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 60_000, meta: { persist: false } });
  const markets = q.data ?? [];
  const asks = useAsks(markets.flatMap((m) => m.outcomes.map((o) => o.tokenId)));
  if (!q.isLoading && !markets.length) return null;
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label="Apostar neste jogo">
      <header className="flex items-center gap-2 px-3 pt-3">
        <Zap className="size-4 text-[#ff1f3d]" aria-hidden="true" />
        <h2 className="text-sm font-black">Apostar neste jogo</h2>
        <span className="ml-auto text-[10px] text-muted-foreground">clique numa odd</span>
      </header>
      {q.isLoading ? <p className="p-3 text-sm text-muted-foreground">Carregando mercados…</p> : (
        <ul className="divide-y divide-border/50">
          {markets.map((m) => (
            <li key={m.conditionId} className="px-3 py-2.5">
              <p className="mb-1.5 truncate text-xs font-semibold text-muted-foreground" title={m.market}>{m.market}</p>
              <div className="grid grid-cols-2 gap-2">
                {m.outcomes.map((o, i) => (
                  <QuickBet key={o.tokenId} target={{ tokenId: o.tokenId, outcome: o.name, market: m.market, conditionId: m.conditionId, price: asks[o.tokenId] ?? null }}
                    className={"flex min-h-11 items-center justify-between gap-2 rounded-lg border px-2.5 text-left transition-colors hover:border-[#ff1f3d]/70 hover:bg-[#ff1f3d]/10 " + (i === 0 ? "border-team-a/40" : "border-team-b/40")}>
                    <span className="min-w-0 truncate text-sm font-semibold">{o.name}</span>
                    <span className="shrink-0 font-mono text-base font-black tabular-nums">{odd(asks[o.tokenId])}</span>
                  </QuickBet>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="px-3 pb-2.5 text-[10px] text-muted-foreground">Dinheiro real da sua carteira (Operações › Minha carteira). Odd = 1 ÷ melhor oferta de compra agora.</p>
    </section>
  );
}
