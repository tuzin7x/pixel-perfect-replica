import { QuickBet } from "@/features/operations/quick-bet";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, WifiOff } from "lucide-react";
import type { OddsStreamStatus } from "@/lib/polymarket/use-live-odds";
import { quoteAgeMs, type MarketSide, type QuoteResult } from "@/lib/polymarket/market-data";
import { formatAge, priceState, showsOdds } from "@/lib/polymarket/odds-board";
import { useNow } from "@/lib/use-now";

const cents = (p: number | null | undefined) => (p == null ? "—" : Math.round(p * 100) + "¢");
const fmt = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
    <div className={"flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 transition-colors duration-500 hover:bg-muted/60 " +
      (move === "up" ? "bg-emerald-500/10" : move === "down" ? "bg-red-500/10" : "")}>
      <span className={"size-2.5 shrink-0 rounded-sm " + (tone === "a" ? "bg-team-a" : "bg-team-b")} aria-hidden="true" />
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold" title={name}>{name}</span>
        {side && valid && <span className="block font-mono text-[10px] text-muted-foreground">compra {cents(side.ask)} · venda {cents(side.bid)}</span>}</span>
      {move === "up" && <ArrowUp className="size-3.5 text-emerald-400" aria-label="odd subiu" />}
      {move === "down" && <ArrowDown className="size-3.5 text-red-400" aria-label="odd caiu" />}
      <span className="shrink-0 font-mono text-base font-bold tabular-nums">{chance !== null ? `${chance}%` : "—"}<span className="text-muted-foreground"> · </span>{odd ? fmt(odd) : "—"}</span>
    </div>
  );
}

/** Ring with team 1's share of the two asks (team colours), as in the approved image. */
function Ring({ share, label }: { share: number | null; label: string }) {
  const R = 44, C = 2 * Math.PI * R;
  return (
    <svg width="112" height="112" viewBox="0 0 112 112" className="shrink-0" role="img" aria-label={share === null ? "Sem preço" : `${label}: ${Math.round(share * 100)}%`}>
      <circle cx="56" cy="56" r={R} fill="none" strokeWidth="10" className={share === null ? "stroke-muted" : "stroke-team-b"} />
      {share !== null && <circle cx="56" cy="56" r={R} fill="none" strokeWidth="10" strokeLinecap="round" className="stroke-team-a transition-all duration-700"
        strokeDasharray={`${C * share} ${C}`} transform="rotate(-90 56 56)" />}
      <text x="56" y="58" textAnchor="middle" className="fill-foreground font-mono text-[22px] font-black">{share === null ? "—" : `${Math.round(share * 100)}%`}</text>
      <text x="56" y="76" textAnchor="middle" className="fill-muted-foreground font-mono text-[8.5px] uppercase tracking-[0.08em]">{label.length > 9 ? label.slice(0, 8) + "…" : label}</text>
    </svg>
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
    <section className="rounded-2xl border border-border/70 bg-card p-4" aria-label="Odds ao vivo da Polymarket" data-live-odds="">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Chance ao vivo</h2>
        <span className={"inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold " +
          (live ? "border-emerald-500/50 text-emerald-300" : "border-amber-500/50 text-amber-300")}>
          {live ? <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-70" /><span className="relative inline-flex size-2 rounded-full bg-emerald-400" /></span>
            : <WifiOff className="size-3" aria-hidden="true" />}
          {live ? "Tempo real" : stream === "connecting" ? "Conectando…" : "Atualização periódica"}
        </span>
      </header>
      <div className="mt-3 flex items-center gap-4">
        <Ring share={shareA} label={team1} />
        <div className="min-w-0 flex-1 space-y-1">
          <QuickBet target={{ tokenId: quote.token1, outcome: team1, market: quote.marketTitle, price: quote.team1?.ask ?? null }} className="block w-full min-w-0 text-left">
            <Side name={team1} side={quote.team1} tone="a" valid={valid} />
          </QuickBet>
          <QuickBet target={{ tokenId: quote.token2, outcome: team2, market: quote.marketTitle, price: quote.team2?.ask ?? null }} className="block w-full min-w-0 text-left">
            <Side name={team2} side={quote.team2} tone="b" valid={valid} />
          </QuickBet>
          <p className="px-2 pt-1 text-[11px] text-muted-foreground">{valid ? `Atualizado ${formatAge(age)} · clique para apostar` : "Livro sem preço confiável agora: nenhuma odd mostrada"}</p>
        </div>
      </div>
    </section>
  );
}
