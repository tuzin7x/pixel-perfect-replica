import { QuickBet } from "@/features/operations/quick-bet";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, WifiOff } from "lucide-react";
import type { OddsStreamStatus } from "@/lib/polymarket/use-live-odds";
import { quoteAgeMs, type MarketSide, type QuoteResult } from "@/lib/polymarket/market-data";
import { formatAge, priceState, showsOdds } from "@/lib/polymarket/odds-board";
import { useNow } from "@/lib/use-now";

const fmt = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (p: number | null | undefined) => (p == null ? "—" : Math.round(p * 100) + "¢");

/** Direction of the last change of a value (for a short flash), null when unchanged. */
function useMove(v: number | null): "up" | "down" | null {
  const prev = useRef<number | null>(v);
  const [move, setMove] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (v !== null && prev.current !== null && v !== prev.current) {
      setMove(v > prev.current ? "up" : "down");
      const t = window.setTimeout(() => setMove(null), 1600);
      prev.current = v;
      return () => window.clearTimeout(t);
    }
    prev.current = v;
    return undefined;
  }, [v]);
  return move;
}

function Side({ name, side, tone, valid }: { name: string; side: MarketSide | null; tone: "a" | "b"; valid: boolean }) {
  const odd = valid && side ? side.decimalOdds : null;
  const move = useMove(odd);
  const chance = valid && side?.ask ? Math.round(side.ask * 100) : null;
  return (
    <div className={"relative min-w-0 flex-1 overflow-hidden rounded-xl border p-3 transition-colors duration-500 " +
      (tone === "a" ? "border-team-a/40 bg-team-a/[0.06]" : "border-team-b/40 bg-team-b/[0.06]") +
      (move === "up" ? " ring-1 ring-emerald-400/70" : move === "down" ? " ring-1 ring-red-400/70" : "")}>
      <p className={"truncate text-sm font-bold " + (tone === "a" ? "text-team-a" : "text-team-b")} title={name}>{name}</p>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="font-mono text-3xl font-black tabular-nums leading-none">{odd ? fmt(odd) : "—"}</span>
        {move === "up" && <ArrowUp className="size-4 text-emerald-400" aria-label="odd subiu" />}
        {move === "down" && <ArrowDown className="size-4 text-red-400" aria-label="odd caiu" />}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{chance !== null ? <><b className="text-foreground">{chance}%</b> de chance pelo preço</> : "sem oferta utilizável"}</p>
      {side && valid && <p className="mt-1 font-mono text-[10px] text-muted-foreground">compra {cents(side.ask)} · venda {cents(side.bid)}</p>}
    </div>
  );
}

/**
 * Match-page odds (owner 2026-11-23 redesign): the two sides as big tiles, the market's implied chance, a strength
 * bar and a flash when the price moves. Same source and rules as before (Polymarket CLOB, WebSocket when connected;
 * no odd shown when the book is stale or too wide). Display only: never a pick.
 */
export function LiveOddsCard({ quote, team1, team2, stream, feedAt = null }: {
  quote: QuoteResult; team1: string; team2: string; stream: OddsStreamStatus; feedAt?: number | null;
}) {
  const now = useNow(1000) ?? Date.parse(quote.capturedAt);
  const state = priceState(quote, now, feedAt);
  const valid = showsOdds(state);
  const age = quoteAgeMs(quote, now, feedAt);
  const live = stream === "connected" && quote.feed === "ws" && feedAt !== null;
  const a = valid ? quote.team1?.ask ?? null : null;
  const b = valid ? quote.team2?.ask ?? null : null;
  const shareA = a !== null && b !== null && a + b > 0 ? a / (a + b) : null;
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label="Odds ao vivo da Polymarket" data-live-odds="">
      <header className="flex items-center justify-between gap-2 px-3 pt-3">
        <h2 className="text-sm font-black tracking-tight">Odds da série</h2>
        <span className={"inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold " +
          (live ? "border-emerald-500/50 text-emerald-300" : "border-amber-500/50 text-amber-300")}>
          {live ? <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-70" /><span className="relative inline-flex size-2 rounded-full bg-emerald-400" /></span>
            : <WifiOff className="size-3" aria-hidden="true" />}
          {live ? "Tempo real" : stream === "connecting" ? "Conectando…" : "Atualização periódica"}
        </span>
      </header>
      <div className="flex gap-2 p-3">
<QuickBet target={{ tokenId: quote.token1, outcome: team1, market: quote.marketTitle, price: quote.team1?.ask ?? null }} className="min-w-0 flex-1 text-left">
          <Side name={team1} side={quote.team1} tone="a" valid={valid} />
        </QuickBet>
        <QuickBet target={{ tokenId: quote.token2, outcome: team2, market: quote.marketTitle, price: quote.team2?.ask ?? null }} className="min-w-0 flex-1 text-left">
          <Side name={team2} side={quote.team2} tone="b" valid={valid} />
        </QuickBet>
      </div>
      {shareA !== null && (
        <div className="px-3">
          <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Mercado: ${team1} ${Math.round(shareA * 100)}%, ${team2} ${Math.round((1 - shareA) * 100)}%`}>
            <div className="bg-team-a transition-[width] duration-700" style={{ width: `${shareA * 100}%` }} />
            <div className="flex-1 bg-team-b" />
          </div>
        </div>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[11px] text-muted-foreground">
        <span>{valid ? `Atualizado ${formatAge(age)}` : "Livro sem preço confiável agora: nenhuma odd mostrada"}</span>
        <a href={quote.marketUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
          Abrir na Polymarket <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </footer>
    </section>
  );
}
