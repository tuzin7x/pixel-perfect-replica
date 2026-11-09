import {lazy,Suspense,type ComponentProps} from "react";

const charts=()=>import("./winrate-charts");
const UnitsAreaChartImpl=lazy(()=>charts().then(m=>({default:m.UnitsAreaChart})));
const WinrateLineChartImpl=lazy(()=>charts().then(m=>({default:m.WinrateLineChart})));

/** Fills the chart's fixed-height parent while recharts loads (no layout shift). */
const ChartFallback=()=><div aria-hidden="true" className="h-full w-full animate-pulse rounded-md bg-muted/10"/>;

export function LazyUnitsAreaChart(props:ComponentProps<typeof UnitsAreaChartImpl>){
  return <Suspense fallback={<ChartFallback/>}><UnitsAreaChartImpl {...props}/></Suspense>;
}

export function LazyWinrateLineChart(props:ComponentProps<typeof WinrateLineChartImpl>){
  return <Suspense fallback={<ChartFallback/>}><WinrateLineChartImpl {...props}/></Suspense>;
}
