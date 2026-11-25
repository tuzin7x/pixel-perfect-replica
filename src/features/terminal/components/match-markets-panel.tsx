import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Layers } from "lucide-react";
import { getMatchMarkets } from "@/lib/integrity-monitor.functions";
import { WalletChip } from "@/components/wallet-chip";
import { relativeTime } from "@/lib/relative-time";

type Data = NonNullable<Awaited<ReturnType<typeof getMatchMarkets>>>;
type Market = Data["markets"][number];
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");
const pct = (x: number | null) => (x === null ? "—" : Math.round(x * 100) + "%");
const num = (x: number) => Math.round(x).toLocaleString("pt-BR");
const tone = (s: "A" | "B" | null, i: number) => (s === "A" ? "text-team-a" : s === "B" ? "text-team-b" : i === 0 ? "text-emerald-300" : "text-red-300");
const bar = (s: "A" | "B" | null, i: number) => (s === "A" ? "bg-team-a" : s === "B" ? "bg-team-b" : i === 0 ? "bg-emerald-500" : "bg-red-500");

/**
 * "Mercados do jogo" (owner 2026-11-23): for every market of the match, money on each side, % of the wallets on
 * each side and the top holders of each side (like the Polymarket "Top Holders" tab). Refreshed with the live
 * trades (the realtime hook invalidates every "integrity" query on a new on-chain fill) and every 20 s.
 */
export function MatchMarketsPanel({ matchId }: { matchId: string }) {
  const read = useServerFn(getMatchMarkets);
  const q = useQuery({ queryKey: ["integrity", "markets", matchId], queryFn: () => read({ data: { matchId } }), staleTime: 3000, refetchInterval: 20_000, meta: { persist: false } });
  const [pick, setPick] = useState<string | null>(null);
  const markets = q.data?.markets ?? [];
  const m: Market | null = markets.find((x) => x.conditionId === pick) ?? markets[0] ?? null;
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card" aria-label="Mercados do jogo" data-match-markets="">
      <header className="flex flex-wrap items-center gap-2 px-3 pt-3">
        <h2 className="flex items-center gap-2 text-sm font-black"><Layers className="size-4 text-primary" aria-hidden="true" />Mercados do jogo</h2>
        {markets.length > 0 && (
          <select value={m?.conditionId ?? ""} onChange={(e) => setPick(e.target.value)} aria-label="Mercado"
            className="ml-auto h-8 max-w-[14rem] rounded-full border border-border bg-background px-3 text-xs font-semibold">
            {markets.map((x) => <option key={x.conditionId} value={x.conditionId}>{x.label}{x.ended ? " · encerrado" : ""}</option>)}
          </select>
        )}
      </header>
      {q.isLoading ? <p className="px-3 py-4 text-sm text-muted-foreground">Carregando mercados…</p>
        : q.isError ? <p className="px-3 py-4 text-sm text-red-300">Não foi possível ler os mercados agora.</p>
        : !m ? <p className="px-3 py-4 text-sm text-muted-foreground">Ainda não vimos operações nos mercados deste jogo.</p>
        : <MarketBody m={m} />}
      <p className="px-3 pb-2.5 text-[10px] text-muted-foreground">Total = compras observadas em cada lado. Entrada = uma carteira numa transação. Holders = quem ainda tem cotas daquele lado (compras − vendas), em US$ pagos. Fonte: blockchain + API da Polymarket; amostra observada pelo 7x.</p>
    </section>
  );
}

