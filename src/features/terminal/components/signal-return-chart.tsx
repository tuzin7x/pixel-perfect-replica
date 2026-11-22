import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { terminalMoney } from "@/lib/pro-terminal-view";
import { terminalDate } from "./terminal-shared";

export default function SignalReturnChart({
  curve,
  timezone,
}: {
  curve: { at: string; pnlUsd: number }[];
  timezone: string;
}) {
  const formatAt = (value: number) =>
    Number.isFinite(value) ? terminalDate(new Date(value).toISOString(), timezone) : "—";
  const data = curve.map((point) => ({ ...point, time: Date.parse(point.at) }));
  return (
    <ChartContainer
      className="h-52 w-full"
      config={{ pnlUsd: { label: "Retorno acumulado", color: "var(--chart-1)" } }}
      aria-label="Retorno bruto simulado por atualização do resultado oficial"
    >
      <LineChart data={data} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="time"
          type="number"
          domain={["dataMin", "dataMax"]}
          tickFormatter={formatAt}
          minTickGap={70}
        />
        <YAxis width={80} tickFormatter={terminalMoney} />
        <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
        <ChartTooltip
          content={<ChartTooltipContent labelFormatter={formatAt} formatter={terminalMoney} />}
        />
        <Line
          type="linear"
          dataKey="pnlUsd"
          stroke="var(--color-pnlUsd)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}
