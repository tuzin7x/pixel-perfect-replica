import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ChevronDown, ChevronUp } from "lucide-react";
import {
  ResponsiveContainer, LineChart, CartesianGrid, XAxis, YAxis,
  Line, ReferenceLine, ReferenceDot, Tooltip,
} from "recharts";
import { Button } from "@/components/ui/button";
import { getTerminalMarketTimeline, getWalletMarketOperations } from "@/lib/pro-terminal.functions";

type Props = {
  conditionId: string;
  tokenId: string | null | undefined;
  at: string;
  timezone: string;
  /** When given, every buy and sell of this wallet in this market is marked on the chart. */
  wallet?: string | null;
};
const formatTime = (ms: number, timezone: string) => {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: timezone, hour: "2-digit", minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11,16);
  }
};

/** The order marker is correlation by time, NOT a causal inference. */
export function MarketPriceTimeline({ conditionId, tokenId, at, timezone, wallet }: Props) {
  const [open, setOpen] = useState(false);
  const load = useServerFn(getTerminalMarketTimeline);
  const safeToken = typeof tokenId === "string" &&
    /^(?:[0-9]{1,100}|0x[0-9a-f]{64})$/i.test(tokenId);
  const query = useQuery({
    queryKey: ["pro-terminal", "clob-timeline", conditionId, tokenId, at],
    queryFn: () => load({ data: { conditionId, tokenId: tokenId!, at } }),
    enabled: open && safeToken,
    staleTime: 120_000,
    retry: 0,
  });
  const history = query.data?.history ?? [];
  const transaction = Date.parse(at);
  const loadOps = useServerFn(getWalletMarketOperations);
  const validWallet = typeof wallet === "string" && /^0x[0-9a-f]{40}$/i.test(wallet) && /^0x[0-9a-f]{64}$/i.test(conditionId);
  const opsQuery = useQuery({
    queryKey: ["pro-terminal", "wallet-market-ops", wallet, conditionId, at],
    queryFn: () => loadOps({ data: { wallet: wallet!, conditionId, from: new Date(transaction - 6.5 * 3_600_000).toISOString(), to: new Date(transaction + 6.5 * 3_600_000).toISOString() } }),
    enabled: open && validWallet && Number.isFinite(transaction),
    staleTime: 60_000,
    retry: 0,
  });
  // Plotted on THIS outcome's price scale: a fill on the other outcome sits at 1 - price.
  const ops = (opsQuery.data?.operations ?? []).map((o) => {
    const same = !tokenId || !o.tokenId || o.tokenId === tokenId;
    return { ...o, t: Date.parse(o.at), y: same ? o.price : 1 - o.price, same };
  }).filter((o) => Number.isFinite(o.t) && o.y >= 0 && o.y <= 1);
  const first = history[0]?.t, last = history[history.length - 1]?.t;
  const opsInChart = first != null && last != null ? ops.filter((o) => o.t >= first && o.t <= last) : [];
  const buys = ops.filter((o) => o.side === "BUY").length, sells = ops.length - buys;
  const prior = [...history].reverse().find((p) => p.t <= transaction && transaction - p.t <= 15 * 60_000);
  const after = history.find((p) => p.t >= transaction && p.t - transaction <= 15 * 60_000);
  const delta = prior && after ? (after.p - prior.p) * 100 : null;
  return (
    <div className="mt-3 border-t border-border/50 pt-3">
      <Button
        variant="outline" size="sm"
        className="w-full justify-between rounded-xl border-border/70 bg-background/70 text-xs hover:border-foreground/30"
        disabled={!safeToken}
        onClick={() => setOpen((x) => !x)}
      >
        <span className="inline-flex items-center gap-2">
          <Activity className="size-3.5" aria-hidden="true" />
          {safeToken ? "Ver evolução da cotação em torno da operação" : "Token não verificado para gráfico"}
        </span>
        {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
      </Button>
      {open && (
        <div className="mt-3 space-y-3 rounded-xl border border-border/70 bg-[#0e1117] p-4">
          <p className="text-xs font-semibold">
            {query.data?.outcome ?? "Resultado negociado"} · Preço histórico CLOB
          </p>
          {query.isPending && <p role="status" className="text-xs text-muted-foreground">Buscando preços públicos...</p>}
          {query.isError && <p role="alert" className="text-xs text-amber-300">Histórico de preços indisponível nessa consulta.</p>}
          {query.data?.status === "token_unverified" && (
            <p className="text-xs text-amber-300">Não foi possível verificar a relação entre token e resultado. Gráfico bloqueado para evitar atribuição incorreta.</p>
          )}
          {query.data?.status === "no_history" && (
            <p className="text-xs text-muted-foreground">A fonte não retornou histórico verificável nesta janela de 12 horas.</p>
          )}
          {history.length >= 2 && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Última cotação disponível</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-[#f36b4c]">
                    {(history[history.length - 1]!.p * 100).toFixed(1)}%
                  </p>
                </div>
                <p className="text-xs text-slate-400">Janela consultada: até 6h antes e 6h depois</p>
              </div>
              <div role="img" aria-label="Gráfico de preço do resultado negociado, com linha vertical no instante da operação">
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={history} margin={{ top: 16, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#334155" strokeOpacity={0.55} strokeDasharray="2 4" />
                    <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]}
                      tickFormatter={(v) => formatTime(Number(v), timezone)}
                      tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={32} />
                    <YAxis orientation="right" domain={[0, 1]} tickFormatter={(v) => `${Math.round(Number(v)*100)}%`}
                      tick={{ fontSize: 11, fill: "#94a3b8" }} ticks={[0,0.25,0.5,0.75,1]} />
                    <Tooltip
                      formatter={(v) => [`${(Number(v)*100).toFixed(1)}%`, "Cotação"]}
                      labelFormatter={(v) => formatTime(Number(v), timezone)}
                      contentStyle={{ background: "#10151d", border: "1px solid #334155", borderRadius: 10, color: "#f8fafc" }}
                    />
                    <ReferenceLine x={transaction} stroke="#64748b" strokeDasharray="4 3"
                      label={{ value: "Operação", position: "insideTopLeft", fill: "#cbd5e1", fontSize: 10 }} />
                    <Line dataKey="p" type="linear" dot={false} stroke="#f36b4c"
                      strokeWidth={2.5} isAnimationActive={false} />
                    {opsInChart.map((o, i) => (
                      <ReferenceDot key={`${o.t}-${i}`} x={o.t} y={o.y} ifOverflow="discard" isFront
                        shape={(props: { cx?: number; cy?: number }) => {
                          const cx = props.cx ?? 0, cy = props.cy ?? 0, r = 7;
                          const pts = o.side === "BUY" ? `${cx},${cy - r} ${cx - r},${cy + r * 0.8} ${cx + r},${cy + r * 0.8}` : `${cx},${cy + r} ${cx - r},${cy - r * 0.8} ${cx + r},${cy - r * 0.8}`;
                          return <polygon points={pts} fill={o.side === "BUY" ? "#22c55e" : "#ef4444"} stroke="#0e1117" strokeWidth={1.5} fillOpacity={o.same ? 1 : 0.55} />;
                        }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {validWallet && (
                <div className="space-y-1.5 text-xs">
                  <p className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1"><span className="text-emerald-400">▲</span> compra ({buys})</span>
                    <span className="inline-flex items-center gap-1"><span className="text-red-400">▼</span> venda ({sells})</span>
                    <span className="text-muted-foreground">desta carteira neste mercado, ±6 h</span>
                    {opsQuery.isPending && <span className="text-muted-foreground">carregando operações…</span>}
                    {opsQuery.isError && <span className="text-amber-300">operações indisponíveis</span>}
                  </p>
                  {ops.length > 0 && (
                    <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-border/50 p-2 font-mono text-[11px]">
                      {ops.map((o, i) => (
                        <li key={`${o.t}-${i}`} className="flex flex-wrap gap-x-2">
                          <span className="text-muted-foreground">{formatTime(o.t, timezone)}</span>
                          <span className={o.side === "BUY" ? "font-bold text-emerald-400" : "font-bold text-red-400"}>{o.side === "BUY" ? "▲ comprou" : "▼ vendeu"}</span>
                          <span>{o.outcome ?? "resultado"}{o.same ? "" : " (outro resultado)"}</span>
                          <span>a {(o.price * 100).toFixed(1)}¢</span>
                          <span>US$ {o.usd.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {ops.some((o) => !o.same) && <p className="text-[11px] text-muted-foreground">Marcadores mais claros: operação no outro resultado, desenhada em 1 − preço para ficar na mesma escala.</p>}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>Momento da operação: {formatTime(transaction, timezone)}</span>
                <span className={delta == null ? "text-muted-foreground" : delta >= 0 ? "text-emerald-300" : "text-rose-300"}>
                  {delta == null ? "Variação imediata: não medida" : `Antes/depois (±15min): ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pp`}
                </span>
              </div>
            </>
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Fonte: Polymarket CLOB, amostras de preço em uma janela de até 6h antes e 6h depois.
            Lacunas ou variações não demonstram que esta carteira moveu a cotação nem comprovam manipulação.
          </p>
        </div>
      )}
    </div>
  );
}
