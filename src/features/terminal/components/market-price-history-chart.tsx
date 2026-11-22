import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { terminalMoney, terminalPercent } from "@/lib/pro-terminal-view";
import type { TerminalPriceMarker } from "@/lib/terminal-price-markers";
import { terminalDate } from "@/components/pro-terminal/terminal-shared";

export default function MarketPriceHistoryChart({
  ticks,
  markers,
  team1,
  team2,
  timezone,
}: {
  ticks: readonly { at: string; midpoint1: number | null; midpoint2: number | null }[];
  markers: readonly TerminalPriceMarker[];
  team1: string;
  team2: string;
  timezone: string;
}) {
  const points = ticks
    .map((tick) => ({ ...tick, epoch: Date.parse(tick.at) }))
    .filter((tick) => Number.isFinite(tick.epoch))
    .sort((a, b) => a.epoch - b.epoch);
  const timestamps = [...new Set(markers.map((marker) => marker.epoch))];
  const labelAt = (value: unknown) => {
    const epoch = Number(value);
    return Number.isFinite(epoch) ? terminalDate(new Date(epoch).toISOString(), timezone) : "—";
  };
  return (
    <div className="space-y-2">
      <ChartContainer
        className="h-48 w-full"
        config={{
          midpoint1: { label: team1, color: "var(--chart-1)" },
          midpoint2: { label: team2, color: "var(--chart-2)" },
        }}
        aria-label="Evolução pré-jogo do preço médio por equipe"
      >
        <LineChart data={points} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="epoch"
            type="number"
            domain={["dataMin", "dataMax"]}
            tickFormatter={labelAt}
            minTickGap={70}
          />
          <YAxis width={50} domain={[0, 1]} tickFormatter={terminalPercent} />
          <ChartTooltip
            content={
              <ChartTooltipContent
                labelFormatter={labelAt}
                formatter={(value, name) => (
                  <span>
                    {name === "midpoint1" ? team1 : team2} · {terminalPercent(value)}
                  </span>
                )}
              />
            }
          />
          {timestamps.map((at) => (
            <ReferenceLine
              key={at}
              x={at}
              stroke="var(--primary)"
              strokeOpacity={0.65}
              strokeDasharray="4 3"
            />
          ))}
          <Line
            type="linear"
            dataKey="midpoint1"
            stroke="var(--color-midpoint1)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey="midpoint2"
            stroke="var(--color-midpoint2)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      {!!markers.length && (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p>Linhas tracejadas marcam até cinco das maiores operações carregadas no intervalo.</p>
          <ul className="space-y-1">
            {markers.map((marker) => (
              <li key={marker.id}>
                {terminalDate(marker.at, timezone)} · {marker.side === "BUY" ? "Compra" : "Venda"} ·{" "}
                {marker.outcome} · {terminalMoney(marker.usd)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
