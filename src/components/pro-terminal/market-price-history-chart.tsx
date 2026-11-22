import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { terminalPercent } from "@/lib/pro-terminal-view";
import { terminalDate } from "./terminal-shared";

export default function MarketPriceHistoryChart({
  ticks,
  team1,
  team2,
  timezone,
}: {
  ticks: readonly { at: string; midpoint1: number | null; midpoint2: number | null }[];
  team1: string;
  team2: string;
  timezone: string;
}) {
  return (
    <ChartContainer
      className="h-48 w-full"
      config={{
        midpoint1: { label: team1, color: "var(--chart-1)" },
        midpoint2: { label: team2, color: "var(--chart-2)" },
      }}
      aria-label="Evolução pré-jogo do preço médio por equipe"
    >
      <LineChart data={[...ticks].reverse()} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="at"
          tickFormatter={(at: string) => terminalDate(at, timezone)}
          minTickGap={70}
        />
        <YAxis width={50} domain={[0, 1]} tickFormatter={terminalPercent} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(at) => terminalDate(String(at), timezone)}
              formatter={(value, name) => (
                <span>
                  {name === "midpoint1" ? team1 : team2} · {terminalPercent(value)}
                </span>
              )}
            />
          }
        />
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
  );
}
