import { useMemo } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, ArrowUpRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { terminalMoney, terminalTradeValue } from "@/lib/pro-terminal-view";

type ObservedTrade = {
  id: string;
  timestamp: string;
  size?: number | string | null;
  price?: number | string | null;
  value_usd?: number | string | null;
};
export type WalletPulsePoint = { at: number; volume: number; trades: number };

/** Twelve fixed two-hour buckets of *stored* trades, never full market volume.
 * Safe against missing, malformed and future records; no inferred prices.
 */
export function walletPulseBuckets(trades: readonly ObservedTrade[], asOf: number): WalletPulsePoint[] {
  if (!Number.isFinite(asOf) || asOf <= 0) return [];
  const bucketMs = 2 * 60 * 60_000;
  // Anchor to the actual asOf cutoff, not the next wall-clock boundary.
  // Otherwise a "24h" chart silently drops up to two hours of valid trades.
  const end = asOf;
  const start = end - 12 * bucketMs;
  const buckets = Array.from({ length: 12 }, (_, i) => ({
    at: start + i * bucketMs, volume: 0, trades: 0,
  }));
  for (const trade of trades) {
    const ts = Date.parse(trade.timestamp);
    if (!Number.isFinite(ts) || ts > asOf || ts < start) continue;
    const volume = terminalTradeValue(trade);
    if (volume == null || !Number.isFinite(volume) || volume <= 0) continue;
    const bucket = buckets[Math.min(11, Math.floor((ts - start) / bucketMs))];
    if (!bucket) continue;
    bucket.volume += volume;
    bucket.trades += 1;
  }
  return buckets;
}

export function WalletPulseChart({
  trades, asOf, loading, errored, timezone,
}: {
  trades: readonly ObservedTrade[];
  asOf: number;
  loading: boolean;
  errored: boolean;
  timezone: string;
}) {
  const points = useMemo(() => walletPulseBuckets(trades, asOf), [trades, asOf]);
  const count = points.reduce((sum, p) => sum + p.trades, 0);
  const total = points.reduce((sum, p) => sum + p.volume, 0);
  const label = (value: number) => {
    try {
      return new Intl.DateTimeFormat("pt-BR", {
        hour: "2-digit", minute: "2-digit", timeZone: timezone,
      }).format(new Date(value));
    } catch { return new Date(value).toISOString().slice(11,16); }
  };
  return (
    <section className="relative overflow-hidden rounded-2xl border border-border/75 bg-card/95 p-4 sm:p-6"
      aria-label="Volume de operações registradas ao longo das últimas 24 horas">
      <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-primary/65 to-transparent" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
            <Activity className="size-4" aria-hidden="true" /> Pulso dos mercados
          </p>
          <h3 className="mt-1 text-xl font-bold">Movimentação observada nas últimas 24h</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Volume das operações armazenadas, agrupado a cada duas horas. Não é o volume total da Polymarket.
          </p>
        </div>
        <Link to="/pro-terminal/market-flow" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          Explorar fluxo <ArrowUpRight className="size-3.5" />
        </Link>
      </div>
      {loading ? (
        <div role="status" className="mt-5 flex h-48 items-center justify-center rounded-lg bg-muted/20 text-sm text-muted-foreground">
          Carregando histórico registrado…
        </div>
      ) : errored || points.length === 0 ? (
        <p role="status" className="mt-5 rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
          Dados históricos indisponíveis. Não é possível construir o gráfico com segurança.
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-5">
            <div><p className="text-2xl font-bold tabular-nums">{terminalMoney(total)}</p>
              <p className="text-[11px] text-muted-foreground">Volume deste recorte</p></div>
            <div><p className="text-xl font-bold tabular-nums">{count.toLocaleString("pt-BR")}</p>
              <p className="text-[11px] text-muted-foreground">Operações com valor verificável</p></div>
          </div>
          {count === 0 ? (
            <p className="mt-5 rounded-xl border border-dashed border-border/70 p-5 text-sm text-muted-foreground">
              Nenhuma operação com valor validado neste recorte de dados.
            </p>
          ) : (
            <div className="mt-3 h-56 w-full" role="img"
              aria-label="Gráfico de volume financeiro por período de duas horas, com base somente nas operações registradas">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={points} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="wallet-pulse-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#e4e4e7" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="#e4e4e7" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#30343b" strokeDasharray="2 5" />
                  <XAxis dataKey="at" tickFormatter={value => label(Number(value))}
                    tick={{ fill: "#a1a5af", fontSize: 10 }} axisLine={false} tickLine={false}
                    minTickGap={25} />
                  <YAxis orientation="right" tickFormatter={v => v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${Math.round(v)}`}
                    tick={{ fill: "#a1a5af", fontSize: 10 }} axisLine={false} tickLine={false}
                    width={46} />
                  <Tooltip labelFormatter={v => label(Number(v))}
                    formatter={v => [terminalMoney(Number(v)), "Volume registrado"]}
                    contentStyle={{ background: "#15171d", color: "#f6f6f7", border: "1px solid #34363e", borderRadius: 12 }} />
                  <Area dataKey="volume" type="monotone" stroke="#e4e4e7" strokeWidth={2}
                    fill="url(#wallet-pulse-fill)" isAnimationActive={false} dot={false}
                    activeDot={{ r: 4, stroke: "#fff", strokeWidth: 1 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Gráfico atualizado quando os registros consultados mudam. A coleta e a transmissão podem ter atrasos ou lacunas.
          </p>
        </>
      )}
    </section>
  );
}
