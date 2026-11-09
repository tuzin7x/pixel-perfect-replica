import {Area,AreaChart,CartesianGrid,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from "recharts";

/**
 * Recharts lives only in this module, loaded with React.lazy by the Bot
 * WinRate page (`lazy-winrate-charts.tsx`), so the ~110 KB gz library is not
 * part of the page's first JS (performance review 2026-11-09). The JSX is the
 * same that was inline in bot-winrate.tsx and pregame-opinion-history.tsx.
 */
export function UnitsAreaChart({data,formatUnits}:{data:Array<{n:number;units:number}>;formatUnits:(v:number)=>string}){
  return <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{top:6,right:8,bottom:0,left:0}}>
      <defs><linearGradient id="pnl" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35}/>
        <stop offset="100%" stopColor="var(--primary)" stopOpacity={0}/></linearGradient></defs>
      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3"/>
      <XAxis dataKey="n" tick={{fontSize:10,fill:"var(--muted-foreground)"}}/>
      <YAxis width={38} tick={{fontSize:10,fill:"var(--muted-foreground)"}} tickFormatter={v=>v+"u"}/>
      <Tooltip formatter={v=>formatUnits(Number(v))} contentStyle={{background:"var(--card)",border:"1px solid var(--border)",fontSize:12}}/>
      <Area type="monotone" dataKey="units" stroke="var(--primary)" strokeWidth={2} fill="url(#pnl)"/>
    </AreaChart>
  </ResponsiveContainer>;
}

export function WinrateLineChart({series}:{series:Array<{n:number;winrate:number}>}){
  return <ResponsiveContainer width="100%" height="100%">
    <LineChart data={series.map(p=>({...p,pct:Math.round(p.winrate*1000)/10}))} margin={{top:6,right:8,bottom:0,left:0}}>
      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3"/>
      <XAxis dataKey="n" tick={{fontSize:10,fill:"var(--muted-foreground)"}}/>
      <YAxis width={36} domain={[0,100]} tick={{fontSize:10,fill:"var(--muted-foreground)"}} tickFormatter={v=>v+"%"}/>
      <ReferenceLine y={65} stroke="var(--primary)" strokeDasharray="4 4" strokeOpacity={0.6}/>
      <Tooltip formatter={(v)=>[String(v).replace(".",",")+"%","Winrate"]} labelFormatter={(n)=>"Após "+n+" resultado(s)"}
        contentStyle={{background:"var(--card)",border:"1px solid var(--border)",fontSize:12}}/>
      <Line type="monotone" dataKey="pct" stroke="var(--success)" strokeWidth={2} dot={series.length<40}/>
    </LineChart>
  </ResponsiveContainer>;
}
