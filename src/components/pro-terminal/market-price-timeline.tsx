import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, ChevronDown, ChevronUp } from "lucide-react";
import {
  ResponsiveContainer, LineChart, CartesianGrid, XAxis, YAxis,
  Line, ReferenceLine, Tooltip,
} from "recharts";
import { Button } from "@/components/ui/button";
import { getTerminalMarketTimeline } from "@/lib/pro-terminal.functions";

type Props = {
  conditionId: string;
  tokenId: string | null | undefined;
  at: string;
  timezone: string;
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
export function MarketPriceTimeline({ conditionId, tokenId, at, timezone }: Props) {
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
  const prior = [...history].reverse().find((p) => p.t <= transaction && transaction - p.t <= 15 * 60_000);
  const after = history.find((p) => p.t >= transaction && p.t - transaction <= 15 * 60_000);
  const delta = prior && after ? (after.p - prior.p) * 100 : null;
  return (
    <div className="mt-3 border-t border-violet-500/20 pt-3">
      <Button
        variant="outline" size="sm"
        className="w-full justify-between border-violet-500/30 text-xs hover:border-violet-400"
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
        <div className="mt-3 space-y-2 rounded-lg border border-violet-500/20 bg-background/70 p-3">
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
              <div role="img" aria-label="Gráfico de preço do resultado negociado, com linha vertical no instante da operação">
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={history} margin={{ top: 8, right: 12, left: -23, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#474059" strokeOpacity={0.45} />
                    <XAxis dataKey="t" type="number" scale="time" domain={["dataMin","dataMax"]}
                      tickFormatter={(v) => formatTime(Number(v), timezone)}
                      tick={{ fontSize: 10, fill: "#a8a3b2" }} minTickGap={32} />
                    <YAxis domain={[0, 1]} tickFormatter={(v) => `${Math.round(Number(v)*100)}%`}
                      tick={{ fontSize: 10, fill: "#a8a3b2" }} ticks={[0,0.25,0.5,0.75,1]} />
                    <Tooltip
                      formatter={(v) => [`${(Number(v)*100).toFixed(1)}%`, "Cotação"]}
                      labelFormatter={(v) => formatTime(Number(v), timezone)}
                      contentStyle={{ background: "#17131f", border: "1px solid #5b4779", borderRadius: 8 }}
                    />
                    <ReferenceLine x={transaction} stroke="#fb7185" strokeDasharray="4 3"
                      label={{ value: "Operação", position: "insideTopLeft", fill: "#fda4af", fontSize: 10 }} />
                    <Line dataKey="p" type="linear" dot={false} stroke="#c4b5fd"
                      strokeWidth={2.5} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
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