function MarketBody({ m }: { m: Market }) {
  const [view, setView] = useState<"entradas" | "holders">("entradas");
  // Top 5 first; "Ver todos" shows every entry / holder the server sent (owner 2026-11-24, no fixed cap).
  const [all, setAll] = useState(false);
  const cut = <T,>(xs: T[]) => (all ? xs : xs.slice(0, 5));
  const a = m.sides[0]!, b = m.sides[1]!;
  const winner = m.winnerIndex === null ? null : m.sides[m.winnerIndex] ?? null;
  return (
    <div className="space-y-3 p-3">
      {m.ended && (
        <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm" data-market-ended="">
          <b>{/^Mapa \d+/.test(m.label) ? m.label.replace(/ · vencedor$/, "") + " encerrado" : m.label + " · encerrado"}</b>
          {winner ? <> · vencedor <b className={tone(winner.side, winner.index)}>{winner.name}</b></> : " · aguardando o resultado oficial"}
          <span className="block text-[11px] text-muted-foreground">Volume que entrou neste mercado: <b className="text-foreground">{usd(a.buyUsd + b.buyUsd)}</b></span>
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {m.sides.map((s, i) => (
          <div key={s.index} className="rounded-xl border border-border/60 bg-background/40 p-2.5">
            <p className={"truncate text-sm font-black " + tone(s.side, i)} title={s.name}>{s.name}</p>
            <p className="mt-0.5 font-mono text-lg font-black tabular-nums">{usd(s.buyUsd)}</p>
            <p className="text-[11px] text-muted-foreground"><b className="text-foreground">{pct(s.pctUsd)}</b> do dinheiro · <b className="text-foreground">{s.holders}</b> carteiras ({pct(s.pctHolders)})</p>
          </div>
        ))}
      </div>
      <Split label="Dinheiro" a={a.pctUsd} b={b.pctUsd} sa={a.side} sb={b.side} />
      <Split label="Carteiras" a={a.pctHolders} b={b.pctHolders} sa={a.side} sb={b.side} />
      <div className="flex gap-1" role="group" aria-label="Ver">
        {([["entradas", "Maiores entradas"], ["holders", "Maiores holders"]] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
            className={"min-h-8 rounded-full border px-3 text-xs font-semibold " + (view === k ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {m.sides.map((s, i) => (
          <div key={s.index} className="min-w-0">
            <p className="flex items-center justify-between border-b border-border/60 pb-1 text-xs font-bold">
              <span className={"truncate " + tone(s.side, i)}>{view === "entradas" ? (all ? "Entradas" : "Top 5 entradas") : (all ? "Holders" : "Top 5 holders")} · {s.name}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">total {usd(s.buyUsd)}</span>
            </p>
            {view === "entradas" ? (
              s.entries.length ? (
                <ol className="mt-1 space-y-0.5">
                  {cut(s.entries).map((e, r) => (
                    <li key={e.wallet + e.ts} className={"rounded px-1 py-1 text-sm " + (e.marked ? "bg-red-500/10" : "")}>
                      <p className="flex items-center gap-2">
                        <span className="w-4 shrink-0 text-center font-mono text-[11px] font-black text-muted-foreground">{r + 1}</span>
                        <span className="min-w-0 flex-1 truncate"><WalletChip address={e.wallet} label={e.alias} /></span>
                        <span className={"shrink-0 font-mono text-sm font-black tabular-nums " + tone(s.side, i)}>{usd(e.usd)}</span>
                      </p>
                      <p className="pl-6 text-[11px] text-muted-foreground">
                        entrou em <b className="text-foreground">{s.name}</b> · {m.label} · a {(e.price * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}¢ · {relativeTime(e.ts)}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : <p className="mt-1 text-xs text-muted-foreground">Nenhuma entrada observada neste lado.</p>
            ) : s.top.length ? (
              <ol className="mt-1 space-y-0.5">
                {cut(s.top).map((h, r) => (
                  <li key={h.wallet} className={"flex items-center gap-2 rounded px-1 py-1 text-sm " + (h.marked ? "bg-red-500/10" : "")}>
                    <span className="w-4 shrink-0 text-center font-mono text-[11px] font-black text-muted-foreground">{r + 1}</span>
                    <span className="min-w-0 flex-1 truncate"><WalletChip address={h.wallet} label={h.alias} /></span>
                    <span className="shrink-0 text-right">
                      <span className={"block font-mono text-sm font-black tabular-nums " + tone(s.side, i)}>{usd(h.cost)}</span>
                      <span className="block text-[10px] text-muted-foreground">{num(h.shares)} cotas{h.avg !== null ? ` · média ${(h.avg * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}¢` : ""}</span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-1 text-xs text-muted-foreground">Ninguém segurando este lado agora.</p>}
          </div>
        ))}
      </div>
      {(m.sides.some((x) => x.entries.length > 5) || m.sides.some((x) => x.top.length > 5)) && (
        <button type="button" onClick={() => setAll((v) => !v)} className="min-h-8 w-full rounded-lg border border-border text-xs font-semibold text-muted-foreground hover:text-foreground">
          {all ? "Mostrar só os 5 maiores" : "Ver todos"}
        </button>
      )}
    </div>
  );
}

function Split({ label, a, b, sa, sb }: { label: string; a: number | null; b: number | null; sa: "A" | "B" | null; sb: "A" | "B" | null }) {
  if (a === null || b === null) return null;
  return (
    <div>
      <p className="flex justify-between text-[11px] text-muted-foreground"><span>{label}</span><span>{pct(a)} × {pct(b)}</span></p>
      <div className="mt-0.5 flex h-2 overflow-hidden rounded-full bg-muted">
        <div className={bar(sa, 0) + " transition-[width] duration-700"} style={{ width: `${a * 100}%` }} />
        <div className={bar(sb, 1) + " flex-1"} />
      </div>
    </div>
  );
}
