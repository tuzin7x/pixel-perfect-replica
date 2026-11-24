import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Zap } from "lucide-react";
import { getMatchBetMarkets } from "@/lib/bet-markets.functions";
import { QuickBet } from "./quick-bet";

const odd = (p: number | null | undefined) => (p && p >= 0.01 && p < 1 ? (1 / p).toFixed(2).replace(".", ",") : "—");
const cents = (p: number | null | undefined) => (p && p >= 0.01 && p < 1 ? Math.round(p * 100) + "¢" : "—");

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
  // A market already decided (a finished map, a handicap that can no longer flip) has no tradable price left: hidden.
  const tradable = (m: (typeof markets)[number]) =>
    m.outcomes.some((o) => !(o.tokenId in asks)) || m.outcomes.some((o) => { const a = asks[o.tokenId]; return a != null && a >= 0.02 && a <= 0.98; });
  const shown = markets.filter(tradable);
  if (!q.isLoading && !shown.length) return null;
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label="Apostar neste jogo">
      <header className="flex items-center gap-2 px-3 pt-3">
        <Zap className="size-4 text-[#ff1f3d]" aria-hidden="true" />
        <h2 className="text-sm font-black">Mercados do jogo · apostar</h2>
        <span className="ml-auto text-[10px] text-muted-foreground">{shown.length} mercados</span>
      </header>
      {q.isLoading ? <p className="p-3 text-sm text-muted-foreground">Carregando mercados…</p> : (
        <ul className="divide-y divide-border/50">
          {shown.map((m) => (
            <li key={m.conditionId} className="grid grid-cols-1 items-center gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <p className="min-w-0 text-sm font-semibold leading-tight" title={m.market}>{m.label}{!m.open && <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">pausado</span>}</p>
              <div className="grid grid-cols-2 gap-2">
                {m.outcomes.map((o, i) => (
                  <QuickBet key={o.tokenId} target={{ tokenId: o.tokenId, outcome: o.name, market: m.label, conditionId: m.conditionId, price: asks[o.tokenId] ?? null }}
                    className={"flex min-h-11 flex-col items-center justify-center rounded-lg px-2 text-center font-bold transition-colors " +
                      (i === 0 ? "bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25" : "bg-red-500/15 text-red-200 hover:bg-red-500/25")}>
                    <span className="max-w-full truncate text-xs">{o.name} <b className="font-mono">{cents(asks[o.tokenId])}</b></span>
                    <span className="font-mono text-[10px] opacity-75">odd {odd(asks[o.tokenId])}</span>
                  </QuickBet>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
